import {editorAction} from './mobile-editor-helper.mjs';
import {launchBrowser} from './browser-launch.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {noMotion,settled} from './wait-helpers.mjs';
import {createMap,mapText} from '../web/map.mjs';
import {createOutline,outlineText} from '../web/outline.mjs';
import {guide} from '../web/guide.mjs';
import {updateDrawingFill} from '../web/map-fill.mjs';
const m=createMap('精简试验');for(let r=0;r<15;r++)for(let q=0;q<15;q++)m.cells[q+','+r]={type:'draw'};updateDrawingFill(m,{algorithms:{boundary:{seed:42,smoothing:1,roughness:.4}}});const o=createOutline('剧情');o.nodes={a:{title:'旅程开始',summary:'一封来信改变了行程。',detail:'**晨雾**渐散。\n\n她向北方出发。',children:[]}};o.root='a';o.roots=['a'];const doc=(id,name,text)=>({id,name,path:name,text,updatedAt:1}),seed={version:1,documents:[doc('m','试验.vlmp',mapText(m)),doc('o','剧情.pcs',outlineText(o)),doc('g','使用指南.md',guide)],activeId:null,openIds:[],settings:{theme:'light'}},errors=[];
const server=await startSourceAppServer(),browser=await launchBrowser();await mkdir('test-results/planning/refinement',{recursive:true});

async function exercisePaneToolbars(page,open,width){
 await open('m');
 const globalTools=page.locator('.planning-quick-actions');
 const active=page.locator('.writing-window-active');
 const windowTabs=page.locator('[data-writing-window-tabs] [role=tab]');
 await globalTools.locator('[data-map-fit]').waitFor();
 await page.locator('[data-workbench-add]').click();
 await active.locator('.planning-local-actions [data-map-fit]').waitFor();
 assert.equal(await globalTools.count(),0,'opening a second pane relocates the retained toolbar');
 if(width<700)await windowTabs.last().tap();
 await page.locator('[data-writing-picker-file="剧情.pcs"]').click();
 await active.locator('.planning-local-actions [data-outline-fit]').waitFor();
 if(width<700){
  await windowTabs.first().tap();
  await active.locator('.planning-local-actions [data-map-fit]').waitFor();
  assert.equal(await globalTools.count(),0,'mobile tab switches keep actions inside the pane');
  await page.setViewportSize({width:320,height:640});
  const more=active.locator('.planning-overflow');
  await more.tap();
  await active.locator('[data-info-directory]').tap();
  await page.locator('#library-shell .map-directory').waitFor();
  await more.tap();
  await active.locator('[data-info-labels]').waitFor();
  return;
 }
 const mirror=page.locator('.writing-window-inactive .map-preview');
 await mirror.locator('.planning-local-actions [data-map-fit]').waitFor();
 assert.equal(await globalTools.count(),0,'loading an inactive preview does not replace the shell toolbar');
 await page.locator('[data-writing-window-divider]').first().press('Home');
 await mirror.locator('.map-toolbar.planning-toolbar-compact').waitFor();
 assert.equal(await mirror.locator('.planning-toolbar [data-tool]').count(),6,'compact mode and overflow retain all drawing tools');
 await mirror.locator('.planning-local-actions [data-range]').click();
 const sheet=active.locator('.planning-sheet');
 await sheet.waitFor();
 assert.equal(await active.locator('.planning-local-actions [data-range]').evaluate(button=>{
  const box=button.getBoundingClientRect();
  return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('button')===button;
 }),true,'the sheet leaves its pane toolbar clickable');
 await active.locator('.planning-local-actions [data-range]').click();
 await sheet.waitFor({state:'detached'});
 const toolbar=active.locator('.map-toolbar');
 await toolbar.locator('.planning-overflow').click();
 await toolbar.locator('.planning-menu [data-tool=symbol]').click();
 await active.locator('.map-tools-panel:not(.map-algorithm-dialog)').waitFor();
 assert.equal(await globalTools.count(),0);
 await page.locator('[data-writing-group-tabs] [aria-selected="true"]').click({button:'right'});
 await page.locator('[data-workbench-mode]').selectOption('single');
 await globalTools.locator('[data-map-fit]').waitFor();
}

