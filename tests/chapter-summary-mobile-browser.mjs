import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {settled} from './wait-helpers.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

const server=await startSourceAppServer();
const browser=await launchBrowser();
const errors=[];
let page;
const original='第一章 风起\n林舟来到港口。\n第二章 落雨\n旧友撑伞而来。';
const summary='港口相遇，旧友撑伞而来。';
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
  await page.evaluate(()=>{const view=velaEditorView;view.dispatch({selection:{anchor:view.state.doc.toString().indexOf('林舟')}});});
  await page.locator('#outline-toggle').click();
  await page.waitForFunction(()=>document.body.classList.contains('show-outline'));
  await page.locator('#summary-chapter').click();
  await page.locator('#dialog[open] #chapter-summary-input').waitFor();
  const box=await page.locator('#dialog').boundingBox();
  assert.ok(box.width<=390&&box.height<=844,`summary dialog fits the phone: ${box.width}x${box.height}`);
  assert.equal(await page.locator('#chapter-summary-input').isVisible(),true);
  assert.equal(await page.locator('#dialog-submit').isVisible(),true,'save stays visible');
  await page.locator('#chapter-summary-input').fill(summary);
  await page.locator('#dialog-submit').click();
  await page.waitForFunction(()=>!document.querySelector('#dialog').open);
  await settled(page);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
  assert.equal(await page.locator('#outline-list .chapter-summary').first().textContent(),summary);
  assert.deepEqual(errors,[],'no page errors');
  console.log('PASS 手机本章梗概：目录入口、弹窗适配、保存与显示');
}catch(error){
  await mkdir('test-results/chapter-summary-mobile',{recursive:true});
  await page?.screenshot({path:'test-results/chapter-summary-mobile/failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server?.close();
}
