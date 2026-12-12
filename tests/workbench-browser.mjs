import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {launchBrowser} from './browser-launch.mjs';
import {startSourceAppServer} from './source-app-server.mjs';
import {openRecentFile} from './start-page-helper.mjs';

const config = {
  version: 3,
  kind: 'workspace',
  id: 'book',
  project: {name: 'Workbench test'},
  extensions: {
    'vela.workbench': {
      version: 1,
      pageGroups: {
        references: [
          {id: 'notes', path: 'Notes.md'},
          {id: 'appendix', path: 'Appendix.txt'},
        ],
        appendix: [{id: 'appendix', path: 'Appendix.txt'}],
      },
      quickSlots: {leading: 'references', trailing: 'appendix'},
      presets: {
        planning: {
          name: 'Planning windows',
          layout: 'grid',
          panes: [
            {id: 'draft', pages: [{id: 'draft', path: 'Draft.txt'}]},
            {id: 'notes', pages: [{id: 'notes', path: 'Notes.md'}]},
            {id: 'appendix', group: 'appendix'},
          ],
          focus: 'appendix',
        },
      },
      startup: {preset: 'planning', restoreSessionFirst: false},
      bindings: {'Mod+Alt+2': {command: 'workbench.openPreset', preset: 'planning'}},
      gestures: {enabled: true, sensitivity: 0.5},
    },
  },
};
const documents = [
  {id: 'alpha', name: 'Draft.txt', path: 'Book/Draft.txt', text: 'Draft text\nWriter line', updatedAt: 1},
  {id: 'beta', name: 'Notes.md', path: 'Book/Notes.md', text: '# Research notes', updatedAt: 1},
  {id: 'gamma', name: 'Appendix.txt', path: 'Book/Appendix.txt', text: 'Appendix material', updatedAt: 1},
  {id: 'config', name: '.vela', path: 'Book/.vela', text: JSON.stringify(config), updatedAt: 1},
];
const seed = {
  version: 1, folders: ['Book', 'Imported'],
  documents: [...documents, ...documents.map(doc => ({...doc, id: 'foreign-' + doc.id, path: doc.path.replace('Book/', 'Imported/')}))],
  activeId: 'alpha', openIds: ['alpha', 'foreign-alpha'],
  settings: {theme: 'light', language: 'en', autoNouns: false, lastWritingId: 'alpha', startWithEmptyHome: false},
};

const server = await startSourceAppServer();
const browser = await launchBrowser();
const errors = [];
const desktop = {viewport: {width: 1280, height: 850}};
const portrait = {width: 390, height: 850, deviceScaleFactor: 1, mobile: true,
  screenOrientation: {angle: 0, type: 'portraitPrimary'}};
const landscape = {width: 850, height: 390, deviceScaleFactor: 1, mobile: true,
  screenOrientation: {angle: 90, type: 'landscapePrimary'}};

async function setup(options) {
  const context = await browser.newContext({reducedMotion: 'reduce', ...options});
  await context.addInitScript(workspace => {
    if (window !== window.top) return;
    localStorage.setItem('vela.test.motion', 'off');
    if (!localStorage.getItem('wenzhou.workspace')) localStorage.setItem('wenzhou.workspace', JSON.stringify(workspace));
  }, seed);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  return {page, context};
}

async function openWriting(page, active = 'alpha') {
  await page.goto(server.url + '/?ui=windows');
  await page.waitForFunction(() => window.velaReady);
  if (await page.locator('#start-page').isVisible()) {
    await openRecentFile(page, page.locator(`[data-recent=${active}]`));
  }
  await page.locator('#editor .cm-content').waitFor();
}

async function expectActive(page, name) {
  await page.waitForFunction(expected => document.querySelector('#current-name')?.textContent === expected, name);
}

async function unchangedSources(page) {
  const saved = await page.evaluate(() => {
    window.wenzhouSave();
    return JSON.parse(localStorage.getItem('wenzhou.workspace')).documents;
  });
  for (const doc of documents.slice(0, 3)) {
    assert.equal(saved.find(item => item.id === doc.id)?.text, doc.text);
  }
  assert.deepEqual(JSON.parse(saved.find(item => item.id === 'config').text).extensions, config.extensions);
}

async function expectUnclaimedPresetKey(page) {
  await page.locator('#editor .cm-content').focus();
  const unclaimed = await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
    key: '2', code: 'Digit2', ctrlKey: true, altKey: true, bubbles: true, cancelable: true,
  })));
  assert.equal(unclaimed, true, 'configured shortcut is unclaimed without a local opt-in');
  assert.equal(await page.locator('.writing-tiles').getAttribute('data-layout'), 'single');
}

async function serpentine(page, client, {side = 'leading', axis = 'vertical'} = {}) {
  const band = page.locator(`[data-workbench-gesture=${side}]`);
  await band.waitFor();
  const start = await band.boundingBox();
  const tiles = await page.locator('.writing-tiles').boundingBox();
  const x = start.x + start.width / 2, y = start.y + start.height / 2;
  const touch = (type, px, py) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{id: 1, x: px, y: py, radiusX: 2, radiusY: 2}],
  });
  await touch('touchStart', x, y);
  for (const [cross, forward] of [[.12, .11], [-.12, .21], [.13, .32], [-.13, .44], [0, .53]]) {
    await delay(62);
    const advance = side === 'leading' ? forward : -forward;
    const vertical = axis === 'vertical';
    await touch('touchMove', x + (vertical ? cross : advance) * tiles.width, y + (vertical ? advance : cross) * tiles.height);
  }
  await touch('touchEnd');
}

