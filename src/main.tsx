import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {CrashGuard} from './components/ProblemScreen';
import './index.css';

import {Capacitor} from '@capacitor/core';
import {registerSW} from 'virtual:pwa-register';
import {applyDevicePerfAttribute} from './utils/devicePerformance';

if (Capacitor.isNativePlatform()) {
  // The APK already ships every file. A service worker left from older builds would keep
  // serving the old cached bundle, so remove it, drop its caches and reload once.
  void (async () => {
    try {
      const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
      const hadController = !!navigator.serviceWorker?.controller;
      await Promise.all(regs.map((r) => r.unregister()));
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if (hadController && !sessionStorage.getItem('sounder_sw_purged')) {
        sessionStorage.setItem('sounder_sw_purged', '1');
        location.reload();
      }
    } catch {
      // No service worker support: nothing to clean up
    }
  })();
} else {
  registerSW({immediate: true});
}
applyDevicePerfAttribute();
createRoot(document.getElementById('root')!).render(
  <CrashGuard>
    <App />
  </CrashGuard>
);
