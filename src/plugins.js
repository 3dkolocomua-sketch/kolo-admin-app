// Збирається в www/vendor/plugins.js командою `npm run bundle`
import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { BackgroundRunner } from '@capacitor/background-runner';
import { BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { PushNotifications } from '@capacitor/push-notifications';
import { StatusBar, Style } from '@capacitor/status-bar';
import qrcode from 'qrcode-generator';
import { jsPDF } from 'jspdf';

const ApkUpdater = registerPlugin('ApkUpdater');
const KoloWidget = registerPlugin('KoloWidget');

window.Kolo = { App, LocalNotifications, BackgroundRunner, BarcodeScanner, BiometricAuth, Capacitor, ApkUpdater, KoloWidget, Filesystem, Directory, Share, SecureStorage, PushNotifications, StatusBar, StatusStyle: Style };
window.KoloLibs = { qrcode, jsPDF };
