export const workbenchLayouts = ['master', 'dwindle', 'grid', 'tabs', 'floating'];
export const maxWritingPanes = 4;

const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 160;

export function writingRatio(value) {
  return Number.isFinite(value) ? Math.max(.25, Math.min(.75, value)) : .62;
}

export function writingPosition(value) {
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return undefined;
  return {x: Math.max(0, Math.min(1, value.x)), y: Math.max(0, Math.min(1, value.y))};
}

export function writingTree(node, paneIds, depth=0) {
  // Preserve legal paths from older six-pane presets while pruning their leaves into groups.
  if (!node || depth > 6) return undefined;
  if (node.type==='pane') return paneIds.has(node.id)?{type:'pane',id:node.id}:undefined;
  if (node.type!=='split' || !['horizontal','vertical'].includes(node.axis)) return undefined;
  const first=writingTree(node.first,paneIds,depth+1), second=writingTree(node.second,paneIds,depth+1);
  return first&&second?{type:'split',axis:node.axis,ratio:writingRatio(node.ratio),first,second}:first||second;
}

export function writingPlacement(panes,ratio=.5,previous){
  const [main,right,lowerRight,lowerLeft]=panes.map(({id})=>({type:'pane',id}));
  if(!right)return undefined;
  const column=(top,bottom,current)=>bottom?{
    type:'split', axis:'vertical', ratio:current?.axis==='vertical'?writingRatio(current.ratio):.5,
    first:top, second:bottom,
  }:top;
  return {type:'split',axis:'horizontal',ratio:writingRatio(ratio),
    first:column(main,lowerLeft,previous?.first),second:column(right,lowerRight,previous?.second)};
}

function writingCaret(caret,docId) {
  if(caret?.docId!==docId||![caret.anchor,caret.head,caret.top,caret.left].every(Number.isFinite)
    ||caret.anchor<0||caret.head<0||!Number.isInteger(caret.anchor)||!Number.isInteger(caret.head))return undefined;
  return {docId,anchor:caret.anchor,head:caret.head,top:caret.top,left:caret.left};
}

export function writingSession(saved, documentId, live, {followDocument=true}={}) {
  const panes = [];
  for (const pane of Array.isArray(saved?.panes) ? saved.panes.slice(0, maxWritingPanes) : []) {
    if (!pane || !validId(pane.id) || panes.some(other => other.id === pane.id)) continue;
    const tabs = Array.isArray(pane.tabs) ? [...new Set(pane.tabs.slice(0, 24).filter(id => live.has(id)))] : [];
    const id = live.has(pane.docId) ? pane.docId : tabs[0]??null;
    panes.push({id:pane.id,docId:id,tabs,position:writingPosition(pane.position),floating:pane.floating===true,
      caret:writingCaret(pane.caret,id),previewMode:typeof pane.previewMode==='boolean'?pane.previewMode:undefined});
  }
  if (!panes.length) panes.push({id:'main',docId:documentId,tabs:[]});
  const recorded = panes.find(pane => pane.id === saved?.activeId) || panes[0];
  const active = !followDocument || recorded.docId===documentId || recorded.docId===null
    ? recorded : panes.find(pane => pane.docId === documentId) || recorded;
  if(followDocument&&active.docId!==null)active.docId=documentId;
  const mode = ['single', ...workbenchLayouts].includes(saved?.mode) ? saved.mode : 'single';
  return {
    panes, mode, activeId:active.id, ratio:writingRatio(saved?.ratio),
    lastMode:workbenchLayouts.includes(saved?.lastMode) ? saved.lastMode : mode==='single'?'master':mode,
    maximized:false, tree:writingTree(saved?.tree,new Set(panes.map(pane=>pane.id))),
  };
}

export function reconcileWritingPanes(state, documentId, openIds) {
  const open = new Set(openIds);
  const active = state.panes.find(pane => pane.id === state.activeId);
  for (const pane of state.panes) {
    pane.tabs = pane.tabs.filter(id => open.has(id));
    if (pane === active || pane.docId===null || open.has(pane.docId)) continue;
    pane.docId = pane.tabs[0] || openIds.find(id => id !== documentId) || null;
  }
}

export function serialWritingSession(state) {
  const {id,name,presetId,panes, mode, activeId, lastMode, ratio, tree} = state;
  return {id,name,presetId,panes, mode, activeId, lastMode, ratio, tree};
}
