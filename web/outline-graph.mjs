import {outlineEdges,outlineEdgeGeometry,createOutlineEdge,updateOutlineEdge} from './outline-edges.mjs';
import {renderLargeOutlineGraph} from './outline-large-graph.mjs';
import {fitPlanningPlane} from './planning-viewport.mjs';
import {outlineNodeSize} from './outline-card.mjs';
import {bindPlane} from './gestures.mjs';
import {t,say} from './i18n.mjs';
import {outlinePositions} from './outline-layout.mjs';
import {relationDegrees,relationSize} from './outline-collections.mjs';
import {TAP_SLOP} from './tap-guard.mjs';
export {outlinePositions} from './outline-layout.mjs';
export function renderOutlineGraph(options){
  const {root,value,state,escape:esc,onSelect,onMove,onEdge,onRelation,onParent,onFold,markdown=text=>esc(text),relations=false}=options;
  if(Object.keys(value.nodes).length>200||value.edges.length>500)return renderLargeOutlineGraph(options);
  const positions=outlinePositions(value,relations?new Set():state.collapsed,relations?180:100),
    degrees=relations?relationDegrees(value):{},
    sizes=Object.fromEntries(Object.keys(positions).map(id=>[id,relations?relationSize(degrees[id]):outlineNodeSize(value.nodes[id])]));
  const detailText=text=>{
    const span=document.createElement('template');
    span.innerHTML=markdown(text||'');
    return span.content.textContent.trim();
  };
  state.plane||={x:0,y:0,scale:1};
  const plane=state.plane;
  root.innerHTML=`<div class="outline-plane ${relations?'relations-plane':''}" tabindex="0" aria-label="${t(relations?'关系画布':'大纲画布')}">
      <div class="outline-graph-stage">
        <svg class="outline-lines" width="1" height="1" >
          <defs>
            <marker id="outline-tip" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto-start-reverse">
              <path d="M0 0 8 4 0 8" fill="none" stroke="currentColor"/>
            </marker>
          </defs>
        </svg>${Object.entries(value.nodes).filter(([id])=>positions[id]).map(([id,n])=>`<div class="outline-graph-card ${relations?'relation-card':''}" data-card="${esc(id)}" data-degree="${degrees[id]||0}" style="left:${positions[id].x}px;top:${positions[id].y}px;width:${sizes[id].width}px;height:${sizes[id].height}px;--node-color:${esc(n.color||'var(--line)')}">
        <button data-node="${esc(id)}" aria-selected="${state.selected===id}">${relations?`<span class="relation-monogram" aria-hidden="true" data-user-content>${n.avatar?`<img src="${esc(n.avatar)}" alt="">`:esc([...n.title].slice(0,2).join(''))}</span>${n.role?`<span class="relation-role" data-user-content>${esc(n.role)}</span>`:''}`:''}${relations
    ?`<strong data-user-content>${esc(n.title)}</strong><span class="relation-degree">${say(`${degrees[id]||0} 个连接`,`${degrees[id]||0} connections`)}</span>`
    :`<strong class="outline-node-title" data-user-content>${esc(n.title)}</strong>
      <span class="outline-node-summary" data-user-content>${esc(n.summary||t('暂无概要'))}</span>
      <span class="outline-node-detail" data-user-content>${esc(detailText(n.detail)||t('暂无详情'))}</span>`}</button>
        <button data-edge-handle="${esc(id)}" aria-label="${t('拖出连线')}">＋</button>${!relations&&(n.children||[]).length
    ?`<button data-graph-fold="${esc(id)}" aria-label="${t(state.collapsed.has(id)?'展开':'折叠')}">${state.collapsed.has(id)?'＋':'−'}</button>`
    :''}</div>`).join('')}</div>${Object.keys(value.nodes).length?'':`<div class="planning-empty"><strong>${t(relations?'添加角色或对象，建立关系':'添加情节节点，建立大纲')}</strong></div>`}</div>`;
  const surface=root.querySelector('.outline-plane'),
    stage=root.querySelector('.outline-graph-stage'),
    svg=root.querySelector('svg'),
    paint=()=>stage.style.transform=`translate(${plane.x}px,${plane.y}px) scale(${plane.scale})`;
  surface.addEventListener(
    'focusin',
    e=>{
      const id=e.target.closest('[data-node]')?.dataset.node,p=positions[id],s=sizes[id];
      if(!p)return;
      const left=p.x*plane.scale+plane.x,top=p.y*plane.scale+plane.y;
      plane.x+=Math.min(0,surface.clientWidth-24-left-s.width*plane.scale)+Math.max(0,24-left);
      plane.y+=Math.min(0,surface.clientHeight-24-top-s.height*plane.scale)+Math.max(0,24-top);
      paint();
    });
  const edges=outlineEdges(value,relations),edgeViews=new Map();
  const lines=(changedId=null)=>{
    for(const edge of edges){
      if(changedId&&edge.from!==changedId&&edge.to!==changedId)continue;
      const geometry=outlineEdgeGeometry(edge,positions,sizes,relations);
      if(!geometry)continue;
      let group=edgeViews.get(edge);
      if(group)updateOutlineEdge(group,geometry);else{
        group=createOutlineEdge(svg,edge,geometry,relations,onRelation,onParent);
        edgeViews.set(edge,group);
        svg.append(group);
      }
    }
  };
  let drag=null,link=null,moved=false,suppress=false;
  surface.addEventListener(
    'pointerdown',
    e=>{
      if(e.button>0||e.isPrimary===false)return;
      const handle=e.target.closest('[data-edge-handle]'),node=e.target.closest('[data-node]');
      if(handle){
        link=handle.dataset.edgeHandle;
        surface.setPointerCapture(e.pointerId);
        e.preventDefault();
      }else if(node){
        const id=node.dataset.node;
        drag={id,x:e.clientX,y:e.clientY,origin:{...positions[id]}};
        moved=false;
        surface.setPointerCapture(e.pointerId);
      }
    });
  surface.addEventListener(
    'pointermove',
    e=>{
      if(!drag)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(Math.hypot(dx,dy)>TAP_SLOP)moved=true;
      if(!moved)return;
      positions[drag.id]={x:drag.origin.x+dx/plane.scale,y:drag.origin.y+dy/plane.scale};
      const card=root.querySelector(`[data-card="${CSS.escape(drag.id)}"]`);
      card.style.left=positions[drag.id].x+'px';
      card.style.top=positions[drag.id].y+'px';
      lines(drag.id);
    });
  surface.addEventListener(
    'pointerup',
    e=>{
      if(link){
        const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-card]')?.dataset.card;
        if(target&&target!==link)onEdge(link,target);
        link=null;
      }
      if(drag){
        const id=drag.id,position=positions[id];
        drag=null;
        if(moved){
          suppress=true;
          onMove(id,position);
        }else onSelect(id);
      }
    });
  const cancel=()=>{
    const changed=drag?.id;
    if(drag){
      positions[drag.id]=drag.origin;
      const card=root.querySelector(`[data-card="${CSS.escape(drag.id)}"]`);
      card.style.left=drag.origin.x+'px';
      card.style.top=drag.origin.y+'px';
    }
    drag=null;
    link=null;
    if(changed)lines(changed);
  };
  surface.addEventListener('pointercancel',cancel);
  surface.addEventListener('click',e=>{
    if(suppress){
      e.preventDefault();
      e.stopPropagation();
      suppress=false;
    }
  },true);
  bindPlane(surface,plane,paint,{canPan:e=>!e.target.closest('[data-card]'),onPinch:cancel});
  const fit=()=>{
    const ids=Object.keys(positions);
    if(!ids.length)return false;
    const minX=Math.min(...ids.map(id=>positions[id].x)),
      minY=Math.min(...ids.map(id=>positions[id].y)),
      maxX=Math.max(...ids.map(id=>positions[id].x+sizes[id].width)),
      maxY=Math.max(...ids.map(id=>positions[id].y+sizes[id].height));
    const next=fitPlanningPlane({x:minX,y:minY,width:maxX-minX,height:maxY-minY},surface.clientWidth,surface.clientHeight);
    if(!next)return false;
    Object.assign(plane,next);
    state.initialized=true;
    paint();
    return true;
  };
  root.graphFit=fit;
  root.graphInitialize=()=>{
    if(!state.initialized&&!state.selected)fit();
  };
  root.querySelectorAll('[data-graph-fold]').forEach(b=>b.onclick=()=>{
    const id=b.dataset.graphFold;
    state.collapsed.has(id)?state.collapsed.delete(id):state.collapsed.add(id);
    onFold?.();
  });
  lines();
  if(state.reveal&&positions[state.selected]){
    const p=positions[state.selected],s=sizes[state.selected];
    plane.x=Math.min(24,Math.max(surface.clientWidth-s.width*plane.scale-24,24))-p.x*plane.scale;
    plane.y=48-p.y*plane.scale;
    state.reveal=false;
  }
  paint();
  if(state.arrangeFrom&&!document.documentElement.classList.contains('vela-no-motion')&&!matchMedia('(prefers-reduced-motion: reduce)').matches)for(const card of root.querySelectorAll('[data-card]')){
    const from=state.arrangeFrom[card.dataset.card],to=positions[card.dataset.card];
    if(from&&to)card.animate([{transform:`translate(${from.x-to.x}px,${from.y-to.y}px)`},{transform:'translate(0,0)'}],{duration:280,easing:'cubic-bezier(.22,1,.36,1)'});
  }
  state.arrangeFrom=null;
}
