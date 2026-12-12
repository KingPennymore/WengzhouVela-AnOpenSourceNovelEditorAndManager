import {say} from './i18n.mjs';
import {fileKind} from './model.mjs';
import {createWritingWindows} from './writing-windows.mjs';
import {createWritingReference} from './writing-reference.mjs';
import {bindWorkbenchGesture} from './workbench-gesture.mjs';
import {WORKBENCH_EXTENSION, readWorkbench, matchesWorkbenchShortcut} from './workbench-config.mjs';
import {
  maxWritingPanes, reconcileWritingPanes, serialWritingSession, workbenchLayouts,
  writingPlacement, writingPosition, writingRatio, writingSession, writingTree,
} from './workbench-session.mjs';

const storageKey = 'vela.workbench.sessions';
const freshId = () => crypto.randomUUID();
const clone = value => structuredClone(value);
const emptyConfig = readWorkbench();
const configCache = new WeakMap();
function normalizedConfig(config) {
  if(!config)return emptyConfig;
  if(!configCache.has(config))configCache.set(config,readWorkbench(config));
  return configCache.get(config);
}

export function workbenchLayoutName(mode) {
  return {
    master:say('主从平铺','Master'), dwindle:say('递归平铺','Dwindle'),
    grid:say('网格','Grid'), tabs:say('标签','Tabs'),
    floating:say('浮动','Floating'), single:say('单窗','Single pane'),
  }[mode];
}

