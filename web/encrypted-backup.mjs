// Password-protected workspace backup for moving a library through a cloud drive's file upload.
// The cloud only receives AES-GCM ciphertext; the password never leaves this device.
// Container: "VELABK1\n", version byte, 4-byte header length, JSON header, raw ciphertext.
import {say} from './i18n.mjs';
import {toBase64,fromBase64} from './plugin-package.mjs';

const MAGIC=new TextEncoder().encode('VELABK1\n'),FORMAT='vela-encrypted-backup',VERSION=1,ITERATIONS=310000,MAX_BYTES=30*1024*1024;
const encoder=new TextEncoder();
const fail=message=>Object.assign(Error(message),{code:'E_BACKUP'});
const checked=bytes=>{
  if(!(bytes instanceof Uint8Array))throw fail(say('备份文件无效。','Invalid backup file.'));
  if(bytes.length>MAX_BYTES+1024*1024)throw fail(say('备份超过 30 MiB 限制。','The backup exceeds the 30 MiB limit.'));
  return bytes;
};
function startsWithMagic(bytes){
  if(bytes.length<MAGIC.length+VERSION+4)return false;
  for(let i=0;i<MAGIC.length;i++)if(bytes[i]!==MAGIC[i])return false;
  return true;
}
export function isEncryptedBackup(bytes){
  try{return checked(bytes)&&startsWithMagic(bytes)&&bytes[MAGIC.length]===VERSION;}catch{return false;}
}
export async function encryptWorkspaceBackup(workspace,password){
  if(typeof password!=='string'||password.length<8||password.length>256)throw fail(say('备份密码至少 8 位。','Use a backup password of at least 8 characters.'));
  if(!globalThis.crypto?.subtle)throw fail(say('当前设备不支持加密备份，请更新系统 WebView。','This device cannot create encrypted backups; update its WebView.'));
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const plain=encoder.encode(JSON.stringify(workspace));
  if(plain.length>MAX_BYTES)throw fail(say('工作区超过 30 MiB，无法生成加密备份。','The workspace exceeds 30 MiB and cannot be encrypted.'));
  try{
    const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
    const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:ITERATIONS,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt']);
    const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain));
    const header=encoder.encode(JSON.stringify({
      format:FORMAT,version:VERSION,cipher:'AES-256-GCM',
      kdf:{name:'PBKDF2-SHA256',iterations:ITERATIONS,salt:toBase64(salt)},
      iv:toBase64(iv),createdAt:new Date().toISOString(),documents:workspace.documents.length
    }));
    const output=new Uint8Array(MAGIC.length+1+4+header.length+ciphertext.length);
    output.set(MAGIC,0);output[MAGIC.length]=VERSION;
    new DataView(output.buffer,output.byteOffset+MAGIC.length+1,4).setUint32(0,header.length);
    output.set(header,MAGIC.length+5);output.set(ciphertext,MAGIC.length+5+header.length);
    return output;
  }catch(error){
    if(error?.code==='E_BACKUP')throw error;
    throw fail(say('加密备份生成失败，请重试。','Could not create the encrypted backup. Try again.'));
  }
}
export async function decryptWorkspaceBackup(bytes,password){
  checked(bytes);
  if(typeof password!=='string'||!password)throw fail(say('请输入备份密码。','Enter the backup password.'));
  if(!startsWithMagic(bytes)||bytes[MAGIC.length]!==VERSION)throw fail(say('这不是文舟加密备份文件。','This is not a Vela encrypted backup.'));
  try{
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),length=view.getUint32(MAGIC.length+1);
    if(length<2||length>64*1024||MAGIC.length+5+length>bytes.length)throw fail(say('备份文件不完整。','The backup file is incomplete.'));
    const header=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(MAGIC.length+5,MAGIC.length+5+length)));
    if(header?.format!==FORMAT||header?.version!==VERSION||header?.cipher!=='AES-256-GCM')throw fail(say('备份格式或版本不受支持。','This backup format or version is not supported.'));
    const iterations=Number(header?.kdf?.iterations);
    if(!Number.isInteger(iterations)||iterations<100000||iterations>1000000)throw fail(say('备份的加密参数无效。','The backup encryption parameters are invalid.'));
    const salt=fromBase64(header.kdf.salt),iv=fromBase64(header.iv),ciphertext=bytes.subarray(MAGIC.length+5+length);
    if(salt.length<16||iv.length!==12||ciphertext.length<17)throw fail(say('备份文件不完整。','The backup file is incomplete.'));
    const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
    const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,ciphertext));
  }catch(error){
    if(error?.code==='E_BACKUP')throw error;
    throw fail(say('密码不正确，或备份文件已损坏。','The password is wrong, or the backup is damaged.'));
  }
}
