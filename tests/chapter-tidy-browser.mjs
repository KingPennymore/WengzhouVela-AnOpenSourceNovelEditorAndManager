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
const original='第一章 风起\n林舟站在港口。\n　　他抬头看云。\n第二章 潮生\n潮水退去。';
const tidied='第一章 风起\n\n　　林舟站在港口。\n\n　　他抬头看云。\n\n第二章 潮生\n潮水退去。';
try{
  const context=await browser.newContext({viewport:{width:1200,height:820}});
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

  await page.evaluate(()=>{
    const view=velaEditorView,at=view.state.doc.toString().indexOf('林舟站在港口。');
    view.dispatch({selection:{anchor:at,head:at+'林舟站在港口。'.length}});
    view.focus();
  });
  await page.keyboard.press('Control+Alt+E');
  await page.waitForFunction(()=>[...document.querySelectorAll('.cm-line.vela-format-center')].some(line=>line.textContent.includes('林舟站在港口。')));
  await page.evaluate(()=>{
    const view=velaEditorView,at=view.state.doc.toString().indexOf('林舟站在港口。');
    view.dispatch({selection:{anchor:at+2,head:at+2}});
    view.focus();
  });
  await page.keyboard.press('Control+Shift+K');
  await page.locator('#command-search').fill('整理本章');
  await page.locator('.command-item',{hasText:'整理本章'}).click();
  await page.locator('#dialog.chapter-tidy-dialog[open]').waitFor();
  assert.equal(await page.locator('.chapter-tidy-preview section').count(),2,'before and after columns');
  assert.match(await page.locator('[data-tidy=before]').textContent(),/林舟站在港口。/);
  assert.match(await page.locator('[data-tidy=after]').textContent(),/^　　林舟站在港口。\n\n　　他抬头看云。$/,'default preview indents and separates paragraphs');
  assert.equal(await page.locator('[data-tidy=apply]').isDisabled(),false);

  await page.locator('[data-tidy=apply]').click();
  await page.waitForFunction(expected=>velaEditorView.state.doc.toString()===expected,tidied);
  await page.waitForFunction(()=>!document.querySelector('#dialog').open);
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('.cm-line.vela-format-center')].some(line=>line.textContent.includes('林舟站在港口。'))),true,'centered paragraph keeps its format after tidying');
  assert.equal(await page.evaluate(()=>window.wenzhouSave()),true,'saves after applying');

  await page.evaluate(()=>velaEditorView.focus());
  await page.keyboard.press('Control+z');
  await settled(page);
  await page.waitForFunction(expected=>velaEditorView.state.doc.toString()===expected,original);
  assert.equal(await page.evaluate(()=>window.wenzhouSave()),true,'undo can be saved manually');
  await page.waitForFunction(expected=>JSON.parse(localStorage.getItem('wenzhou.workspace')).documents[0].text===expected,original);
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('.cm-line.vela-format-center')].some(line=>line.textContent==='林舟站在港口。')),true,'undo restores the original center format');

  await page.keyboard.press('Control+Shift+K');
  await page.locator('#command-search').fill('整理本章');
  await page.locator('.command-item',{hasText:'整理本章'}).click();
  await page.locator('#dialog.chapter-tidy-dialog[open]').waitFor();
  await page.locator('[data-tidy=blank]').uncheck();
  const compact=await page.locator('[data-tidy=after]').textContent();
  assert.equal(compact,'　　林舟站在港口。\n　　他抬头看云。','unchecking blank lines closes the gap');
  await page.locator('[data-tidy=apply]').click();
  await page.waitForFunction(()=>velaEditorView.state.doc.toString().includes('　　林舟站在港口。\n　　他抬头看云。'));
  const second=await page.evaluate(()=>velaEditorView.state.doc.toString());
  assert.equal(second,'第一章 风起\n\n　　林舟站在港口。\n　　他抬头看云。\n\n第二章 潮生\n潮水退去。','chapter 2 is untouched');
  assert.match(second,/第二章 潮生\n潮水退去。$/);
  console.log('PASS 整理本章：选区章节、预览、应用、撤销、选项与相邻章节保护');
}catch(error){
  await mkdir('test-results/chapter-tidy',{recursive:true});
  await page?.screenshot({path:'test-results/chapter-tidy/failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server?.close();
  if(errors.length)throw new Error(errors.join('\n'));
}
