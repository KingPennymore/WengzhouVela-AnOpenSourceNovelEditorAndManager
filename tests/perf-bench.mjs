// 写作性能基准：长文输入时的长任务、掉帧、DOM 重建次数。
// 用法：CHROMIUM=/path/to/chromium CPU_THROTTLE=4 SEED_CHARS=120000 MD_SHORT=1 node tests/perf-bench.mjs [web 目录]
// 输出 JSON：bootMs、typeMs、longTotalMs、p50/p95、outline/docs 重建次数。
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = process.argv[2] || 'android/app/src/main/assets/web';
const port = Number(process.env.PORT || 8321);
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.wasm':'application/wasm','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.png':'image/png','.svg':'image/svg+xml'};
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (p === '/') p = '/index.html';
    const file = normalize(join(root, p));
    const body = await readFile(file);
    res.writeHead(200, {'content-type': types[extname(file)] || 'application/octet-stream'});
    res.end(body);
  } catch { res.writeHead(404).end('nf'); }
});
await new Promise(r => server.listen(port, r));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 420, height: 880 }, deviceScaleFactor: 2 });
if (process.env.NO_WORKER) await page.addInitScript(() => { window.__VELA_NO_MARKDOWN_WORKER = true; });
const cdp = await page.context().newCDPSession(page);
const throttle = Number(process.env.CPU_THROTTLE || 0);
if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: throttle});
const seedDocs = Number(process.env.SEED_DOCS || 0);
if (seedDocs > 0) {
  const chars = Number(process.env.SEED_DOC_CHARS || 10000);
  const paragraph = '这是一段用于压测的长正文，包含标点、数字 123 与英文 words。';
  await page.addInitScript(({count, chars, paragraph}) => {
    const documents = [];
    for (let n = 0; n < count; n++) {
      let text = '';
      for (let i = 0; text.length < chars; i++) text += `第${i + 1}章 测试章节\n${paragraph.repeat(4)}\n\n`;
      documents.push({id: 'perf-doc-' + n, name: `压测${n}.md`, text, updatedAt: Date.now(), path: `压测${n}.md`});
    }
    localStorage.setItem('wenzhou.workspace', JSON.stringify({version: 1, documents, openIds: [documents[0].id], activeId: documents[0].id, settings: {}, folders: []}));
  }, {count: seedDocs, chars: Number(process.env.SEED_DOC_CHARS || 10000), paragraph});
}
const seedTxt = Number(process.env.SEED_TXT || 0);
if (seedTxt > 0) {
  let text = '';
  for (let n = 0; n < 400 && text.length < seedTxt; n++) text += `第${n + 1}章 压测章节\n` + '压测正文内容，包含标点与数字 123。\n'.repeat(8);
  await page.addInitScript(({text,md}) => {
    const id = 'perf-txt';
    const name = md ? '压测.md' : '压测.txt';
    localStorage.setItem('wenzhou.workspace', JSON.stringify({version: 1, documents: [{id, name, text, updatedAt: Date.now(), path: name}], openIds: [id], activeId: id, settings: {}, folders: []}));
  }, {text,md:!!process.env.SEED_MD});
}
const t0 = Date.now();
await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.velaReady === true, null, { timeout: 60000 });
const boot = Date.now() - t0;

// 打开第一篇文稿（手机上先展开文稿库）
await page.evaluate(() => { if (!document.body.classList.contains('show-library')) document.querySelector('#mobile-library').click(); });
await page.waitForSelector('#doc-list .doc-item', {timeout: 15000});
const item = process.env.OPEN_NAME ? page.locator('#doc-list .doc-item').filter({hasText: process.env.OPEN_NAME}).first() : page.locator('#doc-list .doc-item').first();
await item.click();
await page.waitForSelector('#editor .cm-editor');
await page.waitForTimeout(800);

