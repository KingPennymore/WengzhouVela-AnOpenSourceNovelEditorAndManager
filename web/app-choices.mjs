import {scrollParent,TAP_SLOP} from './tap-guard.mjs';
import {t} from './i18n.mjs';
import {overlayViewport,clampOverlay} from './overlay-layout.mjs';
export function bindAppChoices(){
  const bound=new WeakSet();
  let current=null;
  const close=({restore=false}={})=>{
    if(!current)return false;
    const {menu,control}=current;
    current=null;
    menu.remove();
    control.setAttribute('aria-expanded','false');
    control.removeAttribute('aria-controls');
    if(restore&&control.isConnected)control.focus({preventScroll:true});
    return true;
  },
    pick=(control,value)=>{
      close();
      control.value=value;
      control.dispatchEvent(new Event('input',{bubbles:true}));
      control.dispatchEvent(new Event('change',{bubbles:true}));
      if(control.isConnected)control.focus({preventScroll:true});
    };
  function position(){
    if(!current)return;
    const {control,menu}=current;
    const viewport=overlayViewport(document),
      rect=control.getBoundingClientRect(),
      width=Math.max(0,Math.min(Math.max(rect.width,240),viewport.right-viewport.left)),
      below=viewport.bottom-rect.bottom-6,
      above=Math.min(rect.top,viewport.bottom)-viewport.top-6,
      down=below>=Math.min(240,above),
      height=Math.max(0,Math.min(360,viewport.bottom-viewport.top,Math.max(60,down?below:above)));
    menu.style.width=width+'px';
    menu.style.maxHeight=height+'px';
    menu.style.left=clampOverlay(rect.left,viewport.left,viewport.right-width)+'px';
    const actualHeight=menu.getBoundingClientRect().height;
    menu.style.top=clampOverlay(down?rect.bottom+6:rect.top-actualHeight-6,viewport.top,viewport.bottom-actualHeight)+'px';
  }
  function bind(control){
    if(bound.has(control))return;
    bound.add(control);
    control.addEventListener('touchstart',e=>e.preventDefault(),{passive:false});
    control.addEventListener('mousedown',e=>e.preventDefault());
  }
  function open(control){
    bind(control);
    if(control.disabled||current?.control===control)return;
    close();
    const menu=document.createElement('div'),surface=document.createElement('div'),list=document.createElement('div'),id='app-choice-'+crypto.randomUUID();
    menu.className='app-choice-menu';
    menu.id=id;
    menu.setAttribute('role','dialog');
    menu.setAttribute('aria-label',control.getAttribute('aria-label')||[...(control.labels?.[0]?.childNodes||[])].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim()||t('选择'));
    surface.className='app-choice-surface';
    list.className='app-choice-list';
    menu.append(surface);
    surface.append(list);
    (control.closest('dialog[open]')||document.body).append(menu);
    current={menu,control};
    control.setAttribute('aria-expanded','true');
    control.setAttribute('aria-controls',id);
    if(control.tagName==='SELECT'){
      list.setAttribute('role','listbox');
      list.setAttribute('aria-multiselectable',String(control.multiple));
      const options=[...control.options],search=document.createElement('input');
      search.type='search';
      search.placeholder=t('搜索选项…');
      search.setAttribute('aria-label',t('搜索选项…'));
      if(options.length>10)surface.prepend(search);
      const render=()=>{
        list.replaceChildren();
        let group='';
        const matching=options.filter(o=>!o.hidden&&o.textContent.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()));
        for(const option of matching.slice(0,100)){
          const title=option.parentElement.tagName==='OPTGROUP'?option.parentElement.label:'';
          if(title&&title!==group){
            const h=document.createElement('strong');
            h.textContent=title;
            h.className='app-choice-group';
            list.append(h);
            group=title;
          }
          const b=document.createElement('button');
          b.type='button';
          b.textContent=option.textContent;
          b.setAttribute('data-user-content','');
          b.dataset.value=option.value;
          b.disabled=option.disabled||option.parentElement.disabled;
          b.setAttribute('role','option');
          b.setAttribute('aria-selected',String(option.selected));
          b.onclick=()=>{
            if(control.multiple){
              option.selected=!option.selected;
              control.dispatchEvent(new Event('input',{bubbles:true}));
              control.dispatchEvent(new Event('change',{bubbles:true}));
              if(current?.menu===menu){
                render();
                [...list.querySelectorAll('button')].find(b=>b.dataset.value===option.value)?.focus({preventScroll:true});
              }
            }else pick(control,option.value);
          };
          list.append(b);
        }
        if(!matching.length){
          const p=document.createElement('p');
          p.textContent=t('没有匹配的选项');
          list.append(p);
        }
        if(matching.length>100){
          const p=document.createElement('p');
          p.textContent=t('请搜索以显示更多选项');
          list.append(p);
        }
      };
      search.oninput=()=>{
        render();
        position();
      };
      render();
      if(control.multiple){
        const done=document.createElement('button');
        done.type='button';
        done.textContent=t('确定');
        done.onclick=()=>{
          close();
          control.focus({preventScroll:true});
        };
        surface.append(done);
      }
      queueMicrotask(()=>{
        if(current?.menu!==menu)return;
        (options.length>10&&!matchMedia('(pointer: coarse)').matches
          ?search
          :list.querySelector('[aria-selected=true]:not([disabled])')||list.querySelector('button:not([disabled])'))?.focus({preventScroll:true});
      });
    }else{
      const text=document.createElement('input');
      text.type='text';
      text.value=control.value;
      text.maxLength=7;
      text.setAttribute('aria-label',t('颜色'));
      const palette=document.createElement('div');
      palette.className='app-choice-colors';
      for(const color of ['#c0504d','#c00000','#d9a400','#3a9d5d','#4a7fb5','#1f4e9c','#8a7a66','#999999','#ffffff','#000000']){
        const b=document.createElement('button');
        b.type='button';
        b.style.backgroundColor=color;
        b.setAttribute('aria-label',color);
        b.onclick=()=>pick(control,color);
        palette.append(b);
      }
      const apply=document.createElement('button');
      apply.type='button';
      apply.textContent=t('确定');
      const update=()=>apply.disabled=!/^#[\da-f]{6}$/i.test(text.value);
      text.oninput=update;
      apply.onclick=()=>pick(control,text.value);
      text.onkeydown=e=>{
        if(e.key==='Enter'&&!apply.disabled)apply.click();
      };
      list.append(text,palette,apply);
      update();
      queueMicrotask(()=>text.focus({preventScroll:true}));
    }
    position();
    menu.onkeydown=e=>{
      const buttons=[...list.querySelectorAll('button:not([disabled])')];
      if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&buttons.length){
        e.preventDefault();
        const i=buttons.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
        buttons[next].focus();
      }
      if(e.key==='Tab'){
        const items=[...menu.querySelectorAll('input,button:not([disabled])')],i=items.indexOf(document.activeElement);
        e.preventDefault();
        items[(i+(e.shiftKey?-1:1)+items.length)%items.length]?.focus();
      }
    };
  }
  const target=e=>e.target.closest?.('select,input[type=color]'),toggle=c=>current?.control===c?close():open(c);
  let press=null;
  document.addEventListener(
    'pointerdown',
    e=>{
      const c=target(e);
      press=null;
      if(c&&e.button===0&&!c.disabled){
        bind(c);
        e.preventDefault();
        const scroll=e.pointerType==='touch'?scrollParent(c):null;
        press={control:c,id:e.pointerId,x:e.clientX,y:e.clientY,scroll,top:scroll?.scrollTop,moved:false};
        c.setPointerCapture(e.pointerId);
      }else if(current&&!current.menu.contains(e.target)&&e.target!==current.control)close();
    },
    true);
  document.addEventListener('pointermove',e=>{
    if(press?.id!==e.pointerId)return;
    const dx=e.clientX-press.x,dy=e.clientY-press.y;
    if(Math.hypot(dx,dy)>TAP_SLOP)press.moved=true;
    if(press.moved&&press.scroll)press.scroll.scrollTop=press.top-dy;
  },true);
  document.addEventListener('pointerup',e=>{
    if(press?.id!==e.pointerId)return;
    const p=press;
    press=null;
    if(!p.moved&&p.control.isConnected)toggle(p.control);
  },true);
  document.addEventListener('pointercancel',()=>{
    press=null;
  },true);
  document.addEventListener('click',e=>{
    const c=target(e);
    if(c&&!c.disabled){
      e.preventDefault();
      if(e.detail===0)toggle(c);
    }
  },true);
  document.addEventListener(
    'keydown',
    e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'&&current&&(current.control===e.target||current.menu.contains(e.target))){
        e.preventDefault();
        e.stopImmediatePropagation();
        close({restore:true});
        return;
      }
      const c=target(e);
      if(!c||c.disabled)return;
      if(['Enter',' ','F4'].includes(e.key)){
        e.preventDefault();
        toggle(c);
      }else if(['ArrowDown','ArrowUp'].includes(e.key)){
        e.preventDefault();
        open(c);
      }
    },
    true);
  const reposition=()=>{
    position();
    requestAnimationFrame(position);
  };
  window.addEventListener('resize',reposition);
  window.addEventListener('wenzhouViewport',reposition);
  window.visualViewport?.addEventListener('resize',reposition);
  document.addEventListener('scroll',e=>{
    if(current&&!current.menu.contains(e.target))position();
  },true);
  new MutationObserver(()=>{
    if(current&&(!current.control.isConnected||current.control.disabled||!current.control.getClientRects().length))close();
  }).observe(document.body,{childList:true,subtree:true});
  return close;
}
