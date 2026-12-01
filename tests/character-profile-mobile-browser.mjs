import test from 'node:test';
import assert from 'node:assert/strict';
import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {noMotion} from './wait-helpers.mjs';
import {createOutline,outlineText} from '../web/outline.mjs';

const outline=createOutline('人物');
outline.view='relations';
outline.relations={nodes:{'r-1':{title:'甲',children:[],role:'调查员',aliases:['阿甲'],profile:[{label:'年龄',value:'二十八'}]}},edges:[]};
const seed={version:1,documents:[{id:'o',name:'人物.pcs',path:'人物.pcs',text:outlineText(outline),updatedAt:1}],activeId:null,openIds:[],settings:{theme:'light'}};
const server=await startSourceAppServer(),browser=await launchBrowser(),context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}),errors=[];
await noMotion(context);
await context.addInitScript(seed=>{if(!localStorage.getItem('wenzhou.workspace'))localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));},seed);
const p=await context.newPage();
p.on('pageerror',error=>errors.push(error.message));
try{
  await p.goto(server.url);
  await p.waitForFunction(()=>window.velaReady);
  await openRecentFile(p,p.locator('[data-recent=o]'));
  await p.locator('[data-node="r-1"]').click();
  await p.locator('.character-profile').waitFor();
  assert.ok(await p.locator('.outline-detail').isVisible(),'character details open on mobile');
  assert.equal(await p.locator('[name=role]').inputValue(),'调查员');
  assert.equal(await p.locator('[data-profile-row] [data-entry-label]').inputValue(),'年龄');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
  assert.equal(await p.locator('[data-avatar]').isVisible(),true,'portrait picker is reachable');
  assert.deepEqual(errors,[]);
  console.log('PASS 手机人物档案：底部详情、身份/别名/自定义条目与头像入口可用');
}catch(error){
  await p.screenshot({path:'test-results/character-profile-mobile-failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server.close();
}
