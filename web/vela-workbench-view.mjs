import {say} from './i18n.mjs';
import {
  readWorkbench, withWorkbench, WORKBENCH_EXTENSION, WORKBENCH_LAYOUTS, WORKBENCH_PANE_LIMIT,
} from './workbench-config.mjs';

export function workbenchPageHtml(config,escape){
  const source=config.extensions?.[WORKBENCH_EXTENSION];
  const options=[
    say('主从平铺','Master and stack'),
    say('递归平铺','Dwindle'),
    say('网格','Grid'),
    say('标签','Tabs'),
    say('浮动','Floating'),
  ];
  return `<div class="vela-page vela-workbench-grid" data-page="workbench" hidden>
    <section class="vela-card">
      <h3>${say('参考页手势','Reference pane gesture')}</h3>
      <label class="checkbox"><input type="checkbox" data-workbench-gesture>${say('允许蛇行手势','Enable serpentine gesture')}</label>
      <label>${say('手势灵敏度','Gesture sensitivity')}<input type="range" min="0" max="1" step="0.1" data-workbench-sensitivity></label>
    </section>
    ${config.kind==='global'?'':`<section class="vela-card">
      <h3>${say('参考页组','Reference groups')}</h3>
      <div class="vela-layout-fields">
        <label>${say('上半屏 / 左半屏','Top / left half')}<select data-workbench-slot="leading"></select></label>
        <label>${say('下半屏 / 右半屏','Bottom / right half')}<select data-workbench-slot="trailing"></select></label>
        <label>${say('临时工作台','Temporary workbench')}<select data-workbench-temporary></select></label>
      </div>
      <label>${say('添加文件到页面组','Add a file to a group')}<select data-workbench-edit-group></select></label>
      <label>${say('新页面组 ID','New group ID')}<input data-workbench-new-group maxlength="80" placeholder="reference"></label>
      <label>${say('文件','File')}<select data-workbench-file data-user-content></select></label>
      <button type="button" class="secondary" data-workbench-add-page>${say('添加到页面组','Add to group')}</button>
    </section>
    <section class="vela-card">
      <h3>${say('窗口预设','Window presets')}</h3>
      <label>${say('启动时打开','Open on entry')}<select data-workbench-startup></select></label>
      <label class="checkbox"><input type="checkbox" data-workbench-resume>${say('优先恢复上次窗口','Prefer restoring the previous windows')}</label>
      <label>${say('预设名称','Preset name')}<input data-workbench-preset-name maxlength="160"></label>
      <div class="vela-layout-fields">
        <label>${say('预设布局','Preset layout')}<select data-workbench-preset-layout>${WORKBENCH_LAYOUTS.map((layout,index)=>`<option value="${layout}">${options[index]}</option>`).join('')}</select></label>
        <label>${say('作为窗口的页面组','Group to arrange into windows')}<select data-workbench-preset-group></select></label>
      </div>
      <button type="button" class="secondary" data-workbench-add-preset>${say('从页面组创建预设','Create preset from group')}</button>
      <div class="vela-layout-fields">
        <label>${say('绑定到预设','Preset to bind')}<select data-workbench-bind-preset></select></label>
        <label>${say('预设快捷键','Preset shortcut')}<input data-workbench-binding maxlength="32" placeholder="Mod+Alt+2"></label>
      </div>
      <button type="button" class="secondary" data-workbench-add-binding>${say('添加快捷键','Add shortcut')}</button>
    </section>`}
    <section class="vela-card">
      <label>${say('工作台配置 JSON','Workbench configuration JSON')}<textarea name="workbench" rows="14" spellcheck="false" data-workbench-source>${escape(source===undefined?'':JSON.stringify(source,null,2))}</textarea></label>
      <small>${say('文件路径相对于当前 .vela。保存配置后生效。清空此处可移除工作台配置。','Paths are relative to this .vela file. Save to apply the changes. Clear this field to remove the workbench configuration.')}</small>
      <p class="error" data-workbench-error role="alert"></p>
    </section>
  </div>`;
}

export function readWorkbenchDraft(value){
  return value.trim()?JSON.parse(value):undefined;
}

