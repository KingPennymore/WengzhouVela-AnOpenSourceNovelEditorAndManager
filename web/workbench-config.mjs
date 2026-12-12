import {say} from './i18n.mjs';
import {repoPath} from './model.mjs';

export const WORKBENCH_EXTENSION='vela.workbench';
export const WORKBENCH_LAYOUTS=Object.freeze(['master','dwindle','grid','tabs','floating']);
export const WORKBENCH_PANE_LIMIT=4;
const legacyPaneLimit=6;
const pageLimit=24,groupLimit=32,presetLimit=32,bindingLimit=32,payloadLimit=65536;
const identifier=/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const modifiers=['Mod','Alt','Shift'];
const shortcutKeys=/^(?:[a-z0-9]|Arrow(?:Left|Up|Right|Down)|Space|F(?:[1-9]|1[0-2]))$/;

function invalid(field){
  throw new Error(say(`工作台配置无效：${field}。`,`Invalid workbench configuration: ${field}.`));
}

function record(value,field){
  if(!value||typeof value!=='object'||Array.isArray(value))invalid(field);
  return value;
}

function id(value,field){
  if(typeof value!=='string'||!identifier.test(value)||Object.hasOwn(Object.prototype,value)||value==='prototype')invalid(field);
  return value;
}

function items(value,maximum,field){
  if(!Array.isArray(value)||!value.length||value.length>maximum)invalid(field);
  return value;
}

function entries(value,maximum,field){
  const pairs=Object.entries(record(value,field));
  if(pairs.length>maximum)invalid(field);
  for(const [key] of pairs)id(key,field);
  return pairs;
}

function boolean(value,fallback,field){
  if(value===undefined)return fallback;
  if(typeof value!=='boolean')invalid(field);
  return value;
}

function number(value,fallback,min,max,field){
  if(value===undefined)return fallback;
  if(!Number.isFinite(value)||value<min||value>max)invalid(field);
  return value;
}

function exists(value,table,field){
  if(!Object.hasOwn(table,id(value,field)))invalid(field);
  return value;
}

function unique(values,field){
  if(new Set(values).size!==values.length)invalid(field);
}

function page(value,field){
  record(value,field);
  const path=value.path;
  if(typeof path!=='string'||path.length>1024||path!==path.trim()||/[:\u007f]/.test(path))invalid(field+'.path');
  const workspaceRoot=boolean(value.workspaceRoot,false,field+'.workspaceRoot');
  return {id:id(value.id,field+'.id'),path:repoPath(path),...(workspaceRoot?{workspaceRoot:true}:{})};
}

function pages(value,field){
  const result=items(value,pageLimit,field).map((item,index)=>page(item,`${field}[${index}]`));
  unique(result.map(item=>item.id),field+'.id');
  return result;
}

function pane(value,groups,field){
  record(value,field);
  const group=value.group===undefined?null:groups[exists(value.group,groups,field+'.group')];
  if(group&&value.pages!==undefined)invalid(field+'.pages');
  const result={id:id(value.id??value.group,field+'.id'),
    pages:group||(Array.isArray(value.pages)&&value.pages.length===0?[]:pages(value.pages,field+'.pages'))};
  if(value.selected!==undefined){
    if(!result.pages.some(item=>item.id===value.selected))invalid(field+'.selected');
    result.selected=value.selected;
  }
  if(value.floating!==undefined)result.floating=boolean(value.floating,false,field+'.floating');
  if(value.position!==undefined){
    const point=record(value.position,field+'.position');
    if(point.x===undefined||point.y===undefined)invalid(field+'.position');
    result.position={
      x:number(point.x,0,0,1,field+'.position.x'),
      y:number(point.y,0,0,1,field+'.position.y'),
    };
  }
  return result;
}

