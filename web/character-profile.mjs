import {t} from './i18n.mjs';

export const AVATAR_SIZE=160;
export const AVATAR_MAX_LENGTH=600000;
export const AVATAR_TOTAL_MAX=1500000;
export const ALIAS_MAX=20;
export const ALIAS_LENGTH=40;
export const PROFILE_MAX=30;
export const PROFILE_LABEL_LENGTH=40;
export const PROFILE_VALUE_LENGTH=500;
const AVATAR_PATTERN=/^data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/]+=*$/i;

export function validAvatar(value){
  return typeof value==='string'&&value.length<=AVATAR_MAX_LENGTH&&AVATAR_PATTERN.test(value);
}

export function splitAliases(value){
  return [...new Set(String(value||'').split(/[,，、;；\n]/).map(alias=>alias.trim()).filter(Boolean))].slice(0,ALIAS_MAX);
}

export function normalizeProfile(rows){
  const out=[];
  for(const row of Array.isArray(rows)?rows:[]){
    if(out.length>=PROFILE_MAX)break;
    const label=String(row?.label??'').trim(),value=String(row?.value??'').trim();
    if(!label||!value)continue;
    out.push({label:label.slice(0,PROFILE_LABEL_LENGTH),value:value.slice(0,PROFILE_VALUE_LENGTH)});
  }
  return out;
}

// Portrait data lives in the .vela text, so keep it small enough to sync and back up comfortably.
export async function avatarFromFile(file){
  if(!file)throw Error(t('头像数据无效。'));
  if(file.size>8*1024*1024)throw Error(t('头像不能超过 8 MB。'));
  if(file.type&&!/^image\/(?:png|jpe?g|webp)$/i.test(file.type))throw Error(t('头像仅支持 PNG、JPEG 或 WebP。'));
  const url=URL.createObjectURL(file);
  try{
    const image=await new Promise((resolve,reject)=>{
      const element=new Image();
      element.onload=()=>resolve(element);
      element.onerror=()=>reject(Error(t('图片读取失败。')));
      element.src=url;
    });
    const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
    if(!width||!height||width*height>40_000_000)throw Error(t('图片压缩失败，请选择较小的图片。'));
    const side=Math.min(width,height),canvas=document.createElement('canvas'),context=canvas.getContext('2d');
    if(!context)throw Error(t('图片压缩失败，请选择较小的图片。'));
    canvas.width=canvas.height=AVATAR_SIZE;
    context.fillStyle='#f3eee4';
    context.fillRect(0,0,AVATAR_SIZE,AVATAR_SIZE);
    context.drawImage(image,(width-side)/2,(height-side)/2,side,side,0,0,AVATAR_SIZE,AVATAR_SIZE);
    const data=canvas.toDataURL('image/jpeg',.82);
    if(!validAvatar(data))throw Error(t('头像数据无效。'));
    return data;
  }finally{
    URL.revokeObjectURL(url);
  }
}
