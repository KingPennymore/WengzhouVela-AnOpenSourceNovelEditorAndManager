import {t} from './i18n.mjs';
import {menuKey} from './menu-controller.mjs';
export function mountPlanningChrome(root){
  root.planningChromeDispose?.();
  const bar=root.querySelector('.planning-toolbar'),
    primary=bar.querySelector('.planning-primary'),
    more=bar.querySelector('.planning-overflow'),
    menu=bar.querySelector('.planning-menu'),
    list=menu.firstElementChild,
    bottom=root.querySelector('.planning-bottom-actions'),
    bottomHome=bottom?.parentElement,
    buttons=[...primary.children],
    anchor=root.ownerDocument.getElementById('quick-git'),
    pane=root.closest('.writing-window-pane'),
    stage=pane?.closest('.writing-window-stage'),
    paneTabs=stage?.parentElement.querySelector(':scope > [data-writing-window-tabs]'),
    slots=[...root.querySelectorAll('[data-planning-slot="planning-bottom"]')];
  let disposed=false,frame=0;
  const map=bar.classList.contains('map-toolbar');
  const csv=bar.classList.contains('csv-toolbar');
  const mirror=pane?.classList.contains('writing-window-inactive');
  bar.classList.toggle('outline-toolbar',!map);
  primary.setAttribute('role','group');
  primary.setAttribute('aria-label',t(map?'地图工具':'视图切换'));
  const group=title=>{
    const box=document.createElement('div');
    box.className='planning-menu-group';
    box.setAttribute('role','group');
    box.setAttribute('aria-label',t(title));
    const heading=document.createElement('div');
    heading.className='toolbar-menu-heading';
    heading.textContent=t(title);
    box.append(heading);
    list.append(box);
    return box;
  };
  const original=[...list.children],overflow=group(map?t('绘图工具'):t('视图切换'));
  overflow.hidden=true;
  const groups=map
    ?[[t('导航与侧栏'),'[data-info-directory],[data-info-labels]'],[t('地图显示'),'[data-hide-points],[data-show-grid]'],[t('导出'),'[data-export-map]'],[t('删除范围'),'[data-delete-scope]']]
    :[[t('大纲操作'),'[data-review]']];
  for(const [title,selector] of groups){
    const box=group(title);
    for(const button of original.filter(el=>el.matches(selector)))box.append(button);
  }
  for(const node of original)if(node.parentElement===list){
    const box=group(t('扩展功能'));
    box.append(node);
  }
  const placeBottom=()=>{
    if(!bottom||disposed)return;
    const grouped=pane?.dataset.floating==='true'||(paneTabs&&!paneTabs.hidden)||
      !!stage?.querySelector(':scope > .writing-window-pane:not(.writing-window-active)');
    // A mounted mirror must never replace the current document's shell shortcuts.
    const local=!anchor?.isConnected||mirror||(!csv&&grouped);
    root.classList.toggle('planning-local-toolbars',local);
    bottom.classList.toggle('planning-local-actions',local);
    bottom.classList.toggle('planning-quick-actions',!local);
    if(local){
      if(bottom.parentElement!==bottomHome)bottomHome.append(bottom);
    }else if(bottom.parentElement!==anchor.parentElement){
      anchor.before(bottom);
    }
    root.planningBottomActions=local?null:bottom;
  };
  if(bottom){
    bottom.setAttribute('role','group');
    bottom.setAttribute('aria-label',t('快捷操作'));
    for(const slot of slots)bottom.append(slot);
  }
  const paneObserver=new MutationObserver(()=>{placeBottom();schedule();});
  if(stage&&!mirror&&!csv){
    paneObserver.observe(stage,{childList:true});
    paneObserver.observe(pane,{attributes:true,attributeFilter:['data-floating']});
    if(paneTabs)paneObserver.observe(paneTabs,{attributes:true,attributeFilter:['hidden']});
  }
  const close=()=>{
    menu.hidden=true;
    more.setAttribute('aria-expanded','false');
  };
  const resize=()=>{
    frame=0;
    if(disposed)return;
    if(map)bar.classList.toggle('planning-toolbar-compact',
      root.classList.contains('planning-local-toolbars')&&bar.clientWidth<620);
    for(const b of buttons)primary.append(b);
    if(map)more.style.flexBasis='44px';
    for(let i=buttons.length-1;i>=0&&primary.scrollWidth>primary.clientWidth+1;i--)overflow.insertBefore(buttons[i],overflow.children[1]||null);
    overflow.hidden=overflow.children.length===1;
    if(map){
      bar.style.setProperty('--map-slots',String(1+[...primary.children].filter(b=>b.getClientRects().length>0).length));
      more.style.removeProperty('flex-basis');
    }
  };
  const schedule=()=>{
    if(!frame&&!disposed)frame=requestAnimationFrame(resize);
  };
  root.planningRefreshTools=schedule;
  const observer=new ResizeObserver(schedule);
  observer.observe(bar);
  const items=()=>[...menu.querySelectorAll('button:not(:disabled)')].filter(b=>!b.closest('[hidden]')&&b.getClientRects().length);
  more.onclick=()=>{
    menu.hidden=!menu.hidden;
    more.setAttribute('aria-expanded',String(!menu.hidden));
    if(!menu.hidden)items()[0]?.focus();
  };
  menu.addEventListener('click',e=>{
    if(e.target.closest('button'))close();
  });
  const outside=e=>{
    if(!menu.hidden&&!menu.contains(e.target)&&!more.contains(e.target))close();
  };
  const keys=e=>{
    if(!menu.hidden)menuKey(e,items(),{close,returnFocus:more});
  };
  document.addEventListener('pointerdown',outside);
  menu.addEventListener('keydown',keys);
  more.title=t('更多操作');
  placeBottom();
  resize();
  root.planningChromeDispose=()=>{
    disposed=true;
    observer.disconnect();
    paneObserver.disconnect();
    cancelAnimationFrame(frame);
    document.removeEventListener('pointerdown',outside);
    menu.removeEventListener('keydown',keys);
    bottom?.remove();
    root.classList.remove('planning-local-toolbars');
    root.planningBottomActions=null;
    root.planningRefreshTools=null;
    root.planningChromeDispose=null;
  };
}
