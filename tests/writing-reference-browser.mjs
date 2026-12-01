import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {createOutline,outlineText} from '../web/outline.mjs';
import {createGlossary,glossaryText} from '../web/glossary.mjs';
import {createVela,velaText} from '../web/vela.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

// The writing row and the right-side reference tabs keep centering, chapter summaries,
// characters, relationships and the glossary one click away from the manuscript.
const server=await startSourceAppServer();
const browser=await launchBrowser();
const errors=[];let page;
const novel='第一章 风起\n\n　　林舟站在港口。\n\n第二章 夜航\n\n　　苏晚点亮灯。';
const outline=createOutline('人物与关系');
outline.relations.nodes={
  a:{title:'林舟',role:'主角',aliases:['阿舟'],profile:[{label:'年龄',value:'24'}],children:[]},
  b:{title:'苏晚',role:'港务员',children:[]}
};
outline.relations.edges=[{id:'e1',from:'a',to:'b',label:'认识'}];
const glossary=createGlossary('术语库');
glossary.entries=[{id:'t1',term:'夜航',definition:'夜间航行',aliases:['夜船'],category:'事件'}];
const vela=createVela('航程');vela.editor={glossaries:['术语库.gly']};
try{
  const context=await browser.newContext({viewport:{width:1200,height:800}});
  await context.addInitScript(seed=>{
    if(!sessionStorage.getItem('seeded')){
      localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));
      sessionStorage.setItem('seeded','1');
    }
  },{version:1,activeId:'book',openIds:['book'],settings:{theme:'light'},documents:[
    {id:'book',name:'正文.txt',path:'正文.txt',text:novel,updatedAt:1},
    {id:'plan',name:'人物与关系.pcs',path:'人物与关系.pcs',text:outlineText(outline),updatedAt:2},
    {id:'gly',name:'术语库.gly',path:'术语库.gly',text:glossaryText(glossary),updatedAt:3},
    {id:'cfg',name:'.vela',path:'.vela',text:velaText(vela),updatedAt:4}
  ]});
  page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.url);
  await page.waitForFunction(()=>window.velaReady===true);
  await openRecentFile(page,page.locator('[data-recent="book"]'));
  await page.waitForFunction(()=>!!window.velaEditorView);

  assert.equal(await page.locator('#format-tools').isVisible(),false,'the optional format bar may stay hidden');
  assert.equal(await page.locator('#writing-tools').isVisible(),true,'writing actions are always visible');
  for(const id of ['#writing-center','#writing-summary','#writing-characters','#writing-relations','#writing-glossary'])
    assert.equal(await page.locator(id).isVisible(),true,`${id} is visible`);
  await page.evaluate(()=>{
    const view=velaEditorView,at=view.state.doc.toString().indexOf('林舟站在港口。');
    view.dispatch({selection:{anchor:at,head:at+'林舟站在港口。'.length}});view.focus();
  });
  await page.locator('#writing-center').click();
  await page.waitForSelector('.cm-line.vela-format-center');
  assert.equal(await page.locator('#writing-center').getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>window.wenzhouSave());
  await page.waitForFunction(()=>{
    const workspace=JSON.parse(localStorage.getItem('wenzhou.workspace'));
    const config=workspace.documents.find(doc=>(doc.path||doc.name)==='.vela');
    const value=config&&JSON.parse(config.text).richText?.documents?.['正文.txt'];
    return !!value?.blocks?.some(block=>block.type==='align'&&block.value==='center');
  });
  await page.locator('#writing-center').click();
  await page.waitForFunction(()=>document.querySelectorAll('.cm-line.vela-format-center').length===0);
  assert.equal(await page.locator('#writing-center').getAttribute('aria-pressed'),'false');

  await page.locator('#writing-characters').click();
  await page.waitForSelector('[data-reference-pane="characters"]:not([hidden])');
  assert.equal(await page.locator('#outline-shell .sidebar-view-title').innerText(),'人物档案');
  assert.equal(await page.locator('#reference-characters .reference-card').count(),2);
  assert.match(await page.locator('#reference-characters').innerText(),/林舟/);
  await page.locator('#reference-characters .reference-card',{hasText:'林舟'}).click();
  await page.waitForFunction(()=>document.querySelector('#document-tabs [data-tab="plan"]')?.getAttribute('aria-selected')==='true');
  assert.equal(await page.locator('#preview [data-outline-mode="relations"]').getAttribute('aria-pressed'),'true');

  await page.locator('#document-tabs [data-tab="book"]').click();
  await page.waitForFunction(()=>document.querySelector('#document-tabs [data-tab="book"]')?.getAttribute('aria-selected')==='true');
  await page.locator('#writing-relations').click();
  await page.waitForSelector('[data-reference-pane="relations"]:not([hidden])');
  assert.equal(await page.locator('#outline-shell .sidebar-view-title').innerText(),'关系网');
  assert.match(await page.locator('#reference-relations').innerText(),/人物与关系\.pcs/);
  assert.match(await page.locator('#reference-relations').innerText(),/2 人物 · 1 关系/);

  await page.locator('[data-reference-tab="glossary"]').click();
  await page.waitForSelector('[data-reference-pane="glossary"]:not([hidden])');
  assert.equal(await page.locator('#outline-shell .sidebar-view-title').innerText(),'词典');
  assert.match(await page.locator('#reference-glossary').innerText(),/夜航/);
  assert.match(await page.locator('#reference-glossary').innerText(),/夜间航行/);
  console.log('PASS 写作工具条、居中、人物、关系与词典');
}catch(error){
  await mkdir('test-results/writing-reference',{recursive:true});
  await page?.screenshot({path:'test-results/writing-reference/failure.png'}).catch(()=>{});
  throw error;
}finally{
  await browser.close();
  await server?.close();
  if(errors.length)throw new Error(errors.join('\n'));
}
