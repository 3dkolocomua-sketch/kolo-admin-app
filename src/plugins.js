// Збирається в www/vendor/plugins.js командою `npm run bundle`
import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { BackgroundRunner } from '@capacitor/background-runner';
import { BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';
import { Capacitor, registerPlugin } from '@capacitor/core';

const ApkUpdater = registerPlugin('ApkUpdater');

window.Kolo = { App, LocalNotifications, BackgroundRunner, BarcodeScanner, BiometricAuth, Capacitor, ApkUpdater };
