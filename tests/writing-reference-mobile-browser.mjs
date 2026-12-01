import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {createOutline,outlineText} from '../web/outline.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

// At phone width the same writing row stays reachable and still opens the reference drawer.
const server=await startSourceAppServer();
const browser=await launchBrowser();
const errors=[];let page;
const outline=createOutline('人物与关系');
outline.relations.nodes={a:{title:'林舟',role:'主角',children:[]},b:{title:'苏晚',role:'港务员',children:[]}};
outline.relations.edges=[{id:'e1',from:'a',to:'b',label:'认识'}];
try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.addInitScript(seed=>{localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));},{version:1,activeId:'book',openIds:['book'],settings:{theme:'light'},documents:[
    {id:'book',name:'正文.txt',path:'正文.txt',text:'第一章 风起\n\n　　林舟站在港口。',updatedAt:1},
    {id:'plan',name:'人物与关系.pcs',path:'人物与关系.pcs',text:outlineText(outline),updatedAt:2}
  ]});
  page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.url);
  await page.waitForFunction(()=>window.velaReady===true);
  await openRecentFile(page,page.locator('[data-recent="book"]'));
  await page.waitForFunction(()=>!!window.velaEditorView);
  assert.equal(await page.locator('#writing-tools').isVisible(),true);
  for(const id of ['#writing-center','#writing-summary','#writing-characters','#writing-relations','#writing-glossary'])
    assert.equal(await page.locator(id).isVisible(),true,`${id} is visible on phone`);
  await page.evaluate(()=>{
    const view=velaEditorView,at=view.state.doc.toString().indexOf('林舟站在港口。');
    view.dispatch({selection:{anchor:at,head:at+'林舟站在港口。'.length}});view.focus();
  });
  await page.locator('#writing-center').click();
  await page.waitForSelector('.cm-line.vela-format-center');
  await page.locator('#writing-characters').click();
  await page.waitForSelector('[data-reference-pane="characters"]:not([hidden])');
  assert.equal(await page.locator('#outline-shell .sidebar-view-title').innerText(),'人物档案');
  assert.equal(await page.locator('#reference-characters .reference-card').count(),2);
  assert.equal(await page.locator('#outline-shell').isVisible(),true);
  console.log('PASS 手机写作工具条与资料抽屉');
}catch(error){
  await mkdir('test-results/writing-reference-mobile',{recursive:true});
  await page?.screenshot({path:'test-results/writing-reference-mobile/failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server?.close();
  if(errors.length)throw new Error(errors.join('\n'));
}
