import assert from 'node:assert/strict';
import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';

const documents=[
  {id:'draft',name:'Draft.txt',path:'Book/Draft.txt',text:'A chapter begins.\nSecond line.',updatedAt:1},
  {id:'notes',name:'Notes.md',path:'Book/Notes.md',text:'# Scene notes',updatedAt:1},
  {id:'index',name:'Index.txt',path:'Book/Index.txt',text:'Shared story reference',updatedAt:1},
];
const originalTree={
  type:'split',axis:'vertical',ratio:.44,
  first:{type:'page',id:'main',path:'Draft.txt'},
  second:{
    type:'split',axis:'horizontal',ratio:.31,
    first:{type:'page',id:'ref-one',path:'Notes.md'},
    second:{type:'page',id:'ref-two',path:'Index.txt'},
  },
};
const namespace='vela.workbench',pluginData={privateFlag:true,list:['A','B']};
const existing={
  version:3,kind:'workspace',id:'book',project:{name:'Book'},
  extensions:{
    'third-party.layout':pluginData,
    [namespace]:{
      version:1,
      presets:{original:{name:'Original split',layout:'dwindle',tree:originalTree,focus:'main'}},
      privateFutureField:{keep:true},
    },
  },
};

const server=await startSourceAppServer();
const browser=await launchBrowser();
const errors=[];
const workspace=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('wenzhou.workspace')));
const manifest=async page=>{
  const file=(await workspace(page)).documents.find(doc=>doc.path==='Book/.vela');
  return file?JSON.parse(file.text):undefined;
};
const menu=page=>page.locator('[data-writing-group-tabs] [aria-selected=true]');
const panes=page=>page.locator('.writing-tiles');
const divider=page=>page.locator('[data-writing-window-divider=""]');

