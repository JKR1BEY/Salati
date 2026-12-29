'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const adhan = require('adhan');
const Core = require('../src/core/salati-core.js');

const PrayerCore = Core.withAdhan(adhan);
const CITIES = {
  newYork: { name: 'نيويورك', countryCode: 'US', lat: 40.7128, lng: -74.006, timezone: 'America/New_York' },
  ankara: { name: 'أنقرة', countryCode: 'TR', lat: 39.9334, lng: 32.8597, timezone: 'Europe/Istanbul' },
  paris: { name: 'باريس', countryCode: 'FR', lat: 48.8566, lng: 2.3522, timezone: 'Europe/Paris' }
};
const settingsFor = (city, extra = {}) =>
  Core.deepMerge(Core.DEFAULT_SETTINGS, { location: CITIES[city], ...extra });

test('المواقيت لا تعتمد على المنطقة الزمنية للجهاز', () => {
  const script = `
    const Core = require(${JSON.stringify(path.join(__dirname, '../src/core/salati-core.js'))});
    const P = Core.withAdhan(require(${JSON.stringify(require.resolve('adhan'))}));
    const s = Core.deepMerge(Core.DEFAULT_SETTINGS, { location: ${JSON.stringify(CITIES.newYork)} });
    const day = P.buildDayPayload(s, { now: Date.parse('2026-12-29T17:30:00Z') });
    process.stdout.write(JSON.stringify([day.dateKey, day.times]));`;
  const results = ['America/New_York', 'Europe/Istanbul', 'Asia/Tokyo'].map((TZ) =>
    execFileSync(process.execPath, ['-e', script], { env: { ...process.env, TZ }, encoding: 'utf8' })
  );
  assert.equal(results[1], results[0]);
  assert.equal(results[2], results[0]);
  assert.equal(Core.time24(JSON.parse(results[0])[1].fajr, settingsFor('newYork')), '05:57');
});

test('عشاء ما بعد منتصف الليل تبقى القادمة حتى يدخل وقتها', () => {
  const settings = settingsFor('paris');
  const isha = PrayerCore.buildDayPayload(settings, { now: Date.parse('2026-06-21T12:00Z') }).times.isha;
  const at = (offset) => PrayerCore.buildDayPayload(settings, { now: Date.parse(isha) + offset });

  const before = at(-10 * 60_000);
  assert.equal(before.dateKey, '2026-06-22');
  assert.deepEqual([before.next.key, before.next.timeISO, before.next.prevKey], ['isha', isha, 'maghrib']);

  const after = at(1000);
  assert.deepEqual([after.next.key, after.next.prevKey, after.next.prevTimeISO], ['fajr', 'isha', isha]);
  assert.ok(PrayerCore.recentDays(settings, { now: Date.parse(isha) }).some((day) => day.times.isha === isha));
});

test('تسلسل التالي والسابق في يوم عادي', () => {
  const settings = settingsFor('ankara');
  const nextAt = (iso) => PrayerCore.buildDayPayload(settings, { now: Date.parse(iso) }).next;
  assert.deepEqual([nextAt('2026-12-29T10:30Z').key, nextAt('2026-12-29T10:30Z').prevKey], ['asr', 'dhuhr']);
  const night = nextAt('2026-12-29T19:00Z');
  assert.deepEqual([night.key, night.tomorrow, night.prevKey], ['fajr', true, 'isha']);
  const early = nextAt('2026-12-29T22:00Z');
  assert.deepEqual([early.key, early.tomorrow, early.prevKey], ['fajr', false, 'isha']);
});

test('الجدولة تتجاهل المواعيد الماضية', () => {
  const settings = settingsFor('ankara');
  const now = Date.parse('2026-12-29T15:00Z');
  const entries = Core.notificationSchedule(settings, PrayerCore.buildDayPayload(settings, { now }), { now });
  assert.deepEqual(entries.map((entry) => `${entry.prayerKey}:${entry.kind}`), ['isha:pre', 'isha:adhan']);
});

test('عشاء رمضان في السعودية 120 دقيقة بعد المغرب', () => {
  const makkah = { name: 'مكة', countryCode: 'SA', lat: 21.4225, lng: 39.8262, timezone: 'Asia/Riyadh' };
  const gap = (location, date) => {
    const { times } = PrayerCore.buildDayPayload(
      Core.deepMerge(Core.DEFAULT_SETTINGS, { location }), { now: Date.parse(date) }
    );
    return (Date.parse(times.isha) - Date.parse(times.maghrib)) / 60_000;
  };
  assert.equal(gap(makkah, '2026-02-25T09:00Z'), 120);
  assert.equal(gap(makkah, '2026-04-25T09:00Z'), 90);
  assert.equal(gap({ ...makkah, countryCode: 'YE' }, '2026-02-25T09:00Z'), 90);
});

test('حد التنبيهات يُبقي الأذان لأطول مدة', () => {
  const entries = Array.from({ length: 140 }, (_, i) => ({ id: i, at: i, kind: i % 2 ? 'adhan' : 'pre' }));
  const limited = Core.limitNotifications(entries, 50);
  assert.equal(limited.length, 50);
  assert.equal(limited.filter((entry) => entry.kind === 'adhan').length, 38);
  assert.deepEqual(limited.map((entry) => entry.at), limited.map((entry) => entry.at).sort((a, b) => a - b));
  assert.equal(Core.limitNotifications(entries.slice(0, 10), 50).length, 10);
});

test('أقرب مدينة ضمن المسافة المسموحة فقط', () => {
  const cities = Object.values(CITIES);
  assert.equal(Core.nearestCity(cities, { lat: 40, lng: 32.8 }).name, 'أنقرة');
  assert.equal(Core.nearestCity(cities, { lat: 0, lng: 0 }), null);
});
