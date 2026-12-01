// 低版本 WebView 的样式降级：
// 1. @layer 在 Chromium 99 之前不被识别，整层规则会被丢弃，这里按源码顺序拆平（优先级不变）。
// 2. dvh 在 Chromium 108 之前不被识别，按 vh 处理。
// 3. :is()/:where() 与多参数 :not() 需要 Chromium 88，这里展开成等价选择器。
// 4. inset 简写在 Chromium 87 之前不被识别，展开成 top/right/bottom/left。
// 5. :has() 需要 Chromium 105，改写成 [data-vela-has~="ID"]，由 hasShim() 维护属性
//    （补丁并进 licenses.js，见 scripts/compat-post.mjs）。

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

function splitSpaces(text) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quote) {
      current += character;
      if (character === '\\') current += text[++index] || '';
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'") { quote = character; current += character; continue; }
    if (character === '(') depth++;
    if (character === ')') depth--;
    if (/\s/.test(character) && depth === 0) {
      if (current) parts.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  if (current) parts.push(current);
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
      output += selector.slice(cursor, open) + '[data-vela-has~="' + rule.id + '"]';
      cursor = close + 1;
    }
    return output + selector.slice(cursor);
  });
  return rewritten.join(',');
}

/** 多参数 :not(a,b) 需要 Chromium 88，改写为 :not(a):not(b)。 */
export function rewriteNot(selector) {
  let output = '';
  let cursor = 0;
  for (;;) {
    const open = selector.toLowerCase().indexOf(':not(', cursor);
    if (open < 0) break;
    const close = matchingParen(selector, open + 4);
    if (close < 0) break;
    const parts = splitTopLevel(selector.slice(open + 5, close), ',');
    output += selector.slice(cursor, open);
    if (parts.length > 1) output += parts.map((part) => ':not(' + part.text.trim() + ')').join('');
    else output += selector.slice(open, close + 1);
    cursor = close + 1;
  }
  return output + selector.slice(cursor);
}

/** 把 :is()/:where() 展开成等价选择器；参数过多时保留原样，避免选择器爆炸。 */
function expandOne(selector, depth = 0) {
  if (depth > 4) return [selector];
  const lower = selector.toLowerCase();
  let index = -1;
  let name = '';
  for (const candidate of [':is(', ':where(']) {
    const found = lower.indexOf(candidate);
    if (found >= 0 && (index < 0 || found < index)) { index = found; name = candidate; }
  }
  if (index < 0) return [selector];
  const close = matchingParen(selector, index + name.length - 1);
  if (close < 0) return [selector];
  const args = splitTopLevel(selector.slice(index + name.length, close), ',').map((part) => part.text.trim()).filter(Boolean);
  if (!args.length || args.length > 24) return [selector];
  const variants = new Set();
  for (const argument of args) {
    for (const expanded of expandOne(selector.slice(0, index) + argument + selector.slice(close + 1), depth + 1)) variants.add(expanded);
  }
  return [...variants].slice(0, 32);
}

/** 展开一个选择器列表里的 :is()/:where()，结果仍是一个选择器列表。 */
export function expandSelectors(selectorList) {
  const output = [];
  for (const part of splitTopLevel(selectorList, ',')) {
    const lead = (part.text.match(/^\s*/) || [''])[0];
    for (const variant of expandOne(part.text.trim())) output.push(lead + variant);
  }
  return [...new Set(output)].join(',');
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
      if (isAtRule) {
        output += prelude + '{';
      } else {
        const modern = expandSelectors(rewriteNot(prelude));
        output += (modern.toLowerCase().includes(':has(') ? rewriteHas(modern, rules) : modern) + '{';
      }
      segmentStart = index + 1;
    } else if (character === '}') {
      output += css.slice(segmentStart, index + 1);
      segmentStart = index + 1;
    }
  }
  output += css.slice(segmentStart);
  return { css: output, rules: rules.all };
}

/**
 * @layer 是 Chromium 99 才支持的级联层。更旧的内核不认这个 at-rule，会把整块连同里面的规则一起丢掉——
 * 文舟的样式几乎全写在层里，旧内核上等于没有样式表。这里按声明顺序把层拆平（层顺序与源码顺序一致，
 * 因此优先级不变），同时丢掉顶部的 @layer 名称声明。
 */
export function unwrapLayers(css) {
  let output = '';
  let start = 0;
  let quote = '';
  const stack = [];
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
      const prelude = css.slice(start, index);
      if (/^\s*@layer\b/i.test(prelude)) {
        stack.push(true);
      } else {
        output += prelude + '{';
        stack.push(false);
      }
      start = index + 1;
    } else if (character === '}') {
      output += css.slice(start, index);
      if (!stack.pop()) output += '}';
      start = index + 1;
    } else if (character === ';') {
      const statement = css.slice(start, index + 1);
      if (!/^\s*@layer\b/i.test(statement)) output += statement;
      start = index + 1;
    }
  }
  output += css.slice(start);
  return output;
}

/** Chromium 108 之前的 WebView 不认 dvh；统一按 vh 处理。 */
export function lowerViewportUnits(css) {
  return css.replace(/(-?\d*\.?\d+)dvh\b/g, '$1vh');
}

/** Chromium 87 之前的 WebView 不认 inset 简写；展开成四个方向的物理属性。 */
export function lowerInset(css) {
  return css.replace(/([;{])inset:([^;}]+)/g, (whole, lead, value) => {
    const values = splitSpaces(value.trim());
    if (!values.length || values.length > 4) return whole;
    const [top, right, bottom, left] = values.length === 1 ? [values[0], values[0], values[0], values[0]]
      : values.length === 2 ? [values[0], values[1], values[0], values[1]]
        : values.length === 3 ? [values[0], values[1], values[2], values[1]]
          : values;
    return `${lead}top:${top};right:${right};bottom:${bottom};left:${left}`;
  });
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
    if (document.hidden) { schedule(); return; }
    for (var index = 0; index < rules.length; index++) {
      var rule = rules[index];
      var next = [];
      var nodes;
      try {
        // 主体选择器都不存在时直接跳过，旧机型上少跑一轮 querySelectorAll。
        if (!document.querySelector(rule.subject)) nodes = [];
        else nodes = document.querySelectorAll(rule.subject);
      } catch (error) { continue; }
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
