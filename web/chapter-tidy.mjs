import {t,say} from './i18n.mjs';

const sceneBreak=/^(?:\*{3,}|#{3,}|[-=~_]{3,}|[—–]{2,})$/;

/**
 * Rebuilds a chapter body from its non-empty lines: one paragraph per line, with an optional
 * blank line between paragraphs and an optional two-character first-line indent. Existing
 * leading and trailing whitespace is discarded; scene separators stay unindented.
 */
export function tidyChapter(text,{blankLines=true,indent=true}={}){
  const source=String(text??'').replace(/\r\n?/g,'\n'),
    lines=source.split('\n'),
    paragraphs=[];
  let offset=0;
  for(const line of lines){
    const leading=(line.match(/^[\s　]*/)||[''])[0].length,
      trailing=(line.match(/[\s　]*$/)||[''])[0].length,
      content=line.slice(leading,line.length-trailing);
    if(content)paragraphs.push({content,oldLineFrom:offset,oldLineTo:offset+line.length,oldTextFrom:offset+leading,oldTextTo:offset+line.length-trailing});
    offset+=line.length+1;
  }
  let joined='';
  const segments=paragraphs.map((paragraph,index)=>{
    if(index)joined+=blankLines?'\n\n':'\n';
    const newLineFrom=joined.length,
      prefix=sceneBreak.test(paragraph.content)||!indent?'':'　　';
    joined+=prefix;
    const newTextFrom=joined.length;
    joined+=paragraph.content;
    return {...paragraph,newLineFrom,newLineTo:joined.length,newTextFrom,newTextTo:joined.length};
  });
  const normalized=source.replace(/^\n+|\n+$/g,'');
  return {
    text:joined,
    segments,
    paragraphs:segments.length,
    beforeLines:normalized?normalized.split('\n').length:0,
    afterLines:joined?joined.split('\n').length:0,
    changed:joined!==normalized,
    blankLines,
    indent
  };
}

/** Maps TXT format entries in a replaced chapter body onto the rebuilt text. */
export function mapChapterFormats(formats,{bodyFrom=0,bodyTo=0,segments=[],prefixLength=0,newLength=0,insertLength=prefixLength+newLength}={}){
  if(!formats?.entries?.length)return formats;
  const oldLength=Math.max(0,bodyTo-bodyFrom),
    newBodyLength=prefixLength+newLength,
    delta=insertLength-oldLength;
  const segmentAt=(position,assoc)=>{
    let previous=null;
    for(const segment of segments){
      if(position<segment.oldLineFrom)return assoc>0?segment:previous;
      if(position<=segment.oldLineTo)return segment;
      previous=segment;
    }
    return assoc>0?null:previous;
  };
  const mapPosition=(position,assoc)=>{
    const segment=segmentAt(position,assoc);
    if(segment){
      if(position<=segment.oldTextFrom)return segment.newTextFrom;
      if(position>=segment.oldTextTo)return segment.newTextTo;
      return segment.newTextFrom+(position-segment.oldTextFrom);
    }
    if(position<=0)return 0;
    if(position>=oldLength)return newBodyLength;
    const previous=segmentAt(position-1,-1),next=segmentAt(position,1);
    return assoc>0?(next?next.newLineFrom:newBodyLength):(previous?previous.newLineTo:0);
  };
  const entries=[];
  for(const entry of formats.entries){
    if(entry.to<=bodyFrom){entries.push(entry);continue;}
    if(entry.from>=bodyTo){entries.push({...entry,from:entry.from+delta,to:entry.to+delta});continue;}
    const localFrom=Math.max(0,entry.from-bodyFrom),
      localTo=Math.min(oldLength,entry.to-bodyFrom),
      crossesStart=entry.from<bodyFrom,
      crossesEnd=entry.to>bodyTo;
    if(entry.group==='inserts'){
      const segment=segmentAt(localFrom,1)||segments.at(-1);
      if(!segment)continue;
      const at=bodyFrom+prefixLength+segment.newLineTo;
      entries.push({...entry,from:at,to:at});
      continue;
    }
    if(entry.group==='blocks'){
      const start=segmentAt(localFrom,1),end=segmentAt(Math.max(localFrom,localTo-1),-1);
      if(!start||!end)continue;
      entries.push({...entry,from:crossesStart?entry.from:bodyFrom+prefixLength+start.newLineFrom,to:crossesEnd?entry.to+delta:bodyFrom+prefixLength+end.newLineTo});
      continue;
    }
    const from=crossesStart?entry.from:bodyFrom+prefixLength+mapPosition(localFrom,1),
      to=crossesEnd?entry.to+delta:bodyFrom+prefixLength+mapPosition(localTo,-1);
    if(to>from)entries.push({...entry,from,to});
  }
  const seen=new Set(),unique=[];
  for(const entry of entries){
    const key=[entry.group,entry.type,entry.from,entry.to,entry.value??''].join('\u0000');
    if(seen.has(key))continue;
    seen.add(key);unique.push(entry);
  }
  return {...formats,entries:unique.sort((a,b)=>a.from-b.from||a.to-b.to)};
}

export function mountChapterTidy(root,{body='',title='',onApply,close,toast=()=>{}}={}){
  const state={blankLines:true,indent:true};
  root.innerHTML=`<div class="chapter-tidy-tool">
      <p class="chapter-tidy-title" data-user-content>${escapeText(title||t('当前章节'))}</p>
      <div class="chapter-tidy-options">
        <label><input type="checkbox" data-tidy="blank" checked><span>${t('段间空一行')}</span></label>
        <label><input type="checkbox" data-tidy="indent" checked><span>${t('段首缩进两字')}</span></label>
        <span class="chapter-tidy-stats" data-tidy="stats" role="status" aria-live="polite"></span>
      </div>
      <div class="chapter-tidy-preview">
        <section><h3>${t('原文')}</h3><pre data-tidy="before"></pre></section>
        <section><h3>${t('整理后')}</h3><pre data-tidy="after"></pre></section>
      </div>
      <div class="chapter-tidy-actions">
        <button type="button" data-tidy="cancel">${t('取消')}</button>
        <button type="button" class="primary" data-tidy="apply">${t('应用到本章')}</button>
      </div>
    </div>`;
  const before=root.querySelector('[data-tidy=before]'),
    after=root.querySelector('[data-tidy=after]'),
    stats=root.querySelector('[data-tidy=stats]'),
    apply=root.querySelector('[data-tidy=apply]'),
    blank=root.querySelector('[data-tidy=blank]'),
    indent=root.querySelector('[data-tidy=indent]');
  const draw=()=>{
    state.blankLines=blank.checked;
    state.indent=indent.checked;
    const result=tidyChapter(body,state);
    before.textContent=body.replace(/^\n+|\n+$/g,'')||t('（空）');
    after.textContent=result.text||t('（空）');
    stats.textContent=result.changed
      ?say(`${result.paragraphs} 段 · ${result.beforeLines} → ${result.afterLines} 行`,`${result.paragraphs} paragraphs · ${result.beforeLines} → ${result.afterLines} lines`)
      :t('本章已经整齐。');
    apply.disabled=!result.changed;
    root.chapterTidy={result,value:()=>result.text};
    return result;
  };
  blank.onchange=draw;
  indent.onchange=draw;
  root.querySelector('[data-tidy=cancel]').onclick=()=>close?.();
  apply.onclick=()=>{
    const result=draw();
    if(!result.changed)return;
    try{
      onApply?.(result.text,result);
    }catch(error){
      toast(t(error.message));
    }
  };
  draw();
  return {draw};
}

function escapeText(value){
  return String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
