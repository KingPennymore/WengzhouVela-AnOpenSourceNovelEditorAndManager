import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

const server=await startSourceAppServer();
const browser=await launchBrowser();
const errors=[];
let page;
const original='第一章 风起\n林舟站在港口。\n他抬头看云。\n第二章 潮生\n潮水退去。';
try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  await context.addInitScript(seed=>{
    if(!sessionStorage.getItem('seeded')){
      localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));
      sessionStorage.setItem('seeded','1');
    }
  },{version:1,activeId:'book',openIds:['book'],settings:{theme:'light'},documents:[{id:'book',name:'正文.txt',text:original,updatedAt:1}]});
  page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.url);
  await page.waitForFunction(()=>window.velaReady===true);
  await openRecentFile(page,page.locator('[data-recent="book"]'));
  await page.waitForFunction(()=>!!window.velaEditorView);
  await page.evaluate(()=>{const view=velaEditorView;view.dispatch({selection:{anchor:view.state.doc.toString().indexOf('林舟站在港口。')}});});
  await page.evaluate(()=>window.wenzhouShowChapterTidy());
  await page.locator('#dialog.chapter-tidy-dialog[open]').waitFor();
  const box=await page.locator('#dialog').boundingBox();
  assert.ok(box.width<=390&&box.height<=844,`dialog fits the phone viewport: ${box.width}x${box.height}`);
  assert.equal(await page.locator('.chapter-tidy-preview').evaluate(element=>getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length),1,'preview stacks on phones');
  assert.equal(await page.locator('[data-tidy=apply]').isVisible(),true,'apply stays visible');
  await page.locator('[data-tidy=apply]').click();
  await page.waitForFunction(()=>velaEditorView.state.doc.toString()==='第一章 风起\n\n　　林舟站在港口。\n\n　　他抬头看云。\n\n第二章 潮生\n潮水退去。');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
  console.log('PASS 手机整理本章：全屏弹窗、单列预览与应用可用');
}catch(error){
  await mkdir('test-results/chapter-tidy-mobile',{recursive:true});
  await page?.screenshot({path:'test-results/chapter-tidy-mobile/failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server?.close();
  if(errors.length)throw new Error(errors.join('\n'));
}