async function setup(extra=[]){
  const context=await browser.newContext({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  await context.addInitScript(seed=>{
    if(window===window.top&&!localStorage.getItem('wenzhou.workspace')){
      localStorage.setItem('vela.test.motion','off');
      localStorage.setItem('wenzhou.workspace',JSON.stringify(seed));
    }
  },{
    version:1,folders:['Book'],activeId:'draft',openIds:['draft','notes','index'],
    settings:{theme:'light',language:'en',autoNouns:false,lastWritingId:'draft',startWithEmptyHome:false},
    documents:[...documents,...extra],
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.url+'/?ui=windows');
  await page.waitForFunction(()=>window.velaReady);
  if(await page.locator('#start-page').isVisible())await openRecentFile(page,page.locator('[data-recent=draft]'));
  await page.locator('#editor .cm-content').waitFor();
  return page;
}

async function savePreset(page,name,{startup=false}={}){
  await page.keyboard.press('Control+Alt+s');
  const modal=page.locator('dialog#dialog');
  await modal.locator('[name=name]').fill(name);
  if(startup)await modal.locator('[name=startup]').check();
  await modal.locator('#dialog-submit').click();
  await page.waitForFunction(({name,namespace})=>{
    const file=JSON.parse(localStorage.getItem('wenzhou.workspace')).documents.find(doc=>doc.path==='Book/.vela');
    const presets=file&&JSON.parse(file.text).extensions?.[namespace]?.presets;
    return Object.values(presets??{}).some(preset=>preset.name===name);
  },{name,namespace});
  await modal.waitFor({state:'hidden'});
  return Object.entries((await manifest(page)).extensions[namespace].presets).find(([,preset])=>preset.name===name);
}

async function setLayout(page,mode){
  await menu(page).click({button:'right'});
  await page.locator('[data-workbench-mode]').selectOption(mode);
  await page.locator(`.writing-tiles[data-layout=${mode}]`).waitFor();
}

async function applyPreset(page,id,mode){
  await menu(page).click({button:'right'});
  await page.locator('[data-workbench-preset]').selectOption(id);
  await page.locator(`.writing-tiles[data-layout=${mode}][data-split=true]`).waitFor();
}

async function verifyText(page){
  assert.equal(await page.locator('#current-name').textContent(),'Draft.txt');
  assert.equal(await page.evaluate(()=>window.velaEditorView.state.doc.toString()),documents[0].text);
  const stored=await workspace(page);
  for(const doc of documents)assert.equal(stored.documents.find(item=>item.id===doc.id).text,doc.text);
}

try{
  const page=await setup();
  assert.equal(await manifest(page),undefined);
  await page.locator('[data-workbench-add]').click();
  await page.locator('[data-writing-picker-file="Book/Notes.md"]').click();
  await page.locator('.writing-window-mirror .cm-content').click();
  await divider(page).press('ArrowLeft');
  const expected=Number(await divider(page).getAttribute('aria-valuenow'));
  assert.equal(expected,45);
  const [presetId,preset]=await savePreset(page,'Written beside notes',{startup:true});
  const created=await manifest(page);
  assert.equal(created.kind,'workspace');
  assert.equal(created.project.name,'Book');
  assert.equal(created.extensions[namespace].startup.preset,presetId);
  assert.equal(preset.layout,'master');
  assert.ok(Math.abs(preset.ratio-expected/100)<1e-8);
  assert.deepEqual([preset.tree.first.pages[0].path,preset.tree.second.pages[0].path],['Draft.txt','Notes.md']);
  await setLayout(page,'grid');
  await applyPreset(page,presetId,'master');
  assert.equal(Number(await divider(page).getAttribute('aria-valuenow')),expected);
  await panes(page).getByText('Scene notes',{exact:false}).waitFor();
  await verifyText(page);
  await page.context().close();
  console.log('PASS save a named startup preset to a new work .vela, then restore its mode and proportion');

  const custom=await setup([{id:'config',name:'.vela',path:'Book/.vela',text:JSON.stringify(existing),updatedAt:1}]);
  await applyPreset(custom,'original','dwindle');
  assert.equal(await divider(custom).getAttribute('data-axis'),'vertical');
  await divider(custom).press('ArrowDown');
  assert.equal(Number(await divider(custom).getAttribute('aria-valuenow')),49);
  const [copyId,copy]=await savePreset(custom,'Second split');
  assert.equal(copy.tree.axis,'vertical');
  assert.ok(Math.abs(copy.tree.ratio-.49)<1e-8);
  assert.equal(copy.tree.second.axis,'horizontal');
  assert.equal(copy.tree.second.ratio,.31);
  assert.equal(copy.tree.second.first.pages[0].path,'Notes.md');
  assert.equal(copy.tree.second.second.pages[0].path,'Index.txt');
  const saved=await manifest(custom);
  assert.deepEqual(saved.extensions['third-party.layout'],pluginData);
  assert.deepEqual(saved.extensions[namespace].privateFutureField,{keep:true});
  assert.equal(copyId,'original');
  await setLayout(custom,'grid');
  await applyPreset(custom,copyId,'dwindle');
  assert.equal(await divider(custom).getAttribute('data-axis'),'vertical');
  assert.equal(Number(await divider(custom).getAttribute('aria-valuenow')),49);
  const upper=await custom.locator('[data-writing-window-pane=main]').boundingBox();
  const left=await custom.locator('[data-writing-window-pane=ref-one]').boundingBox();
  const right=await custom.locator('[data-writing-window-pane=ref-two]').boundingBox();
  assert.ok(upper&&left&&right);
  assert.ok(upper.y+upper.height<=left.y+1,'custom first split is vertical');
  assert.ok(left.x+left.width<=right.x+1&&Math.abs(left.y-right.y)<1,'nested split is horizontal');
  assert.ok(left.width<right.width,'nested split proportion remains asymmetric');
  await verifyText(custom);
  assert.deepEqual(errors,[]);
  console.log('PASS save and reopen a custom split tree while preserving existing extension data and manuscripts');
}finally{
  await browser.close();
  await server.close();
}
