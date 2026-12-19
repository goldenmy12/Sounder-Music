// Prepares the generated android/ project (after `npx cap add/sync android`): manifest, native sources,
// resources, version and signing. Run from the project root:
//   node scripts/prep-android.mjs <versionCode> <versionName>
// Release signing: set SOUNDER_KEYSTORE (path), SOUNDER_KEYSTORE_PASSWORD, SOUNDER_KEY_ALIAS and
// SOUNDER_KEY_PASSWORD, then `./gradlew bundleRelease` (Play Store AAB) or `assembleRelease`.
import fs from 'node:fs';
import path from 'node:path';

const [versionCode = '999', versionName = '1.0.local'] = process.argv.slice(2);
const root = process.cwd();
const p = (...s) => path.join(root, ...s);

// 1. Manifest: permissions, backup off, hardware acceleration, playback service, widget
const manifestFile = p('android/app/src/main/AndroidManifest.xml');
let xml = fs.readFileSync(manifestFile, 'utf8');
if (!xml.includes('xmlns:tools=')) xml = xml.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
if (xml.includes('android:allowBackup="true"')) xml = xml.replace('android:allowBackup="true"', 'android:allowBackup="false"');
else if (!xml.includes('android:allowBackup=')) xml = xml.replace('<application ', '<application android:allowBackup="false" ');
if (xml.includes('android:hardwareAccelerated="false"')) xml = xml.replace('android:hardwareAccelerated="false"', 'android:hardwareAccelerated="true"');
else if (!xml.includes('android:hardwareAccelerated=')) xml = xml.replace('<application ', '<application android:hardwareAccelerated="true" ');
const perms = [
  '    <uses-permission android:name="android.permission.INTERNET" />',
  '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
  '    <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />',
  '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  '    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  '    <uses-permission android:name="android.permission.WAKE_LOCK" />',
  '    <uses-permission android:name="android.permission.VIBRATE" />',
  '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
  '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />',
];
for (const perm of perms) if (!xml.includes(perm.trim())) xml = xml.replace('<application', `${perm}\n    <application`);
// Google Play does not allow "all files access" for music players: never declare it.
xml = xml.replace(/^.*android\.permission\.MANAGE_EXTERNAL_STORAGE.*\n/m, '');
if (!xml.includes('SounderPlaybackService')) {
  xml = xml.replace(
    '</application>',
    [
      '        <service',
      '            android:name=".SounderPlaybackService"',
      '            android:enabled="true"',
      '            android:exported="false"',
      '            android:foregroundServiceType="mediaPlayback" />',
      '    </application>',
    ].join('\n')
  );
}
if (!xml.includes('SounderWidgetProvider')) {
  xml = xml.replace(
    '</application>',
    [
      '        <receiver',
      '            android:name=".SounderWidgetProvider"',
      '            android:exported="true"',
      '            android:label="Sounder Music">',
      '            <intent-filter>',
      '                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />',
      '                <action android:name="com.sounder.music.WIDGET_PREV" />',
      '                <action android:name="com.sounder.music.WIDGET_PLAY_PAUSE" />',
      '                <action android:name="com.sounder.music.WIDGET_NEXT" />',
      '            </intent-filter>',
      '            <meta-data',
      '                android:name="android.appwidget.provider"',
      '                android:resource="@xml/sounder_widget_info" />',
      '        </receiver>',
      '    </application>',
    ].join('\n')
  );
}
fs.writeFileSync(manifestFile, xml);

const filePathsXml = p('android/app/src/main/res/xml/file_paths.xml');
if (fs.existsSync(filePathsXml)) {
  let fp = fs.readFileSync(filePathsXml, 'utf8');
  if (!fp.includes('sounder_cache')) {
    fs.writeFileSync(filePathsXml, fp.replace('</paths>', '    <cache-path name="sounder_cache" path="." />\n</paths>'));
  }
}

// 2. Edge-to-edge styles
const stylesFile = p('android/app/src/main/res/values/styles.xml');
if (fs.existsSync(stylesFile)) {
  let styles = fs.readFileSync(stylesFile, 'utf8');
  if (!styles.includes('windowLayoutInDisplayCutoutMode')) {
    styles = styles.replace(
      '</style>',
      '    <item name="android:statusBarColor">@android:color/transparent</item>\n        <item name="android:navigationBarColor">@android:color/transparent</item>\n        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>\n    </style>'
    );
    fs.writeFileSync(stylesFile, styles);
  }
}

