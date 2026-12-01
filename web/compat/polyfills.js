// 文舟兼容层：让编辑器在 Chromium 88–104 的 Android System WebView 上也能启动。
// 这里只补运行时缺失的 API（语法降级由 esbuild 的 target 完成），
// 所有补丁先检测原生实现，现代浏览器上几乎不产生开销。
(function () {
  'use strict';
  var global = typeof globalThis !== 'undefined' ? globalThis : window;

  // ---- 基础工具 ----
  if (typeof global.globalThis === 'undefined') global.globalThis = global;

  if (typeof global.queueMicrotask !== 'function') {
    global.queueMicrotask = function (callback) {
      Promise.resolve().then(callback);
    };
  }

  if (!Object.hasOwn) {
    Object.hasOwn = function (object, key) {
      return Object.prototype.hasOwnProperty.call(Object(object), key);
    };
  }

  // ---- Array / String ----
  if (!Array.prototype.at) {
    Object.defineProperty(Array.prototype, 'at', {
      configurable: true,
      writable: true,
      value: function at(index) {
        var length = this.length >>> 0;
        var offset = Math.trunc(Number(index)) || 0;
        if (offset < 0) offset += length;
        return offset < 0 || offset >= length ? undefined : this[offset];
      },
    });
  }

  if (!Array.prototype.findLast) {
    Object.defineProperty(Array.prototype, 'findLast', {
      configurable: true,
      writable: true,
      value: function findLast(predicate, thisArg) {
        for (var i = this.length - 1; i >= 0; i--) if (predicate.call(thisArg, this[i], i, this)) return this[i];
        return undefined;
      },
    });
  }

  if (!Array.prototype.findLastIndex) {
    Object.defineProperty(Array.prototype, 'findLastIndex', {
      configurable: true,
      writable: true,
      value: function findLastIndex(predicate, thisArg) {
        for (var i = this.length - 1; i >= 0; i--) if (predicate.call(thisArg, this[i], i, this)) return i;
        return -1;
      },
    });
  }

  if (!String.prototype.replaceAll) {
    Object.defineProperty(String.prototype, 'replaceAll', {
      configurable: true,
      writable: true,
      value: function replaceAll(search, replacement) {
        if (search instanceof RegExp) {
          if (!search.global) throw new TypeError('replaceAll must be called with a global RegExp');
          return this.replace(search, replacement);
        }
        var text = String(this);
        var needle = String(search);
        if (needle === '') return text.split('').join(typeof replacement === 'function' ? replacement('', 0, text) : replacement) + (typeof replacement === 'function' ? replacement('', text.length, text) : replacement);
        return text.split(needle).join(typeof replacement === 'function' ? String(replacement(needle, text.indexOf(needle), text)) : replacement);
      },
    });
  }

  // ---- Promise ----
  if (!Promise.allSettled) {
    Promise.allSettled = function allSettled(iterable) {
      return Promise.all(
        Array.from(iterable, function (item) {
          return Promise.resolve(item).then(
            function (value) {
              return { status: 'fulfilled', value: value };
            },
            function (reason) {
              return { status: 'rejected', reason: reason };
            },
          );
        }),
      );
    };
  }

  if (!Promise.any) {
    Promise.any = function any(iterable) {
      return new Promise(function (resolve, reject) {
        var list = Array.from(iterable);
        var errors = [];
        var pending = list.length;
        if (!pending) reject(new AggregateError([], 'All promises were rejected'));
        list.forEach(function (item, index) {
          Promise.resolve(item).then(resolve, function (reason) {
            errors[index] = reason;
            if (--pending === 0) reject(new AggregateError(errors, 'All promises were rejected'));
          });
        });
      });
    };
  }

  // ---- structuredClone ----
  if (typeof global.structuredClone !== 'function') {
    var cloneValue = function (value, seen) {
      if (value === null || typeof value !== 'object') return value;
      if (seen.has(value)) return seen.get(value);
      var tag = Object.prototype.toString.call(value);
      var copy;
      if (tag === '[object Date]') return new Date(value.getTime());
      if (tag === '[object RegExp]') return new RegExp(value.source, value.flags);
      if (tag === '[object ArrayBuffer]') return value.slice(0);
      if (ArrayBuffer.isView(value)) return new value.constructor(value.buffer.slice(0));
      if (tag === '[object Map]') {
        copy = new Map();
        seen.set(value, copy);
        value.forEach(function (item, key) {
          copy.set(cloneValue(key, seen), cloneValue(item, seen));
        });
        return copy;
      }
      if (tag === '[object Set]') {
        copy = new Set();
        seen.set(value, copy);
        value.forEach(function (item) {
          copy.add(cloneValue(item, seen));
        });
        return copy;
      }
      if (tag === '[object Error]') {
        copy = new value.constructor(value.message);
        seen.set(value, copy);
        return copy;
      }
      copy = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value));
      seen.set(value, copy);
      Object.keys(value).forEach(function (key) {
        copy[key] = cloneValue(value[key], seen);
      });
      return copy;
    };
    global.structuredClone = function structuredClone(value) {
      return cloneValue(value, new Map());
    };
  }

  // ---- crypto.randomUUID ----
  if (global.crypto && typeof global.crypto.randomUUID !== 'function') {
    var randomUUID = function () {
      var bytes = new Uint8Array(16);
      if (global.crypto.getRandomValues) global.crypto.getRandomValues(bytes);
      else for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      var hex = [];
      for (var j = 0; j < 16; j++) hex.push((bytes[j] + 0x100).toString(16).slice(1));
      return hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' + hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' + hex.slice(10, 16).join('');
    };
    try {
      Object.defineProperty(global.crypto, 'randomUUID', { configurable: true, value: randomUUID });
    } catch (error) {
      global.crypto.randomUUID = randomUUID;
    }
  }

  // ---- AbortSignal.timeout ----
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout !== 'function') {
    AbortSignal.timeout = function timeout(milliseconds) {
      var controller = new AbortController();
      setTimeout(function () {
        controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
      }, milliseconds);
      return controller.signal;
    };
  }

  // ---- DOM ----
  if (!Element.prototype.replaceChildren) {
    Element.prototype.replaceChildren = function replaceChildren() {
      while (this.firstChild) this.removeChild(this.firstChild);
      if (arguments.length) this.append.apply(this, arguments);
    };
    Document.prototype.replaceChildren = Element.prototype.replaceChildren;
    DocumentFragment.prototype.replaceChildren = Element.prototype.replaceChildren;
  }

  // inert 在 Chrome 102 之前只是普通属性；声明为无操作，避免脚本写入时抛错。
  if (!('inert' in HTMLElement.prototype)) {
    try {
      Object.defineProperty(HTMLElement.prototype, 'inert', {
        configurable: true,
        get: function () {
          return this.hasAttribute('inert');
        },
        set: function (value) {
          if (value) this.setAttribute('inert', '');
          else this.removeAttribute('inert');
        },
      });
    } catch (error) {
      /* 旧内核忽略即可 */
    }
  }

  // ---- Intl.Segmenter（名词索引只在缺失时用到）----
  if (typeof Intl !== 'undefined' && !Intl.Segmenter) {
    var isWordChar = function (character) {
      return /[\u3400-\u9fff\uf900-\ufaffA-Za-z0-9_]/.test(character);
    };
    Intl.Segmenter = function Segmenter() {
      this.segment = function (input) {
        var text = String(input);
        var list = [];
        var buffer = '';
        for (var i = 0; i < text.length; i++) {
          var character = text[i];
          if (isWordChar(character)) buffer += character;
          else {
            if (buffer) list.push({ segment: buffer, index: i - buffer.length, isWordLike: true });
            buffer = '';
            list.push({ segment: character, index: i, isWordLike: false });
          }
        }
        if (buffer) list.push({ segment: buffer, index: text.length - buffer.length, isWordLike: true });
        return list;
      };
    };
    Intl.Segmenter.prototype.segment = function (input) {
      return this.segment(input);
    };
    Intl.Segmenter.supportedLocalesOf = function () {
      return [];
    };
  }
})();

// 低端机标记：内核对不上时关掉毛玻璃等昂贵效果（对应样式见 scripts/compat-post.mjs 追加的规则）。
(function () {
  try {
    var match = /Chrome\/(\d+)/.exec(navigator.userAgent || '');
    if (match && Number(match[1]) < 95) document.documentElement.setAttribute('data-vela-low-end', '1');
  } catch (error) { }
})();
