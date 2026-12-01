# 安卓低版本适配（Android 8.0+ / WebView Chromium 80+）

本分支 `feat/android-legacy-webview` 让文舟在**系统 WebView 停留在旧内核**的低版本安卓手机上也能正常打开、显示完整界面并写作。

上游 `0.9.9.9` 要求 Chromium 105 及以上。Android 10 及更早的机型，尤其是国内定制系统（华为/荣耀的 WebView 版本号还是 `11.1.5.315` 这种厂商号），内核常年停在 74–104，主界面要么白屏、要么整页无样式。

## 为什么旧机上是「整页没样式」

上游样式表几乎全部写在 CSS 级联层里：

```css
@layer reset,tokens,app,state;
@layer reset{ … }  @layer tokens{ … }  @layer app{ … }  @layer state{ … }
```

`@layer` 是 **Chromium 99** 才有的特性。更旧的内核不认识这个 at-rule，会把**整块连同里面的规则一起丢掉**，于是页面上只剩裸文本和按原始尺寸渲染的黑色 SVG。这是旧机「一片空白/没有排版」的首因，比 `:has()`、`dvh` 这些零散缺口严重得多。

## 适配后的能力范围

| 系统 WebView | 表现 |
| --- | --- |
| Chromium ≥ 105 | 与上游一致，`:has()`、`dvh` 经兼容层后照常工作 |
| Chromium 88–104 | 完整功能，`:has()` 由运行时补丁维护 |
| Chromium 80–87 | 完整功能：`:is()`/`:where()`/多参数 `:not()` 已展开，`inset` 已降级为 top/right/bottom/left |
| Chromium < 80 | 启动守卫给出诊断信息与更新指引 |

安装下限仍是 **Android 8.0 / API 26**：项目大量使用 `java.nio.file`、`java.util.Base64`、`java.time`（约 145 处），继续下探要重写整个文件读写层，不在本次范围内——真正卡住用户的是 WebView 内核，所以优先把前端下限降下来。

## 改动清单

1. **前端构建目标**：共享构建 `scripts/build.mjs`、`scripts/build-android.mjs` **未修改**。`android/app/build.gradle` 的 `prepareEditor` 向构建进程注入 `VELA_WEB_TARGET=chrome88`（已设置环境变量则以环境变量为准），语法降级交给 esbuild。
2. **构建后处理** `scripts/compat-post.mjs`：在共享前端构建完成后处理 `android/app/src/main/assets/web`，由 Gradle 的 `compatLayer` 任务在 `prepareEditor` 之后执行。不改 `web/index.html`（三端共用，改它会波及桌面版），改为把运行时脚本并入 `licenses.js`——`index.html` 本来就先于 `app.js` 同步加载它。
3. **`@layer` 拆平** `unwrapLayers()`：按源码顺序去掉层包装（层顺序与源码顺序一致，优先级不变），保证 Chromium < 99 也能拿到完整样式。实测拆层前后在现代内核上像素级 0 差异。
4. **选择器降级**：`:is()`/`:where()` 展开成等价选择器（参数 > 24 个时保留原样，避免选择器爆炸）；多参数 `:not(a,b)` 改写为 `:not(a):not(b)`；`:has()` 改写为 `[data-vela-has~="hN"]`（25 条规则，由 MutationObserver 维护属性，120ms 去抖，主体选择器不存在时直接跳过）。
5. **单位与简写降级**：`dvh` → `vh`；`inset:` 展开为 `top/right/bottom/left`（Chromium 87 以下不认 `inset`）。
6. **运行时补丁** `web/compat/polyfills.js`：补齐 `structuredClone`、`Object.hasOwn`、`Array.prototype.at`、`findLast`、`String.prototype.replaceAll`、`crypto.randomUUID`、`AbortSignal.timeout`、`Element.replaceChildren`、`Intl.Segmenter`、`queueMicrotask` 等。
7. **启动守卫** `web/compat/boot-guard.js`：15 秒未进入 `velaReady`、或主模块加载/语法报错时显示诊断面板（应用版本、WebView 版本、Chromium 内核、缺失能力），可一键复制。
8. **原生入口** `MainActivity`：阈值 105 → 88；内核版本从 UA 的 `Chrome/xx` 读取（厂商版本号如华为 `11.1.5.315` 不是 Chromium 号，拿它比较会误报）；取不到就不提示；同一 WebView 版本点过「仍然打开」后不再重复弹；Android 10 起 `setForceDark(FORCE_DARK_OFF)`；开启 `setDatabaseEnabled`。
9. **清单**：`android:largeHeap="true"`，旧机型堆内存小，编辑器与预览同开容易 OOM。

## 本分支额外新增（面向手机写作）

