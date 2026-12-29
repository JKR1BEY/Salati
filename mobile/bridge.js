/* صلاتي — جسر الهاتف: يوفّر نفس واجهة window.salati التي يستخدمها العارض،
   لكنه يستخدم تخزين الجهاز والإشاعات المحلية والموقع بدلاً من Electron/IPC. */
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Geolocation } from '@capacitor/geolocation';
import { Browser } from '@capacitor/browser';
import { App as CapacitorApp } from '@capacitor/app';
import * as adhan from 'adhan';
import pkg from '../package.json';

// تُملأ عند initBridge() بعد تحميل النواة المشتركة؛ لا نقرأها أثناء تقييم الوحدة
// لأن ترتيب تنفيذ الوحدات في حزمة الإنتاج قد يختلف عن ترتيب الاستيراد.
let Core = null;
let PrayerCore = null;

const SETTINGS_KEY = 'salati.settings.v1';
const EXACT_ALARM_ASKED_KEY = 'salati.exactAlarmAsked.v1';
const listeners = new Map();
const FOCUS_NOTICE_BASE = 7_000_000;
const TEST_NOTIFICATION_ID = 9_999_999;
const RENEW_NOTIFICATION_ID = 9_999_998;
// يحتفظ iOS بـ 64 تنبيهاً معلّقاً فقط، وAndroid بـ 500 منبّه لكل تطبيق.
const SCHEDULE_DAYS = { ios: 14, default: 30 };
const IOS_PRAYER_LIMIT = 50;
const IOS_FOCUS_LIMIT = 10;

let settings = null;
let meta = null;
let readyPromise = null;
let notificationIds = [];
let focusNoticeIds = [];
let focusTimers = [];
let scheduleChain = Promise.resolve();
let rescheduleQueued = false;
let activeFocus = null;
let listenersReady = false;

function emit(channel, payload) {
  const callbacks = listeners.get(channel);
  if (!callbacks) return;
  for (const callback of callbacks) {
    try {
      callback(payload);
    } catch (error) {
      console.error(`Salati bridge listener (${channel}):`, error);
    }
  }
}

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  if (!listeners.has(channel)) listeners.set(channel, new Set());
  listeners.get(channel).add(callback);
  return () => listeners.get(channel)?.delete(callback);
}

function normalizeSettings(raw) {
  const next = Core.deepMerge(Core.DEFAULT_SETTINGS, raw || {});
  next.volume = Core.clamp(Number(next.volume) || 0, 0, 1);
  next.preAdhanMinutes = Core.normalizePreAdhanMinutes(next.preAdhanMinutes);
  next.focusLeadMinutes = Core.normalizeFocusLeadMinutes(next.focusLeadMinutes);
  next.focusDurationMinutes = Core.normalizeFocusDurationMinutes(next.focusDurationMinutes);
  next.focusEnabled = !!next.focusEnabled;
  next.focusDismissOnAdhan = next.focusDismissOnAdhan !== false;
  next.focusCloseNotice = !!next.focusCloseNotice;
  next.notifications = next.notifications !== false;
  next.closeToTray = !!next.closeToTray;
  next.autoLaunch = !!next.autoLaunch;
  next.autoUpdateCheck = next.autoUpdateCheck !== false;
  next.theme = ['dark', 'gold', 'light', 'auto'].includes(next.theme) ? next.theme : 'dark';
  next.timeFormat = String(next.timeFormat) === '24' ? '24' : '12';
  next.timeFormatDefaultMigrated = true;
  if (!Core.VALID_SOUNDS.includes(next.sound) || (next.sound === 'custom' && !next.customSoundPath)) {
    next.sound = Core.DEFAULT_SETTINGS.sound;
  }
  const location = Core.sanitizeLocation(next.location);
  next.location = location || { ...Core.DEFAULT_SETTINGS.location };
  // خيارات Windows لا معنى لها على الهاتف؛ تُحفظ فقط لتبقى الإعدادات متوافقة.
  return next;
}

async function persistSettings() {
  try {
    await Preferences.set({ key: SETTINGS_KEY, value: JSON.stringify(settings) });
  } catch (error) {
    console.error('تعذّر حفظ إعدادات صلاتي:', error);
  }
}

async function ensureNotificationPermission(prompt = false) {
  try {
    const status = await LocalNotifications.checkPermissions();
    if (status?.display === 'granted') return true;
    if (!prompt) return false;
    const requested = await LocalNotifications.requestPermissions();
    return requested?.display === 'granted';
  } catch {
    return false;
  }
}