// 埋点：统计 outline / doc-list 的 innerHTML 重建次数与耗时
await page.evaluate(() => {
  window.__perf = {outline: 0, docs: 0, outlineMs: 0, docsMs: 0, long: [], frames: []};
  const wrap = (selector, key) => {
    const el = document.querySelector(selector);
    if (!el) return;
    const proto = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(el, 'innerHTML', {
      configurable: true,
      get() { return proto.get.call(this); },
      set(v) {
        const s = performance.now();
        proto.set.call(this, v);
        window.__perf[key]++;
        window.__perf[key + 'Ms'] += performance.now() - s;
      },
    });
  };
  wrap('#outline-list', 'outline');
  wrap('#doc-list', 'docs');
  try {
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__perf.long.push(Math.round(e.duration)); }).observe({type: 'longtask', buffered: false});
  } catch {}
});

const seed = Number(process.env.SEED_CHARS || 0);
if (seed > 0) {
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  const body = [];
  const longLine = process.env.MD_SHORT ? 2 : 40;
  for (let n = 0; body.join('').length < seed; n++) body.push(`第${n + 1}章 测试章节标题\n` + '这是一段用于压测的长正文，包含标点、数字 123 与英文 words。'.repeat(longLine) + '\n');
  await page.keyboard.insertText(body.join(''));
  await page.waitForTimeout(1500);
}
const chars = '测试输入性能的文字内容，用来观察长文档下的输入延迟。';
const before = await page.evaluate(() => document.querySelector('.cm-content').textContent.length);

// 记录输入期间的帧间隔
await page.evaluate(() => {
  window.__frameStart = performance.now();
  const tick = () => {
    const now = performance.now();
    window.__perf.frames.push(now - window.__frameStart);
    window.__frameStart = now;
    if (window.__frameRun) requestAnimationFrame(tick);
  };
  window.__frameRun = true;
  requestAnimationFrame(tick);
});

await page.evaluate(() => { window.__perf.outline = 0; window.__perf.outlineMs = 0; window.__perf.long = []; window.__perf.frames = []; window.__frameStart = performance.now(); });
const typeStart = Date.now();
await page.click('.cm-content');
await page.keyboard.type(chars.repeat(8), { delay: 16 }); // 约 30 字 × 8
const typeMs = Date.now() - typeStart;
await page.waitForTimeout(500);
const after = await page.evaluate(() => document.querySelector('.cm-content').textContent.length);
const perf = await page.evaluate(() => {
  window.__frameRun = false;
  const f = window.__perf.frames.filter(x => x < 3000).sort((a, b) => a - b);
  const pct = q => Math.round(f[Math.floor(f.length * q)] || 0);
  return {...window.__perf, frames: undefined, frameCount: f.length, p50: pct(0.5), p95: pct(0.95), max: Math.round(f[f.length - 1] || 0)};
});

// Check highlighting at the top of the seeded document, where the heading and inline marks are.
await page.keyboard.press('Control+Home');
await page.evaluate(() => { const scroller = document.querySelector('.cm-scroller'); if (scroller) scroller.scrollTop = 0; });
await page.waitForTimeout(300);
await page.waitForFunction(() => document.querySelectorAll('.cm-content span').length > 0, null, { timeout: 5000 }).catch(() => {});
const longPlain = await page.evaluate(() => document.body.classList.contains('long-plain'));
const marks = await page.evaluate(() => {
  const nodes = [...document.querySelectorAll('.cm-content span')];
  return {spans: nodes.length, classes: [...new Set(nodes.map(node => node.className))].slice(0, 6), colors: [...new Set(nodes.map(node => getComputedStyle(node).color))].slice(0, 6)};
});
console.log(JSON.stringify({bootMs: boot, longPlain, marks, typedChars: after - before, typeMs, ...perf, longTasks: perf.long, longTotalMs: perf.long.reduce((a, b) => a + b, 0)}, null, 1));
await browser.close();
server.close();
