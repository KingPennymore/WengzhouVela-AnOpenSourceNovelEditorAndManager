import {spawn,execFileSync} from 'node:child_process';
import {cp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {createHash} from 'node:crypto';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const trial=process.argv.includes('--trial');
const legacy=process.argv.includes('--legacy');
if(trial&&(process.argv.includes('--release')||legacy))throw new Error('试用版、正式发布版与旧版安卓试验包请分别构建。');
if(process.argv.includes('--lite'))process.env.VELA_BUILD_FLAVOR='lite';
if(process.argv.includes('--assets-only')){
  await import('./build.mjs');
  await mkdir('android/app/src/main/assets',{recursive:true});
  for(const name of ['plugin-package-worker.js','plugin-runtime.js'])await rm('android/app/src/main/assets/web/'+name,{force:true});
  if(process.env.VELA_BUILD_FLAVOR==='lite'){const {rm}=await import('node:fs/promises'),descriptor=JSON.parse(await readFile('entry/src/main/resources/rawfile/web/tex/components.json','utf8'));for(const name of Object.keys(descriptor.files))await rm('android/app/src/main/assets/web/tex/'+name,{force:true});}
  // Chunk names carry content hashes; drop the previous build's chunks so the APK holds only current ones.
  {const {rm}=await import('node:fs/promises');await rm('android/app/src/main/assets/web/chunks',{recursive:true,force:true});}
  await cp('entry/src/main/resources/rawfile/web','android/app/src/main/assets/web',{recursive:true});
  const license=await readFile('android/APACHE-2.0.txt','utf8');
  const file='android/app/src/main/assets/web/licenses.js';
  await writeFile(file,(await readFile(file,'utf8'))+'\nwindow.WENZHOU_LICENSES.push('+JSON.stringify({name:'AndroidX Core / WebKit · Apache-2.0',text:license})+');\n');
  console.log('安卓编辑器资源已生成。');
}else{
  const registry=name=>{
    if(process.platform!=='win32')return '';
    try{return execFileSync('powershell.exe',['-NoProfile','-Command',`[Environment]::GetEnvironmentVariable('${name}','User')`],{encoding:'utf8'}).trim();}catch{return '';}
  };
  const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||registry('ANDROID_HOME');
  const java=process.env.ANDROID_JAVA_HOME||registry('ANDROID_JAVA_HOME')||process.env.JAVA_HOME;
  if(!sdk||!existsSync(sdk))throw new Error('请先配置 ANDROID_HOME（Android SDK 路径）。');
  const env={...process.env,ANDROID_HOME:sdk,ANDROID_SDK_ROOT:sdk,...(java?{JAVA_HOME:java}:{} )};
  await writeFile('android/local.properties',`sdk.dir=${sdk.replaceAll('\\','/')}\n`);
  const release=process.argv.includes('--release')||legacy;
  const command=trial?'assembleTrial':release?'assembleRelease':'assembleDebug';
  const gradleArgs=['--no-daemon','--console=plain',...(legacy?['-PvelaLegacyAndroid=true']:[]),command];
  const child=process.platform==='win32'
    ?spawn('cmd.exe',['/d','/s','/c',`gradlew.bat ${gradleArgs.join(' ')}`],{cwd:join(root,'android'),env,stdio:'inherit'})
    :spawn('./gradlew',gradleArgs,{cwd:join(root,'android'),env,stdio:'inherit'});
  const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);});
  if(code!==0)throw new Error('安卓构建失败，请查看上方错误。');
  const variant=trial?'trial':release?'release':'debug',name=(await readFile('android/app/build.gradle','utf8')).match(/versionName '([^']+)'/)[1];
  const source=`android/app/build/${legacy?'legacy/':''}outputs/apk/${variant}/app-${variant}${release?'-unsigned':''}.apk`;
  await mkdir('dist',{recursive:true});
  const suffix=process.env.VELA_BUILD_FLAVOR==='lite'?'-lite':'';
  const target=`dist/Vela-${name}${suffix}-${legacy?'legacy-':''}${trial?'trial':release?'release-unsigned':'debug'}.apk`;
  await cp(source,target);
  const bytes=await readFile(target);
  await writeFile(`dist/android-${legacy?'legacy-':''}${variant}${suffix}.json`,JSON.stringify({version:name+(legacy?'-legacy':trial?'-trial':''),package:'me.wenzhou.write'+(legacy?'.legacy':trial?'.trial':''),variant,flavor:suffix?'lite':'full',signed:!release,file:target.split('/').at(-1),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')},null,2));
  console.log('安卓 APK：'+target+(release?'（未签名）':trial?'（试用签名，可与正式版共存）':'（调试签名）'));
}
