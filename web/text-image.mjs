import {say} from './i18n.mjs';

// Text-to-image is deliberately local-only: everything is measured and drawn on a canvas, and the
// resulting PNG goes through the same binary export path as maps and EPUBs.
export const TEXT_IMAGE_LIMIT = 50000;
export const TEXT_IMAGE_MAX_HEIGHT = 16000;

// i18n-data-start — theme, preset and font names are displayed through say() where they are rendered.
export const textImageThemes = Object.freeze([
  {id:'paper', zh:'宣纸', en:'Rice paper', bg:'#f4ecdc', fg:'#2d2620', muted:'#7c6a54', accent:'#a33a2b', overlay:'rgba(244,236,220,.78)'},
  {id:'moon', zh:'夜墨', en:'Night ink', bg:'#11161c', fg:'#ece4d4', muted:'#a99d89', accent:'#c9a227', overlay:'rgba(17,22,28,.72)'},
  {id:'jade', zh:'青笺', en:'Jade note', bg:'#e6efe6', fg:'#23352b', muted:'#65796a', accent:'#8c3b2e', overlay:'rgba(230,239,230,.78)'},
  {id:'plain', zh:'素白', en:'Plain white', bg:'#ffffff', fg:'#242424', muted:'#77736d', accent:'#8b8b8b', overlay:'rgba(255,255,255,.8)'}
]);

export const textImagePresets = Object.freeze([
  {id:'square', zh:'方形 1:1', en:'Square 1:1', width:1080, height:1080},
  {id:'portrait', zh:'竖版 3:4', en:'Portrait 3:4', width:1080, height:1440},
  {id:'phone', zh:'手机壁纸 9:16', en:'Phone 9:16', width:1080, height:1920},
  {id:'wide', zh:'横版 16:9', en:'Wide 16:9', width:1920, height:1080},
  {id:'poster', zh:'海报 2:3', en:'Poster 2:3', width:1600, height:2400}
]);

export const textImageFonts = Object.freeze([
  {id:'serif', zh:'宋体 · 书卷', en:'Song serif', css:'"Songti SC","Noto Serif CJK SC","Source Han Serif SC","SimSun",serif'},
  {id:'kai', zh:'楷体 · 手写', en:'Kai calligraphy', css:'"Kaiti SC","KaiTi","STKaiti","Noto Serif CJK SC",serif'},
  {id:'sans', zh:'黑体 · 清爽', en:'Sans serif', css:'"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif'}
]);
// i18n-data-end

const closing='，。、；：？！）》」』】…—·,.!?;:)]}';

export function normalizeImageText(text,{trimIndent=true}={}){
  let value=String(text??'').replace(/\r\n?/g,'\n').replace(/[ \t]+$/gm,'');
  if(trimIndent)value=value.replace(/^[ \t　]+/gm,'');
  // Keep at most one empty line between paragraphs. A blank line is intentional visual breathing room,
  // not a place to store a crowd of newlines.
  value=value.replace(/\n{3,}/g,'\n\n').replace(/^\n+|\n+$/g,'');
  return value;
}

export function paginate(items,size){
  const list=Array.isArray(items)?items:[];
  const step=Math.max(1,Math.floor(size)||1),pages=[];
  for(let i=0;i<list.length;i+=step)pages.push(list.slice(i,i+step));
  return pages.length?pages:[[]];
}

/** Break one paragraph into lines that fit maxWidth. measure(text) returns a CSS-pixel width. */
export function wrapText(text,maxWidth,measure){
  const lines=[];
  for(const paragraph of String(text??'').split('\n')){
    if(!paragraph.trim()){lines.push('');continue;}
    let line='';
    for(const char of paragraph){
      const next=line+char;
      if(line&&measure(next)>maxWidth&&!closing.includes(char)){
        lines.push(line);
        line=char;
      }else if(line&&measure(next)>maxWidth&&closing.includes(char)){
        // Do not strand closing punctuation on a fresh line; let it hang one character past the edge.
        line=next;
        lines.push(line);
        line='';
      }else line=next;
    }
    if(line)lines.push(line);
  }
  return lines.length?lines:[''];
}