try{for(const [width,theme] of [[390,'light'],[390,'dark'],[1280,'light']]){const context=await browser.newContext({viewport:{width,height:850},hasTouch:true});await noMotion(context);await context.addInitScript(seed=>localStorage.setItem('wenzhou.workspace',JSON.stringify(seed)),{...seed,settings:{theme}});const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));const open=async id=>{await p.keyboard.press('Control+Alt+h');await openRecentFile(p,p.locator('[data-recent='+id+']'));},stored=()=>p.evaluate(()=>{wenzhouSave();return JSON.parse(JSON.parse(localStorage.getItem('wenzhou.workspace')).documents.find(d=>d.id==='m').text);});await p.goto(server.url+'/?ui='+(width<900?'android':'windows'));await p.waitForFunction(()=>window.velaReady);await open('m');
 const tools=p.locator('button[data-tool=symbol]');await tools.tap();await p.locator('[data-symbol-category]').tap();await p.locator('.app-choice-menu').waitFor();await p.locator('[data-symbol-category]').tap();assert.equal(await p.locator('.app-choice-menu').count(),0,'second tap closes the same dropdown');await p.locator('[data-symbol-category]').tap();await p.locator('.app-choice-menu [data-value=terrain]').tap();assert.equal(await p.locator('[name=type] option').count(),9);await p.locator('[data-symbol-category]').tap();await p.locator('.app-choice-menu [data-value=building]').tap();assert.equal(await p.locator('[name=type] option').count(),9);assert.equal(await p.locator('[name=echelon]').count(),0);await p.locator('[data-symbol-category]').tap();await p.locator('.app-choice-menu [data-value=unit]').tap();
 const scroller=p.locator('.map-tools-panel:not(.map-algorithm-dialog) .map-tools-scroll');await scroller.evaluate(e=>e.scrollTop=0);const category=p.locator('[data-symbol-category]'),box=await category.boundingBox(),cdp=await context.newCDPSession(p),touch=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:box.x+box.width/2,y,radiusX:2,radiusY:2}]});await touch('touchStart',box.y+box.height/2);for(let y=0;y<=80;y+=10)await touch('touchMove',box.y+box.height/2-y);await touch('touchEnd',0);assert.ok(await scroller.evaluate(e=>e.scrollTop)>20,'scroll may start on a choice control');assert.equal(await p.locator('.app-choice-menu').count(),0,'a swipe does not open a choice');assert.equal(await category.inputValue(),'unit');
 await tools.tap();assert.ok(await p.locator('.map-tools-panel:not(.map-algorithm-dialog)').isHidden());await tools.tap();assert.ok(await p.locator('.map-tools-panel:not(.map-algorithm-dialog)').isVisible());await tools.tap();await p.locator('.planning-details-button').tap();await p.locator('.planning-sheet').waitFor();await p.locator('.planning-details-button').tap();assert.equal(await p.locator('.planning-sheet').count(),0);await p.locator('[data-range]').tap();await p.locator('.planning-sheet').waitFor();await p.locator('[data-range]').tap();assert.equal(await p.locator('.planning-sheet').count(),0);
 const cleanup=p.locator('[data-map-algorithms]');await cleanup.tap();await p.locator('.map-algorithm-dialog[open]').waitFor();await cleanup.tap();assert.equal(await p.locator('.map-algorithm-dialog').count(),0);await cleanup.tap();await p.locator('[data-algorithm-mode=simplify]').tap();const before=await stored();await p.locator('[data-preview-algorithm]').tap();await p.locator('[data-apply-algorithm]:not([disabled])').waitFor();assert.deepEqual(await stored(),before,'preview must not write a map');await settled(p);await p.screenshot({path:'test-results/planning/refinement/'+width+'-'+theme+'-simplify.png'});await p.locator('[data-apply-algorithm]').tap();assert.ok(Object.keys((await stored()).cells).length<100);assert.deepEqual((await stored()).generated,before.generated,'keep existing fills even if their saved parameters differ from current defaults');await p.locator('#quick-undo').tap();assert.equal(Object.keys((await stored()).cells).length,225);await p.locator('#quick-redo').tap();assert.ok(Object.keys((await stored()).cells).length<100);await cleanup.tap();await p.locator('[data-algorithm-mode=boundary]').tap();await p.locator('[data-preview-algorithm]').tap();await p.locator('[data-apply-algorithm]:not([disabled])').waitFor();await settled(p);await p.screenshot({path:'test-results/planning/refinement/'+width+'-'+theme+'-boundary.png'});await tools.tap();assert.equal(await p.locator('.map-algorithm-dialog').count(),0,'tools replace the boundary panel');await tools.tap();
 await open('o');await p.locator('[data-outline-fit]').tap();const card=p.locator('[data-node=a]');assert.equal(await card.locator('.outline-node-title').textContent(),'旅程开始');assert.match(await card.locator('.outline-node-summary').textContent(),/来信/);assert.match(await card.locator('.outline-node-detail').textContent(),/晨雾/);assert.ok(!(await card.locator('.outline-node-detail').textContent()).includes('**'));assert.notEqual(await card.locator('.outline-node-detail').evaluate(e=>getComputedStyle(e).borderTopStyle),'none');await card.tap();await p.locator('.outline-detail:not([hidden])').waitFor();if(width>=900){await card.tap();assert.ok(await p.locator('.outline-detail').isHidden());}else await p.locator('.outline-detail [data-close]').tap();await settled(p);await p.screenshot({path:'test-results/planning/refinement/'+width+'-'+theme+'-outline.png'});
 await open('g');await editorAction(p,'[data-display=preview]');await p.waitForFunction(()=>document.querySelectorAll('#preview img.vela-guide-icon').length>40&&[...document.querySelectorAll('#preview img.vela-guide-icon')].every(i=>i.complete&&i.naturalWidth>0));assert.ok(await p.locator('#preview img.vela-guide-icon').count()>40);assert.equal(await p.locator('#preview img.vela-guide-icon').first().evaluate(e=>e.clientWidth),24);await exercisePaneToolbars(p,open,width);await context.close();}assert.deepEqual(errors,[]);console.log('PASS 再次点击收起、侧栏触摸滑动防误触、地形建筑分类、后台保形精简预览与撤销、大纲分区、教程图标和多窗口工具栏');}finally{await browser.close();await server.close();}