// أول تشغيل: التنبيهات مفعّلة افتراضياً، فنطلب الإذن مرة واحدة ما دام لم يُحسم بعد.
async function requestInitialNotificationPermission() {
  if (!settings?.notifications) return;
  try {
    const status = await LocalNotifications.checkPermissions();
    if (status?.display !== 'prompt') return;
  } catch {
    return;
  }
  if (!(await ensureNotificationPermission(true))) warnNotificationsBlocked();
}

function warnNotificationsBlocked() {
  emit('toast', { message: 'إذن التنبيهات غير ممنوح. فعّله من إعدادات الجهاز لتصلك تنبيهات الصلاة.' });
}

// schedule() يفتح شاشة «المنبّهات والتذكيرات» في Android كلما كان الإذن غير ممنوح،
// والعودة منها تعيد الجدولة. لذا نفحص الإذن بأنفسنا ونطلبه مرة واحدة فقط، ثم
// نجدول تنبيهاً غير دقيق إن رُفض.
async function canUseExactAlarms(askOnce = false) {
  if (Capacitor.getPlatform() !== 'android') return true;
  try {
    let status = await LocalNotifications.checkExactNotificationSetting();
    if (status?.exact_alarm === 'granted') return true;
    if (!askOnce) return false;
    const asked = await Preferences.get({ key: EXACT_ALARM_ASKED_KEY });
    if (asked.value) return false;
    await Preferences.set({ key: EXACT_ALARM_ASKED_KEY, value: '1' });
    status = await LocalNotifications.changeExactNotificationSetting();
    return status?.exact_alarm === 'granted';
  } catch {
    return false;
  }
}

async function cancelNotifications(ids) {
  if (!ids.length) return;
  try {
    await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
  } catch {
    /* قد لا تكون الإشاعات متاحة أثناء التطوير في المتصفح */
  }
}

// ظهر كل يوم بتوقيت المدينة: مرجع آمن لتحديد اليوم حتى عند تغيّر التوقيت الصيفي.
// نبدأ من الأمس لأن عشاء الليلة الماضية قد تدخل بعد منتصف الليل.
function scheduleDays(timeZone, count = 7) {
  const parts = Core.cityDateParts(new Date(), timeZone || 'UTC');
  return Array.from({ length: count + 1 }, (_, index) => {
    const guess = Date.UTC(parts.year, parts.month - 1, parts.day + index - 1, 12);
    return guess - Core.zonedOffsetMinutes(new Date(guess), timeZone || 'UTC') * 60_000;
  });
}

async function scheduleNotifications() {
  await cancelNotifications(notificationIds);
  notificationIds = [];
  if (!settings?.notifications) return;
  if (!(await ensureNotificationPermission())) return;

  const timeZone = settings.location.timezone || 'UTC';
  const isExactNotification = await canUseExactAlarms(true);
  const isIos = Capacitor.getPlatform() === 'ios';
  const pending = [];
  // أي موعد مضى يُسلَّم فوراً من الإضافة، لذا نقارن بالوقت الحقيقي لا ببداية اليوم.
  const now = Date.now();

  for (const day of scheduleDays(timeZone, isIos ? SCHEDULE_DAYS.ios : SCHEDULE_DAYS.default)) {
    const payload = PrayerCore.buildDayPayload(settings, { now: day });
    const entries = Core.notificationSchedule(settings, payload, { now });
    pending.push(...entries.map((entry) => ({ ...entry, timeISO: payload.times[entry.prayerKey] })));
  }

  const entries = isIos ? Core.limitNotifications(pending, IOS_PRAYER_LIMIT) : pending;
  if (!entries.length) return;
  const notifications = entries.map((entry) => {
    const soundUrl = meta?.soundUrls?.[entry.sound] || null;
    return {
      id: entry.id,
      title: entry.title,
      body: entry.body,
      schedule: { at: new Date(entry.at), allowWhileIdle: true },
      isExactNotification,
      sound: 'default',
      extra: {
        kind: entry.kind,
        prayerKey: entry.prayerKey,
        prayerName: Core.PRAYER_NAMES[entry.prayerKey],
        timeISO: entry.timeISO,
        sound: entry.sound,
        soundUrl,
        customUrl: entry.sound === 'custom' ? settings.customSoundPath || soundUrl : null,
        volume: settings.volume,
        test: false
      }
    };
  });
  // الجدول محدود المدة ولا يتجدد إلا بفتح التطبيق، فنذكّر المستخدم عند انتهائه.
  notifications.push({
    id: RENEW_NOTIFICATION_ID,
    title: 'افتح صلاتي لتستمر التنبيهات',
    body: 'انتهت التنبيهات المجدولة. افتح التطبيق مرة واحدة لتجديدها.',
    schedule: { at: new Date(entries.at(-1).at + 60_000), allowWhileIdle: true },
    isExactNotification,
    sound: 'default'
  });
  try {
    await LocalNotifications.schedule({ notifications });
    notificationIds = notifications.map((item) => item.id);
  } catch (error) {
    console.error('تعذّر جدولة تنبيهات صلاتي:', error);
  }
}

