import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

// Compile against the installed Android/RN APIs without writing to Gradle's cache.
// This is a compile/unit check, not an APK build or device test.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'verification', 'overlay-native-check');
mkdirSync(output, { recursive: true });
const cache = process.env.MIMO_GRADLE_MODULE_CACHE || join(process.env.USERPROFILE || process.env.HOME, '.gradle/caches/modules-2/files-2.1');
function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]);
}
function artifact(group, name, suffix = '.jar', version) {
  const dir = join(cache, group, name);
  const versions = existsSync(dir) ? readdirSync(dir).sort((a,b)=>b.localeCompare(a, undefined, { numeric: true })) : [];
  return files(join(dir, version || versions[0] || 'missing')).find(path => path.endsWith(suffix) && !/-(javadoc|sources)\.jar$/.test(path));
}
const compiler = artifact('org.jetbrains.kotlin','kotlin-compiler-embeddable', '.jar', '2.1.20');
const stdlib = artifact('org.jetbrains.kotlin','kotlin-stdlib', '.jar', '2.1.20');
const runtime = [compiler, stdlib, artifact('org.jetbrains.kotlin','kotlin-script-runtime', '.jar', '2.1.20'), artifact('org.jetbrains.kotlin','kotlin-reflect', '.jar', '1.6.10'),
  artifact('org.jetbrains.intellij.deps','trove4j'), artifact('org.jetbrains.kotlinx','kotlinx-coroutines-core-jvm'), artifact('org.jetbrains','annotations')].filter(Boolean);
const sdk = process.env.ANDROID_HOME || join(process.env.USERPROFILE, 'AppData/Local/Android/Sdk');
const platform = process.env.MIMO_ANDROID_JAR || join(sdk,'platforms/android-37.0/android.jar');
const javaHome = process.env.MIMO_JAVA_HOME || (process.platform === 'win32' ? 'C:/Program Files/Android/Android Studio/jbr' : process.env.JAVA_HOME);
const java = javaHome ? join(javaHome,'bin',process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
const javap = javaHome ? join(javaHome,'bin',process.platform === 'win32' ? 'javap.exe' : 'javap') : 'javap';
const jar = javaHome ? join(javaHome,'bin',process.platform === 'win32' ? 'jar.exe' : 'jar') : 'jar';
const aar = artifact('com.facebook.react','react-android','-debug.aar','0.86.3');
if (!compiler || !stdlib || !aar || !existsSync(platform)) throw new Error('Installed Kotlin 2.1.20, React Native 0.86.3 and Android SDK 37 caches are required; this check never downloads packages.');
execFileSync(jar,['xf',aar,'classes.jar'],{ cwd: output, windowsHide:true });
const source = join(root,'android/app/src/main/java/com/mimo/app');
const sources = readdirSync(source).filter(name=>name.endsWith('.kt') && !['MainActivity.kt','MainApplication.kt'].includes(name)).map(name=>join(source,name));
const activityStub = join(output,'MainActivity.kt');
writeFileSync(activityStub,'package com.mimo.app\nclass MainActivity : android.app.Activity()\n');
const resources = join(root,'android/app/build/intermediates/compile_and_runtime_not_namespaced_r_class_jar/debug/processDebugResources/R.jar');
if (!existsSync(resources)) throw new Error('An existing Android debug resource R.jar is required.');
const classpath = [platform,join(output,'classes.jar'),resources,stdlib,artifact('org.jetbrains','annotations')].filter(Boolean).join(delimiter);
const classes = join(output,'compiled');
execFileSync(java,['-cp',runtime.join(delimiter),'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler','-no-stdlib','-no-reflect','-classpath',classpath,'-jvm-target','17','-d',classes,
  ...sources,activityStub,join(root,'tests/native/OverlayLinkDraftTest.kt')],{cwd:root,encoding:'utf8',windowsHide:true,stdio:'inherit',timeout:60000});
const methods = execFileSync(javap, ['-classpath', classes, 'com.mimo.app.ShareFilesModule'], { encoding: 'utf8', windowsHide: true });
for (const method of ['pick', 'peek', 'acknowledge']) {
  assert.match(methods, new RegExp('public final void ' + method + '\\('), method + ' must return JVM void for TurboModule Promise interop');
}
console.log('PASS: Android photo share bridge methods use JVM void signatures.');
const json = artifact('org.json', 'json');
execFileSync(java,['-cp',[classes,stdlib,json].filter(Boolean).join(delimiter),'com.mimo.app.OverlayLinkDraftTestKt'],{encoding:'utf8',windowsHide:true,stdio:'inherit',timeout:10000});
console.log('PASS: Kotlin compile of native overlay, bridge, receiver, encrypted session store, API and copy detector against installed Android/RN APIs.');
console.log('LIMIT: MainActivity is a type stub; APK packaging/resources and actual overlay/device behavior require a full Android build.');
