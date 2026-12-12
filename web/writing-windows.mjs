import {fileIcon,icon} from './icons.mjs';
import {say,t} from './i18n.mjs';

const minimumRatio = 0.25;
const maximumRatio = 0.75;
const minimumTile = {width: 208, height: 158};
const minimumFloat = {width: 208, height: 108};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const whole = {x: 0, y: 0, w: 1, h: 1};
const floatingSize = {w: 0.45, h: 0.5};
const sides = {
  top: [{x: 0, y: 0.5, w: 1, h: 0.5}, {x: 0, y: 0, w: 1, h: 0.5}],
  bottom: [{x: 0, y: 0, w: 1, h: 0.5}, {x: 0, y: 0.5, w: 1, h: 0.5}],
  left: [{x: 0.5, y: 0, w: 0.5, h: 1}, {x: 0, y: 0, w: 0.5, h: 1}],
  right: [{x: 0, y: 0, w: 0.5, h: 1}, {x: 0.5, y: 0, w: 0.5, h: 1}],
};

function layoutBounds(mode, count, ratio) {
  if (count <= 1) return [whole];
  if (mode === 'grid') {
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    return Array.from({length: count}, (_, index) => {
      const row = Math.floor(index / cols);
      const cells = Math.min(cols, count - row * cols);
      return {x: (index % cols) / cells, y: row / rows, w: 1 / cells, h: 1 / rows};
    });
  }
  const main = {x: 0, y: 0, w: ratio, h: 1};
  const stack = {x: ratio, y: 0, w: 1 - ratio, h: 1};
  if (mode === 'master') {
    const h = 1 / (count - 1);
    return [main, ...Array.from({length: count - 1}, (_, index) => ({...stack, y: index * h, h}))];
  }
  const result = [main];
  let rest = stack;
  for (let index = 1; index < count - 1; index++) {
    if (index % 2) {
      const h = rest.h / 2;
      result.push({...rest, h});
      rest = {...rest, y: rest.y + h, h};
    } else {
      const w = rest.w / 2;
      result.push({...rest, w});
      rest = {...rest, x: rest.x + w, w};
    }
  }
  return [...result, rest];
}

function visibleTree(tree, ids, path = []) {
  if (tree?.type === 'pane') return ids.has(tree.id) ? tree : null;
  if (tree?.type !== 'split') return null;
  const first = visibleTree(tree.first, ids, [...path, 'first']);
  const second = visibleTree(tree.second, ids, [...path, 'second']);
  if (!first || !second) return first || second;
  return {...tree, first, second, path};
}

function treeBounds(tree, bounds, result, dividers, drag) {
  if (tree.type === 'pane') {
    result.set(tree.id, bounds);
    return result;
  }
  const key = tree.path.join('.');
  const ratio = drag?.key === key ? drag.ratio : tree.ratio;
  dividers.push({key,path:tree.path,bounds,ratio,axis:tree.axis});
  const {x, y, w, h} = bounds;
  const [first, second] = tree.axis === 'vertical'
    ? [{x, y, w, h: h * ratio}, {x, y: y + h * ratio, w, h: h * (1 - ratio)}]
    : [{x, y, w: w * ratio, h}, {x: x + w * ratio, y, w: w * (1 - ratio), h}];
  treeBounds(tree.first, first, result, dividers, drag);
  treeBounds(tree.second, second, result, dividers, drag);
  return result;
}

function tiledViews(views,mode) {
  const tiled = views.filter(view => !view.floating);
  return mode === 'floating' ? tiled.slice(0,1) : tiled;
}

function projectLayout(views,tree,mode,ratio,drag) {
  const dividers = [];
  const visible = visibleTree(tree,new Set(views.map(view=>view.id)));
  const custom = visible ? treeBounds(visible,whole,new Map(),dividers,drag) : null;
  if (custom?.size === views.length) return {bounds:custom,dividers};
  dividers.length = 0;
  if (drag?.key === 'layout') ratio = drag.ratio;
  if (views.length > 1 && ['master','dwindle'].includes(mode)) {
    dividers.push({key:'layout',path:undefined,bounds:whole,ratio,axis:'horizontal'});
  }
  const bounds = layoutBounds(mode,views.length,ratio);
  return {bounds:new Map(views.map(({id},index)=>[id,bounds[index]])),dividers};
}

function tileSize(bounds,width,height,gap) {
  const {x,y,w,h} = bounds;
  return {
    width:w*width-gap*(Number(x>0)+Number(x+w<0.999999)),
    height:h*height-gap*(Number(y>0)+Number(y+h<0.999999)),
  };
}

function tilesFit(bounds,width,height,gap) {
  return [...bounds.values()].every(rect=>{
    const size = tileSize(rect,width,height,gap);
    return size.width+0.01 >= minimumTile.width && size.height+0.01 >= minimumTile.height;
  });
}

function overlaps(a,b) {
  const width = Math.min(a.right,b.right)-Math.max(a.left,b.left);
  const height = Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
  return width > 0 && height > 0 ? width * height : 0;
}

function placementBox(bounds,stage) {
  const left = stage.left + stage.width*bounds.x;
  const top = stage.top + stage.height*bounds.y;
  return {left,top,right:left+stage.width*bounds.w,bottom:top+stage.height*bounds.h};
}

