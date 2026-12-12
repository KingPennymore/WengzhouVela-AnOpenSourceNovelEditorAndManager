import assert from 'node:assert/strict';
import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';

const names = ['Alpha','Beta','Gamma','Delta'];
const server = await startSourceAppServer();
const browser = await launchBrowser();

try {
  const page = await browser.newPage({viewport:{width:1280,height:875},reducedMotion:'reduce'});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(names=>{
    localStorage.setItem('wenzhou.workspace',JSON.stringify({
      version:1,
      activeId:'alpha',
      openIds:['alpha'],
      documents:names.map(name=>({
        id:name.toLowerCase(),name:name+'.txt',path:'Draft/'+name+'.txt',text:name+' sample text',updatedAt:1,
      })),
    }));
  },names);
  await page.goto(server.url);
  await page.waitForFunction(()=>window.velaReady);
  if (await page.locator('#start-page').isVisible()) {
    await openRecentFile(page,page.locator('[data-recent=alpha]'));
  }
  const stage = page.locator('.writing-window-stage');
  const editor = stage.locator('.writing-window-active .cm-content');
  const add = page.locator('[data-workbench-add]');
  const groups = page.locator('[data-writing-group-tabs] [role=tab]');
  const collapsed = page.locator('[data-writing-window-tabs]');
  const divider = stage.locator('[data-writing-window-divider="second"]');
  const preview = stage.locator('.writing-window-dock-preview');
  const pane = name=>stage.locator('[data-writing-window-pane]').filter({
    has:page.locator('.writing-window-heading strong').getByText(name+'.txt',{exact:true}),
  });
  const compare = (actual,expected)=>{
    assert.ok(actual&&expected);
    for (const key of ['x','y','width','height']) {
      assert.ok(Math.abs(actual[key]-expected[key])<1.5,`${key}: ${actual[key]} differs from ${expected[key]}`);
    }
  };
  const point = async (target,x=.5,y=.5)=>{
    const box = await target.boundingBox();
    assert.ok(box);
    return {x:box.x+box.width*x,y:box.y+box.height*y};
  };

  await editor.waitFor();
  for (const name of names.slice(1)) {
    await add.click();
    await stage.locator(`.writing-file-picker:not([hidden]) [data-writing-picker-file="Draft/${name}.txt"]`).click();
    await pane(name).waitFor();
  }
  await divider.press('ArrowDown');
  assert.equal(await divider.getAttribute('aria-valuenow'),'55');
  const gutter = await divider.boundingBox();
  const [beta,gamma] = await Promise.all([pane('Beta').boundingBox(),pane('Gamma').boundingBox()]);
  assert.ok(gutter&&beta&&gamma);
  assert.ok(gutter.y>=beta.y+beta.height-1&&gutter.y+gutter.height<=gamma.y+1);
  await page.evaluate(()=>window.velaEditorView.dispatch({selection:{anchor:5}}));
  await editor.focus();
  const original = await pane('Delta').boundingBox();
  await page.setViewportSize({width:1280,height:360});
  await collapsed.waitFor();
  assert.equal(await collapsed.locator('[role=tab]').count(),4);
  assert.equal(await stage.locator('[data-writing-window-pane]').count(),1);
  assert.equal(await page.evaluate(()=>window.velaEditorView.state.selection.main.head),5);
  await page.setViewportSize({width:1280,height:875});
  await collapsed.waitFor({state:'hidden'});
  assert.equal(await divider.getAttribute('aria-valuenow'),'55');
  assert.equal(await page.evaluate(()=>window.velaEditorView.state.selection.main.head),5);
  compare(await pane('Delta').boundingBox(),original);
  console.log('PASS short desktop falls back to tabs and restores panes, gutter ratio and caret');

  const float = async name=>{
    await pane(name).locator(':scope > header').press('Enter');
    await page.keyboard.press('Control+Alt+e');
    await pane(name).locator('[data-writing-window-dock]').waitFor();
  };
  await float('Delta');
  await float('Beta');
  const layer = name=>pane(name).evaluate(node=>Number(getComputedStyle(node).zIndex));
  assert.ok(await layer('Beta')>await layer('Delta'),'newest float is above other floats');
  await pane('Delta').locator('[data-writing-window-dock]').focus();
  assert.ok(await layer('Delta')>await layer('Beta'),'keyboard focus raises an older float and exposes its dock control');
  await page.addStyleTag({content:'.file-rowbar > .writing-group-tabs {max-width:96px;}'});
  await add.click();
  assert.equal(await groups.count(),2);
  assert.ok(await groups.last().evaluate(tab=>tab.parentElement.scrollLeft>0),'the newly created group scrolls into view');
  assert.equal(await stage.locator('[data-floating=true]').count(),0);
  await groups.first().click();
  assert.ok(await layer('Delta')>await layer('Beta'),'float order is retained when returning to a group');

  await pane('Delta').locator('.writing-window-grip').focus();
  const source = await point(pane('Delta').locator('.writing-window-grip'));
  const target = await point(pane('Alpha').locator(':scope > header'),.05,.4);
  const initialFloat = await pane('Delta').boundingBox();
  const dragToDock = async ()=>{
    await page.mouse.move(source.x,source.y);
    await page.mouse.down();
    await page.mouse.move(target.x,target.y,{steps:8});
    await preview.waitFor();
  };
  await dragToDock();
  assert.equal(await pane('Delta').getAttribute('data-floating'),'true','preview leaves the pane floating');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await preview.waitFor({state:'hidden'});
  compare(await pane('Delta').boundingBox(),initialFloat);
  await dragToDock();
  const projected = await preview.boundingBox();
  await page.mouse.up();
  await preview.waitFor({state:'hidden'});
  assert.equal(await pane('Delta').getAttribute('data-floating'),null);
  compare(await pane('Delta').boundingBox(),projected);
  await pane('Beta').locator('[data-writing-window-dock]').click();
  assert.equal(await stage.locator('[data-floating=true]').count(),0);
  console.log('PASS per-group float order, keyboard reachability, preview, cancellation and docking');
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  await server.close();
}
