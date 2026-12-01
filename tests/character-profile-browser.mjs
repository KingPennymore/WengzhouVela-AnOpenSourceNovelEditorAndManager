import test from 'node:test';
import assert from 'node:assert/strict';
import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {noMotion,settled} from './wait-helpers.mjs';
import {createOutline,outlineText} from '../web/outline.mjs';

const portrait=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=','base64'),
  outline=createOutline('人物');
outline.view='relations';
outline.relations={nodes:{'r-1':{title:'甲',children:[]}},edges:[]};
const seed={version:1,documents:[{id:'o',name:'人物.pcs',path:'人物.pcs',text:outlineText(outline),updatedAt:1}],activeId:null,openIds:[],settings:{theme:'light'}};
const server=await startSourceAppServer(),browser=await launchBrowser(),context=await browser.newContext({viewport:{width:1280,height:850}}),errors=[];
await noMotion(context);
await context.addInitScript(seed=>{if(!localStorage.getItem('wenzhou.workspace'))localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));},seed);
const p=await context.newPage();
p.on('pageerror',error=>errors.push(error.message));
const stored=()=>p.evaluate(()=>{wenzhouSave();return JSON.parse(JSON.parse(localStorage.getItem('wenzhou.workspace')).documents.find(d=>d.id==='o').text);});
try{
  await p.goto(server.url+'/?ui=harmonyos');
  await p.waitForFunction(()=>window.velaReady);
  await openRecentFile(p,p.locator('[data-recent=o]'));
  await p.locator('[data-outline-mode=relations]').waitFor();
  await p.locator('[data-node="r-1"]').click();
  await p.locator('.character-profile [name=role]').waitFor();
  await p.locator('[name=role]').fill('调查员');
  await p.locator('[name=aliases]').fill('阿甲，甲');
  await p.locator('[data-add-entry]').click();
  await p.locator('[data-profile-row] [data-entry-label]').last().fill('年龄');
  await p.locator('[data-profile-row] [data-entry-value]').last().fill('二十八');
  await p.locator('[data-avatar]').setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:portrait});
  await p.locator('[data-avatar-preview] img').waitFor();
  await p.locator('.outline-detail button[type=submit]').click();
  await settled(p);
  let value=await stored(),node=value.relations.nodes['r-1'];
  assert.equal(node.role,'调查员');
  assert.deepEqual(node.aliases,['阿甲','甲']);
  assert.deepEqual(node.profile,[{label:'年龄',value:'二十八'}]);
  assert.match(node.avatar,/^data:image\/jpeg;base64,/);
  assert.equal(await p.locator('[data-card="r-1"] .relation-role').textContent(),'调查员');
  assert.equal(await p.locator('[data-card="r-1"] .relation-monogram img').count(),1);

  await p.reload();
  await p.waitForFunction(()=>window.velaReady);
  await openRecentFile(p,p.locator('[data-recent=o]'));
  await p.locator('[data-outline-mode=relations]').waitFor();
  await p.locator('[data-node="r-1"]').click();
  assert.equal(await p.locator('[name=role]').inputValue(),'调查员');
  assert.equal(await p.locator('[name=aliases]').inputValue(),'阿甲，甲');
  assert.equal(await p.locator('[data-profile-row] [data-entry-label]').first().inputValue(),'年龄');
  assert.equal(await p.locator('[data-avatar-preview] img').count(),1);
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
  await server.close();
}
