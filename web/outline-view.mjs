import {frameOutlinePanel} from './outline-panel.mjs';
import {bindRelationGlossary} from './outline-glossary-links.mjs';
import {parseOutline,outlineText} from './outline.mjs';
export {parseOutline,outlineText} from './outline.mjs';
import {renderPlanningSource} from './planning-source.mjs';
import {parentOf,moveNode,indentNode,addNode,removeNode} from './outline-tree.mjs';
import {outlineMode,relationValue,addRelationNode,connectRelation,removeRelationNode} from './outline-collections.mjs';
import {planningDefaults} from './planning-config.mjs';
import {bindOutlinePress} from './outline-press.mjs';
import {pinOutlinePositions,arrangeOutline,outlinePositions} from './outline-layout.mjs';
import {closePlanningPanel,cancelPlanningClose} from './planning-sheet.mjs';
import {mountPlanningUi} from './planning-ui.mjs';
import {renderOutlineGraph} from './outline-graph.mjs';
import {icon} from './icons.mjs';
import {t} from './i18n.mjs';
import {avatarFromFile,normalizeProfile,splitAliases,PROFILE_MAX} from './character-profile.mjs';
const pages=new Map(),viewState=()=>({selected:null,collapsed:new Set(),detailOpen:false});
export function selectOutlineNode(id,node,collection='outline'){
  const page=pages.get(id)||{views:{outline:viewState(),relations:viewState()}};
  page.requested=outlineMode(collection);
  page.views[page.requested].selected=node;
  page.views[page.requested].detailOpen=true;
  pages.set(id,page);
}
export function renderOutline(options){
  const {root,doc,escape:esc,onSave,markdown=text=>esc(text),config}=options;
  let value;
  try{
    value=options.getAnchorValue?.()||parseOutline(doc.text);
  }catch{
    return renderPlanningSource({...options,parse:parseOutline});
  }
  const settings=config?.outline||planningDefaults.outline,page=pages.get(doc.id)||{views:{outline:viewState(),relations:viewState()}};
  page.mode=page.requested||outlineMode(value.view||settings.defaultView);
  page.requested=null;
  pages.set(doc.id,page);
  root.className='planning-preview outline-preview';
  let state=page.views[page.mode],childButton;
  const active=()=>page.mode==='relations'?relationValue(value):value,
    pin=()=>pinOutlinePositions(active(),page.mode==='relations'?180:100),
    select=id=>{
      state.selected=id;
      state.detailOpen=true;
      details();
      childButton.disabled=page.mode==='relations'||!id;
      root.querySelectorAll('[data-node]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.node===id)));
      options.onContextChange?.();
    };
  const change=async fn=>{
    const before=structuredClone(value);
    try{
      fn();
      value.view=page.mode;
      const text=outlineText(value);
      await onSave(text);
      state.error='';
      render();
      return true;
    }catch(e){
      try{
        outlineText(value);
      }catch{
        for(const key of Object.keys(value))delete value[key];
        Object.assign(value,before);
      }
      state.error=t(e.message);
      render();
      return false;
    }
  };
  function create(child=false){
    return change(()=>{
      const data=active(),parent=child?state.selected:null;
      pin();
      const id=page.mode==='relations'?addRelationNode(data,t('新节点')):addNode(data,state.selected,{child,title:t('新节点')});
      if(parent&&data.nodes[parent]?.layout)data.nodes[id].layout={x:data.nodes[parent].layout.x+280,y:data.nodes[parent].layout.y+110};
      pin();
      state.selected=id;
      state.detailOpen=true;
      state.reveal=true;
      if(parent)state.collapsed.delete(parent);
    });
  }
  function render(){
    root.querySelector('.outline-graph')?.graphDispose?.();
    root.planningChromeDispose?.();
    const data=active();
    if(!data.nodes[state.selected])state.selected=null;
    root.innerHTML=`<div class="planning-surface">
        <header class="planning-toolbar">
          <div class="planning-primary">
            <button data-outline-mode="outline">${t('大纲')}</button>
            <button data-outline-mode="relations">${t('关系')}</button></div>
          <button class="planning-overflow" aria-label="${t('更多操作')}" aria-expanded="false">${icon('more')}</button>
          <div class="planning-menu" hidden>
            <div class="planning-menu-scroll">
              <button data-review>${t('待确认锚点')}</button></div>
          </div>
          <span class="planning-live" role="status" aria-live="polite">${esc(state.error||'')}</span></header>
        <div class="outline-body">
          <div class="outline-graph"></div>
          <aside class="outline-detail" hidden></aside>
        </div>
        <div class="planning-bottom-actions">
          <button data-add title="${t('添加节点')}">${icon('newFile')}<span>${t('添加节点')}</span></button>
          <button data-child title="${t('新建子节点')}">${icon('indent')}<span>${t('新建子节点')}</span></button>
          <button data-arrange title="${t('一键整理')}">${icon('arrange')}<span>${t('一键整理')}</span></button>
          <button data-outline-fit title="${t('适应全图')}">${icon('focus')}<span>${t('适应全图')}</span></button>
        </div></div>`;
    childButton=root.querySelector('[data-child]');
    childButton.disabled=page.mode==='relations'||!state.selected;
    root.querySelector('[data-add]').onclick=()=>create();
    childButton.onclick=()=>create(true);
    root.querySelector('[data-arrange]').onclick=()=>{
      state.arrangeFrom=outlinePositions(data,new Set(),page.mode==='relations'?180:100);
      return change(()=>arrangeOutline(data,page.mode==='relations'));
    };
    const graph=root.querySelector('.outline-graph');
    root.querySelector('[data-outline-fit]').onclick=()=>graph.graphFit?.();
    root.querySelectorAll('[data-outline-mode]').forEach(b=>{
      b.setAttribute('aria-pressed',String(page.mode===b.dataset.outlineMode));
      b.onclick=()=>change(()=>{
        page.mode=b.dataset.outlineMode;
        state=page.views[page.mode];
      });
    });
    renderOutlineGraph({
      root:graph,
      value:data,
      state,
      revision:doc.text,
      escape:esc,
      markdown,
      relations:page.mode==='relations',
      onSelect:id=>{
        if(state.selected===id&&state.detailOpen){
          state.detailOpen=false;
          details();
        }else select(id);
      },
      onMove:(id,layout)=>change(()=>{
        pin();
        data.nodes[id].layout={...data.nodes[id].layout,...layout};
      }),
      onEdge:(from,to)=>change(()=>{
        if(page.mode==='relations')connectRelation(data,from,to);else if(!data.edges.some(e=>e.from===from&&e.to===to))data.edges.push({id:'e-'+crypto.randomUUID(),from,to,label:'',style:'solid',direction:'forward'});
      }),
      onRelation:relation,
      onParent:id=>relation(id,true),
      onFold:render
    });
    bindOutlinePress(
      graph,
      data,
      settings.longPressMs,
      node=>{
        if(page.mode==='outline')options.onJump?.(node);else{
          const id=Object.keys(data.nodes).find(id=>data.nodes[id]===node);
          select(id);
          root.querySelector('[data-jump-term]')?.click();
        }
      },
      page.mode==='relations'?'跳转到术语库':'跳转到正文');
    graph.onkeydown=e=>{
      const node=e.target.closest('[data-node]');
      if(!node)return;
      const id=node.dataset.node;
      if(e.key==='Enter'){
        e.preventDefault();
        state.selected=id;
        create(e.ctrlKey||e.metaKey);
      }else if(e.key==='Tab'&&page.mode==='outline'){
        e.preventDefault();
        change(()=>indentNode(data,id,e.shiftKey));
      }else if(e.key==='Escape'){
        state.detailOpen=false;
        details();
      }
    };
    root.querySelector('[data-review]').onclick=()=>{
      const box=root.querySelector('.outline-detail');
      box.hidden=false;
      box.innerHTML=`<div class="outline-detail-surface">
          <button data-close-review>${t('关闭')}</button>
          <h3>${t('待确认锚点')}</h3>${Object.entries(data.nodes).flatMap(([id,n])=>(n.anchors||[]).filter(a=>a.needsReview||a.invalid).map(a=>`<button data-review-node="${esc(id)}">${esc(n.title)} · ${esc(a.label||a.path)}</button>`)).join('')}</div>`;
      box.querySelector('[data-close-review]').onclick=()=>{
        box.hidden=true;
      };
      box.querySelectorAll('[data-review-node]').forEach(b=>b.onclick=()=>select(b.dataset.reviewNode));
    };
    details();
    root.planningToggleDetails=()=>{
      if(!state.selected)state.selected=Object.keys(data.nodes)[0];
      state.detailOpen=!state.detailOpen;
      details();
    };
    root.planningApi={
      selection:()=>state.selected?{collection:page.mode==='relations'?'relations.nodes':'nodes',id:state.selected}:null,
      snapshot:()=>({fileId:doc.id,kind:'OUTLINE',value:structuredClone(value)}),
      navigate:({id,collection='nodes'}={})=>{
        const mode=['relations','relations.nodes'].includes(collection)?'relations':'outline';
        if(!(mode==='relations'?value.relations?.nodes:value.nodes)?.[id])throw Error(t('节点不存在。'));
        page.mode=mode;
        state=page.views[mode];
        state.selected=id;
        state.detailOpen=true;
        state.reveal=true;
        state.collapsed.clear();
        render();
        options.onContextChange?.();
        return true;
      },
      apply:async(next,expected)=>{
        if(doc.text!==expected)throw Error(t('大纲已变化，请重新读取。'));
        const parsed=parseOutline(next);
        await onSave(outlineText(parsed));
        value=parsed;
        render();
        options.onContextChange?.();
        return true;
      }
    };
    mountPlanningUi(options,root,'OUTLINE',value);
    options.onContextChange?.();
    graph.graphInitialize?.();
    root.planningDispose=()=>{
      root.planningApi=null;
      graph.graphDispose?.();
      root.planningChromeDispose?.();
    };
  }
  function relation(id,tree=false){
    const data=active(),edge=tree?(data.nodes[id]?.parentEdge||{}):data.edges.find(e=>e.id===id);
    if(!edge)return;
    const box=root.querySelector('.outline-detail'),key=(tree?'parent:':'edge:')+id;
    if(box.dataset.edge===key&&box.querySelector('[data-close-edge]')){
      box.hidden=!box.hidden;
      return;
    }
    box.dataset.edge=key;
    cancelPlanningClose(box);
    box.hidden=false;
    box.innerHTML=`<div class="outline-detail-surface">
        <button data-close-edge>${t('关闭')}</button>
        <form>
          <label>${t('关系标签')}<input name="label" value="${esc(edge.label||'')}"></label>
          <label>${t('箭头方向')}<select name="direction">${[['none','无方向'],['forward','起点到终点'],['backward','终点到起点'],['both','双向']].map(([v,l])=>`<option value="${v}" ${(edge.direction||(page.mode==='relations'?'none':'forward'))===v?'selected':''}>${t(l)}</option>`).join('')}</select></label>
          <label>${t('线型')}<select name="style">
              <option value="solid">${t('实线')}</option>
              <option value="dashed" ${edge.style==='dashed'?'selected':''}>${t('虚线')}</option>${edge.style&&!['solid','dashed'].includes(edge.style)?`<option selected value="${esc(edge.style)}">${esc(edge.style)}</option>`:''}</select></label>
          <label>${t('箭头描述')}<textarea name="description" rows="5">${esc(edge.description||'')}</textarea></label>
          <div class="outline-markdown">${markdown(edge.description||'')}</div>
          <button type="submit" class="primary">${t('保存关系')}</button>
          <button type="button" data-remove-edge>${t('删除关系')}</button></form>
      </div>`;
    frameOutlinePanel(box,t('连线详情'));
    box.querySelector('[data-close-edge]').onclick=()=>{
      box.hidden=true;
    };
    const f=box.querySelector('form');
    f.onsubmit=e=>{
      e.preventDefault();
      change(()=>{
        const target=tree?(data.nodes[id].parentEdge||={}):edge;
        for(const k of ['label','style','description','direction'])target[k]=f.elements[k].value;
      });
    };
    box.querySelector('[data-remove-edge]').onclick=()=>change(()=>{
      if(tree){
        pin();
        moveNode(data,id,null);
      }else data.edges=data.edges.filter(e=>e.id!==id);
    });
  }
  function details(){
    const data=active(),box=root.querySelector('.outline-detail'),id=state.selected,n=data.nodes[id];
    delete box.dataset.edge;
    cancelPlanningClose(box);
    box.hidden=!n||!state.detailOpen;
    if(!n||!state.detailOpen)return;
    const fields=['title','summary','detail','status','color','tags','role','aliases','profile','avatar'],
      base=JSON.stringify(Object.fromEntries(fields.map(k=>[k,n[k]]))),
      key=doc.id+'/'+page.mode+'/'+id,
      draft=options.nodeDrafts?.[key]||(page.mode==='outline'?options.nodeDrafts?.[doc.id+'/'+id]:null),
      shown=draft?.base===base?{...n,...draft.fields}:n,
      blocked=new Set([id]),
      todo=[id];
    while(todo.length)for(const child of data.nodes[todo.pop()]?.children||[]){
      blocked.add(child);
      todo.push(child);
    }
    let avatarValue=shown.avatar||'';
    const profileItems=Array.isArray(shown.profile)&&shown.profile.length?shown.profile:[{label:'',value:''}],
      characterProfile=page.mode==='relations'?`<section class="character-profile" aria-label="${t('人物档案')}">
          <div class="character-profile-head">
            <span class="character-avatar" data-avatar-preview>${shown.avatar?`<img src="${esc(shown.avatar)}" alt="${t('头像')}">`:`<b data-user-content>${esc([...shown.title].slice(0,2).join(''))}</b>`}</span>
            <div class="character-profile-actions">
              <label class="character-avatar-pick">${t(shown.avatar?'更换头像':'添加头像')}<input type="file" accept="image/png,image/jpeg,image/webp" data-avatar aria-label="${t(shown.avatar?'更换头像':'添加头像')}"></label>
              ${shown.avatar?`<button type="button" data-avatar-clear>${t('移除头像')}</button>`:''}
              <small data-avatar-status role="status" aria-live="polite"></small>
            </div>
          </div>
          <label>${t('身份')}<input name="role" value="${esc(shown.role||'')}" placeholder="${t('例如：主角、反派')}"></label>
          <label>${t('别名')}<input name="aliases" value="${esc((shown.aliases||[]).join('，'))}" placeholder="${t('多个别名用逗号分隔')}"></label>
          <h3>${t('自定义条目')}</h3>
          <div class="character-entries" data-character-entries>${profileItems.map(item=>`<div class="character-entry" data-profile-row>
              <input data-entry-label value="${esc(item.label||'')}" placeholder="${t('标签')}" aria-label="${t('标签')}">
              <input data-entry-value value="${esc(item.value||'')}" placeholder="${t('说明')}" aria-label="${t('说明')}">
              <button type="button" data-remove-entry aria-label="${t('删除条目')}">×</button></div>`).join('')}</div>
          <button type="button" data-add-entry ${profileItems.length>=PROFILE_MAX?'disabled':''}>${t('添加条目')}</button>
        </section>`:'';
    box.innerHTML=`<div class="outline-detail-surface">
        <button data-close>${t('关闭')}</button>
        <form>
          <label>${t('标题')}<input name="title" value="${esc(shown.title)}"></label>${characterProfile}
          <label>${t('概要')}<textarea name="summary" rows="2">${esc(shown.summary||'')}</textarea></label>
          <label>${t('详情')}<textarea name="detail" rows="6">${esc(shown.detail||'')}</textarea></label>
          <div class="outline-markdown">${markdown(shown.detail||'')}</div>${page.mode==='outline'
      ?`<label>${t('父节点')}<select name="parent">
            <option value="">${t('顶层节点')}</option>${Object.entries(data.nodes).filter(([key])=>!blocked.has(key)).map(([key,node])=>`<option value="${esc(key)}" ${parentOf(data,id)===key?'selected':''}>${esc(node.title)}</option>`).join('')}</select></label>`
      :''}<label>${t('状态')}<select name="status">
              <option value="">${t('未设置')}</option>${[...(settings.statuses||[]),...(n.status&&!settings.statuses?.some(s=>s.id===n.status)?[{id:n.status,label:n.status}]:[])].map(s=>`<option value="${esc(s.id)}" ${shown.status===s.id?'selected':''}>${esc(t(s.label))}</option>`).join('')}</select></label>
          <label>${t('标签')}<input name="tags" value="${esc((shown.tags||[]).join('，'))}"></label>
          <label>${t('颜色')}<input name="color" value="${esc(shown.color||'')}" placeholder="#c0504d"></label>${page.mode==='relations'
      ?`<button type="button" data-jump-term>${t('跳转到术语库')}</button>
        <h3>${t('术语库锚点')}</h3>
        <div class="relation-glossary-links"></div>${n.anchors?.length
        ?`<details><summary>${t('旧正文锚点')}</summary><button type="button" data-jump>${t('跳转到正文')}</button>${n.anchors.map(a=>`<p>${esc(a.label||a.path)}</p>`).join('')}</details>`
        :''}`
      :`<button type="button" data-jump>${t('跳转到正文')}</button>
        <h3>${t('锚点')}</h3>
        <div class="outline-anchors">${(n.anchors||[]).map(a=>`<p>${esc(a.label||a.path)}${a.needsReview?' · '+t('待确认锚点'):''}${a.invalid?' · '+t('文件不存在'):''}</p>`).join('')}</div>`} <button type="submit" class="primary">${t('保存节点')}</button>
          <button type="button" data-delete>${t(page.mode==='relations'?'删除节点':'删除节点及子节点')}</button></form>
      </div>`;
    frameOutlinePanel(box,t('节点详情'));
    box.querySelector('[data-close]').onclick=()=>{
      state.detailOpen=false;
      closePlanningPanel(box,()=>{
        box.hidden=true;
        box.getAnimations().forEach(a=>a.cancel());
      });
    };
    if(box.querySelector('[data-jump]'))box.querySelector('[data-jump]').onclick=()=>options.onJump?.(n);
    if(page.mode==='relations')box.querySelector('[data-jump-term]').onclick=bindRelationGlossary({root,node:n,options,change,escape:esc});
    const form=box.querySelector('form'),
      profileRows=()=>[...box.querySelectorAll('[data-profile-row]')].map(row=>({label:row.querySelector('[data-entry-label]')?.value||'',value:row.querySelector('[data-entry-value]')?.value||''})),
      collectFields=()=>({
        title:form.elements.title.value,
        summary:form.elements.summary.value,
        detail:form.elements.detail.value,
        status:form.elements.status.value,
        color:form.elements.color.value,
        tags:form.elements.tags.value.split(/[,，]/).map(s=>s.trim()).filter(Boolean),
        role:form.elements.role?.value||'',
        aliases:splitAliases(form.elements.aliases?.value||''),
        avatar:avatarValue,
        profile:normalizeProfile(profileRows())
      }),
      saveDraft=()=>{
        if(!options.nodeDrafts)return;
        options.nodeDrafts[key]={base,fields:collectFields()};
        options.onDraftChange?.();
      };
    form.oninput=saveDraft;
    const bindEntry=button=>{
        button.onclick=()=>{
          button.closest('[data-profile-row]')?.remove();
          updateAddEntry();
          saveDraft();
        };
      },
      updateAddEntry=()=>{
        const button=box.querySelector('[data-add-entry]');
        if(button)button.disabled=box.querySelectorAll('[data-profile-row]').length>=PROFILE_MAX;
      },
      addEntry=()=>{
        if(box.querySelectorAll('[data-profile-row]').length>=PROFILE_MAX)return;
        const row=document.createElement('div');
        row.className='character-entry';
        row.dataset.profileRow='';
        row.innerHTML=`<input data-entry-label placeholder="${t('标签')}" aria-label="${t('标签')}"><input data-entry-value placeholder="${t('说明')}" aria-label="${t('说明')}"><button type="button" data-remove-entry aria-label="${t('删除条目')}">×</button>`;
        box.querySelector('[data-character-entries]').append(row);
        bindEntry(row.querySelector('[data-remove-entry]'));
        updateAddEntry();
        saveDraft();
      };
    box.querySelectorAll('[data-remove-entry]').forEach(bindEntry);
    const addEntryButton=box.querySelector('[data-add-entry]');
    if(addEntryButton)addEntryButton.onclick=addEntry;
    const avatarInput=box.querySelector('[data-avatar]');
    if(avatarInput)avatarInput.onchange=async()=>{
      const file=avatarInput.files?.[0],status=box.querySelector('[data-avatar-status]');
      if(!file)return;
      if(status)status.textContent=t('正在处理图片…');
      try{
        avatarValue=await avatarFromFile(file);
        saveDraft();
        if(state.selected===id)details();
      }catch(error){
        if(status)status.textContent=t(error.message);
      }
    };
    const avatarClear=box.querySelector('[data-avatar-clear]');
    if(avatarClear)avatarClear.onclick=()=>{
      avatarValue='';
      saveDraft();
      details();
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      const saved=await change(()=>{
        for(const field of ['title','summary','detail','status','color'])n[field]=form.elements[field].value;
        n.tags=form.elements.tags.value.split(/[,，]/).map(s=>s.trim()).filter(Boolean);
        if(page.mode==='relations'){
          n.role=form.elements.role.value.trim();
          n.aliases=splitAliases(form.elements.aliases.value);
          const profile=normalizeProfile(profileRows());
          if(!n.role)delete n.role;
          if(!n.aliases.length)delete n.aliases;
          if(profile.length)n.profile=profile;else delete n.profile;
          if(avatarValue)n.avatar=avatarValue;else delete n.avatar;
        }
        if(page.mode==='outline'&&parentOf(data,id)!==(form.elements.parent.value||undefined))moveNode(data,id,form.elements.parent.value||null);
      });
      if(saved){
        delete options.nodeDrafts?.[key];
        if(page.mode==='outline')delete options.nodeDrafts?.[doc.id+'/'+id];
        options.onDraftChange?.();
      }
    };
    box.querySelector('[data-delete]').onclick=e=>{
      if(!e.target.dataset.confirm){
        e.target.dataset.confirm='1';
        e.target.textContent=t('确认删除');
        return;
      }
      change(()=>{
        page.mode==='relations'?removeRelationNode(data,id):removeNode(data,id);
        state.selected=null;
      });
    };
  }
  render();
}