try {
  const {page: phone, context: mobileContext} = await setup({
    viewport: {width: 390, height: 850}, hasTouch: true, isMobile: true,
  });
  const client = await mobileContext.newCDPSession(phone);
  await client.send('Emulation.setDeviceMetricsOverride', portrait);
  await openWriting(phone);
  await expectActive(phone, 'Draft.txt');
  const selection = await phone.evaluate(() => {
    const view = window.velaEditorView;
    view.dispatch({selection: {anchor: 5, head: 5}});
    view.focus();
    return view.state.selection.main.head;
  });
  const leadingGesture = phone.locator('[data-workbench-gesture=leading]');
  await leadingGesture.waitFor();
  await client.send('Emulation.setDeviceMetricsOverride', {...portrait, height: 520});
  await phone.waitForFunction(() => document.body.dataset.keyboard === 'true');
  await leadingGesture.waitFor({state: 'hidden'});
  await client.send('Emulation.setDeviceMetricsOverride', portrait);
  await phone.waitForFunction(() => document.body.dataset.keyboard === 'false');
  await serpentine(phone, client);
  const quick = phone.locator('[data-writing-quick-window]');
  await phone.locator('[data-writing-quick-window][data-position=top]').waitFor();
  await quick.getByText('Research notes', {exact: true}).waitFor();
  assert.deepEqual(await phone.evaluate(() => ({
    selection: window.velaEditorView.state.selection.main.head, focused: window.velaEditorView.hasFocus,
  })), {selection, focused: true});
  const editorAboveBottom = await phone.locator('.paper').boundingBox();
  const top = await quick.boundingBox();
  assert.ok(top.y + top.height <= editorAboveBottom.y + 1, 'portrait reference occupies the upper half');
  await quick.locator('[data-window-tab=gamma]').tap();
  await quick.getByText('Appendix material', {exact: true}).waitFor();
  await client.send('Emulation.setDeviceMetricsOverride', landscape);
  await phone.locator('[data-writing-quick-window][data-position=left]').waitFor();
  await quick.getByText('Appendix material', {exact: true}).waitFor();
  const left = await quick.boundingBox();
  const writingRight = await phone.locator('.paper').boundingBox();
  assert.ok(left.x + left.width <= writingRight.x + 1, 'rotated reference occupies the left half');
  const leading = phone.locator('[data-workbench-quick=leading]');
  await leading.click();
  await quick.waitFor({state: 'hidden'});
  await leading.click();
  await phone.locator('[data-writing-quick-window][data-position=left]').waitFor();
  await quick.getByText('Appendix material', {exact: true}).waitFor();
  await serpentine(phone, client, {side: 'trailing', axis: 'horizontal'});
  await phone.locator('[data-writing-quick-window][data-position=right]').waitFor();
  await quick.getByText('Appendix material', {exact: true}).waitFor();
  await serpentine(phone, client, {side: 'trailing', axis: 'horizontal'});
  await quick.waitFor({state: 'hidden'});
  await expectActive(phone, 'Draft.txt');
  assert.equal(await phone.evaluate(() => window.velaEditorView.state.selection.main.head), selection);
  await unchangedSources(phone);
  console.log('PASS leading and trailing serpentine gestures, remembered quick tab, orientation remapping and editor preservation');

  const {page} = await setup(desktop);
  await openWriting(page);
  const menu = page.locator('[data-writing-group-tabs] [aria-selected=true]');
  const preset = page.locator('[data-workbench-preset]');
  await expectActive(page, 'Draft.txt');
  await expectUnclaimedPresetKey(page);
  await menu.click({button:'right'});
  await preset.selectOption('planning');
  await expectActive(page, 'Appendix.txt');
  await page.locator('.writing-tiles[data-layout=grid]').waitFor();
  const pane = id => page.locator(`[data-writing-window-pane=${id}]`);
  await pane('draft').getByText('Draft text', {exact: false}).waitFor();
  await pane('notes').getByText('Research notes', {exact: false}).waitFor();
  assert.equal(await page.locator('.cm-content[contenteditable=true]').count(), 1);
  await menu.click({button:'right'});
  await page.locator('[data-workbench-automatic]').check();
  await page.locator('.workbench-menu-close').click();
  await page.locator('[data-tab=alpha]').click();
  await expectActive(page, 'Draft.txt');
  await page.keyboard.press('Control+Alt+2');
  await expectActive(page, 'Appendix.txt');
  await page.locator('[data-tab=alpha]').click();
  await expectActive(page, 'Draft.txt');
  await page.evaluate(() => window.wenzhouSave());
  await openWriting(page);
  await expectActive(page, 'Appendix.txt');
  await page.locator('.writing-tiles[data-layout=grid]').waitFor();
  await unchangedSources(page);
  // The imported folder carries the same project ID and workbench extension.
  await page.locator('[data-tab=foreign-alpha]').click();
  await page.locator('[data-tab=foreign-alpha][aria-selected=true]').waitFor();
  await expectUnclaimedPresetKey(page);
  assert.deepEqual(errors, []);
  console.log('PASS project preset, local startup opt-in, configured binding and isolated document state');
} finally {
  await browser.close();
  await server.close();
}
