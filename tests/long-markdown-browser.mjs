import assert from 'node:assert/strict';
import {launchBrowser} from './browser-launch.mjs';
import {settingsSection,closeSettings} from './settings-helper.mjs';

const browser=await launchBrowser();
const url=process.env.VELA_TEST_URL||'http://127.0.0.1:4173';
const heading='# 可见标题',tail='这是用于测试长篇写作的正文。\n'.repeat(4800);
async function open(mode,enabled){
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(({mode,enabled,heading,tail})=>{
    const Real=globalThis.Worker;
    window.markdownWorkers=[];
    globalThis.Worker=class{
      constructor(url,options){
        if(!String(url).includes('markdown-highlight-worker'))return new Real(url,options);
        window.markdownWorkers.push(this);
        if(mode==='blocked')throw Error('Worker intentionally unavailable');
        if(mode!=='hold'){
          this.real=new Real(url,options);
          this.real.onmessage=event=>this.onmessage?.(event);
          this.real.onerror=event=>this.onerror?.(event);
        }
      }
      postMessage(message){this.last=message;this.real?.postMessage(message);}
      terminate(){this.terminated=true;this.real?.terminate();}
    };
    if(!localStorage.getItem('wenzhou.workspace')){
      const documents=[{id:'long',name:'长篇.md',text:heading+'\n\n'+tail,updatedAt:1},{id:'short',name:'短篇.md',text:heading,updatedAt:1},{id:'guide',name:'操作指南.txt',text:'指南',updatedAt:1}];
      localStorage.setItem('wenzhou.workspace',JSON.stringify({version:1,documents,activeId:'long',openIds:['long','short'],settings:{theme:'light',longDocPlain:enabled}}));
    }
  },{mode,enabled,heading,tail});
  await page.goto(url);
  await page.waitForFunction(()=>window.velaReady);
  await page.locator('.cm-content').waitFor();
  assert.equal(await page.locator('#current-name').textContent(),'长篇.md');
  return {page,errors};
}
const titleSpan=page=>page.locator('.cm-content .cm-line').filter({hasText:heading}).first().locator('span').last();
async function headingStyle(page){
  await titleSpan(page).waitFor();
  return titleSpan(page).evaluate(node=>({color:getComputedStyle(node).color,fontWeight:getComputedStyle(node).fontWeight}));
}
async function editorSettings(page){
  await page.evaluate(()=>document.querySelector('#settings').click());
  await settingsSection(page,'editing');
  return page.locator('[name=longDocPlain]');
}
try{
  const {page,errors}=await open('real',undefined);
  const normal=await headingStyle(page);
  assert.equal(await page.evaluate(()=>markdownWorkers.length),0,'default mode must preserve full highlighting');
  let toggle=await editorSettings(page);
  assert.equal(await toggle.isChecked(),false);
  await toggle.setChecked(true,{force:true});
  await closeSettings(page);
  await page.waitForFunction(()=>markdownWorkers.some(worker=>worker.last?.slices?.length));
  assert.deepEqual(await headingStyle(page),normal,'Worker must reuse the actual editor styles');
  const slice=await page.evaluate(()=>markdownWorkers.at(-1).last.slices);
  assert.ok(slice.reduce((total,s)=>total+s.text.length,0)<tail.length/2,'must not send the full manuscript');
  await page.reload();
  await page.waitForFunction(()=>window.velaReady&&markdownWorkers.some(worker=>worker.last));
  await page.locator('[data-tab=short]').click();
  await page.waitForFunction(()=>markdownWorkers.at(-1).terminated);
  assert.deepEqual(await headingStyle(page),normal);
  await page.locator('[data-tab=long]').click();
  await page.waitForFunction(()=>markdownWorkers.at(-1).last&&!markdownWorkers.at(-1).terminated);
  toggle=await editorSettings(page);
  await toggle.setChecked(false,{force:true});
  await closeSettings(page);
  await page.waitForFunction(()=>markdownWorkers.at(-1).terminated);
  assert.deepEqual(await headingStyle(page),normal);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS opt-in, real Worker, paint parity, reload, short-document switch, and disable');

  const fallback=await open('blocked',true);
  assert.deepEqual(await headingStyle(fallback.page),normal,'main-thread fallback must reproduce Worker colors');
  assert.deepEqual(fallback.errors,[]);
  await fallback.page.close();
  console.log('PASS fallback when native Web Worker creation fails');

  const held=await open('hold',true);
  await held.page.waitForFunction(()=>markdownWorkers.at(-1)?.last);
  const stale=await held.page.evaluate(()=>{
    const worker=markdownWorkers.at(-1),id=worker.last.id;
    const view=document.querySelector('.cm-content').cmTile.root.view;
    view.dispatch({changes:{from:0,insert:'新行\n'}});
    worker.onmessage({data:{id,ranges:[{from:0,to:1,styles:'0'}]}});
    return {sentId:worker.last.id,oldId:id,spans:document.querySelector('.cm-content .cm-line').querySelectorAll('span').length};
  });
  assert.equal(stale.sentId,stale.oldId,'release old result before the debounced dispatch');
  assert.equal(stale.spans,0,'must ignore stale offsets immediately after edit');
  await held.page.waitForFunction(id=>markdownWorkers.at(-1).last.id>id,stale.oldId);
  await held.page.evaluate(()=>{
    const view=document.querySelector('.cm-content').cmTile.root.view;
    view.dispatch({changes:{from:200,to:view.state.doc.length}});
  });
  await held.page.waitForFunction(()=>markdownWorkers.at(-1).terminated);
  assert.deepEqual(held.errors,[]);
  await held.page.close();
  console.log('PASS stale Worker response invalidation and crossing below threshold');

  const split=await open('real',true);
  await split.page.locator('[data-workbench-add]').click();
  await split.page.locator('[data-writing-picker-file="短篇.md"]').click();
  await split.page.waitForFunction(()=>document.querySelector('#current-name').textContent==='短篇.md'&&
    markdownWorkers.some(worker=>!worker.terminated&&worker.last?.slices?.length));
  const mirrorHeading=split.page.locator('.writing-window-mirror .cm-line').filter({hasText:heading}).first().locator('span').last();
  await mirrorHeading.waitFor();
  assert.deepEqual(await mirrorHeading.evaluate(node=>({color:getComputedStyle(node).color,fontWeight:getComputedStyle(node).fontWeight})),normal);
  const mirrorToggle=await editorSettings(split.page);
  await mirrorToggle.setChecked(false,{force:true});
  await closeSettings(split.page);
  await split.page.waitForFunction(()=>markdownWorkers.every(worker=>worker.terminated));
  assert.deepEqual(split.errors,[]);
  await split.page.close();
  console.log('PASS inactive Markdown pane shares the viewport mode and releases its Worker when disabled');
}finally{await browser.close();}
