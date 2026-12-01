import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {settled} from './wait-helpers.mjs';
import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';

// Text-to-image is a local canvas tool: selection/chapter text can be styled and exported without
// changing the TXT document or its .vela sidecar.
const server=await startSourceAppServer();
const browser=await launchBrowser();
const errors=[];
let page;
const novel='第一章 风起\n\n　　林舟站在港口。\n\n——完——';
try{
  const context=await browser.newContext({viewport:{width:1200,height:820},acceptDownloads:true});
  await context.addInitScript(seed=>{
    if(!sessionStorage.getItem('seeded')){
      localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));
      sessionStorage.setItem('seeded','1');
    }
  },{version:1,activeId:'book',openIds:['book'],settings:{theme:'light'},documents:[{id:'book',name:'正文.txt',text:novel,updatedAt:1}]});
  page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.url);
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
  assert.equal(await page.locator('#format-tools').isVisible(),false,'format toolbar is off');
  await page.locator('.selection-more-toggle').click();
  assert.equal(await page.getByRole('menuitem',{name:/文字转图片/}).count(),0,'text-to-image is no longer in the selection menu');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+K');
  await page.locator('#command-search').fill('文字转图片');
  await page.locator('.command-item',{hasText:'文字转图片'}).click();
  await page.locator('#dialog.text-image-dialog[open]').waitFor();
  const textarea=page.locator('[data-ti=text]');
  assert.match(await textarea.inputValue(),/林舟站在港口/,'selection is the starting text');
  let canvas=await page.evaluate(()=>{const c=document.querySelector('[data-ti=canvas]');return {w:c.width,h:c.height};});
  assert.deepEqual(canvas,{w:1080,h:1440},'default portrait canvas');

  const longText=Array.from({length:80},(_,i)=>`　　第${i+1}段，海上起了风，林舟把缆绳又收紧了一圈。`).join('\n\n');
  await textarea.fill(longText);
  await page.waitForFunction(()=>{const m=/共 (\d+) 张/.exec(document.querySelector('[data-ti=pages]').textContent);return !!m&&Number(m[1])>1;});
  const pages=await page.locator('[data-ti=pages]').textContent();
  assert.match(pages,/共 \d+ 张/);
  assert.ok(Number(pages.match(/共 (\d+) 张/)[1])>1,'long text paginates');

  await page.locator('[data-ti=preset]').selectOption('square');
  await page.waitForFunction(()=>document.querySelector('[data-ti=canvas]').width===1080&&document.querySelector('[data-ti=canvas]').height===1080);
  canvas=await page.evaluate(()=>{const c=document.querySelector('[data-ti=canvas]');return {w:c.width,h:c.height};});
  assert.deepEqual(canvas,{w:1080,h:1080},'preset changes the canvas');

  await page.locator('[data-ti=theme]').selectOption('moon');
  await page.locator('[data-ti=direction]').selectOption('v');
  await page.waitForFunction(()=>document.querySelector('[data-ti=canvas]').width===1080);
  const dark=await page.evaluate(()=>{const c=document.querySelector('[data-ti=canvas]'),p=c.getContext('2d').getImageData(4,4,1,1).data;return [...p];});
  assert.ok(dark[0]<80&&dark[1]<80&&dark[2]<80,'night theme paints a dark background');

  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('[data-ti=export]').click()]);
  assert.match(download.suggestedFilename(),/文字图-\d{8}(?:-\d+)?\.png$/);
  const file=await download.path();
  const bytes=await readFile(file);
  assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10],'exported file is a PNG');
  assert.ok(bytes.length>1000,'PNG has content');

  await page.locator('#dialog-close').click();
  await page.waitForFunction(()=>!document.querySelector('#dialog').open);
  await settled(page);
  assert.equal(await page.evaluate(()=>velaEditorView.state.doc.toString()),novel,'text-to-image never changes the manuscript');
  console.log('PASS 文字转图片：命令面板入口、分页、画布预设、夜墨主题与 PNG 导出');
}catch(error){
  await mkdir('test-results/text-image',{recursive:true});
  await page?.screenshot({path:'test-results/text-image/failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server?.close();
  if(errors.length)throw new Error(errors.join('\n'));
}
