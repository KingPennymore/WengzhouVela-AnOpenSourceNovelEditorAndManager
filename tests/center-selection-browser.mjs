import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {settled} from './wait-helpers.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

// Selecting a paragraph in a TXT whose format toolbar is off still offers "中心" in the selection bar;
// applying it writes a normal TXT format record without changing the text.
const server=await startSourceAppServer();
const browser=await launchBrowser();
const errors=[];
let page;
const novel='第一章 风起\n\n　　林舟站在港口。\n\n——完——';
try{
  const context=await browser.newContext({viewport:{width:1100,height:760}});
  await context.addInitScript(seed=>{
    if(!sessionStorage.getItem('seeded')){
      localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));
      sessionStorage.setItem('seeded','1');
    }
  },{version:1,activeId:'book',openIds:['book'],settings:{theme:'light'},documents:[{id:'book',name:'正文.txt',text:novel,updatedAt:1}]});
  page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));  await page.goto(server.url);
  await page.waitForFunction(()=>window.velaReady===true);
  await openRecentFile(page,page.locator('[data-recent="book"]'));
  await page.waitForFunction(()=>!!window.velaEditorView);
  await page.evaluate(()=>{
    const view=velaEditorView,at=view.state.doc.toString().indexOf('林舟站在港口。');
    view.dispatch({selection:{anchor:at,head:at+'林舟站在港口。'.length}});
    view.focus();
    wenzhouShowSelectionMenu();
  });
  await page.locator('#selection-menu:not([hidden])').waitFor();
  assert.equal(await page.locator('#format-tools').isVisible(),false,'the format toolbar starts hidden');
  await page.locator('#selection-menu>button',{hasText:/^居中$/}).click();
  await page.waitForSelector('.cm-line.vela-format-center');
  assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.cm-line.vela-format-center')].map(node=>node.textContent.trim())),['林舟站在港口。']);
  await page.keyboard.press('Control+Alt+E');
  await page.waitForFunction(()=>document.querySelectorAll('.cm-line.vela-format-center').length===0);
  await page.keyboard.press('Control+Alt+E');
  await page.waitForSelector('.cm-line.vela-format-center');
  await page.evaluate(()=>window.wenzhouSave());
  await page.waitForFunction(()=>{
    const workspace=JSON.parse(localStorage.getItem('wenzhou.workspace'));
    const config=workspace.documents.find(doc=>(doc.path||doc.name)==='.vela');
    if(!config)return false;
    const value=JSON.parse(config.text).richText?.documents?.['正文.txt'];
    return value?.blocks?.some(block=>block.type==='align'&&block.value==='center');
  });
  await settled(page);
  assert.equal(await page.evaluate(()=>velaEditorView.state.doc.toString()),novel,'centering never changes the TXT text');
  console.log('PASS TXT 选区菜单居中、隐藏格式栏与格式记录');
}catch(error){
  await mkdir('test-results/center-selection',{recursive:true});
  await page?.screenshot({path:'test-results/center-selection/failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server?.close();
  if(errors.length)throw new Error(errors.join('\n'));
}
