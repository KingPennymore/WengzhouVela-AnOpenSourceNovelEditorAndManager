// 低版本 WebView 的样式降级：
// 1. dvh 在 Chromium 108 之前不被识别，按 vh 处理（软键盘弹出时略有差异，但不会整块失效）。
// 2. :has() 在 Chromium 105 之前不被识别，把选择器改写成 [data-vela-has~="ID"]，
//    由 hasShim() 生成的运行时补丁维护这些属性（补丁并进 licenses.js，见 scripts/compat-post.mjs）。

function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quote) {
      if (character === '\\') index++;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === '(' || character === '[') depth++;
    else if (character === ')' || character === ']') depth--;
    else if (character === separator && depth === 0) {
      parts.push({ text: text.slice(start, index), start, end: index });
      start = index + 1;
    }
  }
  parts.push({ text: text.slice(start), start, end: text.length });
  return parts;
}

function matchingParen(text, open) {
  let depth = 0;
  let quote = '';
  for (let index = open; index < text.length; index++) {
    const character = text[index];
    if (quote) {
      if (character === '\\') index++;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === '(') depth++;
    else if (character === ')' && --depth === 0) return index;
  }
  return -1;
}

/** 把一个选择器列表里的 :has() 换成属性选择器，并返回运行时需要的规则。 */
export function rewriteHas(selectorList, rules) {
  const parts = splitTopLevel(selectorList, ',');
  const rewritten = parts.map(({ text }) => {
    // 前导注释原样保留，只对真正的选择器做改写。
    const lead = (text.match(/^(?:\s*\/\*[\s\S]*?\*\/)*\s*/) || [''])[0];
    const selector = text.slice(lead.length);
    let output = lead;
    let cursor = 0;
    for (;;) {
      const open = selector.toLowerCase().indexOf(':has(', cursor);
      if (open < 0) break;
      const close = matchingParen(selector, open + 4);
      if (close < 0) break;
      const inner = selector.slice(open + 5, close).trim();
      // :has() 可能写在 :not()/:is() 里，subject 要退回到真正的元素选择器。
      let subject = selector.slice(0, open).trim();
      for (;;) {
        const cut = subject.search(/:[a-zA-Z-]+\([^()]*$/);
        if (cut < 0) break;
        subject = subject.slice(0, cut).trim();
      }
      const key = subject + '||' + inner;
      let rule = rules.all.find((item) => item.key === key);
      if (!rule) {
        rule = { id: 'h' + rules.next++, key, subject: subject || '*', inner };
        rules.all.push(rule);
      }
      const id = rule.id;
      output += selector.slice(cursor, open) + '[data-vela-has~="' + id + '"]';
      cursor = close + 1;
    }
    return output + selector.slice(cursor);
  });
  return rewritten.join(',');
}

/** 遍历样式表，只改写选择器部分，不动声明块。 */
export function lowerHas(css, rules = { all: [], next: 1 }) {
  let output = '';
  let segmentStart = 0;
  let quote = '';
  for (let index = 0; index < css.length; index++) {
    const character = css[index];
    if (quote) {
      if (character === '\\') index++;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '/' && css[index + 1] === '*') {
      const close = css.indexOf('*/', index + 2);
      index = close < 0 ? css.length : close + 1;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '{') {
      const prelude = css.slice(segmentStart, index);
      const isAtRule = prelude.trimStart().startsWith('@');
      output += (isAtRule || !prelude.toLowerCase().includes(':has(') ? prelude : rewriteHas(prelude, rules)) + '{';
      segmentStart = index + 1;
    } else if (character === '}') {
      output += css.slice(segmentStart, index + 1);
      segmentStart = index + 1;
    }
  }
  output += css.slice(segmentStart);
  return { css: output, rules: rules.all };
}

/** Chromium 108 之前的 WebView 不认 dvh；统一按 vh 处理。 */
export function lowerViewportUnits(css) {
  return css.replace(/(-?\d*\.?\d+)dvh\b/g, '$1vh');
}

/** 生成运行时补丁脚本，负责维护 :has() 改写后的属性。 */
export function hasShim(rules) {
  return `// 由 scripts/css-compat.mjs 生成：旧内核的 :has() 运行时补丁。
(function () {
  if (!Array.isArray(window.__VELA_HAS_RULES) || !window.__VELA_HAS_RULES.length) return;
  // 兼容构建里 :has() 已改写成属性选择器，现代内核也要靠这里补属性，因此不做内核判断。
  var rules = window.__VELA_HAS_RULES;
  var attribute = 'data-vela-has';
  var state = rules.map(function () { return []; });
  var timer = 0;
  function attributeList(element) {
    return (element.getAttribute(attribute) || '').split(/\\s+/).filter(Boolean);
  }
  function write(element, id, enabled) {
    var list = attributeList(element).filter(function (item) { return item !== id; });
    if (enabled) list.push(id);
    if (list.length) element.setAttribute(attribute, list.join(' '));
    else element.removeAttribute(attribute);
  }
  function evaluate() {
    timer = 0;
    for (var index = 0; index < rules.length; index++) {
      var rule = rules[index];
      var next = [];
      var nodes;
      try { nodes = document.querySelectorAll(rule.subject); } catch (error) { nodes = []; }
      for (var node = 0; node < nodes.length; node++) {
        var element = nodes[node];
        var inner = rule.inner.charAt(0);
        var selector = inner === '>' || inner === '+' || inner === '~' ? ':scope ' + rule.inner : rule.inner;
        var matched = false;
        try { matched = !!element.querySelector(selector); } catch (error) { matched = false; }
        if (!matched) continue;
        next.push(element);
        write(element, rule.id, true);
      }
      var previous = state[index];
      for (var old = 0; old < previous.length; old++) if (next.indexOf(previous[old]) < 0) write(previous[old], rule.id, false);
      state[index] = next;
    }
  }
  function schedule() {
    if (timer) return;
    timer = setTimeout(evaluate, 120);
  }
  document.addEventListener('DOMContentLoaded', schedule, { once: true });
  document.addEventListener('focusin', schedule, true);
  document.addEventListener('focusout', schedule, true);
  document.addEventListener('change', schedule, true);
  if (typeof MutationObserver === 'function') {
    new MutationObserver(schedule).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-expanded', 'open', 'checked', 'class', 'data-keyboard', 'data-panel', 'style'],
    });
  }
  window.__velaHasRefresh = schedule;
})();
`;
}

export function hasRulesScript(rules) {
  return 'window.__VELA_HAS_RULES = ' + JSON.stringify(rules) + ';\n';
}
