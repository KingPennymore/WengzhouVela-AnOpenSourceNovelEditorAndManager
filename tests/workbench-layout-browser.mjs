import assert from 'node:assert/strict';
import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';
import {createVela, velaText} from '../web/vela.mjs';

const seed={
  version:1,
  activeId:'alpha',
  openIds:['alpha'],
  documents:[
    {id:'alpha', name:'Alpha.txt', path:'Book/Alpha.txt', text:'Alpha draft', updatedAt:1},
    {id:'beta', name:'Beta.md', path:'Book/Beta.md', text:'# Beta preview', updatedAt:1},
    {id:'gamma', name:'Gamma.txt', path:'Book/Gamma.txt', text:'Gamma draft\nSecond paragraph', updatedAt:1},
    {id:'delta', name:'Delta.txt', path:'Book/Delta.txt', text:'Delta draft', updatedAt:1},
    {id:'other', name:'Other.txt', path:'Other/Other.txt', text:'Other work', updatedAt:1},
    {id:'book-config', name:'.vela', path:'Book/.vela', text:velaText(createVela('Book')), updatedAt:1},
    {id:'other-config', name:'.vela', path:'Other/.vela', text:velaText(createVela('Other')), updatedAt:1},
  ],
  settings:{theme:'light', autoNouns:false},
  entries:[{name:'Reference.pdf',path:'Book/Reference.pdf',size:1024,editable:false}],
};

