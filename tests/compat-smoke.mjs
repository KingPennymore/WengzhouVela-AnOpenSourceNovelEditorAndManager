import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = process.argv[2] || 'android/app/src/main/assets/web';
const legacy = process.argv.includes('--legacy');
const port = 8123 + (legacy ? 1 : 0);

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const server = createServer(async (request, response) => {
  try {
    let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (path === '/') path = '/index.html';
    const file = normalize(join(root, path));
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    response.end(body);
  } catch (error) {
    response.writeHead(404).end('not found');
  }
});
await new Promise((resolve) => server.listen(port, resolve));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/local/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 420, height: 880 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push('pageerror: ' + error.message));

if (legacy) {
  await page.addInitScript(() => {
    delete window.structuredClone;
    delete Object.hasOwn;
    delete String.prototype.replaceAll;
    delete Array.prototype.at;
    delete Array.prototype.findLast;
    delete Element.prototype.replaceChildren;
    delete window.queueMicrotask;
    if (window.crypto) delete window.crypto.randomUUID;
    if (window.AbortSignal) delete AbortSignal.timeout;
  });
}

await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
let ready = false;
try {
  await page.waitForFunction(() => window.velaReady === true, null, { timeout: 45000 });
  ready = true;
} catch (error) {
  ready = false;
}
// 打开第一篇文稿，确认 CodeMirror 在补丁环境下真的能挂载。
try {
  const drawer = page.locator('#mobile-library');
  if (await drawer.count()) {
    await drawer.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
  const item = page.locator('#doc-list .doc-item').first();
  if (await item.count()) {
    await item.click();
    await page.waitForSelector('#editor .cm-editor', { timeout: 20000 });
  }
} catch (error) {
  errors.push('editor: ' + error.message);
}
await page.waitForTimeout(1200);
const hasFixtures = await page.evaluate(async () => {
  const wrap = document.createElement('div');
  wrap.innerHTML = '<div class="vela-file" id="fx-vela-file"><input type="checkbox" checked></div><div class="vela-config-actions" id="fx-config"><span id="vela-error"></span></div><div class="quickbar" id="fx-quickbar"><div class="csv-bottom-actions"></div></div>';
  document.body.appendChild(wrap);
  await new Promise((resolve) => setTimeout(resolve, 600));
  const read = (id) => document.getElementById(id)?.getAttribute('data-vela-has') || null;
  return {velaFile: read('fx-vela-file'), config: read('fx-config'), quickbar: read('fx-quickbar')};
});
const report = await page.evaluate(() => ({
  ready: !!window.velaReady,
  guard: !!document.getElementById('vela-boot-guard'),
  has: document.body.getAttribute('data-vela-has'),
  polyfills: {
    structuredClone: typeof structuredClone,
    hasOwn: typeof Object.hasOwn,
    replaceAll: typeof String.prototype.replaceAll,
    randomUUID: typeof (crypto && crypto.randomUUID),
    replaceChildren: typeof Element.prototype.replaceChildren,
  },
  docs: document.querySelectorAll('#doc-list .doc-item, .doc-item').length,
  editor: !!document.querySelector('#editor .cm-editor'),
  title: document.title,
}));
if (process.argv.includes('--preview')) {
  await page.locator('button[data-display="preview"]').click({ timeout: 10000 }).catch((error) => errors.push('preview: ' + error.message));
  await page.waitForSelector('#preview:not([hidden])', { timeout: 10000 }).catch((error) => errors.push('preview-panel: ' + error.message));
  await page.waitForTimeout(900);
}
if (process.argv.includes('--settings')) {
  await page.locator('#settings').click({ timeout: 10000 }).catch((error) => errors.push('settings: ' + error.message));
  await page.waitForSelector('#dialog[open]', { timeout: 10000 }).catch((error) => errors.push('dialog: ' + error.message));
  await page.waitForTimeout(900);
}
await page.screenshot({ path: `/tmp/vela-${process.argv.includes('--settings') ? 'settings' : process.argv.includes('--preview') ? 'preview' : legacy ? 'legacy' : 'modern'}.png`, fullPage: false });
console.log(JSON.stringify({ legacy, ready, errors: errors.slice(0, 8), hasFixtures, report }, null, 2));
await browser.close();
server.close();
