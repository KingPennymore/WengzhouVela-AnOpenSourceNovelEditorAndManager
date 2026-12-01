import test from 'node:test';
import assert from 'node:assert/strict';
import {toBase64,fromBase64} from '../web/plugin-package.mjs';

const memory=new Map();
globalThis.localStorage={getItem:key=>memory.has(key)?memory.get(key):null,setItem:(key,value)=>memory.set(key,String(value)),removeItem:key=>memory.delete(key),clear:()=>memory.clear()};
const files=new Map();
let serial=0,failManifestOnce=false;
const put=(path,bytes)=>{const etag='"e'+(++serial)+'"';files.set(path,{bytes:Uint8Array.from(bytes),etag});return etag;};
globalThis.window={WenzhouNative:{call:async(operation,raw)=>{
  if(operation!=='nutstoreRequest')throw new Error('unexpected '+operation);
  const data=JSON.parse(raw),path=data.path;
  if(data.method==='MKCOL'){
    if(files.has(path))return JSON.stringify({ok:true,value:{status:405,etag:'',body:''}});
    put(path,new Uint8Array());return JSON.stringify({ok:true,value:{status:201,etag:'',body:''}});
  }
  if(data.method==='GET'){
    const file=files.get(path);if(!file)return JSON.stringify({ok:true,value:{status:404,etag:'',body:''}});
    return JSON.stringify({ok:true,value:{status:200,etag:file.etag,body:toBase64(file.bytes)}});
  }
  if(data.method==='PUT'){
    if(path==='vela-sync/manifest.json'&&failManifestOnce){failManifestOnce=false;return JSON.stringify({ok:true,value:{status:412,etag:'',body:''}});}
    const existing=files.get(path);
    if(data.ifMatch&&existing?.etag!==data.ifMatch)return JSON.stringify({ok:true,value:{status:412,etag:'',body:''}});
    if(data.ifNoneMatch==='*'&&existing)return JSON.stringify({ok:true,value:{status:412,etag:'',body:''}});
    const etag=put(path,fromBase64(data.body));return JSON.stringify({ok:true,value:{status:existing?204:201,etag,body:''}});
  }
  throw new Error('unexpected method '+data.method);
}}};
const {syncWorkspace}=await import('../web/cloud-sync.mjs');
const hash=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('b.txt\u0000b.txt\u0000'+text)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const doc=(id,text)=>({id,name:id+'.txt',path:id+'.txt',text,updatedAt:1,kind:'TXT'});
let workspace={version:3,storage:{id:'workspace-a'},documents:[doc('a','第一版 A'),doc('b','第一版 B')],folders:[],trash:[],activeId:'a'};
const host={get workspace(){return workspace;},save:()=>true};
const adopt=result=>{workspace=result.workspace;return result;};

test('first sync uploads local docs and second sync only uploads the edited doc',async()=>{
  const first=adopt(await syncWorkspace(host));
  assert.equal(first.uploaded,2);assert.equal(first.downloaded,0);
  assert.ok(files.has('vela-sync/manifest.json'));
  workspace={...workspace,documents:workspace.documents.map(item=>item.id==='a'?{...item,text:'第二版 A',updatedAt:2}:item)};
  const second=adopt(await syncWorkspace(host));
  assert.equal(second.uploaded,1);assert.equal(second.downloaded,0);assert.equal(second.conflicts,0);
});

test('simultaneous local and remote edits keep a conflict copy and adopt the remote text',async()=>{
  const manifest=JSON.parse(new TextDecoder().decode(files.get('vela-sync/manifest.json').bytes));
  const remoteText='远端同时改的 B',remoteHash=await hash(remoteText);
  const docPath='vela-sync/docs/b.json';
  put(docPath,new TextEncoder().encode(JSON.stringify({format:'vela-sync-doc',version:1,id:'b',name:'b.txt',path:'b.txt',text:remoteText,updatedAt:3,kind:'TXT'})));
  manifest.documents.b.hash=remoteHash;manifest.documents.b.etag=files.get(docPath).etag;manifest.updatedAt=new Date().toISOString();
  put('vela-sync/manifest.json',new TextEncoder().encode(JSON.stringify(manifest)));
  workspace={...workspace,documents:workspace.documents.map(item=>item.id==='b'?{...item,text:'本机同时改的 B',updatedAt:4}:item)};
  const result=adopt(await syncWorkspace(host));
  assert.equal(result.conflicts,1);
  const original=workspace.documents.find(item=>item.id==='b'),conflict=workspace.documents.find(item=>item.id!=='b'&&item.path.includes('冲突'));
  assert.equal(original.text,remoteText);
  assert.equal(conflict.text,'本机同时改的 B');
  assert.equal(workspace.documents.length,3);
});

