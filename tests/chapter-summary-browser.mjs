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
const original='第一章 风起\n林舟来到港口。\n\n第二章 落雨\n旧友撑伞而来。';
const summary='林舟来到港口，遇到撑伞的旧友。';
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
    const view=velaEditorView,at=view.state.doc.toString().indexOf('林舟');
    view.dispatch({selection:{anchor:at,head:at}});
    view.focus();
  });
  await page.keyboard.press('Control+Shift+K');
  await page.locator('#command-search').fill('本章梗概');
  await page.locator('.command-item',{hasText:'本章梗概'}).click();
  await page.locator('#dialog[open] #chapter-summary-input').waitFor();
  assert.match(await page.locator('.chapter-summary-heading').textContent(),/第一章 风起/);
  assert.equal(await page.locator('#chapter-summary-count').textContent(),'0 / 500');
  await page.locator('#chapter-summary-input').fill(summary);
  assert.equal(await page.locator('#chapter-summary-count').textContent(),`${[...summary].length} / 500`);
  await page.locator('#dialog-submit').click();
  await page.waitForFunction(()=>!document.querySelector('#dialog').open);
  await settled(page);

  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('wenzhou.workspace')));
  assert.equal(saved.documents.find(doc=>doc.id==='book').text,original,'TXT itself is unchanged');
  const vela=saved.documents.find(doc=>doc.name==='.vela');
  assert.ok(vela,'a work .vela is created');
  const config=JSON.parse(vela.text);
  assert.equal(config.reading.items,undefined,'the new work still reads every file');
  const notes=config.chapters.summaries['正文.txt'];
  assert.equal(Object.values(notes)[0].summary,summary);

  await page.locator('#outline-toggle').click();
  await page.locator('#outline-list .chapter-summary').waitFor();
  assert.equal(await page.locator('#outline-list .chapter-summary').first().textContent(),summary);
  await page.locator('#chapter-search').fill('港口');
  await settled(page);
  assert.equal(await page.locator('#outline-list .chapter').count(),1,'search matches the summary');
  assert.match(await page.locator('#outline-list .chapter').textContent(),/第一章 风起/);
  await page.locator('#chapter-search').fill('');
  await settled(page);

  await page.evaluate(()=>{
    const view=velaEditorView,at=view.state.doc.toString().indexOf('林舟');
    view.dispatch({selection:{anchor:at,head:at}});view.focus();
  });
  await page.locator('#summary-chapter').click();
  await page.locator('#dialog[open] #chapter-summary-input').waitFor();
  assert.equal(await page.locator('#chapter-summary-input').inputValue(),summary);
  await page.locator('#chapter-summary-clear').click();
  assert.equal(await page.locator('#chapter-summary-input').inputValue(),'');
  await page.locator('#dialog-submit').click();
  await page.waitForFunction(()=>!document.querySelector('#dialog').open);
  await settled(page);
  assert.equal(await page.locator('#outline-list .chapter-summary').count(),0,'cleared summary leaves the row');
  const cleared=await page.evaluate(()=>JSON.parse(localStorage.getItem('wenzhou.workspace')).documents.find(doc=>doc.name==='.vela').text);
  assert.equal(JSON.parse(cleared).chapters.summaries,undefined);
  assert.equal(await page.evaluate(()=>velaEditorView.state.doc.toString()),original);
  assert.deepEqual(errors,[],'no page errors');
  console.log('PASS 本章梗概：命令入口、保存、目录显示、搜索、清除与 TXT 不变');
}catch(error){
  await mkdir('test-results/chapter-summary',{recursive:true});
  await page?.screenshot({path:'test-results/chapter-summary/failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server.close();
}