export function createWorkbench({
  layout, paper, workspace, current, context, availablePage, onChange, openDocument,
  focusEditor, describe, hydrate, loadFile, canOpenEntry, openTabs, notify, fail, canUseBindings, canChangeDocument,
  rememberEditor=()=>{}, onPaneMenu=()=>{}, onGroupMenu=()=>{}, catalog,renderPane,clearPane,
}) {
  let available = false;
  let state = null;
  let scope = null;
  let quick = null;
  let temporary = null;
  let groupList = [];
  let switching = false;
  let request = 0;
  const quickSelections = new Map();
  const pickerScopes = new Map();
  const references = new WeakMap();
  const records = new Map();
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved && saved.length < 1024 * 1024) {
      for (const [key, value] of Object.entries(JSON.parse(saved)).slice(-32)) records.set(key, value);
    }
  } catch {}

  function project() {
    if(!scope)return null;
    const anchor=workspace().documents.find(doc=>doc.id===scope.doc.id);
    const candidate=anchor?context(anchor):null;
    return scopeKey(candidate)===scope.key?candidate:null;
  }
  function configured() {
    const settings = project();
    return normalizedConfig(settings?.global?undefined:settings?.rawConfig??settings?.config);
  }
  function globalSettings() {
    return normalizedConfig(context()?.config);
  }
  const ref = (root, id, {paneId}={}) => {
    const doc = workspace()?.documents.find(item => item.id === id);
    if(paneId&&renderPane){
      if(doc)renderPane(root,doc,paneById(paneId));
      else clearPane?.(root);
      return;
    }
    let view = references.get(root);
    if (!view) references.set(root, view = createWritingReference(root));
    if (doc) view.update(doc, describe(doc));
    else view.clear();
  };
  const ui = createWritingWindows({
    layout, paper,
    onFocus: activate,
    onSelect: select,
    onClose: close,
    onResize: resize,
    onAvailabilityChange: status => {
      available = status;
      if (workspace()) onChange();
    },
    onSwap: swap,
    onMoveFloat: moveFloat,
    onFloat(id,position){
      const pane=paneById(id),point=writingPosition(position);
      if(!pane||!point)return;
      pane.floating=true;
      pane.position=point;
      commit(false);
    },
    onToggleFloat: toggleFloat,
    onDock: dock,
    onPaneMenu,
    onGroupMenu,
    onGroupChange: switchGroup,
    onChooseWorkspace: chooseWorkspace,
    onAssign: (id,path) => run(assign(id,path)),
    onQuickSelect: id => {
      if (quick?.files.includes(id)) {
        quick.docId = id;
        quickSelections.set(quick.key, id);
        update();
      }
    },
    onQuickClose: closeQuick,
    renderReference: ref,
    clearReference: root => {references.get(root)?.clear();clearPane?.(root);},
  });
  const gesture = bindWorkbenchGesture(layout.querySelector('.writing-tiles') || layout, {
    onGesture: direction => run(toggleQuick(direction)),
    onOrientationChange: () => {if (quick) update();},
  });

  function run(promise) {
    Promise.resolve(promise).catch(fail);
  }
  function paneById(id) {
    return state?.panes.find(pane => pane.id === id);
  }
  function groups(){
    return groupList.map(({id,name},index)=>({id,name:name||say(`第 ${index+1} 组`,`Group ${index+1}`)}));
  }
  function freshGroup(docId=null){
    return {...writingSession(undefined,docId,new Set()),id:freshId(),ratio:.5};
  }
  function groupChunks(saved){
    const panes=Array.isArray(saved.panes)?saved.panes.slice(0,6):[];
    const chunks=[];
    for(let index=0;index<panes.length;index+=maxWritingPanes){
      const subset=panes.slice(index,index+maxWritingPanes);
      const tree=writingTree(saved.tree,new Set(subset.map(pane=>pane?.id)));
      chunks.push({...saved,panes:subset,tree});
    }
    return chunks.length?chunks:[saved];
  }
  function restoreGroups(record,docId,live,saved){
    const sources=Array.isArray(record?.groups)?record.groups.filter(item=>item&&typeof item==='object'):[record?.session].filter(Boolean);
    if(!sources.length){
      state=freshGroup(docId);
      groupList=[state];
      return;
    }
    const activeId=record.activeGroupId;
    const activeSource=sources.find(source=>source.id===activeId)||sources[0];
    const restored=[];
    for(const source of sources){
      const chunks=groupChunks(source);
      const selected=chunks.find(chunk=>chunk.panes?.some(pane=>pane?.id===source.activeId))||chunks[0];
      for(const chunk of chunks){
        const active=source===activeSource&&chunk===selected;
        const data=active&&!saved?undefined:chunk;
        const group=writingSession(data,active?docId:null,live,{followDocument:active});
        const rawId=chunk===selected&&typeof source.id==='string'&&source.id.length<=160?source.id:null;
        group.id=rawId&&!restored.some(item=>item.id===rawId)?rawId:freshId();
        if(typeof source.name==='string'&&source.name.trim())group.name=source.name.trim().slice(0,160);
        if(chunks.length===1&&typeof source.presetId==='string')group.presetId=source.presetId;
        restored.push(group);
        if(active)state=group;
      }
    }
    groupList=restored;
  }
  function replaceGroup(next){
    const index=groupList.findIndex(group=>group.id===next.id);
    if(index===-1)groupList.push(next);
    else groupList[index]=next;
    state=next;
  }
  function persist() {
    if (!scope || !state) return;
    const record = records.get(scope.key);
    records.delete(scope.key);
    records.set(scope.key, {groups:groupList.map(serialWritingSession),activeGroupId:state.id,enabled:record?.enabled===true});
    while (records.size > 32) records.delete(records.keys().next().value);
    try {localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(records)));} catch {}
  }
  function commit(reflow = true) {
    request++;
    persist();
    if (reflow) onChange();
    else update();
  }
  function visible() {
    return !!(state&&availablePage()&&current()&&(quick||state.mode!=='single'||!paneById(state.activeId)?.docId||
      pickerScopes.has(state.activeId)||(available&&paneById(state.activeId)?.floating)||groupList.length>1));
  }
  function pickerCatalog(){
    if(catalog)return catalog();
    const app=workspace(),entries=new Map();
    const add=(path,name,kind,openable=true,reason='')=>{
      if(!path||kind==='VELA'||/\.vela$/i.test(path))return;
      entries.set(path,{path,name:name||path.split('/').at(-1),kind,detail:path,openable,reason});
    };
    for(const entry of app.entries||[]){
      if(entry.directory)continue;
      const pdf=/\.pdf$/i.test(entry.path),openable=canOpenEntry(entry);
      const reason=pdf?say('在阅读页打开 PDF','Open PDF in Reading'):entry.reason;
      add(entry.path,entry.name,pdf?'PDF':fileKind(entry.path),openable,openable?'':reason);
    }
    for(const doc of app.documents){
      const {path,kind}=describe(doc);
      add(path,doc.name,kind);
    }
    const folders=new Set((app.folders||[]).filter(folder=>typeof folder==='string'));
    for(const path of entries.keys()){
      const parts=path.split('/');
      for(let index=1;index<parts.length;index++)folders.add(parts.slice(0,index).join('/'));
    }
    const sort=(a,b)=>a.localeCompare(b,undefined,{numeric:true});
    return {
      scopes:[{id:'',name:say('全部工作区','All workspaces')},...[...folders].filter(Boolean).sort(sort).map(id=>({id,name:id}))],
      entries:[...entries.values()].sort((a,b)=>sort(a.path,b.path)),
    };
  }
  function preferredFolder(){
    const folder=project()?.folder;
    if(folder)return folder;
    return current()?describe(current()).path.split('/').slice(0,-1).join('/'):'';
  }
  function pickerFor(pane,data){
    const preferred=pickerScopes.get(pane.id)??preferredFolder();
    const scopeId=data.scopes.some(item=>item.id===preferred)?preferred:'';
    return {
      scopes:data.scopes,scopeId,
      entries:scopeId?data.entries.filter(entry=>entry.path.startsWith(scopeId+'/')):data.entries,
    };
  }
  function update() {
    const app = workspace();
    if (!app) return;
    const doc = current();
    const isWriting = !!doc && availablePage();
    const multiple = isWriting&&(quick||state?.mode&&state.mode!=='single');
    const docs = new Map(multiple?app.documents.map(item => [item.id, item]):doc?[[doc.id,doc]]:[]);
    const files = ids => ids.map(id => docs.get(id)).filter(Boolean).map(item => ({id:item.id, name:item.name}));
    if (doc && state) reconcileWritingPanes(state, doc.id, app.openIds);
    const picking=isWriting&&state?.panes.some(pane=>!pane.docId||pickerScopes.has(pane.id));
    const catalog=picking?pickerCatalog():null;
    const config = isWriting ? configured() : null;
    const projectConfig = project();
    const localGesture = projectConfig?.global?null:(projectConfig?.rawConfig??projectConfig?.config)?.extensions?.[WORKBENCH_EXTENSION]?.gestures;
    const personalGesture = isWriting ? globalSettings().gestures : null;
    gesture.update({
      enabled:!!(isWriting && (localGesture?.enabled??personalGesture?.enabled)),
      sensitivity:localGesture?.sensitivity??personalGesture?.sensitivity,
      leading:!!config?.quickSlots.leading, trailing:!!config?.quickSlots.trailing,
    });

    const group = quick && {
      position: gesture.orientation() === 'portrait'
        ? quick.side==='leading'?'top':'bottom'
        : quick.side==='leading'?'left':'right',
      files:files(quick.files), docId:quick.docId,
    };
    ui.update({
      mode:isWriting&&state?state.mode:'single',
      views:isWriting&&state?state.panes.map(pane => ({
        ...pane, name:pane.docId?docs.get(pane.docId)?.name||doc.name:say('选择文件','Choose a file'),
        files:pane.tabs.length?files([...new Set([pane.docId, ...pane.tabs])]):undefined,
        picker:catalog&&(!pane.docId||pickerScopes.has(pane.id))?pickerFor(pane,catalog):undefined,
      })):[],
      activeId:state?.activeId, maximized:!!state?.maximized, ratio:state?.ratio??.62,
      tree:state?.tree, documents:multiple?files(app.openIds):[], quick:isWriting&&group?.files.length?group:null,
      groups:groups(),activeGroupId:state?.id,
    });
  }

  function scopeKey(config) {
    return JSON.stringify([workspace().storage?.id || 'local', config && !config.global ? [config.id,config.folder] : null]);
  }

  function documentOpened(doc, paneId) {
    const config = context(doc);
    const app = workspace();
    const key = scopeKey(config);
    if (!scope || (scope.key !== key && !paneId)) {
      if (scope) persist();
      const token = ++request;
      quick = temporary = null;
      quickSelections.clear();
      pickerScopes.clear();
      scope = {key, doc};
      const record = records.get(key);
      const startup = configured().startup;
      const saved = !(record?.enabled && startup?.restoreSessionFirst===false) && (record?.groups||record?.session);
      restoreGroups(record,doc.id,new Set(app.openIds),saved);
      if (record?.enabled && startup && !saved) {
        queueMicrotask(() => {
          if (request===token && scope?.key===key) run(openPreset(startup.preset));
        });
      }
    } else {
      if(!paneId)request++;
      const pane = paneById(paneId) || (state.mode!=='single' && state.panes.find(p => p.docId===doc.id))
        || paneById(state.activeId);
      pane.docId = doc.id;
      state.activeId = pane.id;
      pickerScopes.delete(pane.id);
    }
    if(!switching)persist();
  }
  function leave() {
    persist();
    request++;
    scope = state = quick = temporary = null;
    groupList=[];
    quickSelections.clear();
    pickerScopes.clear();
  }

  function saveView(position) {
    const pane = paneById(state?.activeId);
    if (pane?.docId===position.docId) pane.caret = position;
  }
  function viewPosition() {
    return paneById(state?.activeId)?.caret;
  }
  function activate(id,event,region) {
    if (!state || !availablePage() || quick || (!id&&state.mode==='single')) return false;
    const panes = state.panes;
    const pane = paneById(id) || panes[(panes.findIndex(item => item.id === state.activeId)+1)%panes.length];
    if (pane.id===state.activeId) return true;
    if(!pane.docId){
      rememberEditor();
      state.activeId=pane.id;
      commit();
      return true;
    }
    if (!openDocument(pane.docId,pane.id,event,region)) return false;
    focusEditor(event,region);
    return true;
  }
  function select(id, docId) {
    const pane = paneById(id);
    if (!pane || !workspace().openIds.includes(docId)) return;
    if (pane.id===state.activeId) openDocument(docId,id);
    else {pane.docId = docId; commit();}
  }
  function choose(id=state?.activeId){
    const pane=paneById(id);
    if(!pane||!availablePage())return;
    if(cancelPicker(id))return;
    pickerScopes.set(id,pickerScopes.get(id)??preferredFolder());
    commit();
  }
  function cancelPicker(id=state?.activeId){
    if(!paneById(id)?.docId||!pickerScopes.delete(id))return false;
    commit();
    if(id===state.activeId)focusEditor();
    return true;
  }
  function chooseWorkspace(id,folder){
    if(!paneById(id)||!pickerCatalog().scopes.some(scope=>scope.id===folder))return;
    request++;
    pickerScopes.set(id,folder);
    update();
  }
  async function assign(id,path){
    const pane=paneById(id);
    const file=pickerCatalog().entries.find(entry=>entry.path===path);
    if(!pane||!availablePage()||!file||file.openable===false)return false;
    const token=++request;
    const isCurrent=()=>token===request&&availablePage()&&paneById(id)===pane;
    const doc=workspace().documents.find(item=>describe(item).path===path)??await loadFile(path,isCurrent);
    if(!isCurrent())return false;
    if(!doc){
      reportMissing(new Set([path]));
      return false;
    }
    const previous=pane.docId;
    if(!openDocument(doc.id,pane.id))return false;
    pane.tabs=[];
    if(previous!==doc.id){
      pane.caret=undefined;
    }
    pickerScopes.delete(id);
    focusEditor();
    commit();
    return true;
  }
  function transition(next){
    const active=next.panes.find(pane=>pane.id===next.activeId);
    if(active.docId&&active.docId!==current()?.id&&!canChangeDocument())return false;
    rememberEditor();
    const previous=state;
    state=next;
    switching=true;
    try{
      if(active.docId&&!openDocument(active.docId,active.id)){
        state=previous;
        return false;
      }
    }catch(error){
      state=previous;
      fail(error);
      return false;
    }finally{
      switching=false;
    }
    quick=temporary=null;
    pickerScopes.clear();
    return true;
  }
  function switchGroup(id){
    if(!state||!availablePage())return false;
    if(id===state.id)return true;
    const next=groupList.find(group=>group.id===id);
    if(!next||!transition(next))return false;
    commit();
    return true;
  }
  function renameGroup(id,name){
    const group=groupList.find(group=>group.id===id);
    if(!group||typeof name!=='string'||name.trim().length>160)return;
    group.name=name.trim();
    if(state.id===id)state.name=group.name;
    commit();
  }
  function groupState(id=state?.id){
    return id===state?.id?state:groupList.find(group=>group.id===id);
  }
  function markPreset(id,presetId,name){
    const group=groupList.find(group=>group.id===id);
    if(!group||typeof presetId!=='string')return;
    group.presetId=presetId;
    if(typeof name==='string')group.name=name;
    if(state.id===id){
      state.presetId=group.presetId;
      state.name=group.name;
    }
    commit();
  }
  function closeGroup(id=state?.id){
    const index=groupList.findIndex(group=>group.id===id);
    if(index===-1)return false;
    if(state.id===id){
      const next=groupList[index+1]||groupList[index-1]||freshGroup();
      if(!transition(next))return false;
      if(groupList.length===1)groupList.push(next);
    }
    groupList.splice(index,1);
    commit();
    return true;
  }
  function add() {
    if(!state||!availablePage())return false;
    if(state.panes.length>=maxWritingPanes){
      const next=freshGroup();
      if(!transition(next))return false;
      groupList.push(next);
      commit();
      return true;
    }
    if(state.panes.length===1)state.ratio=.5;
    quick=null;
    state.panes.push({id:freshId(),docId:null,tabs:[]});
    state.mode=state.lastMode='master';
    state.tree=writingPlacement(state.panes,state.ratio,state.tree);
    state.maximized = false;
    commit();
    return true;
  }
  function close(id = state?.activeId) {
    if (!state || state.mode==='single' || state.panes.length<2) return;
    const pane = paneById(id);
    if (!pane) return;
    if (id===state.activeId) {
      activate(state.panes.find(item => item.id!==id).id);
      if (state.activeId===id) return;
    }
    state.panes = state.panes.filter(item => item.id!==id);
    pickerScopes.delete(id);
    state.tree=writingTree(state.tree,new Set(state.panes.map(item=>item.id)));
    if (state.panes.length===1) {state.mode = 'single'; state.maximized=false;}
    commit();
  }
  function swapPositions(first,second) {
    const to = state.panes.findIndex(item => item.id===second);
    const from = state.panes.findIndex(item => item.id===first);
    if (from<0 || to<0 || from===to) return false;
    [state.panes[from], state.panes[to]] = [state.panes[to], state.panes[from]];
    function swapLeaves(node) {
      if(node?.type==='split'){swapLeaves(node.first);swapLeaves(node.second);}
      else if(node?.id===first)node.id=second;
      else if(node?.id===second)node.id=first;
    }
    swapLeaves(state.tree);
    return true;
  }
  function swap(first = state?.activeId, second) {
    if (state && state.mode!=='single' && swapPositions(first,second)) commit();
  }
  function move(delta) {
    const index = state?.panes.findIndex(item => item.id===state.activeId)??-1;
    swap(state?.activeId, state?.panes[index+delta]?.id ?? state?.activeId);
  }
  function setPanePosition(id,position){
    if(position&&typeof position==='object'){moveFloat(id,position);return;}
    const target=typeof position==='number'?state?.panes[position]?.id:position;
    if(target)swap(id,target);
  }
  function resize(ratio,path=[]){
    if(!state||!Array.isArray(path)||path.some(key=>!['first','second'].includes(key)))return;
    ratio=writingRatio(ratio);
    const node=path.reduce((parent,key)=>parent?.[key],state.tree);
    if(node?.type==='split')node.ratio=ratio;
    else if(path.length)return;
    if(!path.length)state.ratio=ratio;
    commit(false);
  }
  function paneSplit(id){
    if(!state||state.panes.length<=1)return null;
    const find=(node,path=[])=>{
      if(node?.type!=='split')return null;
      if(node.first.id===id||node.second.id===id)return {path,axis:node.axis,ratio:node.ratio,second:node.second.id===id};
      return find(node.first,[...path,'first'])||find(node.second,[...path,'second']);
    };
    return find(state?.tree)??{path:[],axis:'horizontal',ratio:state?.ratio??.5};
  }
  function moveFloat(id,position){
    const pane=paneById(id),point=writingPosition(position);
    if(!pane||!point)return;
    pane.position=point;
    commit(false);
  }
  function setLayout(mode) {
    if (!state || !['single',...workbenchLayouts].includes(mode)) return;
    request++;
    quick = null;
    if(mode!=='single'&&mode!==state.lastMode)state.tree=undefined;
    state.mode = mode;
    if (mode!=='single') {
      state.lastMode = mode;
      if(state.panes.length===1&&state.panes[0].docId){
        state.panes.push({id:freshId(),docId:null,tabs:[]});
      }
    }
    state.maximized = false;
    commit();
  }
  function toggle() {
    if (!state) return;
    if (state.maximized) maximize();
    else setLayout(state.mode==='single'?state.lastMode:'single');
  }
  function maximize() {
    if (!state || state.mode==='single') return;
    state.maximized = !state.maximized;
    commit();
  }
  function cycle() {
    if (state) setLayout(workbenchLayouts[(workbenchLayouts.indexOf(state.mode)+1)%workbenchLayouts.length]);
  }
  function normalizeFloatingLayout() {
    if(state.mode==='floating'){
      const background=state.panes.find(item=>!item.floating);
      for(const item of state.panes)item.floating=item!==background;
    }
    if (['tabs','floating'].includes(state.mode)) state.mode = state.lastMode = 'master';
  }
  function toggleFloat(id) {
    const pane = paneById(id??state?.activeId);
    if (!pane) return;
    normalizeFloatingLayout();
    pane.floating = !pane.floating;
    if (pane.floating && !pane.position) pane.position = writingPosition(ui.floatPosition(pane.id));
    commit();
  }
  function dock(id,targetId) {
    const pane = paneById(id);
    const target = paneById(targetId);
    if (!pane || !target || id === targetId) return;
    if (state.mode==='floating') {
      const background = state.panes.find(item=>!item.floating);
      if (target !== background) return;
    } else if (!pane.floating || target.floating) return;
    normalizeFloatingLayout();
    pane.floating = false;
    swapPositions(id,targetId);
    commit();
  }

  async function resolve(pages, token) {
    const root = project()?.folder || '';
    const full = page => root&&!page.workspaceRoot?root+'/'+page.path:page.path;
    try {await hydrate([...new Set(pages.map(full))]);}
    catch (error) {if (token===request) fail(error);}
    if (token!==request) return null;
    const docs = new Map(workspace().documents.map(item => [describe(item).path,item.id]));
    return page => docs.get(full(page));
  }
  function reportMissing(paths) {
    if (paths.size) notify(say(`找不到工作台文件：${[...paths].slice(0,5).join('、')}`, `Missing workbench files: ${[...paths].slice(0,5).join(', ')}`));
  }
  async function openPreset(id) {
    const preset = configured().presets[id];
    if (!preset || !state || !availablePage()) return;
    const token = ++request;
    const lookup = await resolve(preset.panes.flatMap(pane => pane.pages), token);
    if (!lookup || !availablePage()) return;
    const missing = new Set();
    const panes = [];
    for (const pane of preset.panes) {
      const entries = pane.pages.map(page => {
        const docId = lookup(page);
        if (!docId) missing.add(page.path);
        return [page.id, docId];
      }).filter(([,docId]) => !!docId);
      panes.push({id:pane.id,docId:entries.find(([key])=>key===pane.selected)?.[1]||entries[0]?.[1]||null,
        tabs:[...new Set(entries.map(([,docId])=>docId))],position:pane.position,floating:pane.floating});
    }
    reportMissing(missing);
    if (!panes.length) return;
    const parts=groupChunks({panes,tree:preset.tree});
    const groups=parts.map((group,index)=>{
      const active=group.panes.find(pane=>pane.id===preset.focus)||group.panes[0];
      return {...group,id:index===0?state.id:freshId(),
        name:index===0?preset.name:`${preset.name} · ${index+1}`,presetId:parts.length===1?id:undefined,
        activeId:active.id,mode:preset.layout,lastMode:preset.layout,ratio:writingRatio(preset.ratio),maximized:false};
    });
    const next=groups.find(group=>group.activeId===preset.focus)||groups[0];
    const active=next.panes.find(pane=>pane.id===next.activeId);
    if(active.docId&&active.docId!==current()?.id&&!canChangeDocument())return;
    const previousGroups=groupList;
    const oldTabs = workspace().openIds;
    openTabs(panes.flatMap(pane=>pane.tabs));
    const index=groupList.findIndex(group=>group.id===state.id);
    groupList=[...groupList.slice(0,index),...groups,...groupList.slice(index+1)];
    if(!transition(next)){
      groupList=previousGroups;
      workspace().openIds = oldTabs;
      openTabs([]);
    }
    commit();
  }

  async function loadGroup(id, token) {
    const pages = configured().pageGroups[id];
    if (!pages?.length) return null;
    const lookup = await resolve(pages,token);
    if (!lookup) return null;
    const missing = new Set();
    const ids = pages.map(page => {
      const docId = lookup(page);
      if (!docId) missing.add(page.path);
      return docId;
    }).filter(Boolean);
    reportMissing(missing);
    return [...new Set(ids)];
  }
  async function toggleQuick(side, orientation) {
    if (!state || !availablePage() || (orientation&&orientation!==gesture.orientation())) return;
    if (quick?.side===side) {closeQuick();return;}
    const key = configured().quickSlots[side];
    if (!key) return;
    const token = ++request;
    const files = await loadGroup(key,token);
    if (!files?.length || !availablePage()) return;
    const remembered = quickSelections.get(key);
    quick = {key,side,files,docId:files.includes(remembered)?remembered:files[0]};
    onChange();
  }
  function closeQuick() {
    request++;
    if (quick) {quick = null; onChange(); return true;}
    return false;
  }
  async function toggleTemporary() {
    if (!state || !availablePage()) return;
    const token = ++request;
    if (temporary) {
      const saved = temporary;
      const previous = saved.panes.find(pane => pane.id===saved.activeId);
      const docId=workspace().openIds.includes(previous?.docId)?previous.docId:current().id;
      const next={...writingSession(saved,docId,new Set(workspace().openIds)),id:saved.id,name:saved.name,presetId:saved.presetId};
      if(!transition(next))return;
      replaceGroup(next);
      commit();
      return;
    }
    const group = configured().temporary;
    const files = group ? await loadGroup(group,token) : [];
    if (token!==request || !availablePage()) return;
    const docId = files?.[0] || workspace().openIds.find(id=>id!==current().id) || current().id;
    rememberEditor();
    temporary = clone(serialWritingSession(state));
    openTabs(files || []);
    const primary = {id:state.activeId,docId:current().id,tabs:[]};
    state = {...state, panes:[primary,{id:freshId(),docId,tabs:files||[]}], mode:'floating', maximized:false,tree:undefined};
    quick = null;
    commit();
  }
  function setAutomatic(enabled) {
    if (!scope || !project() || project().global) return;
    records.set(scope.key,{...records.get(scope.key),enabled});
    persist();
  }

  function refreshProject(doc) {
    const config=context(doc);
    const key=scopeKey(config);
    if(scope&&scope.key!==key){
      scope={key,doc};
      persist();
    }
  }

  function keydown(event) {
    if (!availablePage() || event.defaultPrevented || event.isComposing || event.repeat || !canUseBindings(event)) return;
    const config = configured();
    const automatic = records.get(scope?.key)?.enabled===true;
    const candidates = {...globalSettings().bindings, ...(automatic?config.bindings:{})};
    for (const [binding, action] of Object.entries(candidates)) {
      if (!matchesWorkbenchShortcut(event, binding)) continue;
      event.preventDefault();
      event.stopPropagation();
      if (action.command==='workbench.openPreset') run(openPreset(action.preset));
      else run(toggleQuick(action.command==='workbench.quickLeading'?'leading':'trailing'));
      return;
    }
  }

  return {
    update, visible, documentOpened, leave, saveView, viewPosition, activate, setLayout, toggle, maximize,
    add, close, move, swap, resize, paneSplit, moveFloat, setPanePosition, choose, cancelPicker, chooseWorkspace, assign,
    paneMenuAnchor:(id=state?.activeId)=>ui.paneMenuAnchor(id),
    groupMenuAnchor:(id=state?.id)=>ui.groupMenuAnchor(id),
    switchGroup, renameGroup, closeGroup, groups, groupState, markPreset,
    toggleFloat, cycle, openPreset, toggleTemporary, toggleQuick, closeQuick, setAutomatic,
    keydown, configured, project, refreshProject,
    available:()=>available,
    state:()=>state,
    activeGroupId:()=>state?.id,
    switching:()=>switching,
    automatic:()=>records.get(scope?.key)?.enabled===true,
  };
}