export function verticalColumns(text,charsPerColumn){
  const size=Math.max(1,Math.floor(charsPerColumn)||1),columns=[];
  for(const paragraph of String(text??'').split('\n')){
    if(!paragraph){columns.push('');continue;}
    const chars=[...paragraph];
    for(let i=0;i<chars.length;i+=size)columns.push(chars.slice(i,i+size).join(''));
  }
  return columns.length?columns:[];
}

export function imageFileName(title,index=0,total=1,date=new Date()){
  const base=String(title||'文舟').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/\s+/g,' ').trim().slice(0,60)||'文舟';
  const stamp=`${date.getFullYear()}${String(date.getMonth()+1).padStart(2,'0')}${String(date.getDate()).padStart(2,'0')}`;
  return `${base}-${say('文字图','text-image')}-${stamp}${total>1?`-${index+1}`:''}.png`;
}

function fontById(id){
  return textImageFonts.find(item=>item.id===id)||textImageFonts[0];
}

function themeById(id){
  return textImageThemes.find(item=>item.id===id)||textImageThemes[0];
}

function fitLine(ctx,text,maxWidth){
  const value=String(text??'');
  if(ctx.measureText(value).width<=maxWidth)return value;
  let result='';
  for(const char of value){
    if(ctx.measureText(result+char+'…').width>maxWidth)break;
    result+=char;
  }
  return result?result+'…':'…';
}

function roundedRect(ctx,x,y,w,h,r){
  const radius=Math.min(r,w/2,h/2);
  ctx.beginPath();
  ctx.moveTo(x+radius,y);
  ctx.arcTo(x+w,y,x+w,y+h,radius);
  ctx.arcTo(x+w,y+h,x,y+h,radius);
  ctx.arcTo(x,y+h,x,y,radius);
  ctx.arcTo(x,y,x+w,y,radius);
  ctx.closePath();
}