- **本地快照**：编辑中的文稿每 2 分钟（内容有变化且距上次 ≥20 分钟）留一份副本，放在应用私有 `localStorage`，保留 7 天、最多 40 份；设置 →「备份与关于」→「本地快照」可挑一份恢复成新文稿，不覆盖当前内容。
- **字号与行距快捷**：底部快捷栏新增 `Aa 排版`，直接调字号（10–40 px）与行距（1.4–2.2），写到当前作品的 `.vela`，不用进设置翻两层。
- **渲染进程自愈**：低内存机型上 WebView 进程被杀后自动重建页面；连续两次失败才提示。
- **低端机效果降级**：Chromium < 95 自动关闭 `backdrop-filter` 毛玻璃，减少旧 GPU 掉帧。
- **长文只高亮可见区域**：超过 6 万字的 Markdown 不再把整篇挂给语言包，只解析屏幕附近约 6 千字的切片并映射回文档位置；颜色、标题、粗体、代码与普通文件一致，输入期间合并重建。设置 →「编辑」→「长文只高亮可见区域」可关掉。实测 12 万字文稿输入 208 字，主线程阻塞从 13.2 s 降到 0.59–0.97 s。
- **状态栏/统计栏去重**：字数、选中字数、同步状态只在文字真正变化时写 DOM；同步状态缓存，避免每次按键遍历全文。
- **章节列表与文件列表按需渲染**：抽屉关闭时不再重建列表；文件字数改为空闲时分片统计，打开大工作区不再一次性数完所有文稿。
- **输入法组合期间暂停刷新**：拼音候选阶段不重排状态栏与格式栏，上屏后再统一刷新。
- **安卓端编辑器状态缓存减半**：整篇文稿与撤销历史最多缓存 4 份（桌面 8 份），减少旧机型内存压力。

## 构建

```bash
npm ci
export ANDROID_HOME=/path/to/android-sdk
export JAVA_HOME=/path/to/jdk17
VELA_BUILD_FLAVOR=lite node scripts/build-android.mjs            # 调试签名（默认 chrome88）
VELA_BUILD_FLAVOR=lite node scripts/build-android.mjs --release  # 未签名发布包，需自行签名
```

需要 `platforms;android-36`、`build-tools;36.0.0`、JDK 17。直接 `./gradlew assembleRelease` 也可以，`prepareEditor` / `compatLayer` 会自动串联。

签名（自建证书）：

```bash
keytool -genkeypair -keystore vela.jks -alias vela -keyalg RSA -keysize 2048 -validity 10000 -storepass *** -dname "CN=Vela"
zipalign -p -f 4 app-release-unsigned.apk aligned.apk
apksigner sign --ks vela.jks --ks-pass pass:*** --out Vela.apk aligned.apk
```

## 验证

- `node tests/compat-smoke.mjs android/app/src/main/assets/web --legacy`：删除 `structuredClone`/`Object.hasOwn`/`replaceAll`/`randomUUID`/`replaceChildren`/`Array.at`/`findLast`/`queueMicrotask`/`AbortSignal.timeout` 后启动，应进入编辑器、打开第一篇文稿、`.cm-editor` 挂载成功，`:has()` fixture 命中 `h14`/`h16`/`h13`。
- 不带 `--legacy` 做对照；降级前后（编辑态、预览态）截图均为像素级 0 差异。
- `npm test`：538 通过、1 skip。
- 真机（Android 10 荣耀）实测：`0.9.9.9-android.1-compat` 修复 `@layer` 后界面完整可用。

## 版本

- `0.9.9.9-android.1-compat`：WebView 下限降到 88，兼容层首次落地。
- `0.9.9.9-android.2-compat`：修 `@layer` 整页丢样式；补 `:is()`/`:where()`/`:not()`/`inset` 降级；内核版本改从 UA 读取，修正厂商版本号误报；`versionCode` 仍为 `1090909`（同一上游发布，便于覆盖安装）。
- `0.9.9.9-android.4-compat`：新增本地快照、字号/行距快捷面板；本地快照入口在设置「备份与关于」。
- `0.9.9.9-android.5-compat`：写作性能专项——长文暂停 Markdown 语法着色、状态栏/同步栏写入去重、章节与文件列表延迟构建、文件字数额外空闲统计、输入法组合期刷新合并、安卓编辑器缓存降到 4 份。
- `0.9.9.9-android.6-compat`：长文改用视口级 Markdown 高亮，恢复标题/粗体/代码颜色；输入期间 60ms 合并重建，滚动时立即补齐。
- `0.9.9.9-android.7-compat`：文稿搜索输入加 160ms 防抖，大工作区里输入查询不再每个按键扫描全部正文并重建列表；回车和 Esc 立即生效。
- `0.9.9.9-android.8-compat`：长文 Markdown 的视口高亮改在 Worker 中解析，主线程只接收 token 位置并挂装饰；Worker 不可用时回退到原来的主线程切片解析。
- `0.9.9.9-android.3-compat`：WebView 渲染进程被系统回收时自动重建页面（连挂两次给出提示），Chromium < 95 自动关闭毛玻璃等昂贵效果；新增 GitHub Actions 工作流（`.github/workflows/android-apk.yml`）自动出包。

## 已知限制

- 自建证书签名与官方包不同，覆盖官方版前需先卸载（文稿数据会丢，先导出备份）；本分支各版本之间可直接覆盖升级。
- `flex gap` 需要 Chromium 84，低于 84 的排版间距会退化。
- `color-mix()` 需要 Chromium 111，仅影响 3 处半透明装饰底色。
- 未在真机复验旧内核的软键盘与选区菜单行为。

## android.9：坚果云同步与加密备份

- 存储与同步新增“坚果云同步”（WebDAV，应用密码，Android Keystore 保存）和“加密备份”（AES-256-GCM + PBKDF2，30 MiB 上限）。
- 同步只处理文字文稿和 `.vela` 配置；坚果云上为明文，需要隐私时使用加密备份。豆包云盘仍通过系统分享面板手动上传，不接私有 API。
- 同步测试使用内存 WebDAV 模拟：首次上传、只传改动文稿、双端冲突副本、第二台设备加入同一云端工作区。
- 真机待验收：坚果云实际服务器、应用密码撤销、豆包对 `application/octet-stream` 分享的接收情况。
