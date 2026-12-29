/* نقطة دخول نسخة الهاتف: نستورد نفس التنسيقات والنواة وعارض سطح المكتب،
   ثم نركّب جسر Capacitor قبل تشغيل العارض. لا يوجد كود واجهة مكرّر هنا. */
import '../src/styles.css';
import './mobile.css';
import '../src/core/salati-core.js';
import '../src/cities.js';

import makkahUrl from '../assets/sounds/makkah.mp3?url';
import madinahUrl from '../assets/sounds/madinah.mp3?url';
import abdulbasitUrl from '../assets/sounds/abdulbasit.mp3?url';
import logoUrl from '../assets/logo.png?url';

import { initBridge } from './bridge.js';

for (const image of document.querySelectorAll('.logo-img')) {
  image.src = logoUrl;
}

initBridge({
  soundUrls: {
    makkah: makkahUrl,
    madinah: madinahUrl,
    abdulbasit: abdulbasitUrl
  }
});

// العارض نفسه المستخدم في Electron: يعمل هنا مع window.salati الخاص بـ Capacitor.
import('../src/app.js');
