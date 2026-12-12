import assert from 'node:assert/strict';
import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';

const documents=[
  {id:'alpha',name:'Alpha.txt',path:'Alpha.txt',text:'Alpha manuscript',updatedAt:1},
  {id:'beta',name:'Beta.md',path:'Beta.md',text:'# Beta notes',updatedAt:1},
];
const server=await startSourceAppServer();
const browser=await launchBrowser();
try {
  const page=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(documents=>{
    if(!localStorage.getItem('wenzhou.workspace'))localStorage.setItem('wenzhou.workspace',JSON.stringify({
      version:1,documents,activeId:'alpha',openIds:['alpha'],settings:{theme:'light',autoNouns:false},
    }));
  },documents);
  await page.goto(server.url+'/?ui=windows');
  await page.waitForFunction(()=>window.velaReady);
  if(await page.locator('#start-page').isVisible())await openRecentFile(page,page.locator('[data-recent=alpha]'));
  const source=page.locator('#editor .cm-content');
  const inactive=page.locator('.writing-window-mirror .cm-content');
  const file=path=>page.locator(`[data-writing-picker-file="${path}"]:visible`);
  const texts=()=>page.evaluate(()=>Object.fromEntries(
    JSON.parse(localStorage.getItem('wenzhou.workspace')).documents.map(doc=>[doc.id,doc.text]),
  ));
  const active=async expected=>{
    await page.waitForFunction(expected=>document.querySelector('#current-name').textContent===expected,expected);
    await source.waitFor();
  };
  const save=()=>page.keyboard.press('Control+s');
  const append=async text=>{
    await source.focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(text);
    await save();
  };
  await active('Alpha.txt');
  await page.keyboard.press('Control+Alt+w');
  await file('Beta.md').click();
  await active('Beta.md');
  assert.equal(await page.locator('.cm-content[contenteditable=true]').count(),1);
  assert.equal(await inactive.innerText(),'Alpha manuscript');
  assert.equal(await page.locator('[data-writing-window-focus]').count(),0);
  await append(' edited');
  await inactive.click({position:{x:3,y:8}});
  await active('Alpha.txt');
  assert.equal(await source.evaluate(element=>element===document.activeElement),true);
  await page.keyboard.insertText('New ');
  await save();
  assert.equal((await texts()).alpha,'New Alpha manuscript');
  assert.equal((await texts()).beta,'# Beta notes edited');

  await inactive.click();
  await active('Beta.md');
  await page.keyboard.press('Control+z');
  await save();
  assert.equal((await texts()).beta,'# Beta notes');
  assert.equal((await texts()).alpha,'New Alpha manuscript');
  await page.setViewportSize({width:390,height:850});
  await page.locator('[data-writing-window-tabs]').waitFor();
  await inactive.waitFor({state:'hidden'});
  await page.locator('[data-writing-window-tabs]').getByRole('tab',{name:'Alpha.txt'}).click();
  await active('Alpha.txt');
  await page.keyboard.press('Control+z');
  await save();
  assert.equal((await texts()).alpha,'Alpha manuscript');
  await page.setViewportSize({width:1280,height:850});
  assert.equal(await inactive.innerText(),'# Beta notes');
  await page.keyboard.press('Control+Alt+x');
  await page.locator('[data-pane-change]').click();
  await file('Beta.md').click();
  await active('Beta.md');
  assert.equal(await inactive.innerText(),'# Beta notes');
  await append(' mirrored');
  await page.waitForFunction(()=>document.querySelector('.writing-window-mirror .cm-content')?.textContent==='# Beta notes mirrored');
  assert.equal((await texts()).beta,'# Beta notes mirrored');
  assert.deepEqual(errors,[]);
  console.log('PASS click-to-edit caret, independent undo/save, narrow pane tabs and same-file view synchronization');
} finally {
  await browser.close();
  await server.close();
}