const server=await startSourceAppServer();
const browser=await launchBrowser();
try {
  async function start(options){
    const context=await browser.newContext(options);
    await context.addInitScript(workspace=>{
      if(window===window.top&&!localStorage.getItem('wenzhou.workspace')){
        localStorage.setItem('wenzhou.workspace',JSON.stringify(workspace));
      }
    },seed);
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(server.url);
    await page.waitForFunction(()=>window.velaReady);
    if(await page.locator('#start-page').isVisible()){
      await openRecentFile(page,page.locator('[data-recent=alpha]'));
    }
    await page.locator('#editor .cm-content').waitFor();
    return {context,page,errors};
  }
  const desktop=await start({viewport:{width:1280,height:875},reducedMotion:'reduce'});
  const {page}=desktop;
  const stage=page.locator('.writing-window-stage');
  const paneByTitle=name=>stage.locator('[data-writing-window-pane]').filter({
    has:page.getByText(name,{exact:true}).and(page.locator('.writing-window-heading strong')),
  });
  const picker=()=>stage.locator('.writing-file-picker:not([hidden])');
  const tabs=page.locator('[data-writing-group-tabs] [role=tab]');
  const add=()=>page.locator('[data-workbench-add]').click();
  const choose=path=>picker().locator(`[data-writing-picker-file="${path}"]`).click();
  const openDialog=()=>page.locator('#dialog[open]').waitFor();
  const menu=page.locator('#workbench-menu[open]');
  const openMenu=()=>menu.waitFor();

  const solo=stage.locator('.writing-window-active');
  const soloHeading=solo.locator(':scope > header');
  assert.equal(await soloHeading.isHidden(),true,'the solo editor leaves the pane heading in the file tab');
  await page.locator('[data-tab=alpha]').focus();
  await page.keyboard.press('Shift+F10');
  await openMenu();
  assert.equal(await menu.getAttribute('data-presentation'),'popover');
  assert.equal(await page.locator('#dialog').isVisible(),false);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-tab=alpha]').evaluate(tab=>tab===document.activeElement),true);
  await page.keyboard.press('Shift+F10');
  await page.locator('[data-pane-float]').click();
  const floated=stage.locator('.writing-window-active[data-floating=true]');
  await floated.waitFor();
  const floatBefore=await floated.boundingBox(),grip=await soloHeading.locator('.writing-window-grip').boundingBox();
  assert.ok(floatBefore&&grip);
  const dragX=grip.x+grip.width/2,dragY=grip.y+grip.height/2;
  await page.mouse.move(dragX,dragY);
  await page.mouse.down();
  await page.mouse.move(dragX+70,dragY+60,{steps:6});
  await page.mouse.up();
  const floatAfter=await floated.boundingBox();
  assert.ok(floatAfter.x>floatBefore.x+20&&floatAfter.y>floatBefore.y+20);
  await solo.locator('.cm-content').focus();
  await page.keyboard.press('Control+Alt+e');
  await floated.waitFor({state:'hidden'});
  assert.equal(await soloHeading.isHidden(),true);
  assert.equal(await page.evaluate(()=>window.velaEditorView.state.doc.toString()),'Alpha draft');
  console.log('PASS single-pane menu in the active file tab, floating drag and keyboard docking');

  await add();
  assert.deepEqual(await picker().locator('[data-writing-picker-file]').evaluateAll(buttons=>buttons.map(button=>button.dataset.writingPickerFile)),[
    'Book/Alpha.txt','Book/Beta.md','Book/Delta.txt','Book/Gamma.txt','Book/Reference.pdf',
  ]);
  assert.equal(await picker().locator('[data-writing-picker-file="Book/Reference.pdf"]').isDisabled(),true);
  await picker().locator('[data-writing-picker-workspace]').selectOption('Other');
  assert.equal(await picker().locator('[data-writing-picker-file="Other/Other.txt"]').isVisible(),true);
  await picker().locator('[data-writing-picker-workspace]').selectOption('Book');
  await choose('Book/Beta.md');
  await page.keyboard.press('Control+Alt+w');
  await choose('Book/Gamma.txt');
  await add();
  await choose('Book/Delta.txt');
  const [alpha,beta,gamma,delta]=await Promise.all(['Alpha.txt','Beta.md','Gamma.txt','Delta.txt'].map(name=>paneByTitle(name).boundingBox()));
  assert.ok(alpha&&beta&&gamma&&delta);
  const near=(a,b)=>Math.abs(a-b)<2;
  assert.ok(alpha.x<beta.x&&near(alpha.y,beta.y));
  assert.ok(near(beta.x,gamma.x)&&beta.y<gamma.y);
  assert.ok(near(alpha.x,delta.x)&&near(delta.y,gamma.y));
  assert.equal(await stage.locator('[data-writing-window-focus]').count(),0);
  const divider=stage.locator('[data-writing-window-divider="second"]');
  await divider.press('ArrowDown');
  assert.equal(await divider.getAttribute('aria-valuenow'),'55');
  assert.ok((await paneByTitle('Beta.md').boundingBox()).height>beta.height);
  const handle=await divider.boundingBox();
  assert.ok(handle);
  await page.mouse.move(handle.x+handle.width*.5,handle.y+handle.height*.5);
  await page.mouse.down();
  await page.mouse.move(handle.x+handle.width*.5,handle.y+handle.height*.5+30,{steps:5});
  await page.mouse.up();
  assert.ok(Number(await divider.getAttribute('aria-valuenow'))>55);
  console.log('PASS workbook-scoped file picker and fixed right-top, right-bottom, left-bottom placement');

  const secondLine=paneByTitle('Gamma.txt').locator('.cm-line').filter({hasText:'Second paragraph'});
  await secondLine.click({position:{x:4,y:8}});
  await page.keyboard.press('Home');
  await page.keyboard.insertText('Edited ');
  assert.equal(await page.evaluate(()=>window.velaEditorView.state.doc.toString()),'Gamma draft\nEdited Second paragraph');
  assert.equal(await stage.locator('.cm-content[contenteditable=true]').count(),1);
  await page.keyboard.press('Control+s');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('wenzhou.workspace')).documents.find(doc=>doc.id==='alpha').text),'Alpha draft');

  await paneByTitle('Beta.md').locator('[data-display=preview]').click();
  await paneByTitle('Beta.md').locator('#preview h1').filter({hasText:'Beta preview'}).waitFor();
  await page.keyboard.press('Control+Alt+x');
  await openMenu();
  assert.equal(await page.locator('[data-pane-change]').isVisible(),true);
  await page.keyboard.press('Escape');
  await paneByTitle('Delta.txt').locator('header').click({button:'right'});
  await openMenu();
  await menu.locator('[data-pane-layout] summary').click();
  await page.locator('[name=share]').fill('55');
  const menuBounds=await menu.boundingBox();
  assert.ok(menuBounds&&menuBounds.x>=0&&menuBounds.x+menuBounds.width<=1280&&menuBounds.y>=0&&menuBounds.y+menuBounds.height<=875);
  const apply=menu.locator('[data-pane-apply]');
  assert.ok(await apply.evaluate(button=>{
    const rect=button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  }));
  await apply.click();
  await menu.waitFor({state:'hidden'});
  const resized=await paneByTitle('Delta.txt').boundingBox();
  assert.ok(resized.height>delta.height,'context menu ratio applies to the selected pane');
  const inactiveHeading=paneByTitle('Delta.txt').locator('header');
  await inactiveHeading.click({button:'right'});
  await menu.locator('[data-pane-change]').click();
  await picker().waitFor();
  await page.keyboard.press('Escape');
  await picker().waitFor({state:'hidden'});
  assert.equal(await inactiveHeading.evaluate(heading=>heading===document.activeElement),true);
  await paneByTitle('Delta.txt').locator('header').click();
  await page.keyboard.press('Control+Alt+e');
  assert.equal(await paneByTitle('Delta.txt').getAttribute('data-floating'),'true');
  await page.keyboard.press('Control+Alt+e');
  assert.equal(await paneByTitle('Delta.txt').getAttribute('data-floating'),null);
  const dragOrigin=await paneByTitle('Delta.txt').locator('header').boundingBox();
  const docked=await paneByTitle('Delta.txt').boundingBox();
  assert.ok(dragOrigin&&docked);
  await page.mouse.move(dragOrigin.x+30,dragOrigin.y+14);
  await page.mouse.down();
  await page.mouse.move(docked.x+docked.width*.5,docked.y+docked.height*.65,{steps:7});
  await page.mouse.up();
  assert.equal(await paneByTitle('Delta.txt').getAttribute('data-floating'),'true');
  await page.keyboard.press('Control+Alt+e');
  assert.equal(await paneByTitle('Delta.txt').getAttribute('data-floating'),null);
  await page.keyboard.press('Control+Alt+x');
  await openMenu();
  await page.locator('[data-pane-change]').click();
  await picker().locator('[data-writing-picker-workspace]').click();
  await page.locator('.app-choice-menu').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.app-choice-menu').count(),0);
  assert.equal(await picker().isVisible(),true);
  await picker().locator('[data-writing-picker-workspace]').selectOption('Other');
  await choose('Other/Other.txt');
  await paneByTitle('Other.txt').locator('.cm-line').filter({hasText:'Other work'}).waitFor();
  assert.equal(await stage.locator('[data-writing-window-pane]').count(),4);
  await paneByTitle('Other.txt').locator('header').click({button:'right'});
  await openMenu();
  await page.locator('[data-pane-change]').click();
  await picker().locator('[data-writing-picker-workspace]').selectOption('Book');
  await choose('Book/Delta.txt');
  console.log('PASS direct caret editing, inactive toolbar promotion, context-menu proportion and floating shortcut');

  await page.keyboard.press('Control+Alt+s');
  await openDialog();
  await page.locator('#dialog [name=name]').fill('Writing preset');
  await page.locator('#dialog [name=startup]').check();
  await page.locator('#dialog-submit').click();
  await tabs.getByText('Writing preset',{exact:true}).waitFor();
  const saved=await page.evaluate(()=>JSON.parse(JSON.parse(localStorage.getItem('wenzhou.workspace')).documents.find(doc=>doc.id==='book-config').text));
  const extension=saved.extensions['vela.workbench'];
  assert.equal(extension.presets[extension.startup.preset].name,'Writing preset');
  assert.equal(extension.startup.restoreSessionFirst,false);
  await add();
  await picker().waitFor();
  assert.equal(await tabs.count(),2);
  assert.equal(await stage.locator('[data-writing-window-pane]').count(),1);
  assert.equal(await stage.locator('.paper').isVisible(),false);
  await tabs.getByText('Writing preset',{exact:true}).click({button:'right'});
  await openMenu();
  const layout=menu.locator('[data-workbench-mode]');
  await layout.click();
  await menu.locator('.app-choice-menu').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await menu.locator('.app-choice-menu').count(),0);
  assert.equal(await menu.isVisible(),true);
  assert.equal(await layout.evaluate(field=>field===document.activeElement),true);
  await page.locator('[data-workbench-action=rename]').click();
  await openDialog();
  assert.equal(await menu.isVisible(),false);
  await page.locator('#dialog [name=name]').fill('Late draft');
  await page.locator('#dialog-submit').click();
  await tabs.getByText('Late draft',{exact:true}).click();
  await paneByTitle('Gamma.txt').getByText('Edited Second paragraph',{exact:true}).waitFor();
  assert.equal(await stage.locator('[data-writing-window-pane]').count(),4);
  await page.reload();
  await page.waitForFunction(()=>window.velaReady);
  if(await page.locator('#start-page').isVisible()){
    await openRecentFile(page,page.locator('[data-recent=alpha]'));
  }
  await paneByTitle('Gamma.txt').getByText('Edited Second paragraph',{exact:true}).waitFor();
  assert.equal(await tabs.getByText('Late draft',{exact:true}).getAttribute('aria-selected'),'true');
  assert.equal(await stage.locator('[data-writing-window-pane]').count(),4);
  assert.deepEqual(desktop.errors,[]);
  await desktop.context.close();
  console.log('PASS fifth pane creates another group, and saved presets keep layout, name, startup and edits');

  const handset=await start({
    viewport:{width:390,height:840},screen:{width:390,height:840},
    isMobile:true,hasTouch:true,reducedMotion:'reduce',
  });
  const phone=handset.page;
  await phone.locator('[data-workbench-add]').tap();
  const phoneTabs=phone.locator('[data-writing-window-tabs] [role=tab]');
  await phoneTabs.last().tap();
  await phone.locator('[data-writing-picker-file="Book/Beta.md"]').tap();
  await phone.locator('#editor .cm-content').getByText('# Beta preview',{exact:true}).waitFor();
  assert.equal(await phone.locator('.writing-window-stage [data-writing-window-pane]').count(),1);
  const cdp=await handset.context.newCDPSession(phone);
  const longPress=async locator=>{
    const bounds=await locator.boundingBox();
    assert.ok(bounds);
    const point={x:Math.round(bounds.x+bounds.width/2),y:Math.round(bounds.y+bounds.height/2)};
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await phone.locator('#workbench-menu[open][data-presentation=sheet]').waitFor();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  const phoneActiveTab=phone.locator('[data-writing-window-tabs] [role=tab][aria-selected=true]');
  await longPress(phoneActiveTab);
  assert.equal(await phone.locator('[data-pane-change]').isVisible(),true);
  assert.equal(await phone.evaluate(()=>window.wenzhouBack()),true);
  assert.equal(await phone.locator('#workbench-menu').isVisible(),false);
  assert.equal(await phoneActiveTab.evaluate(tab=>tab===document.activeElement),true);
  await longPress(phone.locator('[data-writing-group-tabs] [role=tab]').first());
  assert.equal(await phone.locator('[data-workbench-action=save]').isVisible(),true);
  await phone.evaluate(()=>{
    Object.defineProperties(visualViewport,{height:{value:240,configurable:true},offsetTop:{value:14,configurable:true}});
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await phone.waitForFunction(()=>{
    const sheet=document.querySelector('#workbench-menu[open]'),box=sheet?.getBoundingClientRect();
    return document.body.dataset.keyboard==='true'&&box?.top>=14&&box.bottom<=254;
  });
  const phoneSave=phone.locator('[data-workbench-action=save]');
  await phoneSave.scrollIntoViewIfNeeded();
  assert.equal(await phoneSave.evaluate(button=>{
    const rect=button.getBoundingClientRect();
    return rect.bottom<=254&&button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  }),true,'the sheet can scroll its actions above the overlay keyboard');
  await phoneSave.tap();
  await phone.locator('#dialog[open] [name=name]').waitFor();
  assert.equal(await phone.locator('#workbench-menu').isVisible(),false);
  assert.deepEqual(handset.errors,[]);
  await handset.context.close();
  console.log('PASS narrow phone tabs, touch file selection and native pointer long-press on both menus');
} finally {
  await browser.close();
  await server.close();
}
