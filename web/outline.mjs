import {t} from './i18n.mjs';
import {readFormat,object,string,finite,optional,reference,writeFormat} from './structured-formats.mjs';
import {MB} from './text-utils.mjs';
import {ALIAS_MAX,ALIAS_LENGTH,PROFILE_MAX,PROFILE_LABEL_LENGTH,PROFILE_VALUE_LENGTH,AVATAR_TOTAL_MAX,validAvatar} from './character-profile.mjs';

export function parseOutline(text){
  const v=readFormat(text,4*MB),nodes=object(v.nodes,'nodes'),ids=Object.keys(nodes);
  if(ids.length>5000||typeof v.root!=='string'||v.root&&!Object.hasOwn(nodes,v.root))
    throw Error(t('大纲最多 5000 个节点。'));
  if(v.view!==undefined&&!['tree','graph','outline','relations'].includes(v.view))
    throw Error(t('大纲视图无效。'));
  const parents=new Map();
  let avatarSize=0;
  for(const id of ids){
    if(!id||id.length>160)
      throw Error(t('节点 ID 无效。'));
    const n=object(nodes[id],'节点');
    string(n.title,'title');
    for(const key of ['summary','detail','status','color','role'])
      optional(n,key,string);
    if(n.role&&n.role.length>80)
      throw Error(t('身份最多 80 字符。'));
    if(n.avatar!==undefined){
      optional(n,'avatar',string);
      if(n.avatar&&!validAvatar(n.avatar))
        throw Error(t('头像数据无效。'));
      avatarSize+=n.avatar?.length||0;
    }
    if(n.aliases!==undefined&&(!Array.isArray(n.aliases)||n.aliases.length>ALIAS_MAX||n.aliases.some(alias=>typeof alias!=='string'||!alias.trim()||alias.length>ALIAS_LENGTH)))
      throw Error(t('别名无效。'));
    if(n.profile!==undefined){
      if(!Array.isArray(n.profile)||n.profile.length>PROFILE_MAX)
        throw Error(t('自定义条目无效。'));
      for(const item of n.profile){
        object(item,'自定义条目');
        string(item.label,'label');
        string(item.value,'value');
        if(!item.label.trim()||!item.value.trim()||item.label.length>PROFILE_LABEL_LENGTH||item.value.length>PROFILE_VALUE_LENGTH)
          throw Error(t('自定义条目无效。'));
      }
    }
    if(n.color&&!/^#[\da-f]{3}(?:[\da-f]{3}|[\da-f]{5})?$/i.test(n.color))
      throw Error(t('节点颜色无效。'));
    if(n.tags!==undefined&&(!Array.isArray(n.tags)||n.tags.some(tag=>typeof tag!=='string')))
      throw Error(t('标签必须是字符串数组。'));
    if(!Array.isArray(n.children))
      throw Error(t('children 必须是数组。'));
    for(const child of n.children){
      if(typeof child!=='string'||!Object.hasOwn(nodes,child)||parents.has(child))
        throw Error(t('树节点引用无效或有多个父节点。'));
      parents.set(child,id);
    }
    if(n.glossaryLinks!==undefined){
      if(!Array.isArray(n.glossaryLinks))
        throw Error(t('术语库链接必须是数组。'));
      const ids=new Set();
      for(const l of n.glossaryLinks){
        object(l,'术语库链接'); // i18n-data: label inside a validation message
        string(l.id,'id');
        string(l.entryId,'entryId');
        if(!l.id||!l.entryId||ids.has(l.id))
          throw Error(t('术语库链接无效或重复。'));
        ids.add(l.id);
        reference(l.path);
        optional(l,'label',string);
        for(const k of ['invalid','needsReview'])
          if(l[k]!==undefined&&typeof l[k]!=='boolean')
            throw Error(t('术语库链接标记无效。'));
      }
    }
    if(n.parentEdge!==undefined){
      object(n.parentEdge,'parentEdge');
      for(const k of ['label','description','style'])
        optional(n.parentEdge,k,string);
      if(n.parentEdge.direction!==undefined&&!['none','forward','backward','both'].includes(n.parentEdge.direction))
        throw Error(t('连线方向无效。'));
    }
    if(n.layout!==undefined){
      object(n.layout,'layout');
      finite(n.layout.x,'x');
      finite(n.layout.y,'y');
    }
    if(n.anchors!==undefined){
      if(!Array.isArray(n.anchors))
        throw Error(t('anchors 必须是数组。'));
      const seen=new Set();
      for(const a of n.anchors){
        object(a,'锚点');
        string(a.id,'id');
        if(!a.id||seen.has(a.id))
          throw Error(t('锚点 ID 重复或无效。'));
        seen.add(a.id);
        reference(a.path);
        for(const key of ['offset','end'])
          if(!Number.isSafeInteger(a[key])||a[key]<0)
            throw Error(t('锚点范围无效。'));
        if(a.end<a.offset)
          throw Error(t('锚点范围无效。'));
        for(const key of ['quote','prefix','label'])
          optional(a,key,string);
        for(const key of ['needsReview','invalid'])
          if(a[key]!==undefined&&typeof a[key]!=='boolean')
            throw Error(t('锚点标记无效。'));
      }
    }
  }
  const roots=ids.filter(id=>!parents.has(id));
  if(v.roots!==undefined&&(!Array.isArray(v.roots)||new Set(v.roots).size!==v.roots.length||v.roots.length!==roots.length||v.roots.some(id=>!roots.includes(id))))
    throw Error(t('顶层节点列表无效。'));
  const visited=new Set(),todo=[...roots];
  while(todo.length){
    const id=todo.pop();
    if(visited.has(id))
      throw Error(t('树结构包含循环。'));
    visited.add(id);
    todo.push(...nodes[id].children);
  }
  if(avatarSize>AVATAR_TOTAL_MAX)
    throw Error(t('人物头像总大小超过限制，请移除部分头像。'));
  if(visited.size!==ids.length)
    throw Error(t('树结构包含循环。'));
  if(!Array.isArray(v.edges)||v.edges.length>10000)
    throw Error(t('关系边最多 10000 条。'));
  const seen=new Set();
  for(const e of v.edges){
    object(e,'关系边'); // i18n-data: label inside a validation message
    string(e.id,'id');
    if(!e.id||seen.has(e.id)||!Object.hasOwn(nodes,e.from)||!Object.hasOwn(nodes,e.to))
      throw Error(t('关系边 ID 或节点引用无效。'));
    seen.add(e.id);
    for(const key of ['label','style','description'])
      optional(e,key,string);
    if(e.direction!==undefined&&!['none','forward','backward','both'].includes(e.direction))
      throw Error(t('连线方向无效。'));
  }
  if(v.relations!==undefined){
    const rel=object(v.relations,'relations'),count=Object.keys(object(rel.nodes,'relations.nodes')).length;
    if(ids.length+count>5000||v.edges.length+(rel.edges?.length||0)>10000)
      throw Error(t('大纲与关系合计超过数量限制。'));
    const pairs=new Set();
    for(const e of rel.edges||[]){
      const pair=JSON.stringify([e.from,e.to].sort());
      if(e.from===e.to||pairs.has(pair))
        throw Error(t('关系连线不能重复或连接自身。'));
      pairs.add(pair);
    }
    for(const n of Object.values(rel.nodes))
      if(n.children!==undefined&&(!Array.isArray(n.children)||n.children.length))
        throw Error(t('关系节点不使用父子层级。'));
    parseOutline(JSON.stringify({version:1,root:'',nodes:Object.fromEntries(Object.entries(rel.nodes).map(([id,n])=>[id,{...n,children:[]}])),edges:rel.edges}));
  }
  return v;
}

export const createOutline=(name='大纲')=>({version:1,name,view:'outline',root:'',roots:[],nodes:{},edges:[],relations:{nodes:{},edges:[]}});
export const outlineText=v=>writeFormat(parseOutline(JSON.stringify(v)),['version','name','view','root','roots','nodes','edges','relations']);
