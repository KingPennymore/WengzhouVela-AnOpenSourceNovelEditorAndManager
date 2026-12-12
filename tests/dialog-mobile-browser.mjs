import {settingsSection,closeSettings} from './settings-helper.mjs';
import {launchBrowser} from './browser-launch.mjs';
import {selectAppView} from './navigation-helper.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {noMotion,settled,until} from './wait-helpers.mjs';
import {createMap,mapText} from '../web/map.mjs';
const out='test-results/dialog-mobile';await mkdir(out,{recursive:true});
const map=createMap('北境');map.markers=[{id:'port',x:0,y:0,name:'港口',category:'城市'}];
const seed={version:1,documents:[{id:'book',name:'航程.txt',path:'航程.txt',text:'第一章 航程\n\n远处的灯塔亮着。',updatedAt:1},{id:'map',name:'北境.vlmp',path:'北境.vlmp',text:mapText(map),updatedAt:1}],folders:Array.from({length:24},(_,i)=>'资料/'+String(i+1).padStart(2,'0')+' · 航行记录'),activeId:null,openIds:[],settings:{theme:'light'}};
const server=await startSourceAppServer(),browser=await launchBrowser();
try{for(const [width,height,theme] of [[1280,850,'light'],[1280,850,'dark'],[390,844,'light'],[390,844,'dark'],[320,640,'light'],[844,390,'light']]){
 const context=await browser.newContext({viewport:{width,height},hasTouch:width<900,isMobile:width<=600});await noMotion(context);
 await context.addInitScript(seed=>{if(!localStorage.getItem('wenzhou.workspace'))localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));let visualHeight=null,visualTop=0;const visual=new EventTarget();Object.defineProperties(visual,{height:{get:()=>visualHeight??innerHeight},width:{get:()=>innerWidth},scale:{value:1},offsetTop:{get:()=>visualTop},offsetLeft:{value:0}});Object.defineProperty(window,'visualViewport',{value:visual,configurable:true});window.setTestKeyboardHeight=(value,top=0)=>{visualHeight=value;visualTop=top;visual.dispatchEvent(new Event('resize'));};},{...seed,settings:{theme}});
 const page=await context.newPage(),errors=[],prefix=`${width}-${height}-${theme}`;page.on('pageerror',e=>errors.push(e.message));
 const shot=async name=>{await settled(page);await page.screenshot({path:`${out}/${prefix}-${name}.png`});};
 const back=async()=>{assert.equal(await page.evaluate(()=>wenzhouBack()),true);await settled(page);};
 const bounds=async()=>{await settled(page);const geometry=await page.locator('#dialog').evaluate(dialog=>{const r=dialog.getBoundingClientRect(),body=dialog.querySelector('#dialog-body').getBoundingClientRect(),save=dialog.querySelector('#dialog-submit'),cancel=dialog.querySelector('#dialog-cancel'),isSettings=dialog.classList.contains('settings-dialog'),button=isSettings?dialog.querySelector('#dialog-close'):save.hidden?cancel:save,b=button.getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,top:r.top,visual:visualViewport.height,width:innerWidth,bodyBottom:body.bottom,isSettings,buttonTop:b.top,reachable:document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('button')===button,overflow:dialog.scrollWidth>dialog.clientWidth+1};});assert.ok(geometry.left>=0&&geometry.right<=geometry.width+1&&geometry.top>=0&&geometry.bottom<=geometry.visual+1,JSON.stringify(geometry));assert.ok((geometry.isSettings||geometry.bodyBottom<=geometry.buttonTop+1)&&geometry.reachable&&!geometry.overflow,JSON.stringify(geometry));};
 try{
  await page.goto(server.url+'/?ui='+(width<900?'android':'harmonyos'));await page.waitForFunction(()=>window.velaReady);await openRecentFile(page,page.locator('[data-recent=book]'));
  if((width===390&&theme==='light')||width===844){
   await page.locator('#mobile-library').click();
   await page.locator('#doc-search').focus();
   await page.locator('#doc-search').fill('航程');
   const drawerBounds=async expectedTop=>page.evaluate(top=>{
    const root=document.querySelector('#app').getBoundingClientRect(),drawer=document.querySelector('#library-shell').getBoundingClientRect(),field=document.querySelector('#doc-search').getBoundingClientRect(),opener=document.querySelector('#mobile-library'),anchor=opener.getBoundingClientRect();
    return {rootTop:root.top,rootHeight:root.height,drawerTop:drawer.top,drawerBottom:drawer.bottom,drawerHeight:drawer.height,fieldTop:field.top,fieldBottom:field.bottom,anchorBottom:anchor.bottom,visibleBottom:top+240,openerReachable:document.elementFromPoint(anchor.x+anchor.width/2,anchor.y+anchor.height/2)?.closest('button')===opener,documentY:scrollY};
   },expectedTop);
   const assertDrawer=async top=>{
    await settled(page);
    const result=await drawerBounds(top);
    assert.ok(result.rootHeight===240&&result.rootTop===top&&result.drawerHeight>=64,JSON.stringify(result));
    assert.ok(result.drawerTop>=result.anchorBottom-1&&result.drawerBottom<=result.visibleBottom+1,JSON.stringify(result));
    assert.ok(result.fieldTop>=result.drawerTop-1&&result.fieldBottom<=result.drawerBottom+1&&result.openerReachable&&result.documentY===0,JSON.stringify(result));
   };
   await page.evaluate(()=>setTestKeyboardHeight(240,14));
   await page.waitForFunction(()=>document.body.dataset.keyboard==='true');
   await assertDrawer(14);
   await page.evaluate(()=>setTestKeyboardHeight(null));
   await page.waitForFunction(()=>document.body.dataset.keyboard==='false');
   await page.setViewportSize({width,height:240});
   await page.waitForFunction(()=>document.body.dataset.keyboard==='true'&&document.documentElement.style.getPropertyValue('--visual-bottom')==='0px');
   await assertDrawer(0);
   assert.equal(await page.locator('#doc-search').inputValue(),'航程');
   await page.setViewportSize({width,height});
   await page.waitForFunction(()=>document.body.dataset.keyboard==='false');
   await page.locator('#doc-search').fill('');
   await page.locator('#mobile-library').click();
  }
  await page.keyboard.press('Control+n');await page.locator('#dialog [name=name]').fill('新航程.txt');assert.equal(await page.locator('#dialog').getAttribute('aria-labelledby'),'dialog-title');await bounds();await shot('new-file');if(width===390&&theme==='light'){await page.setViewportSize({width:844,height:390});await bounds();assert.equal(await page.locator('#dialog [name=name]').inputValue(),'新航程.txt');await page.setViewportSize({width,height});await bounds();}
  await page.locator('#dialog [name=name]').fill('错误/文件.txt');await page.locator('#dialog-submit').click();await page.waitForFunction(()=>document.querySelector('#dialog-error').textContent.length>0);assert.equal(await page.locator('#dialog [name=name]').inputValue(),'错误/文件.txt');assert.equal(await page.locator('#dialog').getAttribute('aria-busy'),'false');await bounds();await shot('validation');
  await page.locator('#dialog [name=name]').fill('新航程.txt');const visibleHeight=Math.min(430,height-130);
  // A transient IME frame must not collapse the shell before the viewport settles.
  await page.evaluate(()=>setTestKeyboardHeight(130));await page.waitForTimeout(40);
  assert.ok(parseFloat(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--app-height')))>height*.5);
  await page.evaluate(value=>setTestKeyboardHeight(value),visibleHeight);await page.waitForFunction(()=>document.body.dataset.keyboard==='true');await bounds();assert.ok(await page.locator('#dialog [name=name]').evaluate(input=>{const field=input.getBoundingClientRect(),body=input.closest('#dialog-body').getBoundingClientRect();return field.top>=body.top-1&&field.bottom<=body.bottom+1;}),'focused field stays above footer');await shot('keyboard');assert.equal(await page.evaluate(()=>scrollY),0);assert.equal(await page.locator('#dialog [name=name]').inputValue(),'新航程.txt');
  await page.evaluate(()=>setTestKeyboardHeight(null));await page.waitForFunction(()=>document.body.dataset.keyboard==='false');await page.locator('#dialog-submit').click();await page.waitForFunction(()=>!document.querySelector('#dialog').open);await page.waitForFunction(()=>document.querySelector('#current-name').textContent==='新航程.txt');
  await page.locator('#more-tools').click();await page.locator('#settings').click();await bounds();await shot('settings');await settingsSection(page,'editing');await page.locator('#dialog [name=fontSize]').fill('19');await page.evaluate(value=>setTestKeyboardHeight(value),Math.min(430,height-130));await page.waitForFunction(()=>document.body.dataset.keyboard==='true');await bounds();assert.ok(await page.locator('#dialog [name=fontSize]').evaluate(input=>{const field=input.getBoundingClientRect(),pane=input.closest('.settings-content').getBoundingClientRect();return field.top>=pane.top-1&&field.bottom<=pane.bottom+1;}));await shot('settings-keyboard');await page.evaluate(()=>setTestKeyboardHeight(null));await page.waitForFunction(()=>document.body.dataset.keyboard==='false');assert.equal(await page.locator('#dialog [name=fontSize]').inputValue(),'19');await closeSettings(page);await page.waitForFunction(()=>document.activeElement.id==='more-tools');
  await page.locator('#more-tools').click();await back();assert.equal(await page.locator('#more-tools').getAttribute('aria-expanded'),'false');
  await page.locator('#mobile-library').click();await page.locator('#open-trash').click();assert.equal(await page.locator('#dialog-submit').isVisible(),false);assert.equal(await page.locator('#dialog-cancel').textContent(),'关闭');await bounds();await shot('read-only');await back();assert.equal(await page.locator('#dialog').evaluate(el=>el.open),false);await back();assert.equal(await page.locator('#library-shell').evaluate(el=>el.inert),true);
  await page.keyboard.press('Control+Alt+h');await openRecentFile(page,page.locator('[data-recent=map]'));await page.locator('.map-stage canvas').waitFor();await page.locator('.planning-overflow').click();await back();assert.equal(await page.locator('.planning-overflow').getAttribute('aria-expanded'),'false');await page.locator('.planning-details-button').click();await back();await page.waitForFunction(()=>!document.querySelector('.planning-sheet'));
  // Pause a fake login request: busy state must prevent duplicate submits and accidental dismissal.
  if(width===390&&theme==='light'){
   let release,requests=0;const gate=new Promise(resolve=>release=resolve);await page.route('https://api.github.com/user',async route=>{requests++;await gate;await route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({message:'Test login rejected'})});});
   await selectAppView(page,'github');await page.locator('#token-login').click();await page.locator('#dialog [name=token]').fill('test-placeholder');await page.locator('#dialog-submit').click();await page.waitForFunction(()=>document.querySelector('#dialog').getAttribute('aria-busy')==='true');assert.ok(await until(()=>requests===1));assert.equal(await page.locator('#dialog-cancel').isDisabled(),true);assert.equal(await page.locator('#dialog-close').isDisabled(),true);await page.evaluate(()=>document.querySelector('#dialog-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.equal(requests,1);await back();assert.equal(await page.locator('#dialog').evaluate(el=>el.open),true);await shot('busy');release();await page.waitForFunction(()=>document.querySelector('#dialog').getAttribute('aria-busy')==='false');assert.ok(await page.locator('#dialog-error').isVisible());assert.equal(await page.locator('#dialog [name=token]').inputValue(),'test-placeholder');assert.equal(await page.locator('#dialog-body').evaluate(el=>el.inert),false);await back();
  }
  assert.deepEqual(errors,[]);console.log('PASS dialogs/mobile '+prefix);
 }catch(error){await page.screenshot({path:`${out}/${prefix}-failure.png`});console.log(errors);throw error;}finally{await context.close();}
}}finally{await browser.close();await server.close();}
