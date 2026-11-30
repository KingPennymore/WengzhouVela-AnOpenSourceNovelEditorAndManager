// 安卓低版本兼容层：在共享前端构建完成后处理产物，供旧系统 WebView 使用。
// 1) dvh 降到 vh；2) :has() 改写为属性选择器；3) 把 polyfill、:has 补丁和启动守卫并进 licenses.js
//    （index.html 在 app.js 之前同步加载它，因此不需要改动三端共用的页面）。
import {readFile,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {hasShim,hasRulesScript,lowerHas,lowerViewportUnits} from './css-compat.mjs';

const dir=process.env.VELA_WEB_DIR||'android/app/src/main/assets/web';
const MARK='// 文舟兼容层';
for(const name of ['index.html','licenses.js'])if(!existsSync(`${dir}/${name}`))throw new Error(`找不到安卓前端资源：${dir}/${name}，请先运行 scripts/build-android.mjs --assets-only。`);

const rules={all:[],next:1};
for(const name of ['style.css','editor.css']){
  const file=`${dir}/${name}`;
  let css=await readFile(file,'utf8');
  if(css.includes('data-vela-has'))continue;
  css=lowerViewportUnits(css);
  await writeFile(file,lowerHas(css,rules).css);
}

const licenses=await readFile(`${dir}/licenses.js`,'utf8');
if(!licenses.startsWith(MARK)){
  const runtime=[await readFile('web/compat/polyfills.js','utf8'),hasRulesScript(rules.all)+hasShim(rules.all),await readFile('web/compat/boot-guard.js','utf8')].join('\n');
  await writeFile(`${dir}/licenses.js`,runtime+'\n'+licenses);
}
console.log(`安卓兼容层已应用：${rules.all.length} 条 :has() 规则，dvh 按 vh 处理。`);