function clearFocusTimers() {
  for (const timer of focusTimers) clearTimeout(timer);
  focusTimers = [];
  activeFocus = null;
}

function pushTimer(delay, callback) {
  if (!Number.isFinite(delay) || delay <= 0 || delay > 8 * 86_400_000) return;
  focusTimers.push(setTimeout(callback, delay));
}

async function scheduleFocus() {
  clearFocusTimers();
  await cancelNotifications(focusNoticeIds);
  focusNoticeIds = [];
  if (!settings?.focusEnabled) return;

  const timeZone = settings.location.timezone || 'UTC';
  const permissionReady = await ensureNotificationPermission();
  const isExactNotification = await canUseExactAlarms();
  const now = Date.now();

  for (const [dayIndex, day] of scheduleDays(timeZone).entries()) {
    const payload = PrayerCore.buildDayPayload(settings, { now: day });
    for (const [prayerIndex, key] of Core.NEXT_KEYS.entries()) {
      const iso = payload.times[key];
      const schedule = Core.focusSchedule(settings, { timeISO: iso });
      if (!schedule || schedule.closeAt <= now) continue;

      if (schedule.startsAt > now) {
        pushTimer(schedule.startsAt - now, () => {
          activeFocus = {
            timeISO: iso,
            durationMinutes: schedule.durationMinutes,
            dismissOnAdhan: schedule.dismissAtAdhan,
            noticeAt: schedule.noticeAt
          };
          emit('focus:show', activeFocus);
        });
      }

      pushTimer(schedule.closeAt - now, () => {
        activeFocus = null;
        emit('focus:hide', { reason: 'scheduled' });
      });

      if (schedule.noticeAt && schedule.noticeAt > now) {
        pushTimer(schedule.noticeAt - now, () => {
          emit('toast', { message: 'سيُغلق شاشة التركيز بعد ٣٠ ثانية.' });
        });
        if (permissionReady && (Capacitor.getPlatform() !== 'ios' || focusNoticeIds.length < IOS_FOCUS_LIMIT)) {
          const id = FOCUS_NOTICE_BASE + dayIndex * 10 + prayerIndex;
          focusNoticeIds.push(id);
          try {
            await LocalNotifications.schedule({
              notifications: [{
                id,
                title: 'شاشة التركيز',
                body: 'سيُغلق شاشة التركيز بعد ٣٠ ثانية.',
                schedule: { at: new Date(schedule.noticeAt), allowWhileIdle: true },
                isExactNotification,
                sound: 'default'
              }]
            });
          } catch {
            /* الإشعار اختياري؛ العرض داخل التطبيق يعمل بدونه */
          }
        }
      }
    }
  }
}

function queueReschedule() {
  // طلب واحد منتظر يكفي: يقرأ أحدث الإعدادات عند تنفيذه.
  if (rescheduleQueued) return scheduleChain;
  rescheduleQueued = true;
  scheduleChain = scheduleChain
    .then(async () => {
      rescheduleQueued = false;
      if (settings) {
        await scheduleNotifications();
        await scheduleFocus();
      }
    })
    .catch((error) => console.error('تعذّر تحديث جدول صلاتي:', error));
  return scheduleChain;
}

function notificationFromEvent(event) {
  return event?.notification || event || {};
}

function setupListeners() {
  if (listenersReady) return;
  listenersReady = true;

  Promise.resolve()
    .then(() =>
      LocalNotifications.addListener('localNotificationReceived', (event) => {
        const extra = notificationFromEvent(event).extra || {};
        if (extra.kind !== 'adhan' && extra.kind !== 'pre') return;
        emit('adhan:play', { ...extra });
      })
    )
    .catch(() => {});

  // فتح الإشعار بعد إغلاق التطبيق: نشغّل الأذان مرة واحدة عند العودة للتطبيق.
  Promise.resolve()
    .then(() =>
      LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const extra = notificationFromEvent(event).extra || {};
        if (extra.kind !== 'adhan' && extra.kind !== 'pre') return;
        emit('adhan:play', { ...extra });
      })
    )
    .catch(() => {});

  Promise.resolve()
    .then(() =>
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) queueReschedule();
      })
    )
    .catch(() => {});

  Promise.resolve()
    .then(() => CapacitorApp.addListener('appUrlOpen', () => Browser.close().catch(() => {})))
    .catch(() => {});
}

