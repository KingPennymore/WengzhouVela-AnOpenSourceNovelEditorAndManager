# 安卓低版本适配（Android 8.0+ / WebView Chromium 88+）

本分支 `feat/android-legacy-webview` 的目标是让文舟在**系统 WebView 停留在旧内核**的低版本安卓手机上也能正常打开和写作，而不是停在开屏、白屏或直接提示版本过低。

上游 `0.9.9.9` 的安卓端要求 Chromium 105 及以上（README 与 `MainActivity` 的弹窗阀值）。Android 10 及更早的机型，尤其是国内定制系统，WebView 常年停在 74–104 之间，且无法自行升级，导致主界面无法启动。

## 适配后的能力范围

| 系统 WebView | 表现 |
| --- | --- |
| Chromium ≥ 105 | 与上游一致，`:has()`、`dvh` 经兼容层后照常工作 |
| Chromium 88–104 | 完整功能，`:has()` 由运行时补丁维护，`dvh` 按 `vh` 处理 |
| Chromium < 88 | 启动守卫给出诊断信息与更新指引 |

安装下限仍是 **Android 8.0 / API 26**：项目大量使用 `java.nio.file`、`java.util.Base64`、`java.time`（约 145 处），这些 API 到 API 26 才可用，继续下探需要重写全部文件读写层，不在本次改动范围内。但实际卡住用户的是 WebView 内核，所以本次把前端运行下限从 105 降到 88。

## 改动清单

1. **前端构建目标**：共享前端构建 `scripts/build.mjs` 与 `scripts/build-android.mjs` **未修改**。安卓构建由 `android/app/build.gradle` 的 `prepareEditor` 任务向构建进程注入 `VELA_WEB_TARGET=chrome88`（如已设置环境变量则以环境变量为准），语法降级交给 esbuild。
2. **构建后处理** `scripts/compat-post.mjs`：在共享前端构建完成后处理 `android/app/src/main/assets/web`，由 `build.gradle` 的 `compatLayer` 任务在 `prepareEditor` 之后调用。之所以不改 `web/index.html`，是因为它是三端共用的入口，改它会影响桌面版。
   - `dvh` 统一改写为 `vh`，避免整块高度失效；
   - `:has()` 改写为属性选择器（见下）；
   - 把运行时补丁、`:has()` 规则表、启动守卫**合并进 `licenses.js`**——`index.html` 在 `app.js` 之前同步加载 `licenses.js`，无需改动入口就能保证补丁先于主模块执行。
3. **`:has()` 降级** `scripts/css-compat.mjs`：逐字符扫描 CSS（处理字符串、注释、at-rule、嵌套的 `:not(:has())`），把 `:has(inner)` 改写成 `[data-vela-has~="hN"]`，同时返回 `{id, key, subject, inner}` 规则表。共 24 条规则（`style.css` 22 + `editor.css` 2）。运行时用 `MutationObserver`（120ms 去抖）维护属性，用 `el.querySelector(':scope ' + inner)` 判定。因为 CSS 已被改写，新内核同样依赖该 shim。
4. **运行时补丁** `web/compat/polyfills.js`：补齐 `structuredClone`、`Object.hasOwn`、`Array.prototype.at`、`findLast`、`String.prototype.replaceAll`、`crypto.randomUUID`、`AbortSignal.timeout`、`Element.replaceChildren`、`Intl.Segmenter`、`queueMicrotask` 等。现代内核上补丁先自检，已有实现时不覆盖。
5. **启动守卫** `web/compat/boot-guard.js`：15 秒未进入 `velaReady`、或主模块加载/语法报错时，显示诊断面板（应用版本、WebView 版本、Chromium 内核、缺失能力），支持一键复制与重新加载；正常启动后自动退出。
6. **原生入口** `MainActivity`：阈值 105 → 88；把 WebView 版本与主版本号写进 `readEnvironment()`（前端诊断面板用）；低于阈值时弹窗提供「仍然打开 / 去更新 / 退出」（不再阻断启动）；Android 10 起 `setForceDark(FORCE_DARK_OFF)` 避免旧机型强制深色导致配色错乱；开启 `setDatabaseEnabled`。
7. **清单** `AndroidManifest.xml`：开启 `android:largeHeap="true"`，旧机型堆内存偏小，编辑器与预览同开时容易 OOM。

## 构建

```bash
npm ci
export ANDROID_HOME=/path/to/android-sdk
export JAVA_HOME=/path/to/jdk17
VELA_BUILD_FLAVOR=lite node scripts/build-android.mjs            # 调试签名（默认 chrome88 兼容目标）
VELA_BUILD_FLAVOR=lite node scripts/build-android.mjs --release  # 未签名发布包，需再用自己的证书签名
```

需要的 SDK：`platforms;android-36`、`build-tools;36.0.0`，JDK 17。
直接从 Gradle 构建也行（`./gradlew assembleRelease`），`prepareEditor` / `compatLayer` 会自动串起来；仅修改了 `web/` 时 Gradle 也能感知并重跑。

## 验证

- `node tests/compat-smoke.mjs android/app/src/main/assets/web --legacy`：在 Chromium 里主动删除 `structuredClone` / `Object.hasOwn` / `replaceAll` / `randomUUID` / `replaceChildren` / `Array.at` / `findLast` / `queueMicrotask` / `AbortSignal.timeout` 后再启动，应进入编辑器、打开第一篇文稿且 `.cm-editor` 挂载成功，`:has()` fixture 应正确打上 `data-vela-has`。
- 不带 `--legacy` 时用普通环境做对照，两份截图可对比样式改写后的视觉差异（本次实测编辑器态与预览态均无像素差异）。
- 单元测试：`npm test`（538 通过，1 skip）。

## 已知限制

- 调试签名 APK 与官方发布包签名不同，覆盖安装会失败，需要先卸载官方版（数据会丢失，请先导出备份）。
- 本分支的发布包使用自建证书签名，与上游正式版一样不能与官方包共存覆盖。
- `color-mix()` 在 Chromium 111 以下不生效，只影响 3 处半透明装饰底色。
- 未在真机复验旧内核的软键盘与选区菜单行为，只做了 API 缺失模拟与样式改写对照。
- WebView 低于 88 的设备只能看到诊断面板；如需再下探到 70 左右，需要把 CodeMirror 换成 textarea 降级编辑器，那是另一个量级的改造。