function collectPanes(tree,groups,field,result,depth=0){
  if(depth>legacyPaneLimit||result.length>=legacyPaneLimit)invalid(field);
  record(tree,field);
  switch(tree.type){
    case 'page':
    case 'tabs':{
      const item=pane(tree.type==='page'?{...tree,pages:[tree]}:tree,groups,field);
      result.push(item);
      return {type:'pane',id:item.id};
    }
    case 'split':
      if(!['horizontal','vertical'].includes(tree.axis))invalid(field+'.axis');
      return {
        type:'split',axis:tree.axis,ratio:number(tree.ratio,.62,.25,.75,field+'.ratio'),
        first:collectPanes(tree.first,groups,field+'.first',result,depth+1),
        second:collectPanes(tree.second,groups,field+'.second',result,depth+1),
      };
    default:invalid(field+'.type');
  }
}

function preset(value,groups,key){
  const field='presets.'+key;
  record(value,field);
  const name=value.name??key;
  if(typeof name!=='string'||!name.trim()||name.length>160)invalid(field+'.name');
  let panes=[],tree;
  if(value.tree!==undefined){
    if(value.panes!==undefined)invalid(field+'.panes');
    tree=collectPanes(value.tree,groups,field+'.tree',panes);
  }else{
    panes=items(value.panes,legacyPaneLimit,field+'.panes').map((item,index)=>pane(item,groups,`${field}.panes[${index}]`));
  }
  unique(panes.map(item=>item.id),field+'.id');
  const focusId=value.focus??panes[0].id;
  let focus=panes.find(item=>item.id===focusId)?.id;
  if(focus===undefined){
    const candidates=panes.filter(item=>item.pages.some(entry=>entry.id===focusId));
    if(candidates.length!==1)invalid(field+'.focus');
    focus=candidates[0].id;
    candidates[0].selected=focusId;
  }
  const layout=value.layout??(panes.length===1?'tabs':panes.length===2?'master':'dwindle');
  if(!WORKBENCH_LAYOUTS.includes(layout))invalid(field+'.layout');
  if(value.narrow!==undefined&&value.narrow!=='tabs')invalid(field+'.narrow');
  const ratio=number(value.ratio,tree?.ratio??.62,.25,.75,field+'.ratio');
  if(tree?.type==='split')tree.ratio=ratio;
  return {name,layout,panes,focus,ratio,...(tree?{tree}:{})};
}

/** Compile a mounted split tree and its pane definitions into the portable .vela representation. */
export function workbenchSourceTree(tree,panes){
  const files=new Map(panes.map(item=>[item.id,item]));
  function write(node){
    if(node.type==='split')return {
      type:'split',axis:node.axis,ratio:node.ratio,first:write(node.first),second:write(node.second),
    };
    const item=files.get(node.id);
    if(!item)invalid('tree.pane');
    return {...item,type:'tabs'};
  }
  return write(tree);
}

function parseBinding(value){
  if(typeof value!=='string'||value.length>32)return null;
  const parts=value.split('+'),raw=parts.pop(),key=raw.length===1?raw.toLowerCase():raw;
  if(!shortcutKeys.test(key)||new Set(parts).size!==parts.length||!parts.every(part=>modifiers.includes(part))||
    !parts.some(part=>part==='Mod'||part==='Alt'))return null;
  return {modifiers:modifiers.filter(part=>parts.includes(part)),key};
}

export function matchesWorkbenchShortcut(event,binding){
  const shortcut=parseBinding(binding);
  if(!shortcut||typeof event.key!=='string')return false;
  const key=shortcut.key==='Space'?' ':shortcut.key;
  return event.key.toLowerCase()===key.toLowerCase()&&
    !!(event.ctrlKey||event.metaKey)===shortcut.modifiers.includes('Mod')&&
    !!event.altKey===shortcut.modifiers.includes('Alt')&&!!event.shiftKey===shortcut.modifiers.includes('Shift');
}

