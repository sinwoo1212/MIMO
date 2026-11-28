const { withAndroidManifest, withAndroidStyles, withAppBuildGradle } = require('@expo/config-plugins');

const activity = {
  $: { 'android:name': '.OverlayShareActivity', 'android:exported': 'true', 'android:theme': '@style/Theme.Mimo.ShareOverlay',
    'android:excludeFromRecents': 'true', 'android:taskAffinity': '', 'android:windowSoftInputMode': 'adjustResize' },
  'intent-filter': [{ action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
    category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }], data: [{ $: { 'android:mimeType': 'text/plain' } }] }],
};
module.exports = function withAndroidOverlayShare(config) {
  config = withAndroidManifest(config, mod => {
    const manifest = mod.modResults.manifest;
    manifest['uses-permission'] ??= [];
    if (!manifest['uses-permission'].some(item => item.$['android:name'] === 'android.permission.SYSTEM_ALERT_WINDOW')) {
      manifest['uses-permission'].push({ $: { 'android:name': 'android.permission.SYSTEM_ALERT_WINDOW' } });
    }
    const app = manifest.application[0];
    const main = app.activity.find(item => item.$['android:name'] === '.MainActivity');
    // Expo's receiver launches the full app. The dedicated native receiver owns text shares.
    if (main) main['intent-filter'] = (main['intent-filter'] || []).filter(filter =>
      !(filter.action || []).some(item => item.$['android:name'] === 'android.intent.action.SEND'));
    app.activity = app.activity.filter(item => item.$['android:name'] !== '.OverlayShareActivity');
    app.activity.push(JSON.parse(JSON.stringify(activity)));
    return mod;
  });
  config = withAndroidStyles(config, mod => {
    const styles = mod.modResults.resources.style ??= [];
    const name = 'Theme.Mimo.ShareOverlay';
    const items = { 'android:windowIsTranslucent': 'true', 'android:windowBackground': '@android:color/transparent',
      'android:windowNoTitle': 'true', 'android:windowDisablePreview': 'true', 'android:colorAccent': '#191B1E',
      'android:statusBarColor': '@android:color/transparent', 'android:navigationBarColor': '@android:color/transparent', 'android:windowLightStatusBar': 'true' };
    mod.modResults.resources.style = styles.filter(style => style.$.name !== name);
    mod.modResults.resources.style.push({ $: { name, parent: 'android:style/Theme.Material.Light.NoActionBar' },
      item: Object.entries(items).map(([name, value]) => ({ $: { name }, _: value })) });
    return mod;
  });
  return withAppBuildGradle(config, mod => {
    let source = mod.modResults.contents;
    const sourceSet = '    sourceSets.main.assets.srcDir(layout.buildDirectory.dir("generated/overlay-assets"))';
    if (!source.includes(sourceSet.trim())) source = source.replace(/android\s*\{/, `android {\n${sourceSet}`);
    if (!source.includes('tasks.register("syncOverlayAssets"')) source += [
      '', '// The native overlay uses the same original design assets as the Expo screens.',
      'tasks.register("syncOverlayAssets", Sync) {',
      '    into(layout.buildDirectory.dir("generated/overlay-assets"))',
      '    from("${projectRoot}/assets/fonts") { into("fonts") }',
      '    from("${projectRoot}/assets/figma/share-selected.svg") { into("figma") }',
      '}', 'tasks.named("preBuild").configure { dependsOn("syncOverlayAssets") }', '',
    ].join('\n');
    mod.modResults.contents = source;
    return mod;
  });
};