function keyboardAnchor(element) {
  if (!element?.getClientRects().length) return null;
  const box = element.getBoundingClientRect();
  return {element,x:box.left+box.width/2,y:box.bottom};
}

function setBounds(node, {x, y, w, h}, withGap = false) {
  const edge = (n, gap) => gap ? `calc(${n * 100}% + var(--writing-window-gap))` : `${n * 100}%`;
  node.style.inset = [
    edge(y, withGap && y > 0),
    edge(1 - x - w, withGap && x + w < 0.999999),
    edge(1 - y - h, withGap && y + h < 0.999999),
    edge(x, withGap && x > 0),
  ].join(' ');
}

function floatBounds(position) {
  return {x: position.x * (1 - floatingSize.w), y: position.y * (1 - floatingSize.h), ...floatingSize};
}

function label(element, caption) {
  element.setAttribute('aria-label', caption);
  element.title = caption;
}

function buildTabs(tablist, items, activeId, onSelect) {
  const signature = JSON.stringify(items);
  if (tablist.signature !== signature) {
    tablist.signature = signature;
    tablist.replaceChildren(...items.map(({id, name}) => {
      const button = tablist.ownerDocument.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.dataset.windowTab = id;
      button.dataset.userContent = '';
      button.textContent = button.title = name;
      button.onclick = () => onSelect(id);
      return button;
    }));
  }
  for (const button of tablist.children) {
    const selected = button.dataset.windowTab === activeId;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  }
}

function revealSelectedTab(tablist) {
  if (tablist.scrollWidth<=tablist.clientWidth) return;
  const tab = tablist.querySelector('[aria-selected=true]');
  if (!tab) return;
  const rail = tablist.getBoundingClientRect();
  const selected = tab.getBoundingClientRect();
  if (selected.left<rail.left) tablist.scrollLeft += selected.left-rail.left;
  else if (selected.right>rail.right) tablist.scrollLeft += selected.right-rail.right;
}

