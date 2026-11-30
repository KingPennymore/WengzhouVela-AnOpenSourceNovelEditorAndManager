// 低版本 WebView 的启动守卫：编辑器模块没能在预期时间内跑起来时，给出可复制的诊断信息，
// 而不是停在开屏或白屏。正常情况下这段代码在 velaReady 之后自行退出。
(function () {
  'use strict';
  var TIMEOUT = 15000;
  var finished = false;
  var shown = false;

  function environment() {
    try {
      return JSON.parse((window.WenzhouNative && window.WenzhouNative.readEnvironment && window.WenzhouNative.readEnvironment()) || '{}') || {};
    } catch (error) {
      return {};
    }
  }

  function chromiumVersion() {
    var match = /Chrome\/(\d+)/.exec(navigator.userAgent || '');
    return match ? Number(match[1]) : 0;
  }

  function diagnostics() {
    var env = environment();
    var features = [];
    if (typeof structuredClone !== 'function') features.push('structuredClone');
    if (typeof String.prototype.replaceAll !== 'function') features.push('String.replaceAll');
    if (typeof crypto === 'undefined' || typeof crypto.randomUUID !== 'function') features.push('crypto.randomUUID');
    if (typeof Element.prototype.replaceChildren !== 'function') features.push('replaceChildren');
    if (!(typeof CSS !== 'undefined' && CSS.supports && CSS.supports('selector(:has(*))'))) features.push(':has()');
    if (typeof Intl === 'undefined' || !Intl.Segmenter) features.push('Intl.Segmenter');
    return {
      app: env.version || '(未知)',
      platform: env.platform || 'browser',
      webview: env.webView || '(未上报)',
      chromium: chromiumVersion(),
      userAgent: navigator.userAgent,
      missing: features,
    };
  }

  function text(report) {
    return [
      '文舟启动诊断',
      '应用版本：' + report.app,
      '平台：' + report.platform,
      '系统 WebView：' + report.webview,
      'Chromium 内核：' + (report.chromium || '未知'),
      '缺失能力：' + (report.missing.length ? report.missing.join('、') : '无'),
      'UA：' + report.userAgent,
    ].join('\n');
  }

  function panel(error) {
    if (shown || finished || !document.body) return;
    shown = true;
    var report = diagnostics();
    var box = document.createElement('div');
    box.id = 'vela-boot-guard';
    box.setAttribute('role', 'alertdialog');
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.55);font:14px/1.6 system-ui,sans-serif;';
    var card = document.createElement('div');
    card.style.cssText = 'max-width:560px;width:100%;max-height:80vh;overflow:auto;background:#fff;color:#1d2a22;border-radius:14px;padding:20px;box-shadow:0 18px 48px rgba(0,0,0,.28);';
    var detail = text(report) + (error ? '\n错误：' + error : '');
    card.innerHTML =
      '<h2 style="margin:0 0 10px;font-size:17px">编辑器没有启动</h2>' +
      '<p style="margin:0 0 10px">这台设备的系统 WebView 版本偏低时，文舟的主界面可能无法运行。请先在应用商店更新「Android System WebView」和「Chrome」，再重新打开文舟。</p>' +
      '<pre id="vela-boot-guard-report" style="white-space:pre-wrap;word-break:break-all;background:#f3f6f4;border-radius:8px;padding:10px;margin:0 0 12px;font-size:12px"></pre>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button id="vela-boot-guard-copy" style="flex:1 1 120px;min-height:44px;border:0;border-radius:9px;background:#23744e;color:#fff;font:inherit">复制诊断信息</button>' +
      '<button id="vela-boot-guard-reload" style="flex:1 1 120px;min-height:44px;border:1px solid #c9d6ce;border-radius:9px;background:#fff;color:inherit;font:inherit">重新加载</button>' +
      '</div>';
    box.appendChild(card);
    document.body.appendChild(box);
    card.querySelector('#vela-boot-guard-report').textContent = detail;
    card.querySelector('#vela-boot-guard-reload').onclick = function () {
      location.reload();
    };
    card.querySelector('#vela-boot-guard-copy').onclick = function () {
      var button = this;
      var done = function () {
        button.textContent = '已复制';
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(detail).then(done, fallback);
      else fallback();
      function fallback() {
        var area = document.createElement('textarea');
        area.value = detail;
        area.style.cssText = 'position:absolute;left:-9999px';
        document.body.appendChild(area);
        area.select();
        try {
          document.execCommand('copy');
          done();
        } catch (ignored) {
          button.textContent = '请长按上方文本复制';
        }
        area.remove();
      }
    };
  }

  function check() {
    if (finished) return;
    if (window.velaReady) {
      finished = true;
      var existing = document.getElementById('vela-boot-guard');
      if (existing) existing.remove();
    }
  }

  var timer = setTimeout(function () {
    if (!window.velaReady) panel('');
  }, TIMEOUT);
  var poll = setInterval(function () {
    check();
    if (finished) {
      clearTimeout(timer);
      clearInterval(poll);
    }
  }, 500);

  window.addEventListener('error', function (event) {
    if (finished) return;
    var target = event.target;
    if (target && target.tagName === 'SCRIPT' && /\/app\.js(\?|$)/.test(target.src || '')) {
      clearTimeout(timer);
      panel('主模块加载失败');
      return;
    }
    if (event.message && /SyntaxError|Unexpected token|is not a function|Cannot read/.test(event.message)) {
      clearTimeout(timer);
      panel(event.message);
    }
  }, true);

  window.addEventListener('unhandledrejection', function (event) {
    if (finished || shown) return;
    var reason = event.reason;
    var message = reason && reason.message ? reason.message : String(reason || '');
    if (/SyntaxError|Unexpected token|is not defined|is not a function/.test(message)) {
      clearTimeout(timer);
      panel(message);
    }
  });
})();