test('a new device joins the cloud workspace instead of creating a parallel library',async()=>{
  memory.clear();
  const fresh={version:3,storage:{id:'workspace-b'},documents:[doc('c','新设备自己的 C')],folders:[],trash:[],activeId:'c'};
  const freshHost={get workspace(){return fresh;},save:()=>true};
  const result=await syncWorkspace(freshHost);
  workspace=result.workspace;
  assert.equal(result.joined,true);
  assert.equal(result.workspace.storage.id,'workspace-b');
  const remoteManifest=JSON.parse(new TextDecoder().decode(files.get('vela-sync/manifest.json').bytes));
  assert.equal(remoteManifest.workspaceId,'workspace-a');
  assert.ok(result.workspace.documents.some(item=>item.id==='a'));
  assert.ok(result.workspace.documents.some(item=>item.id==='b'));
  assert.ok(result.workspace.documents.some(item=>item.id==='c'));
  assert.equal(result.uploaded,1);
});

test('deleting an unchanged local document creates a remote tombstone',async()=>{
  const before=workspace.documents.length;
  workspace={...workspace,documents:workspace.documents.filter(item=>item.id!=='c')};
  const result=await syncWorkspace({get workspace(){return workspace;},save:()=>true});
  workspace=result.workspace;
  assert.equal(result.deleted,1);
  assert.equal(workspace.documents.length,before-1);
  const manifest=JSON.parse(new TextDecoder().decode(files.get('vela-sync/manifest.json').bytes));
  assert.equal(manifest.documents.c.deleted,true);
});

test('a changed remote document is downloaded once and not uploaded back with a stale etag',async()=>{
  const manifest=JSON.parse(new TextDecoder().decode(files.get('vela-sync/manifest.json').bytes));
  const remoteText='手机后来改的 B',remoteHash=await hash(remoteText),docPath='vela-sync/docs/b.json';
  const etag=put(docPath,new TextEncoder().encode(JSON.stringify({format:'vela-sync-doc',version:1,id:'b',name:'b.txt',path:'b.txt',text:remoteText,updatedAt:5,kind:'TXT'})));
  manifest.documents.b.hash=remoteHash;manifest.documents.b.etag=etag;manifest.updatedAt=new Date().toISOString();
  put('vela-sync/manifest.json',new TextEncoder().encode(JSON.stringify(manifest)));
  // The computer deleted b locally, while the phone changed it remotely. The remote copy wins,
  // but it must not be queued for a second upload using the manifest's now-stale ETag.
  workspace={...workspace,documents:workspace.documents.filter(item=>item.id!=='b')};
  const result=await syncWorkspace({get workspace(){return workspace;},save:()=>true});
  workspace=result.workspace;
  assert.equal(result.downloaded,1);
  assert.equal(result.uploaded,0);
  assert.equal(workspace.documents.find(item=>item.id==='b')?.text,remoteText);
});

test('a stale document ETag keeps the local version as a conflict copy instead of aborting',async()=>{
  const manifest=JSON.parse(new TextDecoder().decode(files.get('vela-sync/manifest.json').bytes));
  manifest.documents.a.etag='"stale-etag"';
  put('vela-sync/manifest.json',new TextEncoder().encode(JSON.stringify(manifest)));
  workspace={...workspace,documents:workspace.documents.map(item=>item.id==='a'?{...item,text:'本地新写的 A',updatedAt:6}:item)};
  const result=await syncWorkspace({get workspace(){return workspace;},save:()=>true});
  workspace=result.workspace;
  assert.equal(result.conflicts,1);
  const original=workspace.documents.find(item=>item.id==='a');
  const conflict=workspace.documents.find(item=>item.text==='本地新写的 A');
  assert.equal(original?.text,'第二版 A');
  assert.equal(conflict?.path.includes('冲突'),true);
});

test('a manifest ETag conflict is retried once with a fresh manifest',async()=>{
  failManifestOnce=true;
  const result=await syncWorkspace({get workspace(){return workspace;},save:()=>true});
  assert.equal(result.downloaded,0);
  assert.equal(result.uploaded,0);
});