/** Return the bounded runtime model while keeping the source extension verbatim. */
export function readWorkbench(config){
  const extensions=config?.extensions;
  const source=extensions&&Object.hasOwn(extensions,WORKBENCH_EXTENSION)?extensions[WORKBENCH_EXTENSION]:undefined;
  if(source===undefined)return {pageGroups:{},quickSlots:{},presets:{},bindings:{},gestures:{enabled:false,sensitivity:.5}};
  if(config.version!==3)invalid('version');
  record(source,WORKBENCH_EXTENSION);
  if(source.version!==1||JSON.stringify(source).length>payloadLimit)invalid('version / size');
  const pageGroups=Object.fromEntries(entries(source.pageGroups===undefined?{}:source.pageGroups,groupLimit,'pageGroups').map(([key,value])=>[key,pages(value,'pageGroups.'+key)]));
  const quickSlots={};
  if(source.quickSlots!==undefined){
    record(source.quickSlots,'quickSlots');
    for(const key of ['leading','trailing'])if(source.quickSlots[key]!==undefined)quickSlots[key]=exists(source.quickSlots[key],pageGroups,'quickSlots.'+key);
  }
  const presets=Object.fromEntries(entries(source.presets===undefined?{}:source.presets,presetLimit,'presets').map(([key,value])=>[key,preset(value,pageGroups,key)]));
  const result={pageGroups,quickSlots,presets,bindings:{},gestures:{enabled:false,sensitivity:.5}};
  if(source.startup!==undefined){
    const startup=record(source.startup,'startup');
    result.startup={
      preset:exists(startup.preset,presets,'startup.preset'),
      restoreSessionFirst:boolean(startup.restoreSessionFirst,true,'startup.restoreSessionFirst'),
    };
  }
  if(source.temporary!==undefined)result.temporary=exists(source.temporary,pageGroups,'temporary');
  const bindings=Object.entries(record(source.bindings===undefined?{}:source.bindings,'bindings'));
  if(bindings.length>bindingLimit)invalid('bindings');
  for(const [key,value] of bindings){
    record(value,'bindings.'+key);
    const shortcut=parseBinding(key);
    if(!shortcut)invalid('bindings.'+key);
    const normalized=[...shortcut.modifiers,shortcut.key].join('+');
    if(Object.hasOwn(result.bindings,normalized))invalid('bindings.'+key);
    switch(value.command){
      case 'workbench.openPreset':
        result.bindings[normalized]={command:value.command,preset:exists(value.preset,presets,'bindings.'+key+'.preset')};
        break;
      case 'workbench.quickLeading':
      case 'workbench.quickTrailing':
        result.bindings[normalized]={command:value.command};
        break;
      default:invalid('bindings.'+key+'.command');
    }
  }
  if(source.gestures!==undefined){
    const gestures=record(source.gestures,'gestures');
    result.gestures={
      enabled:boolean(gestures.enabled,false,'gestures.enabled'),
      sensitivity:number(gestures.sensitivity,.5,0,1,'gestures.sensitivity'),
    };
  }
  return result;
}

export function withWorkbench(config,source){
  if(config.extensions!==undefined)record(config.extensions,'extensions');
  const next={...config,extensions:{...config.extensions}};
  if(source===undefined){
    delete next.extensions[WORKBENCH_EXTENSION];
    if(!Object.keys(next.extensions).length)delete next.extensions;
  }else{
    next.version=3;
    next.extensions[WORKBENCH_EXTENSION]=source;
  }
  readWorkbench(next);
  return next;
}

/** Same-work moves follow the source file. Out-of-work and absent paths remain actionable references. */
export function rewriteWorkbenchPaths(config,rewrite,rewriteRoot=rewrite){
  const source=config.extensions?.[WORKBENCH_EXTENSION];
  if(!source)return;
  const update=entry=>{entry.path=(entry.workspaceRoot?rewriteRoot:rewrite)(entry.path)??entry.path;};
  for(const group of Object.values(source.pageGroups||{}))group.forEach(update);
  function visit(tree){
    if(tree.type==='page')update(tree);
    if(tree.type==='tabs')tree.pages?.forEach(update);
    if(tree.type==='split'){
      visit(tree.first);
      visit(tree.second);
    }
  }
  for(const item of Object.values(source.presets||{})){
    item.panes?.forEach(pane=>pane.pages?.forEach(update));
    if(item.tree)visit(item.tree);
  }
}
