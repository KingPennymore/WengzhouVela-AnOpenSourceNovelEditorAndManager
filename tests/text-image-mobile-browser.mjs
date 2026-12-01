import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

// The text-to-image dialog becomes a full-height tool on phones; controls and export stay reachable.
const server=await startSourceAppServer();
const browser=await launchBrowser();
const errors=[];
let page;
try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  await context.addInitScript(seed=>{
    if(!sessionStorage.getItem('seeded')){
      localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));
      sessionStorage.setItem('seeded','1');
    }
  },{version:1,activeId:'book',openIds:['book'],settings:{theme:'light'},documents:[{id:'book',name:'正文.txt',text:'第一章 风起\n\n　　林舟站在港口。\n\n——完——',updatedAt:1}]});
  page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.url);
  await page.waitForFunction(()=>window.velaReady===true);
  await openRecentFile(page,page.locator('[data-recent="book"]'));
  await page.waitForFunction(()=>!!window.velaEditorView);
  await page.evaluate(()=>window.wenzhouShowTextImage('　　手机上的文字，也要排得舒服。'));
  await page.locator('#dialog.text-image-dialog[open]').waitFor();
  const box=await page.locator('#dialog').boundingBox();
  assert.ok(box.width<=390&&box.height<=844,`dialog fits the phone viewport: ${box.width}x${box.height}`);
  assert.equal(await page.locator('[data-ti=text]').inputValue(),'手机上的文字，也要排得舒服。');
  await page.locator('[data-ti=direction]').selectOption('v');
  await page.locator('[data-ti=export]').scrollIntoViewIfNeeded();
  assert.equal(await page.locator('[data-ti=export]').isVisible(),true,'export stays visible');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
  console.log('PASS 手机文字转图片：全屏弹窗、竖排与导出入口可用');
}catch(error){
  await mkdir('test-results/text-image-mobile',{recursive:true});
  await page?.screenshot({path:'test-results/text-image-mobile/failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server?.close();
  if(errors.length)throw new Error(errors.join('\n'));
}