function bindTabKeys(tablist) {
  tablist.addEventListener('keydown', event => {
    const items = [...tablist.children];
    const index = items.indexOf(event.target);
    if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const next = {
      ArrowLeft: (index + items.length - 1) % items.length,
      ArrowRight: (index + 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next].focus();
  });
}

function bindWindowMenu(surface, target, open) {
  let hold, ignoreClick = 0;
  const cancel = () => {
    if (hold) clearTimeout(hold.timer);
    hold = null;
  };
  const show = (element, event, anchor = element) => {
    const box = anchor.getBoundingClientRect();
    const x = event.clientX || box.left + box.width / 2;
    const y = event.clientY || box.bottom;
    cancel();
    ignoreClick = event.pointerType==='touch'?Date.now()+650:0;
    open(element, {element:anchor,x,y});
  };
  surface.addEventListener('contextmenu', event => {
    const element = target(event);
    if (!element) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.pointerType === 'mouse' || Date.now() >= ignoreClick) show(element,event);
  });
  surface.addEventListener('pointerdown', event => {
    const element = target(event);
    if (!element || event.pointerType !== 'touch' || !event.isPrimary) return;
    ignoreClick = 0;
    cancel();
    hold = {
      id:event.pointerId, x:event.clientX, y:event.clientY,
      timer:setTimeout(() => {
        if (element.isConnected) show(element,event);
      },500),
    };
  });
  surface.addEventListener('pointermove', event => {
    if (event.pointerId === hold?.id && Math.hypot(event.clientX-hold.x,event.clientY-hold.y) > 8) cancel();
  });
  for (const name of ['pointerup','pointercancel','pointerleave','lostpointercapture']) {
    surface.addEventListener(name,event => {if (event.pointerId === hold?.id) cancel();});
  }
  surface.addEventListener('click', event => {
    if (event.detail && Date.now() < ignoreClick) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },true);
  surface.addEventListener('keydown', event => {
    const element = target(event);
    if (!element || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return;
    event.preventDefault();
    show(element,event);
  });
}

function createFilePicker(document, onChooseWorkspace, onAssign) {
  const root = document.createElement('section');
  root.className = 'writing-file-picker';
  root.hidden = true;
  const toolbar = document.createElement('div');
  toolbar.className = 'writing-file-picker-tools';
  const scope = document.createElement('select');
  scope.dataset.writingPickerWorkspace = '';
  const search = document.createElement('input');
  search.type = 'search';
  search.dataset.writingPickerSearch = '';
  toolbar.append(scope,search);
  const listing = document.createElement('div');
  listing.className = 'writing-file-picker-list';
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'secondary writing-picker-more';
  listing.append(more);
  root.append(toolbar,listing);

  const pageSize = 80;
  let max = pageSize, paneId, picker, lastScope, listSignature, workspaceSignature;

  function renderFiles() {
    const query = search.value.trim().toLocaleLowerCase();
    const matches = picker.entries.filter(entry => !query || (entry.name+' '+entry.path).toLocaleLowerCase().includes(query));
    const visible = matches.slice(0,max);
    const signature = JSON.stringify([visible, matches.length, document.documentElement.lang]);
    if (signature === listSignature) return;
    listSignature = signature;
    const fragment = document.createDocumentFragment();
    for (const file of visible) {
      const entry = document.createElement('button');
      entry.type = 'button';
      entry.disabled = file.openable === false;
      entry.dataset.writingPickerFile = file.path;
      entry.className = 'writing-picker-file';
      const glyph = document.createElement('span');
      glyph.className = 'file-kind';
      if (['OUTLINE','MAP'].includes(file.kind)) glyph.innerHTML = fileIcon(file.kind);
      else if (file.kind) glyph.textContent = file.kind;
      else glyph.innerHTML = icon('files');
      glyph.setAttribute('aria-hidden','true');
      const names = document.createElement('span');
      names.className = 'writing-picker-filename';
      const name = document.createElement('strong');
      name.textContent = file.name;
      name.dataset.userContent = '';
      names.append(name);
      if (file.detail || file.path !== file.name) {
        const path = document.createElement('small');
        path.textContent = file.detail || file.path;
        path.dataset.userContent = '';
        names.append(path);
      }
      if (entry.disabled) {
        const reason = document.createElement('small');
        reason.textContent = t(file.reason || '保留在工作区中');
        entry.title = reason.textContent;
        names.append(reason);
      }
      entry.append(glyph,names);
      fragment.append(entry);
    }
    if (!matches.length) {
      const empty = document.createElement('p');
      empty.className = 'blank';
      empty.textContent = say('没有符合条件的文件。','No matching files.');
      fragment.append(empty);
    }
    more.hidden = matches.length <= max;
    more.textContent = say('显示更多文件','Show more files');
    listing.replaceChildren(fragment,more);
  }

  scope.onchange = () => onChooseWorkspace(paneId,scope.value);
  search.oninput = () => {max = pageSize;renderFiles();};
  more.onclick = () => {max += pageSize;renderFiles();};
  listing.onclick = event => {
    const file = event.target.closest('[data-writing-picker-file]');
    if (file && !file.disabled) onAssign(paneId,file.dataset.writingPickerFile);
  };

  return {
    root,
    update(id, next) {
      root.hidden = !next;
      if (!next) return;
      label(scope,say('工作区','Workspace'));
      label(search,say('搜索文件','Search files'));
      search.placeholder = say('搜索文件','Search files');
      const signature = JSON.stringify(next.scopes);
      if (workspaceSignature !== signature) {
        workspaceSignature = signature;
        scope.replaceChildren(...next.scopes.map(({id,name}) => new Option(name,id)));
      }
      if (paneId !== id || lastScope !== next.scopeId) {
        max = pageSize;
        search.value = '';
        listing.scrollTop = 0;
      }
      paneId = id;
      picker = next;
      lastScope = next.scopeId;
      scope.value = next.scopeId;
      renderFiles();
    },
  };
}

export function createWritingWindows({
  layout, paper, onFocus, onResize, onAvailabilityChange,
  onSwap, onMoveFloat, onToggleFloat, onQuickSelect, onQuickClose,
  onPaneMenu = () => {}, onGroupMenu = () => {}, onGroupChange = () => {},
  onChooseWorkspace = () => {}, onAssign = () => {}, onFloat = onToggleFloat, onDock = onToggleFloat,
  renderReference, clearReference,
}) {
  const document = layout.ownerDocument;
  const tiles = document.createElement('div');
  tiles.className = 'writing-tiles';
  tiles.innerHTML = `<div class="writing-window-tabs writing-group-tabs" role="tablist" data-writing-group-tabs hidden></div>
    <div class="writing-window-tabs" role="tablist" data-writing-window-tabs hidden></div>
    <div class="writing-window-stage">
      <section class="writing-window-pane writing-window-active">
        <header class="writing-window-heading" tabindex="0" hidden>
          <span class="writing-window-grip" aria-hidden="true">${icon('more')}</span><strong data-user-content></strong>
        </header>
      </section>
    </div>`;
  const stage = tiles.querySelector('.writing-window-stage');
  const active = tiles.querySelector('.writing-window-active');
  const activeHeading = active.querySelector('header');
  const activeTitle = activeHeading.querySelector('strong');
  const activeGrip = activeHeading.querySelector('.writing-window-grip');
  const activeDock = createDockButton(activeHeading,active);
  const activePicker = createFilePicker(document,onChooseWorkspace,onAssign);
  active.append(activePicker.root);
  const groupTabs = tiles.querySelector('[data-writing-group-tabs]');
  layout.parentElement?.querySelector('.file-rowbar')?.append(groupTabs);
  const tabs = tiles.querySelector('[data-writing-window-tabs]');
  const references = new Map();
  const dividers = new Map();
  const groupLayers = new Map();
  const dockPreview = document.createElement('div');
  dockPreview.className = 'writing-window-dock-preview';
  dockPreview.setAttribute('aria-hidden','true');
  dockPreview.hidden = true;
  stage.append(dockPreview);

  const quickPane = document.createElement('section');
  quickPane.className = 'writing-window-pane writing-quick-window';
  quickPane.dataset.writingQuickWindow = '';
  quickPane.innerHTML = `<header class="writing-window-heading"><div class="writing-window-tabs" role="tablist" data-writing-quick-tabs></div>
    <button type="button" data-writing-quick-close>${icon('close')}</button></header>
    <div class="writing-window-reference" data-writing-window-reference role="region" tabindex="0"></div>`;
  const quickTabs = quickPane.querySelector('[data-writing-quick-tabs]');
  const quickClose = quickPane.querySelector('[data-writing-quick-close]');
  const quickReference = quickPane.querySelector('[data-writing-window-reference]');
  quickClose.onclick = () => onQuickClose();
  bindTabKeys(groupTabs);
  bindTabKeys(tabs);
  bindTabKeys(quickTabs);
  bindWindowMenu(tabs,event=>event.target.closest('[data-window-tab]'),(tab,anchor)=>onPaneMenu(tab.dataset.windowTab,anchor));
  bindWindowMenu(groupTabs,event=>event.target.closest('[data-window-tab]'),(tab,anchor)=>onGroupMenu(tab.dataset.windowTab,anchor));
  const documentTabs=document.getElementById('document-tabs');
  if(documentTabs)bindWindowMenu(documentTabs,event=>{
    if(activeHeading.hidden&&state.activeId&&!state.quick)return event.target.closest('[data-tab][aria-selected=true]');
  },(_,anchor)=>onPaneMenu(state.activeId,anchor));

  layout.insertBefore(tiles, paper);
  active.append(paper);

  let state = {mode: 'single', views: [], activeId: '', ratio: 0.62, documents: []};
  let available, dividerDrag, paneDrag, lastActiveId, lastGroupId;
  let previousStageSize = '';
  let arranged = [];

  function createDockButton(heading,node) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.writingWindowDock = '';
    button.innerHTML = icon('splitWindows');
    button.hidden = true;
    button.onclick = () => {
      onToggleFloat(node.dataset.writingWindowPane);
      const anchor = paneMenuAnchor(node.dataset.writingWindowPane);
      anchor?.element.focus({preventScroll:true});
    };
    heading.append(button);
    return button;
  }

  function paneMenuAnchor(id) {
    const heading = id === state.activeId ? activeHeading : references.get(id)?.heading;
    const tab = [...tabs.children].find(button=>button.dataset.windowTab===id);
    const file = id === state.activeId && documentTabs?.querySelector('[data-tab][aria-selected=true]');
    return keyboardAnchor(heading) ?? keyboardAnchor(tab) ?? keyboardAnchor(file || null);
  }

  function layers() {
    const key = state.activeGroupId;
    let layer = groupLayers.get(key);
    if (!layer) {
      layer = {order:[],positions:new Map()};
      groupLayers.set(key,layer);
      if (groupLayers.size>64) groupLayers.delete(groupLayers.keys().next().value);
    }
    return layer;
  }

  function floatLayer(id) {
    return 2 + layers().order.indexOf(id) + 1;
  }

  function raiseFloat(id) {
    const layer = layers();
    layer.order = [...layer.order.filter(item=>item!==id),id];
    for (const node of stage.querySelectorAll('.writing-window-pane[data-floating=true]')) {
      node.style.zIndex = String(floatLayer(node.dataset.writingWindowPane));
    }
  }

  function release(entry) {
    if (!entry.node.isConnected) return;
    rememberScroll(entry);
    entry.node.remove();
    clearReference(entry.reference);
    entry.docId = null;
  }

  function rememberScroll(entry) {
    if (!entry.docId) return;
    const {scrollTop, scrollLeft} = entry.reference;
    entry.scroll.delete(entry.docId);
    entry.scroll.set(entry.docId, {scrollTop, scrollLeft});
    if (entry.scroll.size > 8) entry.scroll.delete(entry.scroll.keys().next().value);
  }

  function updateReference(entry, docId) {
    const changed = entry.docId !== docId;
    if (changed) rememberScroll(entry);
    renderReference(entry.reference, docId, {paneId:entry.node.dataset.writingWindowPane});
    if (changed) {
      entry.docId = docId;
      const previous = entry.scroll.get(docId);
      if (previous) Object.assign(entry.reference, previous);
    }
  }

  function makeReference(id) {
    const node = document.createElement('section');
    node.className = 'writing-window-pane writing-window-inactive';
    node.dataset.writingWindowPane = id;
    node.innerHTML = `<header class="writing-window-heading" tabindex="0">
      <span class="writing-window-grip" aria-hidden="true">${icon('more')}</span>
      <strong data-user-content></strong>
    </header><div class="writing-window-reference writing-window-mirror" data-writing-window-reference role="region"></div>`;
    const reference = node.querySelector('[data-writing-window-reference]');
    const heading = node.querySelector('header');
    const grip = heading.querySelector('.writing-window-grip');
    const dock = createDockButton(heading,node);
    const picker = createFilePicker(document,onChooseWorkspace,onAssign);
    node.append(picker.root);
    bindContentFocus(reference,id);
    bindHeading(heading, node);
    const entry = {node, heading, title:heading.querySelector('strong'), grip, dock, reference, picker, scroll: new Map()};
    references.set(id, entry);
    return entry;
  }

  function focusContent(id,event,region) {
    if (state.activeId !== id && onFocus(id,event,region) !== false && event.cancelable) event.preventDefault();
  }

  function bindContentFocus(region,id) {
    let tap;
    region.addEventListener('pointerdown',event=>{
      if (!event.isPrimary || event.button !== 0) return;
      if (event.pointerType === 'touch') tap = {id:event.pointerId,x:event.clientX,y:event.clientY,at:event.timeStamp};
      else focusContent(id,event,region);
    },true);
    region.addEventListener('pointermove',event=>{
      if (tap?.id === event.pointerId && Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>8) tap=null;
    });
    region.addEventListener('pointercancel',()=>{tap=null;});
    region.addEventListener('pointerup',event=>{
      if (tap?.id !== event.pointerId) return;
      const duration=event.timeStamp-tap.at;
      tap=null;
      if (duration<500) focusContent(id,event,region);
    },true);
  }

  function floatPosition(id) {
    const box = stage.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    const cursor = active.querySelector('.cm-cursor-primary');
    const selection = document.getSelection();
    const caret = cursor?.getBoundingClientRect() ??
      (selection?.rangeCount && active.contains(selection.focusNode) ? selection.getRangeAt(0).getBoundingClientRect() : null);
    const activeHeader = activeHeading.getBoundingClientRect();
    const caretArea = id !== state.activeId && caret?.height
      ? {left:caret.left-26,right:caret.right+120,top:caret.top-22,bottom:caret.bottom+22}
      : null;
    const headerHeight = activeHeader.height || 48;
    const obstacles = [];
    const tiledHeaders = [];
    const {positions} = layers();
    for (const view of state.views) {
      if (view.id === id) continue;
      if (arranged.includes(view)) {
        const heading = view.id === state.activeId ? activeHeading : references.get(view.id)?.heading;
        if (heading?.getClientRects().length) tiledHeaders.push(heading.getBoundingClientRect());
        continue;
      }
      const position = view.position ?? positions.get(view.id);
      if (position) obstacles.push(placementBox(floatBounds(position),box));
    }
    let score = Infinity;
    let best;
    for (const y of [.14,.86,.42]) {
      for (const x of [.64,.08,.93,.3]) {
        const area = placementBox(floatBounds({x,y}),box);
        const header = {...area,bottom:area.top+headerHeight};
        const coveredCaret = caretArea && overlaps(area,caretArea) || 0;
        let cost = 40*coveredCaret;
        for (const other of tiledHeaders) cost += 8*overlaps(area,other);
        for (const other of obstacles) {
          cost += overlaps(area,other) + 8*overlaps(area,{...other,bottom:other.top+headerHeight}) + 4*overlaps(header,other);
        }
        if (cost < score) {
          best = {x,y};
          score = cost;
        }
      }
    }
    return best;
  }

  function positionFor(view) {
    if (view.position) return view.position;
    const {positions} = layers();
    let position = positions.get(view.id);
    if (!position) {
      position = floatPosition(view.id) ?? {x:.64,y:.14};
      positions.set(view.id,position);
    }
    return position;
  }

  function setFloated(node, position) {
    node.dataset.floating = 'true';
    node.style.zIndex = String(floatLayer(node.dataset.writingWindowPane));
    setBounds(node, floatBounds(position));
  }

  function updateFloat(node, grip, dock, view, floating) {
    grip.tabIndex = floating ? 0 : -1;
    dock.hidden = !floating;
    if (floating) {
      const position = paneDrag?.id === view.id && paneDrag.position || positionFor(view);
      setFloated(node, position);
      grip.removeAttribute('aria-hidden');
      label(grip, say('使用方向键移动浮动窗口', 'Move floating pane with arrow keys'));
      label(dock,say('停靠窗口','Dock pane'));
      return;
    }
    grip.setAttribute('aria-hidden', 'true');
    grip.removeAttribute('aria-label');
    grip.removeAttribute('title');
    delete node.dataset.floating;
    node.style.zIndex = '';
  }

  function geometry(views = arranged, drag = dividerDrag, mode = state.mode) {
    return projectLayout(views,state.tree,mode,state.ratio,drag);
  }

  function gap() {
    return parseFloat(document.defaultView.getComputedStyle(tiles).getPropertyValue('--writing-window-gap')) || 0;
  }

  function fits(views, tiled) {
    if (!available) return false;
    const width = stage.clientWidth;
    const height = stage.clientHeight + tabs.offsetHeight;
    if (!width || !height) return false;
    if (views.length > tiled.length &&
        (width*floatingSize.w < minimumFloat.width || height*floatingSize.h < minimumFloat.height)) return false;
    return tilesFit(geometry(tiled,null).bounds,width,height,gap());
  }

  function positionTiled() {
    const {bounds,dividers:current} = geometry();
    for (const [id, box] of bounds) {
      const node = id === state.activeId ? active : references.get(id)?.node;
      if (node) setBounds(node,box,arranged.length>1);
    }
    const keys = new Set(current.map(item=>item.key));
    for (const [key,node] of dividers) {
      if (!keys.has(key)) {
        node.remove();
        dividers.delete(key);
      }
    }
    for (const item of current) {
      const node = dividers.get(item.key) ?? makeDivider(item.key);
      const vertical = item.axis==='vertical';
      const {x,y,w,h}=item.bounds;
      node.division=item;
      node.dataset.axis=item.axis;
      node.dataset.writingWindowDivider=item.path?.join('.') ?? '';
      const end = (portion,internal) => internal
        ? `calc(${portion*100}% + var(--writing-window-gap))` : `${portion*100}%`;
      node.style.left=vertical?end(x,x>0):`${100*(x+w*item.ratio)}%`;
      node.style.top=vertical?`${100*(y+h*item.ratio)}%`:end(y,y>0);
      node.style.right=vertical?end(1-x-w,x+w<0.999999):'auto';
      node.style.bottom=vertical?'auto':end(1-y-h,y+h<0.999999);
      node.setAttribute('aria-orientation',vertical?'horizontal':'vertical');
      node.setAttribute('aria-valuenow',String(Math.round(item.ratio*100)));
      label(node,vertical?say('调整窗口高度','Resize pane heights'):say('调整窗口宽度','Resize pane widths'));
      if (!node.isConnected) stage.append(node);
    }
  }

  function presentation(){
    const {views, activeId, mode, maximized, quick: requestedQuick} = state;
    const quick = requestedQuick?.files.length && Object.hasOwn(sides, requestedQuick.position) ? requestedQuick : null;
    const activeView = views.find(view => view.id === activeId);
    const tiled = tiledViews(views,mode);
    const manageable = !quick && !maximized && mode !== 'tabs';
    const split = manageable && mode !== 'single' && views.length > 1 && fits(views,tiled);
    const soloFloat = manageable && (mode === 'single' || views.length === 1) &&
      !!activeView?.floating && fits([activeView],[]);
    const showTabs = !quick && !maximized && mode !== 'single' && !split && views.length > 1;
    return {quick,activeView,tiled,split,soloFloat,showTabs};
  }

  function render({quick,activeView,tiled,split,soloFloat,showTabs}=presentation()) {
    const {views, activeId, mode, groups = [], activeGroupId} = state;
    const switched = lastGroupId !== activeGroupId;
    if (!split && !soloFloat && paneDrag) {
      clearDrop();
      paneDrag = null;
    }
    groupTabs.hidden = !groups.length;
    if (groups.length) {
      groupTabs.setAttribute('aria-label',say('窗口组','Window groups'));
      buildTabs(groupTabs,groups,activeGroupId,onGroupChange);
      if (switched) revealSelectedTab(groupTabs);
    }
    tabs.hidden = !showTabs;
    if (showTabs) {
      tabs.setAttribute('aria-label', say('工作台窗口', 'Workbench windows'));
      buildTabs(tabs, views.map(({id, name}) => ({id, name:name||say('选择文件','Choose a file')})), activeId, onFocus);
      if (lastActiveId !== activeId || switched) revealSelectedTab(tabs);
    }
    tiles.dataset.split = String(!!split);
    tiles.dataset.layout = mode;
    active.dataset.writingWindowPane = activeId ?? '';
    active.dataset.active = 'true';
    activeHeading.hidden = !!quick || (!split && !soloFloat && !activeView?.picker);
    activeGrip.hidden = !split && !soloFloat;
    const title = activeView?.name || (activeView?.picker?say('选择文件','Choose a file'):'');
    if (activeTitle.textContent !== title) activeTitle.textContent = activeTitle.title = title;
    active.setAttribute('aria-label', say('文档窗口', 'Document pane'));
    activePicker.update(activeId,!quick&&activeView?.picker);
    paper.hidden=!!(!quick&&activeView?.picker);
    const firstVisit = !groupLayers.has(activeGroupId);
    const layer = layers();
    const floatIds = views.filter(view=>!tiled.includes(view)).map(view=>view.id);
    layer.order = [...layer.order.filter(id=>floatIds.includes(id)),...floatIds.filter(id=>!layer.order.includes(id))];
    if ((firstVisit || !switched && lastActiveId !== activeId) && floatIds.includes(activeId)) raiseFloat(activeId);
    lastActiveId = activeId;
    lastGroupId = activeGroupId;

    if (quick) {
      if (!quickPane.isConnected) stage.append(quickPane);
      const [primary, reference] = sides[quick.position];
      quickPane.dataset.position = quick.position;
      setBounds(active, primary);
      setBounds(quickPane, reference);
      buildTabs(quickTabs, quick.files, quick.docId, onQuickSelect);
      quickTabs.setAttribute('aria-label', say('参考页面', 'Reference pages'));
      quickReference.setAttribute('aria-label', say('只读参考窗口', 'Read-only reference pane'));
      label(quickClose, say('关闭参考页组', 'Close reference pages'));
      renderReference(quickReference, quick.docId);
    } else {
      if (quickPane.isConnected) {
        quickPane.remove();
        clearReference(quickReference);
      }
      setBounds(active, whole);
    }

    const viewIds = new Set(views.map(view => view.id));
    for (const [id, entry] of references) {
      const removed = !viewIds.has(id);
      if (!split || id === activeId || removed) {
        release(entry);
        if (removed) references.delete(id);
      }
    }
    arranged = split ? tiled : [];
    updateFloat(active,activeGrip,activeDock,activeView,soloFloat || (split && !arranged.includes(activeView)));
    if (!split) {
      dividerDrag = null;
      positionTiled();
      return;
    }

    for (const view of views) {
      if (view.id === activeId) continue;
      const entry = references.get(view.id) ?? makeReference(view.id);
      if (!entry.node.isConnected) stage.append(entry.node);
      const title=view.name || say('选择文件','Choose a file');
      if (entry.title.textContent!==title) entry.title.textContent=entry.title.title=title;
      entry.reference.setAttribute('aria-label', say('文档窗口', 'Document pane'));
      updateFloat(entry.node,entry.grip,entry.dock,view,!arranged.includes(view));
      entry.picker.update(view.id,view.picker);
      entry.reference.hidden=!!view.picker;
      if (view.picker) {
        rememberScroll(entry);
        if (entry.docId) clearReference(entry.reference);
        entry.docId=null;
      } else updateReference(entry, view.docId);
    }
    positionTiled();
  }

  function makeDivider(key) {
    const node=document.createElement('div');
    node.className='writing-window-divider';
    node.setAttribute('role','separator');
    node.setAttribute('aria-valuemin',String(minimumRatio*100));
    node.setAttribute('aria-valuemax',String(maximumRatio*100));
    node.tabIndex=0;
    node.onkeydown=event=>{
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const {axis,ratio,path}=node.division;
      const vertical=axis==='vertical';
      const next={
        [vertical?'ArrowUp':'ArrowLeft']:ratio-.05,
        [vertical?'ArrowDown':'ArrowRight']:ratio+.05,
        Home:minimumRatio, End:maximumRatio,
      }[event.key];
      if (next===undefined) return;
      event.preventDefault();
      const limit = dividerLimits(key);
      const result = clamp(next,limit.min,limit.max);
      if (result !== ratio) onResize(result,path);
    };
    node.onpointerdown=event=>{
      if (event.button || !event.isPrimary || dividerDrag) return;
      const {axis,path,bounds,ratio}=node.division;
      const vertical=axis==='vertical';
      const size=vertical?stage.clientHeight*bounds.h:stage.clientWidth*bounds.w;
      if (!size) return;
      node.focus({preventScroll:true});
      node.setPointerCapture(event.pointerId);
      const limit = dividerLimits(key);
      dividerDrag={id:event.pointerId,key,path,size,vertical,at:vertical?event.clientY:event.clientX,start:ratio,ratio,...limit};
      event.preventDefault();
    };
    node.onpointermove=event=>{
      if (dividerDrag?.id!==event.pointerId) return;
      const {vertical,size,at,start,min,max}=dividerDrag;
      dividerDrag.ratio=clamp(start+((vertical?event.clientY:event.clientX)-at)/size,min,max);
      positionTiled();
    };
    node.onpointerup=event=>{
      if (dividerDrag?.id!==event.pointerId) return;
      const {ratio,start,path}=dividerDrag;
      dividerDrag=null;
      if (ratio !== start) onResize(ratio,path);
    };
    node.onpointercancel=node.onlostpointercapture=event=>{
      if (dividerDrag?.id!==event.pointerId) return;
      dividerDrag=null;
      positionTiled();
    };
    dividers.set(key,node);
    return node;
  }

  function dividerLimits(key) {
    const from = geometry(arranged,{key,ratio:minimumRatio}).bounds;
    const to = geometry(arranged,{key,ratio:maximumRatio}).bounds;
    const width = stage.clientWidth, height = stage.clientHeight, gutter = gap();
    let min = minimumRatio, max = maximumRatio;
    for (const [id,bounds] of from) {
      const a = tileSize(bounds,width,height,gutter);
      const b = tileSize(to.get(id),width,height,gutter);
      for (const direction of ['width','height']) {
        const change = b[direction] - a[direction];
        if (Math.abs(change)<0.01) continue;
        const edge = minimumRatio + (maximumRatio-minimumRatio)*(minimumTile[direction]-a[direction])/change;
        if (change>0) min = Math.max(min,edge);
        else max = Math.min(max,edge);
      }
    }
    return {min,max:Math.max(min,max)};
  }

  function clearDrop() {
    if (paneDrag) paneDrag.target = null;
    dockPreview.hidden = true;
  }

  function updateDrop(event,node) {
    const {clientX:x,clientY:y} = event;
    const hits = document.elementsFromPoint(x,y);
    const target = hits.map(hit=>hit.closest('[data-writing-window-pane]')).find(pane=>pane&&pane!==node);
    if (!stage.contains(hits[0]) || !target || !stage.contains(target) || target.dataset.floating === 'true') {
      clearDrop();
      return;
    }
    if (paneDrag.start) {
      const targetHeader = target.querySelector(':scope > header');
      const box = targetHeader?.getBoundingClientRect();
      if (!box || y<box.top || y>box.bottom || x<box.left || x>box.right) {
        clearDrop();
        return;
      }
    }
    if (target === paneDrag.target) return;
    const targetId = target.dataset.writingWindowPane;
    let docked = arranged;
    if (paneDrag.start) {
      docked = state.views.filter(view=>arranged.includes(view)||view.id===paneDrag.id);
    }
    const mode = state.mode === 'floating' ? 'master' : state.mode;
    const {bounds} = geometry(docked,null,mode);
    const box = bounds.get(targetId);
    if (!box || !tilesFit(bounds,stage.clientWidth,stage.clientHeight,gap())) {
      clearDrop();
      return;
    }
    paneDrag.target = target;
    dockPreview.textContent = paneDrag.start ? say('停靠到此处','Dock here') : say('交换窗口','Swap panes');
    setBounds(dockPreview,box,docked.length>1);
    dockPreview.hidden = false;
  }

  function bindHeading(heading, node) {
    const grip = heading.querySelector('.writing-window-grip');
    bindWindowMenu(heading,()=>heading,(_,anchor)=>{
      const id=node.dataset.writingWindowPane;
      if (!id) return;
      if (paneDrag?.id===id) {
        paneDrag.menuOpened=true;
        clearDrop();
      }
      onPaneMenu(id,anchor);
    });
    heading.addEventListener('keydown',event=>{
      if (event.key === 'Escape' && paneDrag?.id===node.dataset.writingWindowPane) {
        event.preventDefault();
        event.stopPropagation();
        const pointer = paneDrag.pointer;
        clearDrop();
        paneDrag = null;
        if (heading.hasPointerCapture(pointer)) heading.releasePointerCapture(pointer);
        render();
        return;
      }
      if (event.target!==heading || !['Enter',' '].includes(event.key)) return;
      event.preventDefault();
      const id=node.dataset.writingWindowPane;
      if (id) onFocus(id);
    });
    grip.onkeydown = event => {
      if (node.dataset.floating !== 'true' || event.altKey || event.ctrlKey || event.metaKey) return;
      const delta = {ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05]}[event.key];
      if (!delta) return;
      event.preventDefault();
      const id = node.dataset.writingWindowPane;
      const view = state.views.find(view=>view.id===id);
      if (!view) return;
      const {x, y} = positionFor(view);
      raiseFloat(id);
      onMoveFloat(id, {x: clamp(x + delta[0], 0, 1), y: clamp(y + delta[1], 0, 1)});
    };
    heading.onpointerdown = event => {
      if (paneDrag || event.button || !event.isPrimary || event.target.closest('button, select')) return;
      const id = node.dataset.writingWindowPane;
      if (!id) return;
      const floating = node.dataset.floating === 'true';
      const view = state.views.find(view=>view.id===id);
      if (!view) return;
      const start = floating && positionFor(view);
      paneDrag = {pointer: event.pointerId, id, x: event.clientX, y: event.clientY, start};
      heading.setPointerCapture(event.pointerId);
    };
    heading.onpointermove = event => {
      if (paneDrag?.pointer !== event.pointerId || paneDrag.menuOpened ||
          (tiles.dataset.split !== 'true' && node.dataset.floating !== 'true')) return;
      const dx = event.clientX - paneDrag.x;
      const dy = event.clientY - paneDrag.y;
      if (!paneDrag.moved && Math.hypot(dx, dy) < 7) return;
      paneDrag.moved = true;
      if (paneDrag.start) {
        const {width, height} = stage.getBoundingClientRect();
        if (!width || !height) return;
        paneDrag.position = {
          x: clamp(paneDrag.start.x + dx / (width * (1 - floatingSize.w)), 0, 1),
          y: clamp(paneDrag.start.y + dy / (height * (1 - floatingSize.h)), 0, 1),
        };
        setFloated(node, paneDrag.position);
      }
      updateDrop(event,node);
    };
    const end = event => {
      if (paneDrag?.pointer !== event.pointerId) return;
      if (paneDrag.moved && !paneDrag.menuOpened && event.type === 'pointerup') updateDrop(event,node);
      const {id, position, target, moved, menuOpened} = paneDrag;
      clearDrop();
      paneDrag = null;
      if (event.type === 'pointerup' && !menuOpened) {
        if (!moved) {
          if (state.activeId!==id) onFocus(id);
        } else {
          if (position&&target) return onDock(id,target.dataset.writingWindowPane);
          if (position) return onMoveFloat(id, position);
          if (target) return onSwap(id, target.dataset.writingWindowPane);
          const {x,y,width,height}=stage.getBoundingClientRect();
          const hit = document.elementFromPoint(event.clientX,event.clientY);
          if (width&&height&&hit&&stage.contains(hit)) return onFloat(id,{
            x:clamp((event.clientX-x-width*floatingSize.w*.5)/(width*(1-floatingSize.w)),0,1),
            y:clamp((event.clientY-y-18)/(height*(1-floatingSize.h)),0,1),
          });
        }
      }
      render();
    };
    heading.onpointerup = heading.onpointercancel = heading.onlostpointercapture = end;
  }

  bindHeading(activeHeading, active);
  stage.addEventListener('pointerdown',event=>{
    if (event.button || !event.isPrimary) return;
    const pane = event.target.closest('.writing-window-pane[data-floating=true]');
    if (pane) raiseFloat(pane.dataset.writingWindowPane);
  },true);
  stage.addEventListener('focusin',event=>{
    const pane = event.target.closest('.writing-window-pane[data-floating=true] > .writing-window-heading')?.parentElement;
    if (pane) raiseFloat(pane.dataset.writingWindowPane);
  });
  const observer = new ResizeObserver(([entry]) => {
    const {width,height} = entry.contentRect;
    const size = `${width}:${height}`;
    if (size===previousStageSize) return;
    previousStageSize = size;
    const win=document.defaultView;
    const handset=win.matchMedia('(pointer: coarse)').matches&&Math.min(win.screen.width,win.screen.height)<600;
    const next = width >= minimumTile.width && !handset;
    const changed = available !== next;
    available = next;
    const nextView = presentation();
    const oldSoloFloat = tiles.dataset.split !== 'true' && active.dataset.floating === 'true';
    if (paneDrag || dividerDrag) {
      clearDrop();
      paneDrag = dividerDrag = null;
      render(nextView);
    } else if (nextView.split !== (tiles.dataset.split === 'true') ||
        nextView.showTabs !== !tabs.hidden || nextView.soloFloat !== oldSoloFloat) {
      render(nextView);
    }
    if (changed) onAvailabilityChange(next);
  });
  observer.observe(tiles);
  render();

  return {
    update(next) {
      if (next.activeGroupId !== state.activeGroupId) {
        clearDrop();
        paneDrag = dividerDrag = null;
      }
      state = next;
      render();
    },
    floatPosition,
    paneMenuAnchor,
    groupMenuAnchor:id=>keyboardAnchor([...groupTabs.children].find(button=>button.dataset.windowTab===id)),
  };
}