export function mountTextImage(root,options={}){
  const {chapterText='',chapterTitle='',docName='',exportBinary,toast=()=>{},session}=options;
  const initialText=normalizeImageText(options.text||chapterText||''),initialChapter=normalizeImageText(chapterText||'');
  const state={
    text:initialText.slice(0,TEXT_IMAGE_LIMIT),
    chapterText:initialChapter.slice(0,TEXT_IMAGE_LIMIT),
    chapterTitle:chapterTitle||'',
    title:chapterTitle||docName||'',
    footer:docName||'文舟',
    seal:'文舟',
    theme:'paper',
    font:'serif',
    width:1080,
    height:1440,
    padding:80,
    fontSize:48,
    lineHeight:1.8,
    direction:'h',
    align:'start',
    autoHeight:false,
    trimIndent:true,
    showTitle:true,
    showSeal:true,
    page:0,
    pages:[],
    pageWidth:1080,
    pageHeight:1440,
    background:null,
    backgroundUrl:''
  };
  let timer=0, disposed=false, measureCanvas=document.createElement('canvas'), measure=measureCanvas.getContext('2d'),
    previewCanvas, previewCtx;

  root.innerHTML=`<div class="text-image-tool">
    <section class="text-image-controls">
      <label class="text-image-field text-image-text"><span>${say('文字内容','Text')}<small data-ti="count"></small></span>
        <textarea data-ti="text" rows="7" maxlength="${TEXT_IMAGE_LIMIT}" spellcheck="false"></textarea></label>
      <div class="text-image-source-row">
        <button type="button" class="secondary" data-ti="chapter">${say('导入当前章节','Load current chapter')}</button>
        <span class="text-image-hint">${say('可直接修改；导出前不会写入文稿。','Edit freely; the manuscript is never changed.')}</span>
      </div>
      <div class="text-image-grid">
        <label class="text-image-field"><span>${say('字体','Typeface')}</span><select data-ti="font">${textImageFonts.map(item=>`<option value="${item.id}">${say(item.zh,item.en)}</option>`).join('')}</select></label>
        <label class="text-image-field"><span>${say('方向','Direction')}</span><select data-ti="direction"><option value="h">${say('横排','Horizontal')}</option><option value="v">${say('竖排 · 自右向左','Vertical, right to left')}</option></select></label>
      </div>
      <div class="text-image-grid">
        <label class="text-image-field"><span>${say('字号','Font size')} <b data-ti="sizeValue"></b></span><input type="range" data-ti="fontSize" min="24" max="120" step="1"></label>
        <label class="text-image-field"><span>${say('行距','Line height')} <b data-ti="lineValue"></b></span><input type="range" data-ti="lineHeight" min="12" max="26" step="1"></label>
      </div>
      <label class="text-image-field"><span>${say('页边距','Page margin')} <b data-ti="padValue"></b></span><input type="range" data-ti="padding" min="30" max="220" step="1"></label>
      <div class="text-image-grid">
        <label class="text-image-field"><span>${say('画布','Canvas')}</span><select data-ti="preset">${textImagePresets.map(item=>`<option value="${item.id}">${say(item.zh,item.en)}</option>`).join('')}<option value="custom">${say('自定义','Custom')}</option></select></label>
        <label class="text-image-field"><span>${say('主题','Theme')}</span><select data-ti="theme">${textImageThemes.map(item=>`<option value="${item.id}">${say(item.zh,item.en)}</option>`).join('')}</select></label>
      </div>
      <div class="text-image-grid text-image-custom" hidden>
        <label class="text-image-field"><span>${say('宽度 px','Width px')}</span><input type="number" data-ti="width" min="320" max="6000" step="10"></label>
        <label class="text-image-field"><span>${say('高度 px','Height px')}</span><input type="number" data-ti="height" min="320" max="6000" step="10"></label>
      </div>
      <div class="text-image-grid">
        <label class="text-image-field"><span>${say('对齐','Alignment')}</span><select data-ti="align"><option value="start">${say('左对齐 / 靠上','Left / top')}</option><option value="center">${say('居中','Center')}</option></select></label>
        <label class="text-image-field text-image-check"><input type="checkbox" data-ti="autoHeight"><span>${say('自动高度（一张长图）','Auto height (one tall image)')}</span></label>
      </div>
      <div class="text-image-grid">
        <label class="text-image-field"><span>${say('标题','Title')}</span><input type="text" data-ti="title" maxlength="80"></label>
        <label class="text-image-field"><span>${say('页脚署名','Footer')}</span><input type="text" data-ti="footer" maxlength="80"></label>
      </div>
      <div class="text-image-grid">
        <label class="text-image-check"><input type="checkbox" data-ti="showTitle"><span>${say('显示标题','Show title')}</span></label>
        <label class="text-image-check"><input type="checkbox" data-ti="trimIndent"><span>${say('去掉段首缩进','Trim paragraph indent')}</span></label>
      </div>
      <div class="text-image-grid">
        <label class="text-image-check"><input type="checkbox" data-ti="showSeal"><span>${say('显示印章','Show seal')}</span></label>
        <label class="text-image-field"><span>${say('印章文字','Seal text')}</span><input type="text" data-ti="seal" maxlength="4"></label>
      </div>
      <div class="text-image-field"><span>${say('背景图片','Background image')}</span>
        <div class="text-image-file"><input type="file" data-ti="background" accept="image/png,image/jpeg,image/webp"><button type="button" class="secondary" data-ti="clearBg">${say('清除背景图','Clear image')}</button></div>
      </div>
      <p class="text-image-hint">${say('背景图会铺满画布并自动压暗，保证文字可读。所有处理都在本机完成。','The image covers the canvas with a readability overlay. Everything stays on this device.')}</p>
    </section>
    <section class="text-image-stage">
      <div class="text-image-preview"><canvas data-ti="canvas" aria-label="${say('文字图片预览','Text image preview')}"></canvas></div>
      <div class="text-image-pager"><button type="button" class="secondary" data-ti="prev" aria-label="${say('上一张','Previous page')}">‹</button><span data-ti="pages"></span><button type="button" class="secondary" data-ti="next" aria-label="${say('下一张','Next page')}">›</button></div>
      <div class="text-image-actions"><button type="button" class="primary" data-ti="export">${say('导出当前页 PNG','Export this page')}</button><button type="button" class="secondary" data-ti="exportAll">${say('导出全部','Export all')}</button></div>
      <p class="text-image-hint" data-ti="status"></p>
    </section>
  </div>`;

  const field=name=>root.querySelector(`[data-ti="${name}"]`);
  const textarea=field('text'),canvas=field('canvas'),pageLabel=field('pages'),status=field('status');
  previewCanvas=canvas;previewCtx=canvas.getContext('2d');
  const set=(name,value)=>{const node=field(name);if(!node)return;if(node.type==='checkbox')node.checked=!!value;else node.value=value;};

  function syncControls(){
    set('font',state.font);set('direction',state.direction);set('fontSize',state.fontSize);
    set('lineHeight',Math.round(state.lineHeight*10));set('padding',state.padding);set('theme',state.theme);
    set('align',state.align);set('autoHeight',state.autoHeight);set('title',state.title);set('footer',state.footer);
    set('showTitle',state.showTitle);set('trimIndent',state.trimIndent);set('showSeal',state.showSeal);set('seal',state.seal);
    const preset=textImagePresets.find(item=>item.width===state.width&&item.height===state.height);
    set('preset',preset?.id||'custom');
    set('width',state.width);set('height',state.height);
    root.querySelector('.text-image-custom').hidden=!!preset;
    field('height').disabled=state.autoHeight;
    field('autoHeight').disabled=state.direction==='v';
    field('sizeValue').textContent=`${state.fontSize}px`;
    field('lineValue').textContent=(state.lineHeight).toFixed(1);
    field('padValue').textContent=`${state.padding}px`;
    field('count').textContent=`${state.text.length.toLocaleString()} / ${TEXT_IMAGE_LIMIT.toLocaleString()}`;
  }

  function theme(){return themeById(state.theme);}
  function font(){return fontById(state.font).css;}

  function layout(){
    const th=theme(),fontCss=font(),width=Math.max(320,Math.min(6000,Number(state.width)||1080)),
      pixelHeightLimit=Math.max(320,Math.floor(20000000/width)),
      titleSize=Math.round(state.fontSize*.72),titleH=state.showTitle&&state.title.trim()?Math.round(titleSize*1.45+16):0,
      footerH=Math.round(state.fontSize*.85),padding=Math.max(12,Number(state.padding)||80),
      lineH=state.fontSize*state.lineHeight;
    measure.font=`${state.fontSize}px ${fontCss}`;
    const innerW=Math.max(40,width-padding*2);
    const baseHeight=Math.max(320,Math.min(6000,pixelHeightLimit,Number(state.height)||1440));
    const contentH=Math.max(lineH,baseHeight-padding*2-titleH-footerH);
    let pages=[],height=baseHeight;

    if(state.direction==='v'){
      const colW=Math.max(state.fontSize*1.05,state.fontSize+8),charStep=state.fontSize*state.lineHeight,
        chars=Math.max(1,Math.floor(contentH/charStep)),columns=verticalColumns(state.text,chars),
        perPage=Math.max(1,Math.floor(innerW/colW));
      pages=paginate(columns,perPage);
    }else{
      const lines=wrapText(state.text,innerW,value=>measure.measureText(value).width);
      if(state.autoHeight){
        height=Math.min(TEXT_IMAGE_MAX_HEIGHT,pixelHeightLimit,Math.ceil(padding*2+titleH+lines.length*lineH+footerH));
        const fit=Math.max(1,Math.floor((height-padding*2-titleH-footerH)/lineH));
        pages=paginate(lines,fit);
      }else{
        const fit=Math.max(1,Math.floor(contentH/lineH));
        pages=paginate(lines,fit);
      }
    }
    return {width,height:Math.max(320,Math.min(TEXT_IMAGE_MAX_HEIGHT,pixelHeightLimit,height)),padding,titleH,footerH,lineH,titleSize,fontCss,pages};
  }

  function drawBackground(ctx,w,h){
    const th=theme();
    ctx.fillStyle=th.bg;
    ctx.fillRect(0,0,w,h);
    if(state.background&&state.background.width){
      const image=state.background,scale=Math.max(w/image.width,h/image.height),
        iw=image.width*scale,ih=image.height*scale,x=(w-iw)/2,y=(h-ih)/2;
      ctx.drawImage(image,x,y,iw,ih);
      ctx.fillStyle=th.overlay;
      ctx.fillRect(0,0,w,h);
    }
    // A quiet double rule keeps the card from looking like a bare screenshot.
    ctx.strokeStyle=th.accent;
    ctx.globalAlpha=.34;
    ctx.lineWidth=Math.max(2,w/540);
    ctx.strokeRect(24,24,w-48,h-48);
    ctx.globalAlpha=.14;
    ctx.strokeRect(34,34,w-68,h-68);
    ctx.globalAlpha=1;
  }

  function drawHeader(ctx,plan){
    const th=theme();
    if(!state.showTitle||!state.title.trim())return;
    ctx.fillStyle=th.fg;
    ctx.font=`600 ${plan.titleSize}px ${plan.fontCss}`;
    ctx.textBaseline='top';
    ctx.textAlign=state.align==='center'?'center':'left';
    const x=state.align==='center'?plan.width/2:plan.padding;
    ctx.fillText(fitLine(ctx,state.title,plan.width-plan.padding*2),x,plan.padding);
    ctx.fillStyle=th.accent;
    ctx.globalAlpha=.8;
    const ruleW=Math.min(104,plan.titleSize*1.7);
    ctx.fillRect(state.align==='center'?plan.width/2-ruleW/2:plan.padding,plan.padding+plan.titleSize*1.28,ruleW,3);
    ctx.globalAlpha=1;
  }

  function drawFooter(ctx,plan,pageIndex,total){
    const th=theme(),size=Math.max(14,Math.round(state.fontSize*.34));
    ctx.font=`${size}px ${plan.fontCss}`;
    ctx.fillStyle=th.muted;
    ctx.textBaseline='bottom';
    ctx.textAlign='left';
    const footer=state.footer.trim();
    if(footer)ctx.fillText(fitLine(ctx,footer,plan.width*.5),plan.padding,plan.height-plan.padding+size*.8);
    ctx.textAlign='right';
    ctx.fillText(total>1?`${pageIndex+1} / ${total}`:'',plan.width-plan.padding,plan.height-plan.padding+size*.8);
  }

  function drawSeal(ctx,plan){
    if(!state.showSeal||!state.seal.trim())return;
    const th=theme(),size=Math.max(46,Math.round(state.fontSize*1.9)),x=plan.width-plan.padding-size,
      y=plan.height-plan.padding-Math.max(56,state.fontSize*.9)-size;
    ctx.fillStyle=th.accent;
    ctx.globalAlpha=.92;
    roundedRect(ctx,x,y,size,size,size*.12);ctx.fill();
    ctx.globalAlpha=1;
    ctx.fillStyle='#fff8ec';
    ctx.font=`600 ${Math.round(size*.38)}px ${plan.fontCss}`;
    ctx.textAlign='center';ctx.textBaseline='middle';
    const chars=[...state.seal.trim()].slice(0,4);
    if(chars.length<=2)chars.forEach((char,index)=>ctx.fillText(char,x+size/2,y+size*(chars.length===1?.5:.32+index*.36)));
    else ctx.fillText(chars.join(''),x+size/2,y+size/2);
  }

  function drawHorizontal(ctx,plan,lines,pageIndex,total){
    const th=theme(),start=plan.padding+plan.titleH+plan.lineH/2;
    ctx.fillStyle=th.fg;
    ctx.font=`${state.fontSize}px ${plan.fontCss}`;
    ctx.textAlign=state.align==='center'?'center':'left';
    ctx.textBaseline='middle';
    const x=state.align==='center'?plan.width/2:plan.padding;
    lines.forEach((line,index)=>{
      if(line)ctx.fillText(line,x,start+index*plan.lineH);
    });
    drawFooter(ctx,plan,pageIndex,total);
    drawSeal(ctx,plan);
  }

  function drawVertical(ctx,plan,columns,pageIndex,total){
    const th=theme(),colW=Math.max(state.fontSize*1.05,state.fontSize+8),charStep=state.fontSize*state.lineHeight,
      startY=plan.padding+plan.titleH+state.fontSize*.6;
    ctx.fillStyle=th.fg;
    ctx.font=`${state.fontSize}px ${plan.fontCss}`;
    ctx.textAlign='center';ctx.textBaseline='middle';
    columns.forEach((column,index)=>{
      const x=plan.width-plan.padding-colW/2-index*colW;
      [...column].forEach((char,row)=>ctx.fillText(char,x,startY+row*charStep));
    });
    drawFooter(ctx,plan,pageIndex,total);
    drawSeal(ctx,plan);
  }

  function draw(){
    const plan=layout();
    state.pages=plan.pages;
    state.page=Math.min(state.page,plan.pages.length-1);
    state.pageWidth=plan.width;state.pageHeight=plan.height;
    previewCanvas.width=plan.width;previewCanvas.height=plan.height;
    previewCtx.clearRect(0,0,plan.width,plan.height);
    drawBackground(previewCtx,plan.width,plan.height);
    drawHeader(previewCtx,plan);
    const page=plan.pages[state.page]||[];
    if(state.direction==='v')drawVertical(previewCtx,plan,page,state.page,plan.pages.length);
    else drawHorizontal(previewCtx,plan,page,state.page,plan.pages.length);
    pageLabel.textContent=say(`共 ${plan.pages.length} 张 · 第 ${state.page+1} 张`,`${plan.pages.length} page${plan.pages.length===1?'':'s'} · ${state.page+1}`);
    field('prev').disabled=state.page<=0;
    field('next').disabled=state.page>=plan.pages.length-1;
    field('exportAll').hidden=plan.pages.length<=1;
    status.textContent=plan.height>=TEXT_IMAGE_MAX_HEIGHT?say('已接近自动高度上限，建议缩小字号或分成多张。','Near the auto-height limit; use a smaller font or multiple pages.'):'';
  }

  function schedule(){
    clearTimeout(timer);
    timer=setTimeout(()=>{if(!disposed)draw();},60);
  }

  function readControls(){
    state.text=normalizeImageText(textarea.value,{trimIndent:field('trimIndent').checked});
    state.font=field('font').value;
    state.direction=field('direction').value;
    state.fontSize=Number(field('fontSize').value)||48;
    state.lineHeight=(Number(field('lineHeight').value)||18)/10;
    state.padding=Number(field('padding').value)||80;
    state.theme=field('theme').value;
    state.align=field('align').value;
    state.autoHeight=field('autoHeight').checked;
    if(state.direction==='v')state.autoHeight=false;
    state.title=field('title').value;
    state.footer=field('footer').value;
    state.showTitle=field('showTitle').checked;
    state.trimIndent=field('trimIndent').checked;
    state.showSeal=field('showSeal').checked;
    state.seal=field('seal').value;
    const preset=field('preset').value;
    if(preset==='custom'){
      state.width=Math.max(320,Math.min(6000,Number(field('width').value)||1080));
      state.height=Math.max(320,Math.min(6000,Number(field('height').value)||1440));
    }else{
      const chosen=textImagePresets.find(item=>item.id===preset)||textImagePresets[1];
      state.width=chosen.width;state.height=chosen.height;
    }
    syncControls();
    state.page=Math.min(state.page,Math.max(0,state.pages.length-1));
    draw();
  }

  textarea.addEventListener('input',()=>{
    if([...textarea.value].length>TEXT_IMAGE_LIMIT){
      textarea.value=[...textarea.value].slice(0,TEXT_IMAGE_LIMIT).join('');
      toast(say(`文字超过 ${TEXT_IMAGE_LIMIT.toLocaleString()} 字，已截断。`,`Text was truncated to ${TEXT_IMAGE_LIMIT.toLocaleString()} characters.`));
    }
    state.text=textarea.value;
    field('count').textContent=`${state.text.length.toLocaleString()} / ${TEXT_IMAGE_LIMIT.toLocaleString()}`;
    schedule();
  });
  root.addEventListener('input',event=>{
    if(event.target===textarea)return;
    if(event.target.matches('[data-ti]'))readControls();
  });
  root.addEventListener('change',event=>{
    if(event.target.matches('[data-ti]'))readControls();
  });
  field('chapter').onclick=()=>{
    state.text=state.chapterText;
    textarea.value=state.text;
    if(state.chapterTitle)state.title=state.chapterTitle;
    state.page=0;
    syncControls();draw();
  };
  field('prev').onclick=()=>{if(state.page>0){state.page--;draw();}};
  field('next').onclick=()=>{if(state.page<state.pages.length-1){state.page++;draw();}};
  field('clearBg').onclick=()=>{
    if(state.backgroundUrl)URL.revokeObjectURL(state.backgroundUrl);
    state.background=null;state.backgroundUrl='';
    field('background').value='';
    draw();toast(say('已清除背景图。','Background image cleared.'));
  };
  field('background').onchange=async event=>{
    const file=event.target.files?.[0];if(!file)return;
    if(file.size>20*1024*1024){toast(say('背景图不能超过 20 MB。','The background image must be under 20 MB.'));event.target.value='';return;}
    const url=URL.createObjectURL(file),image=new Image();
    try{
      image.src=url;await image.decode();
      if(image.naturalWidth*image.naturalHeight>16000000)throw Error(say('背景图不能超过 1600 万像素。','The background image must be under 16 megapixels.'));
      if(state.backgroundUrl)URL.revokeObjectURL(state.backgroundUrl);
      state.background=image;state.backgroundUrl=url;draw();
      toast(say('背景图已应用。','Background image applied.'));
    }catch(error){
      URL.revokeObjectURL(url);
      toast(error.message||say('背景图读取失败。','Could not read the background image.'));
      event.target.value='';
    }
  };
  async function exportPage(index){
    const plan=layout(),total=plan.pages.length;
    if(!plan.pages[index]||!plan.pages[index].length){toast(say('没有可导出的文字。','There is no text to export.'));return;}
    const output=document.createElement('canvas');output.width=plan.width;output.height=plan.height;
    const ctx=output.getContext('2d');
    drawBackground(ctx,plan.width,plan.height);drawHeader(ctx,plan);
    if(state.direction==='v')drawVertical(ctx,plan,plan.pages[index],index,total);else drawHorizontal(ctx,plan,plan.pages[index],index,total);
    const blob=await new Promise(resolve=>output.toBlob(resolve,'image/png'));
    if(!blob)throw Error(say('图片生成失败。','Could not generate the image.'));
    const bytes=new Uint8Array(await blob.arrayBuffer());
    await exportBinary(imageFileName(state.title||docName,index,total),bytes,'image/png');
  }
  async function exportAll(){
    const total=layout().pages.length;
    for(let index=0;index<total;index++){
      await exportPage(index);
      if(total>1)await new Promise(resolve=>setTimeout(resolve,120));
    }
    toast(say(`已导出 ${total} 张 PNG。`,`Exported ${total} PNG${total===1?'':'s'}.`));
  }
  field('export').onclick=()=>exportPage(state.page).catch(error=>toast(error.message||say('导出失败。','Export failed.')));
  field('exportAll').onclick=()=>exportAll().catch(error=>toast(error.message||say('导出失败。','Export failed.')));

  textarea.value=state.text;
  syncControls();
  if(initialText.length>TEXT_IMAGE_LIMIT)toast(say(`文字超过 ${TEXT_IMAGE_LIMIT.toLocaleString()} 字，已截断；建议分章导入。`,`Text was truncated to ${TEXT_IMAGE_LIMIT.toLocaleString()} characters; try one chapter at a time.`));
  draw();
  root.textImage={state,draw,layout,exportPage};
  const dispose=()=>{
    if(disposed)return;disposed=true;clearTimeout(timer);
    if(state.backgroundUrl)URL.revokeObjectURL(state.backgroundUrl);
    state.background=null;root.textImage=null;
  };
  session?.onDispose(dispose);
  return dispose;
}