async function bootstrap() {
  let stored = null;
  try {
    const result = await Preferences.get({ key: SETTINGS_KEY });
    if (result.value) stored = JSON.parse(result.value);
  } catch {
    stored = null;
  }
  settings = normalizeSettings(stored);
  await persistSettings();
  setupListeners();
  // جدولة الإشعارات وطلب الإذن لا يجب أن يُجمّدا بدء الواجهة.
  scheduleChain = scheduleChain.then(requestInitialNotificationPermission);
  queueReschedule();
}

function fetchJson(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } })
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .finally(() => clearTimeout(timer));
}

async function detectLocation() {
  let coords = null;
  try {
    const permission = await Geolocation.requestPermissions();
    if (permission.location === 'granted' || permission.coarseLocation === 'granted') {
      const position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 300_000
      });
      coords = position.coords;
    }
  } catch {
    coords = null;
  }

  let info = null;
  try {
    const data = await fetchJson('https://ipwho.is/');
    if (!data || data.success === false) info = null;
    else info = data;
  } catch {
    info = null;
  }

  // مع VPN أو التجوال قد يشير عنوان IP إلى بلد آخر؛ نثق ببياناته فقط إن كان قريباً من GPS.
  const point = coords ? { lat: coords.latitude, lng: coords.longitude } : null;
  const ipPoint = info ? { lat: Number(info.latitude), lng: Number(info.longitude) } : null;
  const useIp = !!info && (!point || Core.distanceKm(point, ipPoint) <= 300);
  const nearby = point && !useIp ? Core.nearestCity(window.SALATI_CITIES, point) : null;
  const location = Core.sanitizeLocation({
    name: (useIp ? info.city || info.region : nearby?.name) || 'موقعي',
    country: (useIp ? info.country : nearby?.country) || '',
    countryCode: (useIp ? info.country_code : nearby?.cc) || '',
    lat: point?.lat ?? info?.latitude,
    lng: point?.lng ?? info?.longitude,
    timezone: (useIp ? info.timezone?.id : null)
      || (point ? Intl.DateTimeFormat().resolvedOptions().timeZone : null)
      || 'UTC',
    source: 'ip'
  });
  if (!location) throw new Error('تعذّر تحديد الموقع. اختر مدينتك من البحث.');
  return location;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(new Error('تعذّر قراءة الملف.'));
    reader.readAsDataURL(file);
  });
}

function pickAudioFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/mpeg,audio/wav,audio/*';
    input.style.display = 'none';
    document.body.appendChild(input);

    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(value);
    };

    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return done(null);
      try {
        if (!Capacitor.isNativePlatform()) {
          return done(URL.createObjectURL(file));
        }
        const extension = (file.name.split('.').pop() || 'mp3').toLowerCase();
        const path = `custom-adhan-${Date.now()}.${extension}`;
        const data = await fileToBase64(file);
        await Filesystem.writeFile({
          path,
          data,
          directory: Directory.Data,
          recursive: true
        });
        const result = await Filesystem.getUri({ path, directory: Directory.Data });
        done(Capacitor.convertFileSrc(result.uri));
      } catch {
        done(null);
      }
    });
    input.addEventListener('cancel', () => done(null));
    input.click();
  });
}

const api = {
  platform: Capacitor.platform,

  async getSettings() {
    await readyPromise;
    return { settings: { ...settings }, meta: { ...meta } };
  },

  async saveSettings(patch) {
    await readyPromise;
    const wasEnabled = settings.notifications;
    settings = normalizeSettings({ ...settings, ...(patch || {}) });
    await persistSettings();
    if (settings.notifications && !wasEnabled) {
      if (!(await ensureNotificationPermission(true))) warnNotificationsBlocked();
    }
    queueReschedule();
    return { settings: { ...settings }, meta: { ...meta } };
  },

  async resetSettings() {
    await readyPromise;
    const location = { ...settings.location };
    settings = normalizeSettings({ ...Core.DEFAULT_SETTINGS, location });
    await persistSettings();
    queueReschedule();
    return { settings: { ...settings }, meta: { ...meta } };
  },

  async getToday() {
    await readyPromise;
    return PrayerCore.buildDayPayload(settings);
  },

  async getMonth(year, month) {
    await readyPromise;
    return PrayerCore.monthData(settings, Number(year), Number(month));
  },

  async getTaskbarAppearance() {
    return { visible: false, light: false, width: 0, height: 0, x: 0, y: 0 };
  },

  async searchCities() {
    // المدن المحفوظة في src/cities.js تكفي للبحث دون إنترنت في نسخة الهاتف.
    return [];
  },

  detectLocation,

  async pickSound() {
    await readyPromise;
    const path = await pickAudioFile();
    if (!path) return null;
    return { path, name: path.split(/[\\/]/).pop() || 'ملف الأذان' };
  },

  async testNotification() {
    await readyPromise;
    if (!(await ensureNotificationPermission(true))) return false;
    try {
      const { next } = PrayerCore.buildDayPayload(settings);
      await LocalNotifications.schedule({
        notifications: [{
          id: TEST_NOTIFICATION_ID,
          title: 'تجربة التنبيه',
          body: `هكذا سيصلك تنبيه الصلاة القادمة: ${next.name} ${Core.formatTime(next.timeISO, settings)}`,
          schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true },
          isExactNotification: await canUseExactAlarms(),
          sound: 'default',
          extra: {
            kind: 'pre',
            prayerKey: next.key,
            prayerName: next.name,
            timeISO: next.timeISO,
            sound: 'none',
            volume: settings.volume,
            test: true
          }
        }]
      });
      return true;
    } catch {
      return false;
    }
  },

  async testFocus(override = {}) {
    await readyPromise;
    const durationMinutes = Core.normalizeFocusDurationMinutes(
      override.durationMinutes ?? settings.focusDurationMinutes
    );
    activeFocus = {
      timeISO: override.timeISO || null,
      durationMinutes,
      dismissOnAdhan: false,
      preview: true
    };
    emit('focus:show', activeFocus);
    return true;
  },

  async dismissFocus() {
    await readyPromise;
    activeFocus = null;
    return true;
  },

  async sendFocusTexts() {
    return true;
  },

  async getFocusState() {
    await readyPromise;
    return activeFocus || { active: false };
  },

  async exportCsv(filename, content) {
    await readyPromise;
    try {
      await Filesystem.writeFile({
        path: filename,
        data: String(content || ''),
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
        recursive: true
      });
      return true;
    } catch {
      return false;
    }
  },

  async openApp(view) {
    emit('navigate', view || 'home');
    return true;
  },

  async toggleTaskbarPopup() {
    return true;
  },

  async hideTaskbarPopup() {
    return true;
  },

  async openExternal(url) {
    if (!url) return false;
    try {
      if (Capacitor.isNativePlatform()) {
        await Browser.open({ url });
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      return true;
    } catch {
      return false;
    }
  },

  async resetZoom() {
    return true;
  },

  async checkUpdate() {
    return false;
  },

  async getUpdaterState() {
    return {
      status: 'up-to-date',
      current: meta?.version || null,
      version: null,
      percent: 0,
      error: null
    };
  },

  async checkForUpdates() {
    return false;
  },

  async downloadUpdate() {
    return false;
  },

  async installUpdate() {
    return false;
  },

  async oneClickUpdate() {
    return false;
  },

  async quit() {
    try {
      if (Capacitor.isNativePlatform()) await CapacitorApp.exitApp();
    } catch {
      /* المتصفح لا يملك صلاحية إغلاق النافذة */
    }
    return true;
  },

  onUpdaterState: (callback) => subscribe('updater:state', callback),
  onPlayAdhan: (callback) => subscribe('adhan:play', callback),
  onFocusShow: (callback) => subscribe('focus:show', callback),
  onFocusHide: (callback) => subscribe('focus:hide', callback),
  onFocusTexts: (callback) => subscribe('focus:texts', callback),
  onSettingsChanged: (callback) => subscribe('settings:changed', callback),
  onThemeChanged: (callback) => subscribe('theme:changed', callback),
  onTaskbarAppearance: (callback) => subscribe('taskbar:appearance', callback),
  onPopupVisibility: (callback) => subscribe('popup:visibility', callback),
  onToast: (callback) => subscribe('toast', callback),
  onNavigate: (callback) => subscribe('navigate', callback)
};

export function initBridge(options = {}) {
  Core = window.SalatiCore;
  if (!Core) throw new Error('تعذّر تحميل نواة صلاتي المشتركة.');
  PrayerCore = Core.withAdhan(adhan);
  meta = {
    version: `${pkg.version}-mobile`,
    platform: Capacitor.platform,
    soundUrls: { ...(options.soundUrls || {}) }
  };
  window.salati = api;
  readyPromise = bootstrap();
  return api;
}
