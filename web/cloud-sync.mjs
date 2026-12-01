// Nutstore WebDAV sync and the encrypted backup hand-off. The native shell owns the app password;
// this module only sees document text and short-lived WebDAV responses.
import {say} from './i18n.mjs';
import {transport} from './platform.mjs';
import {toBase64,fromBase64} from './plugin-package.mjs';
import {documentPath,uniquePath} from './workspace.mjs';
import {encryptWorkspaceBackup,decryptWorkspaceBackup,isEncryptedBackup} from './encrypted-backup.mjs';

const ROOT='vela-sync',MANIFEST_PATH='vela-sync/manifest.json',DOCS_PATH='vela-sync/docs';
const STATE_KEY='wenzhou.nutstore.state',DEVICE_KEY='wenzhou.nutstore.device',MAX_DOC_BYTES=8*1024*1024;
const encoder=new TextEncoder();
const clone=value=>JSON.parse(JSON.stringify(value));
const basename=path=>String(path||'').split('/').at(-1)||say('未命名.txt','Untitled.txt');
const fail=(message,code='E_SYNC')=>Object.assign(Error(message),{code});
const safeId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(id);
function remotePath(value){
  const name=basename(value?.name||value?.path||'remote.txt');
  let path=String(value?.path||name);
  if(path.length>240||path.startsWith('/')||path.includes('\\')||path.split('/').some(part=>!part||part==='.'||part==='..'))path=name;
  return path||name;
}
const auth=()=>fail(say('坚果云登录已失效，请重新连接。','Your Nutstore session expired. Connect again.'),'E_NUTSTORE_AUTH');

