// Налаштування згенерованого Android-проєкту після `npx cap add android`.
// Запуск: node scripts/patch-android.js <runNumber>
const fs = require('fs');
const path = require('path');

const run = process.argv[2] || '1';
const ver = `1.4.${run}`;
const A = 'android';
const edit = (file, fn) => {
  const p = path.join(A, file);
  const before = fs.readFileSync(p, 'utf8');
  const after = fn(before);
  if (after === before) throw new Error(`Patch made no change: ${file}`);
  fs.writeFileSync(p, after);
};

// app/build.gradle: версія, flatDir для background-runner, dataBinding для сканера
edit('app/build.gradle', (s) => s
  .replace(/versionCode 1\b/, `versionCode ${run}`)
  .replace(/versionName "1\.0"/, `versionName "${ver}"\n        ndk { abiFilters 'arm64-v8a', 'armeabi-v7a' }`)
  .replace(
    "dirs '../capacitor-cordova-android-plugins/src/main/libs', 'libs'",
    "dirs '../capacitor-cordova-android-plugins/src/main/libs', 'libs'\n        dirs '../../node_modules/@capacitor/background-runner/android/src/main/libs', 'libs'",
  )
  .replace(/android \{/, 'android {\n    buildFeatures {\n        dataBinding true\n    }'));

// variables.gradle: minSdk 23 (біометрія)
edit('variables.gradle', (s) => s.replace(/minSdkVersion = \d+/, 'minSdkVersion = 23'));

// AndroidManifest: камера, сповіщення, модуль сканера
edit('app/src/main/AndroidManifest.xml', (s) => s
  .replace(
    '<uses-permission android:name="android.permission.INTERNET" />',
    `<uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.USE_BIOMETRIC" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />`,
  )
  .replace(
    '</application>',
    `    <meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="barcode_ui"/>
        <receiver android:name=".KoloWidgetProvider" android:exported="false" android:label="Kolo: продажі">
            <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE"/></intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/kolo_widget_info"/>
        </receiver>
    </application>`,
  ));

// Власний плагін оновлення
const javaDir = path.join(A, 'app/src/main/java/ua/com/kolo3d/admin');
for (const f of ['ApkUpdater.java', 'KoloWidgetPlugin.java', 'KoloWidgetProvider.java']) {
  fs.copyFileSync(path.join('native', f), path.join(javaDir, f));
}
for (const dir of fs.readdirSync('native/res')) {
  fs.mkdirSync(path.join(A, 'app/src/main/res', dir), { recursive: true });
  for (const f of fs.readdirSync(path.join('native/res', dir))) {
    fs.copyFileSync(path.join('native/res', dir, f), path.join(A, 'app/src/main/res', dir, f));
  }
}
edit('app/src/main/java/ua/com/kolo3d/admin/MainActivity.java', (s) => s.replace(
  'public class MainActivity extends BridgeActivity {}',
  `import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkUpdater.class);
        registerPlugin(KoloWidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}`));

// Firebase: якщо є firebase/google-services.json — вмикаємо миттєві сповіщення
if (fs.existsSync('firebase/google-services.json')) {
  fs.copyFileSync('firebase/google-services.json', path.join(A, 'app/google-services.json'));
  edit('app/src/main/assets/public/js/fcm.js', (s) => s.replace('window.KOLO_FCM = false', 'window.KOLO_FCM = true'));
  edit('app/src/main/AndroidManifest.xml', (s) => s.replace('</application>',
    `    <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_kolo"/>
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="orders"/>
    </application>`));
  console.log('Firebase enabled');
} else {
  console.log('Firebase not configured (no firebase/google-services.json)');
}

// Заставка: просто темний фон замість логотипу Capacitor
edit('app/src/main/res/values/styles.xml', (s) => s.replace('@drawable/splash', '#14181f'));

// Іконки
const res = path.join(A, 'app/src/main/res');
fs.rmSync(path.join(res, 'mipmap-anydpi-v26'), { recursive: true, force: true });
for (const dir of fs.readdirSync('resources/android')) {
  for (const f of fs.readdirSync(path.join('resources/android', dir))) {
    fs.mkdirSync(path.join(res, dir), { recursive: true });
    fs.copyFileSync(path.join('resources/android', dir, f), path.join(res, dir, f));
  }
}

// Версія у вебчастині
edit('app/src/main/assets/public/js/core.js', (s) => s.replace("const APP_VERSION = 'dev'", `const APP_VERSION = '${ver}'`));

fs.appendFileSync(process.env.GITHUB_ENV || '/dev/null', `VER=${ver}\n`);
console.log('Android project patched, version', ver);