export function bindWorkbenchPage(root,config,paths){
  const panel=root.querySelector('[data-page="workbench"]');
  const source=panel.querySelector('[data-workbench-source]');
  const error=panel.querySelector('[data-workbench-error]');
  const control=key=>panel.querySelector(`[data-workbench-${key}]`);
  const gesture=control('gesture'),sensitivity=control('sensitivity');
  const startup=control('startup'),resume=control('resume'),temporary=control('temporary');
  const group=control('edit-group'),newGroup=control('new-group'),file=control('file');
  const presetName=control('preset-name'),presetLayout=control('preset-layout'),presetGroup=control('preset-group');
  const bindPreset=control('bind-preset'),binding=control('binding');
  const slots=[...panel.querySelectorAll('[data-workbench-slot]')];

  function populate(select,options,value=select.value,empty=say('未设置','Unset')){
    const placeholder=new Option(empty,'');
    select.replaceChildren(placeholder,...options.map(([key,name])=>new Option(name,key)));
    select.value=options.some(([key])=>key===value)?value:'';
  }

  function show(data){
    gesture.checked=data.gestures.enabled;
    sensitivity.value=data.gestures.sensitivity;
    if(!startup)return;
    const groups=Object.keys(data.pageGroups).map(key=>[key,key]);
    const presets=Object.entries(data.presets).map(([key,preset])=>[key,preset.name]);
    for(const slot of slots)populate(slot,groups,data.quickSlots[slot.dataset.workbenchSlot]||'');
    populate(temporary,groups,data.temporary||'');
    populate(group,groups);
    populate(presetGroup,groups);
    populate(bindPreset,presets);
    populate(startup,presets,data.startup?.preset||'');
    resume.checked=data.startup?.restoreSessionFirst??true;
    resume.disabled=!data.startup;
  }

  function refresh(){
    try{
      const latest=readWorkbenchDraft(source.value);
      const data=readWorkbench(withWorkbench(config,latest));
      show(data);
      error.textContent='';
    }catch(failure){
      error.textContent=failure.message;
    }
  }

  function edit(change){
    try{
      const value=readWorkbenchDraft(source.value)??{version:1};
      withWorkbench(config,value);
      change(value);
      const data=readWorkbench(withWorkbench(config,value));
      source.value=JSON.stringify(value,null,2);
      show(data);
      error.textContent='';
      return true;
    }catch(failure){
      error.textContent=failure.message;
      return false;
    }
  }

  source.addEventListener('change',refresh);
  gesture.onchange=()=>edit(value=>{value.gestures={...value.gestures,enabled:gesture.checked};});
  sensitivity.onchange=()=>edit(value=>{value.gestures={...value.gestures,sensitivity:Number(sensitivity.value)};});
  if(startup){
    populate(file,paths.map(path=>[path,path]),'',say('选择文件','Choose a file'));
    for(const slot of slots)slot.onchange=()=>edit(value=>{
      value.quickSlots={...value.quickSlots};
      if(slot.value)value.quickSlots[slot.dataset.workbenchSlot]=slot.value;
      else delete value.quickSlots[slot.dataset.workbenchSlot];
    });
    temporary.onchange=()=>edit(value=>{
      if(temporary.value)value.temporary=temporary.value;
      else delete value.temporary;
    });
    startup.onchange=resume.onchange=()=>edit(value=>{
      if(startup.value)value.startup={...value.startup,preset:startup.value,restoreSessionFirst:resume.checked};
      else delete value.startup;
    });
    control('add-page').onclick=()=>{
      const key=newGroup.value.trim()||group.value,path=file.value;
      if(!key||!path){
        error.textContent=say('请选择文件并填写或选择页面组 ID。','Choose a file and enter or select a group ID.');
        return;
      }
      if(edit(value=>{
        const old=Object.hasOwn(value.pageGroups||{},key)?value.pageGroups[key]:[];
        if(old.some(item=>item.path===path))throw Error(say('此文件已在页面组内。','This file is already in the group.'));
        value.pageGroups={...value.pageGroups,[key]:[...old,{id:crypto.randomUUID(),path}]};
      })){
        group.value=key;
        presetGroup.value=key;
        newGroup.value='';
      }
    };
    control('add-preset').onclick=()=>{
      const groupId=presetGroup.value,name=presetName.value.trim();
      if(!groupId||!name){
        error.textContent=say('请输入预设名称并选择页面组。','Enter a preset name and choose a group.');
        return;
      }
      const key='preset-'+crypto.randomUUID(),layout=presetLayout.value;
      if(edit(value=>{
        const files=value.pageGroups[groupId];
        const panes=files.slice(0,WORKBENCH_PANE_LIMIT).map((page,index)=>({id:`pane-${index+1}`,pages:[page]}));
        panes.at(-1).pages.push(...files.slice(WORKBENCH_PANE_LIMIT));
        value.presets={...value.presets,[key]:{name,layout,panes,focus:panes[0].id}};
      })){
        bindPreset.value=key;
        presetName.value='';
      }
    };
    control('add-binding').onclick=()=>{
      const key=binding.value.trim(),preset=bindPreset.value;
      if(!key||!preset){
        error.textContent=say('请选择预设并输入快捷键。','Choose a preset and enter a shortcut.');
        return;
      }
      if(edit(value=>{
        value.bindings={...value.bindings,[key]:{command:'workbench.openPreset',preset}};
      }))binding.value='';
    };
  }
  refresh();
}