function readState(){
  try{
    const value=JSON.parse(localStorage.getItem(STATE_KEY)||'{}');
    return value&&typeof value==='object'?value:{};
  }catch{return {};}
}
function writeState(value){try{localStorage.setItem(STATE_KEY,JSON.stringify(value));}catch{}}
function deviceId(){
  let value=localStorage.getItem(DEVICE_KEY);
  if(!value||value.length>80){value=(crypto.randomUUID?.()||String(Date.now())+Math.random().toString(16).slice(2));localStorage.setItem(DEVICE_KEY,value);}
  return value;
}
function dateLabel(value){
  if(!value)return say('尚未同步','Not synced yet');
  try{return new Date(value).toLocaleString();}catch{return value;}
}
function stamp(){
  const date=new Date(),pad=n=>String(n).padStart(2,'0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}${pad(date.getMinutes())}`;
}
function conflictPath(path,paths){
  const clean=String(path||say('文稿.txt','Untitled.txt'));
  const at=clean.lastIndexOf('.'),stem=at>clean.lastIndexOf('/')?clean.slice(0,at):clean,ext=at>clean.lastIndexOf('/')?clean.slice(at):'';
  return uniquePath(`${stem}${say(`（冲突 ${stamp()}）`,` (conflict ${stamp()})`)}${ext}`,paths);
}
function hashBytes(bytes){return crypto.subtle.digest('SHA-256',bytes).then(value=>[...new Uint8Array(value)].map(byte=>byte.toString(16).padStart(2,'0')).join(''));}
function hashText(text){return hashBytes(encoder.encode(String(text??'')));}
function hashDoc(doc){return hashText(`${documentPath(doc)}\u0000${doc.name||''}\u0000${doc.text??''}`);}
function decode(bytes){return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
async function dav(method,path,{body,ifMatch='',ifNoneMatch=''}={}){
  let result;
  try{result=await transport('nutstoreRequest',{method,path,body:body?toBase64(body):'',ifMatch,ifNoneMatch});}
  catch(error){throw fail(error.message||say('坚果云连接失败。','Could not reach Nutstore.'));}
  if([401,403].includes(result.status))throw auth();
  return {...result,bytes:result.body?fromBase64(result.body):new Uint8Array()};
}
async function ensureRemote(){
  for(const path of [`${ROOT}/`,`${DOCS_PATH}/`]){
    const result=await dav('MKCOL',path);
    if(![200,201,204,405].includes(result.status))throw fail(say(`无法创建坚果云同步目录（HTTP ${result.status}）。`,`Could not create the Nutstore sync folder (HTTP ${result.status}).`));
  }
}
async function readManifest(){
  const result=await dav('GET',MANIFEST_PATH);
  if(result.status===404)return {manifest:null,etag:'',fresh:true};
  if(result.status!==200)throw fail(say(`读取云端清单失败（HTTP ${result.status}）。`,`Could not read the remote manifest (HTTP ${result.status}).`));
  let manifest;
  try{manifest=JSON.parse(decode(result.bytes));}
  catch{throw fail(say('云端同步清单损坏，未改动本地文稿。','The remote sync manifest is damaged; local documents were not changed.'));}
  if(manifest?.format!=='vela-sync'||manifest?.version!==1||!manifest.documents||typeof manifest.documents!=='object')throw fail(say('云端同步清单格式不受支持。','The remote sync manifest format is not supported.'));
  return {manifest,etag:result.etag||'',fresh:false};
}
async function putManifest(manifest,etag){
  const result=await dav('PUT',MANIFEST_PATH,{body:encoder.encode(JSON.stringify(manifest)),ifMatch:etag||'',ifNoneMatch:etag?'':'*'});
  if(result.status===412)throw fail(say('云端清单刚刚被另一台设备更新，请再同步一次。','Another device updated the remote manifest. Sync again.'),'E_CONFLICT');
  if(![200,201,204].includes(result.status))throw fail(say(`保存云端清单失败（HTTP ${result.status}）。`,`Could not save the remote manifest (HTTP ${result.status}).`));
  return result.etag||'';
}
async function readDoc(id,entry){
  const result=await dav('GET',`${DOCS_PATH}/${id}.json`);
  if(result.status!==200)throw fail(say(`读取云端文稿失败（HTTP ${result.status}）。`,`Could not read a remote document (HTTP ${result.status}).`));
  let value;
  try{value=JSON.parse(decode(result.bytes));}
  catch{throw fail(say('云端文稿损坏，未覆盖本地文稿。','A remote document is damaged; local text was kept.'));}
  if(value?.format!=='vela-sync-doc'||value?.version!==1||value.id!==id||!safeId(id)||typeof value.text!=='string'||encoder.encode(value.text).length>MAX_DOC_BYTES)throw fail(say('云端文稿格式无效。','A remote document has an invalid format.'));
  return {doc:value,etag:result.etag||entry?.etag||''};
}
async function writeDoc(doc,entry){
  const body=encoder.encode(JSON.stringify({format:'vela-sync-doc',version:1,id:doc.id,name:doc.name,path:documentPath(doc),text:doc.text,updatedAt:doc.updatedAt||Date.now(),kind:doc.kind||''}));
  const result=await dav('PUT',`${DOCS_PATH}/${doc.id}.json`,{body,ifMatch:entry?.etag||''});
  if(result.status===412){
    // The manifest ETag can be stale after another device wrote the doc but failed to
    // publish its manifest. Read the current doc so the caller can either accept an
    // identical copy or preserve both versions as a conflict copy.
    return {conflict:true,latest:await readDoc(doc.id)};
  }
  if(![200,201,204].includes(result.status))throw fail(say(`上传文稿“${doc.name}”失败（HTTP ${result.status}）。`,`Could not upload “${doc.name}” (HTTP ${result.status}).`));
  return {conflict:false,etag:result.etag||''};
}
function makeTrash(next,doc){
  next.trash=next.trash||[];
  if(next.trash.length>=100)throw fail(say('本机回收站已满，无法同步删除文稿，请先清空回收站。','The local trash is full; empty it before syncing deletions.'));
  next.trash.push({id:crypto.randomUUID(),path:documentPath(doc),createdAt:Date.now(),directory:false,documents:[doc],folders:[],entries:[],repositories:[]});
  next.documents=next.documents.filter(item=>item.id!==doc.id);
}
function addRemote(next,value,entry,paths){
  const doc=clone(value);
  if(!safeId(doc.id))throw fail(say('云端文稿标识无效。','A remote document has an invalid identity.'));
  doc.name=doc.name||basename(doc.path);
  doc.path=uniquePath(remotePath(doc),paths);
  doc.name=basename(doc.path);
  doc.remote=doc.remote??null;
  doc.subscription=doc.subscription??null;
  next.documents.push(doc);
  paths.add(documentPath(doc));
  return doc;
}
function applyRemote(local,value,next){
  const occupied=new Set(next.documents.filter(item=>item.id!==local.id).map(documentPath));
  local.path=uniquePath(remotePath(value),occupied);
  local.name=basename(local.path);
  local.text=value.text;
  local.updatedAt=value.updatedAt||Date.now();
  if(value.kind)local.kind=value.kind;
}

/** Run one merge round. Returns counters; the caller saves and adopts the returned workspace. */
async function syncWorkspaceOnce(host){
  const workspace=host.workspace;
  if(!workspace?.documents)throw fail(say('工作区尚未就绪。','The workspace is not ready.'));
  const localWorkspaceId=workspace.storage?.id||'';
  if(!localWorkspaceId)throw fail(say('工作区缺少同步标识。','The workspace has no sync identity.'));
  let workspaceId=localWorkspaceId;
  await ensureRemote();
  const initial=readState();
  let base=initial.baseManifest?.format==='vela-sync'?initial.baseManifest:null;
  let remote;
  try{remote=await readManifest();}
  catch(error){throw error;}
  if(remote.fresh)base=null;
  const next=clone(workspace);
  let joined=false;
  if(remote.manifest?.workspaceId&&remote.manifest.workspaceId!==localWorkspaceId){workspaceId=remote.manifest.workspaceId;joined=initial.baseManifest?.workspaceId!==remote.manifest.workspaceId;}
  const baseDocs=base?.documents||{},remoteDocs=remote.manifest?.documents||{};
  const byId=new Map(next.documents.map(doc=>[doc.id,doc])),paths=new Set(next.documents.map(documentPath));
  const hashes=new Map(),uploads=new Map(),etags=new Map(),tombstones=new Set(),changed=new Set(),removed=new Set(),adopted=new Set();
  let downloaded=0,conflicts=0,deleted=0,resurrected=0,skipped=0;
  for(const doc of next.documents){
    if(typeof doc.text!=='string'||doc.binary||doc.pluginView||!safeId(doc.id)){skipped++;continue;}
    hashes.set(doc.id,await hashDoc(doc));
  }
  // Remote deletions come first. A locally edited document survives and is uploaded again.
  for(const [id,old] of Object.entries(baseDocs)){
    const entry=remoteDocs[id];
    if(entry&&!entry.deleted)continue;
    const local=byId.get(id);
    if(!local)continue;
    if(hashes.get(id)!==old.hash){uploads.set(id,local);resurrected++;continue;}
    makeTrash(next,local);byId.delete(id);paths.delete(documentPath(local));removed.add(id);deleted++;
  }
  // Adopt or merge every live remote document.
  for(const [id,entry] of Object.entries(remoteDocs)){
    if(!entry||entry.deleted)continue;
    const local=byId.get(id),old=baseDocs[id];
    const localChanged=!!local&&(!old||hashes.get(id)!==old.hash);
    const remoteChanged=!old||old.hash!==entry.hash;
    if(!local){
      // Local deletion wins when the remote copy did not change; the deletion loop below writes a tombstone.
      if(old&&old.hash===entry.hash)continue;
      const loaded=await readDoc(id,entry);
      const added=addRemote(next,loaded.doc,entry,paths);
      byId.set(added.id,added);hashes.set(added.id,entry.hash);etags.set(added.id,loaded.etag);changed.add(added.id);adopted.add(added.id);downloaded++;
      continue;
    }
    if(!remoteChanged){
      if(localChanged){uploads.set(id,local);changed.add(id);}
      continue;
    }
    if(localChanged&&hashes.get(id)!==entry.hash){
      const copy=clone(local);copy.id=crypto.randomUUID();copy.path=conflictPath(local.path,paths);copy.name=basename(copy.path);copy.updatedAt=Date.now();copy.remote=null;copy.subscription=null;
      next.documents.push(copy);byId.set(copy.id,copy);paths.add(documentPath(copy));uploads.set(copy.id,copy);hashes.set(copy.id,await hashDoc(copy));changed.add(copy.id);conflicts++;
    }
    const loaded=await readDoc(id,entry);
    applyRemote(local,loaded.doc,next);hashes.set(id,entry.hash);etags.set(id,loaded.etag);changed.add(id);adopted.add(id);downloaded++;
  }
  // Local deletion of an unchanged remote document becomes a tombstone. A changed remote wins.
  for(const [id,old] of Object.entries(baseDocs)){
    if(byId.has(id)||tombstones.has(id))continue;
    const entry=remoteDocs[id];
    if(!entry||entry.deleted){tombstones.add(id);continue;}
    if(entry.hash===old.hash){tombstones.add(id);if(!removed.has(id))deleted++;continue;}
    const loaded=await readDoc(id,entry);
    const added=addRemote(next,loaded.doc,entry,paths);byId.set(added.id,added);hashes.set(added.id,entry.hash);etags.set(added.id,loaded.etag);changed.add(added.id);adopted.add(added.id);downloaded++;conflicts++;
  }
  // New local documents are uploaded; changed local documents are uploaded unless already queued.
  for(const doc of next.documents){
    if(typeof doc.text!=='string'||doc.binary||doc.pluginView||!safeId(doc.id))continue;
    if(adopted.has(doc.id))continue;
    if(!hashes.has(doc.id))hashes.set(doc.id,await hashDoc(doc));
    const entry=remoteDocs[doc.id];
    if(!entry||entry.deleted||baseDocs[doc.id]&&baseDocs[doc.id].hash!==hashes.get(doc.id))uploads.set(doc.id,doc);
  }
  // Upload before the manifest so a failed manifest write leaves the old revision usable.
  for(const [id,doc] of uploads){
    const written=await writeDoc(doc,remoteDocs[id]);
    if(written.conflict){
      const latest=written.latest.doc;
      if(documentPath(latest)===documentPath(doc)&&latest.name===doc.name&&latest.text===doc.text){
        etags.set(id,written.latest.etag);changed.add(id);continue;
      }
      const copy=clone(doc);copy.id=crypto.randomUUID();copy.path=conflictPath(doc.path,paths);copy.name=basename(copy.path);copy.updatedAt=Date.now();copy.remote=null;copy.subscription=null;
      next.documents.push(copy);byId.set(copy.id,copy);paths.add(documentPath(copy));uploads.set(copy.id,copy);hashes.set(copy.id,await hashDoc(copy));changed.add(copy.id);conflicts++;
      paths.delete(documentPath(doc));applyRemote(doc,latest,next);paths.add(documentPath(doc));
      hashes.set(id,await hashDoc(doc));etags.set(id,written.latest.etag);adopted.add(id);changed.add(id);
      continue;
    }
    etags.set(id,written.etag);changed.add(id);
  }
  const documents={};
  for(const doc of next.documents){
    if(typeof doc.text!=='string'||doc.binary||doc.pluginView||!safeId(doc.id))continue;
    documents[doc.id]={id:doc.id,name:doc.name,path:documentPath(doc),hash:hashes.get(doc.id)||await hashDoc(doc),updatedAt:doc.updatedAt||Date.now(),deleted:false,etag:etags.get(doc.id)||remoteDocs[doc.id]?.etag||''};
  }
  for(const id of tombstones){
    const old=baseDocs[id]||remoteDocs[id]||{};
    documents[id]={id,name:old.name||'',path:old.path||'',hash:old.hash||'',updatedAt:old.updatedAt||Date.now(),deleted:true,etag:''};
  }
  const folders=[...new Set([...(next.folders||[]),...(remote.manifest?.folders||[])])];
  const manifest={format:'vela-sync',version:1,workspaceId,deviceId:deviceId(),updatedAt:new Date().toISOString(),documents,folders};
  const etag=await putManifest(manifest,remote.etag);
  next.treeRevision=(next.treeRevision||0)+1;
  writeState({email:initial.email||'',baseManifest:manifest,baseEtag:etag,lastSyncAt:new Date().toISOString(),lastStats:{uploaded:uploads.size,downloaded,conflicts,deleted,resurrected,skipped}});
  return {workspace:next,changed:[...changed].map(entryId=>({entryId})),removed:[...removed].map(entryId=>({entryId})),uploaded:uploads.size,downloaded,conflicts,deleted,resurrected,skipped,joined,lastSyncAt:manifest.updatedAt};
}

/**
 * A 412 means another device wrote the manifest or a document between our read and write.
 * Retry once with a fresh manifest; real concurrent text edits become conflict copies in
 * the retry instead of aborting the whole sync.
 */
export async function syncWorkspace(host){
  try{return await syncWorkspaceOnce(host);}
  catch(error){
    if(error?.code!=='E_CONFLICT')throw error;
    return syncWorkspaceOnce(host);
  }
}

export async function connectNutstore(email,password){
  const result=await transport('nutstoreLogin',{email,password});
  const state=readState();writeState({...state,email:result.email||email,configured:true});return result;
}
export async function nutstoreStatus(){
  try{return await transport('nutstoreStatus');}catch{return {configured:false,email:readState().email||''};}
}
export async function disconnectNutstore(){
  const result=await transport('nutstoreLogout');
  const state=readState();delete state.baseManifest;delete state.baseEtag;delete state.lastSyncAt;writeState({...state,configured:false,email:''});return result;
}
export function nutstoreSummary(){
  const state=readState();
  if(!state.email)return say('未连接','Not connected');
  return state.lastSyncAt?say(`已连接 · ${dateLabel(state.lastSyncAt)}`,`Connected · ${dateLabel(state.lastSyncAt)}`):say('已连接，尚未同步','Connected, not synced');
}

export async function showNutstoreSync(host){
  if(!host.native){host.openModal(say('坚果云同步','Nutstore sync'),`<p>${say('坚果云同步需要在文舟安卓应用中使用；浏览器预览没有系统凭据存储。','Nutstore sync is available in the Vela Android app; the browser preview has no system credential storage.')}</p>`,null,{noSubmit:true});return;}
  const status=await nutstoreStatus();
  const state=readState();
  if(status.configured&&status.email&&!state.email){state.email=status.email;writeState({...state,email:status.email,configured:true});}
  const root=()=>document.getElementById('dialog-body');
  const session=host.openModal(say('坚果云同步','Nutstore sync'),`<p>${say('正在读取…','Loading…')}</p>`,null,{noSubmit:true});
  const error=message=>{const node=root()?.querySelector('#cloud-error');if(node)node.textContent=message||'';};
  const paint=()=>{
    if(!session.alive())return;
    const current=root();if(!current)return;
    if(!status.configured){
      current.innerHTML=`<p>${say('用坚果云账号绑定一个同步文件夹。多台设备填写同一个账号，即可同步文字文稿和作品配置。','Connect a Nutstore account to sync text documents and project settings across devices.')}</p>
        <div class="cloud-note">${say('请先在坚果云网页端“账户信息 → 安全选项 → 添加应用密码”，把生成的应用密码填在这里。不要填写登录密码。','Create an app password in Nutstore under Account → Security → App passwords. Do not use your login password.')}</div>
        <label>${say('坚果云账号（邮箱）','Nutstore email')}<input id="cloud-email" type="email" autocomplete="username" maxlength="254" value="${host.escape(state.email||'')}"></label>
        <label>${say('应用密码','App password')}<input id="cloud-password" type="password" autocomplete="current-password" maxlength="512"></label>
        <p id="cloud-error" class="error" role="alert"></p>
        <div class="cloud-actions"><button id="cloud-connect" class="primary" type="button">${say('连接坚果云','Connect')}</button></div>`;
      const button=current.querySelector('#cloud-connect');
      button.onclick=async()=>{
        error('');
        const email=current.querySelector('#cloud-email').value.trim(),password=current.querySelector('#cloud-password').value.trim();
        if(!email||!password){error(say('请填写账号和应用密码。','Enter your email and app password.'));return;}
        button.disabled=true;button.textContent=say('正在连接…','Connecting…');
        try{
          const result=await connectNutstore(email,password);
          status.configured=true;status.email=result.email||email;
          writeState({...readState(),email:status.email,configured:true});
          host.toast(say('坚果云已连接，正在首次同步…','Nutstore connected. Starting the first sync…'));
          paint();
          root()?.querySelector('#cloud-sync')?.click();
        }catch(cause){error(cause.message);button.disabled=false;button.textContent=say('连接坚果云','Connect');}
      };
      return;
    }
    const last=state.lastSyncAt?dateLabel(state.lastSyncAt):say('尚未同步','Not synced yet');
    const stats=state.lastStats||{};
    current.innerHTML=`<p>${say('已连接：','Connected:')}<strong>${host.escape(status.email||state.email||'')}</strong></p>
      <p class="cloud-muted">${say('上次同步：','Last sync:')}${host.escape(last)}${stats.uploaded||stats.downloaded?say(` · 上传 ${stats.uploaded||0}，下载 ${stats.downloaded||0}`,''):''}</p>
      <div class="cloud-note">${say('只同步文字文稿和 .vela 配置，附件留在本机。坚果云保存的是明文，请使用应用密码；需要更高隐私请用加密备份。','Only text documents and .vela settings sync; attachments stay on this device. Nutstore stores them in plain text, so use an app password. For stronger privacy, use an encrypted backup.')}</div>
      <p id="cloud-error" class="error" role="alert"></p>
      <div class="cloud-actions"><button id="cloud-sync" class="primary" type="button">${say('立即同步','Sync now')}</button><button id="cloud-logout" class="secondary" type="button">${say('断开连接','Disconnect')}</button></div>`;
    const syncButton=current.querySelector('#cloud-sync');
    syncButton.onclick=async()=>{
      error('');syncButton.disabled=true;syncButton.textContent=say('正在同步…','Syncing…');
      try{
        if(!host.save())throw fail(say('请先保存当前文稿。','Save the current document first.'));
        const result=await syncWorkspace(host);
        host.applyWorkspace(result.workspace,result);
        host.toast(say(`同步完成：上传 ${result.uploaded}，下载 ${result.downloaded}${result.conflicts?`，冲突 ${result.conflicts}`:''}${result.joined?'；已加入云端工作区':''}。`,`Sync complete: ${result.uploaded} uploaded, ${result.downloaded} downloaded${result.conflicts?`, ${result.conflicts} conflicts`:''}${result.joined?'; joined the cloud workspace':''}.`));
        state.lastSyncAt=result.lastSyncAt;state.lastStats=result;status.configured=true;status.email=status.email||state.email;
        paint();
      }catch(cause){
        error(cause.message);
        syncButton.disabled=false;syncButton.textContent=say('立即同步','Sync now');
      }
    };
    current.querySelector('#cloud-logout').onclick=async()=>{
      if(!confirm(say('断开坚果云后，云端文件不会删除。确定断开吗？','Cloud files will remain. Disconnect this account?')))return;
      try{await disconnectNutstore();status.configured=false;status.email='';paint();host.toast(say('已断开坚果云。','Nutstore disconnected.'));}
      catch(cause){error(cause.message);}
    };
  };
  paint();
}

function backupName(){
  const date=new Date(),pad=n=>String(n).padStart(2,'0');
  return `Vela-encrypted-${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}.velabackup`;
}
export function showEncryptedBackup(host){
  host.openModal(say('加密备份到豆包云盘','Encrypted backup'),`<p>${say('生成一个 AES-256 加密的备份文件。豆包云盘只保存密文，换设备时需要这个密码才能恢复。','Create an AES-256 encrypted backup. Doubao Cloud only stores ciphertext; you need this password to restore it on another device.')}</p>
    <label>${say('备份密码','Backup password')}<input name="password" type="password" minlength="8" maxlength="256" required autocomplete="new-password"></label>
    <label>${say('再输入一次','Repeat password')}<input name="confirm" type="password" minlength="8" maxlength="256" required autocomplete="new-password"></label>
    <p class="cloud-note">${say('密码不会上传，也不会保存在应用里。忘记密码将无法恢复。','The password is never uploaded or saved in the app. If you forget it, the backup cannot be restored.')}</p>
    ${host.canShareFile?`<label class="cloud-check"><input name="share" type="checkbox" checked> ${say('生成后打开分享面板（可选择豆包）','Open the share sheet after creating (choose Doubao)')}</label>`:`<p class="cloud-note">${say('生成后会保存为文件，可手动上传到豆包云盘。','The file will be saved; upload it to Doubao Cloud manually.')}</p>`}`,async form=>{
    const password=String(form.get('password')||''),confirm=String(form.get('confirm')||'');
    if(password.length<8)throw Error(say('备份密码至少 8 位。','Use at least 8 characters.'));
    if(password!==confirm)throw Error(say('两次输入的密码不一致。','The passwords do not match.'));
    if(!host.save())throw Error(say('请先保存当前文稿。','Save the current document first.'));
    const bytes=await encryptWorkspaceBackup(host.workspace,password),name=backupName();
    if(host.native&&host.canShareFile&&form.get('share')){
      try{await host.transport('shareFile',{name,mime:'application/octet-stream',data:toBase64(bytes)});host.toast(say('加密备份已生成，请在分享面板选择豆包。','Encrypted backup ready. Choose Doubao in the share sheet.'));return;}
      catch(cause){host.toast(say('分享面板不可用，改为保存文件。','The share sheet is unavailable; saving the file instead.'));}
    }
    await host.exportBinary(name,bytes,'application/octet-stream');
    host.toast(say('加密备份已保存。','Encrypted backup saved.'));
  },{label:say('生成并分享','Create and share')});
}

export function showEncryptedRestore(bytes,host){
  if(!isEncryptedBackup(bytes))return false;
  host.openModal(say('恢复加密备份','Restore encrypted backup'),`<p>${say('输入生成备份时设置的密码。','Enter the password used when this backup was created.')}</p>
    <label>${say('备份密码','Backup password')}<input name="password" type="password" maxlength="256" required autofocus></label>`,async form=>{
    const plain=await decryptWorkspaceBackup(bytes,String(form.get('password')||''));
    host.restore(plain);
    return true;
  },{label:say('解密并检查','Decrypt and review')});
  return true;
}