// 3. MainActivity: native plugin, transparent bars, keep WebView alive while playing
const mainAct = p('android/app/src/main/java/com/sounder/music/MainActivity.java');
let java = fs.readFileSync(mainAct, 'utf8');
if (!java.includes('WindowCompat')) {
  java = java.replace(
    'import com.getcapacitor.BridgeActivity;',
    'import android.graphics.Color;\nimport android.os.Bundle;\nimport android.view.WindowManager;\nimport androidx.core.view.WindowCompat;\nimport androidx.core.view.WindowInsetsControllerCompat;\nimport com.getcapacitor.BridgeActivity;'
  );
  const body = `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SounderNativePlugin.class);
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (ctrl != null) {
            ctrl.setAppearanceLightStatusBars(false);
            ctrl.setAppearanceLightNavigationBars(false);
        }
    }
    @Override
    public void onPause() {
        super.onPause();
        if (SounderPlaybackService.isPlayingNow() && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().onResume();
            getBridge().getWebView().resumeTimers();
        }
    }
    @Override
    public void onStop() {
        super.onStop();
        if (SounderPlaybackService.isPlayingNow() && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().onResume();
            getBridge().getWebView().resumeTimers();
        }
    }
}`;
  // Capacitor 9 generates its own onCreate (EdgeToEdge), so write the whole class instead of
  // patching a template that changes between Capacitor versions
  java = [
    'package com.sounder.music;',
    '',
    'import android.graphics.Color;',
    'import android.os.Bundle;',
    'import android.view.WindowManager;',
    'import androidx.core.view.WindowCompat;',
    'import androidx.core.view.WindowInsetsControllerCompat;',
    'import com.getcapacitor.BridgeActivity;',
    '',
    body.replace('public void onCreate(Bundle savedInstanceState)', 'protected void onCreate(Bundle savedInstanceState)'),
    '',
  ].join('\n');
  fs.writeFileSync(mainAct, java);
}

// 4. Native sources, ProGuard rules, resources, launcher icons
const javaDir = p('android/app/src/main/java/com/sounder/music');
for (const f of ['SounderNativePlugin.java', 'SounderPlaybackService.java', 'SounderWidgetProvider.java', 'AudioTagWriter.java']) {
  fs.copyFileSync(p('android-native', f), path.join(javaDir, f));
}
fs.copyFileSync(p('android-native/proguard-rules.pro'), p('android/app/proguard-rules.pro'));
fs.cpSync(p('android-native/res'), p('android/app/src/main/res'), { recursive: true });
for (const dir of ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi']) {
  const d = p('android/app/src/main/res', dir);
  fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(p('public/pwa-512x512.png'), path.join(d, 'ic_launcher.png'));
  fs.copyFileSync(p('public/pwa-maskable-512x512.png'), path.join(d, 'ic_launcher_round.png'));
  fs.copyFileSync(p('public/pwa-maskable-512x512.png'), path.join(d, 'ic_launcher_foreground.png'));
}

// 5. Signing with the project's persistent key (same signature as the CI builds) + version
fs.copyFileSync(p('android-native/sounder-debug.keystore'), p('android/app/sounder-debug.keystore'));
const gradlePath = p('android/app/build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);
if (!gradle.includes('sounder-debug.keystore')) {
  gradle = gradle.replace(
    /buildTypes\s*\{/,
    `    signingConfigs {\n        debug {\n            storeFile file("sounder-debug.keystore")\n            storePassword "android"\n            keyAlias "androiddebugkey"\n            keyPassword "android"\n        }\n    }\n    buildTypes {`
  );
}
// Release signing from the environment (the upload key never lives in the repository)
const ks = process.env.SOUNDER_KEYSTORE;
if (ks && !gradle.includes('signingConfigs.sounderRelease')) {
  const ksPath = path.resolve(ks).replace(/\\/g, '/');
  gradle = gradle.replace(
    /signingConfigs\s*\{/,
    `signingConfigs {\n        sounderRelease {\n            storeFile file("${ksPath}")\n            storePassword System.getenv("SOUNDER_KEYSTORE_PASSWORD")\n            keyAlias System.getenv("SOUNDER_KEY_ALIAS")\n            keyPassword System.getenv("SOUNDER_KEY_PASSWORD")\n        }`
  );
  gradle = gradle.replace(
    /release\s*\{[\s\S]*?\n\s*\}/,
    `release {\n            minifyEnabled true\n            shrinkResources true\n            signingConfig signingConfigs.sounderRelease\n            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'\n        }`
  );
}
fs.writeFileSync(gradlePath, gradle);
console.log(`release signing: ${ks ? 'configured' : 'not configured (debug key only)'}`);
console.log(`android prepared: versionCode=${versionCode} versionName=${versionName}`);
