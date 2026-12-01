import test from 'node:test';
import assert from 'node:assert/strict';
import {encryptWorkspaceBackup,decryptWorkspaceBackup,isEncryptedBackup} from '../web/encrypted-backup.mjs';

const workspace={version:3,storage:{id:'test-workspace'},documents:[{id:'one',name:'第一章.txt',path:'第一卷/第一章.txt',text:'长文测试 '.repeat(1000),updatedAt:1}],folders:['第一卷'],trash:[],settings:{fontSize:18}};

test('encrypted backup round trips and hides document text',async()=>{
  const bytes=await encryptWorkspaceBackup(workspace,'test-password-123');
  assert.ok(isEncryptedBackup(bytes));
  const raw=new TextDecoder().decode(bytes);
  assert.ok(!raw.includes('长文测试'));
  const plain=await decryptWorkspaceBackup(bytes,'test-password-123');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(plain)),workspace);
});

test('wrong password and tampering are rejected',async()=>{
  const bytes=await encryptWorkspaceBackup(workspace,'test-password-123');
  await assert.rejects(()=>decryptWorkspaceBackup(bytes,'wrong-password'),/密码不正确|损坏/);
  const copy=bytes.slice();copy[Math.floor(copy.length/2)]^=1;
  await assert.rejects(()=>decryptWorkspaceBackup(copy,'test-password-123'),/密码不正确|损坏/);
});

test('short passwords are rejected',async()=>{
  await assert.rejects(()=>encryptWorkspaceBackup(workspace,'short'),/至少 8 位/);
});
