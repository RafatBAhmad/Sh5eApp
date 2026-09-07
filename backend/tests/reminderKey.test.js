const { slotKey, minutesOf } = require('../src/jobs/sessionReminderJob');

/**
 * مفتاحُ التذكير هو الحارسُ من التكرار — ومن الابتلاع.
 *
 * فهو من جهةٍ يمنع إرسالَ التذكير مرّتين في دورتين متتاليتين، ومن جهةٍ
 * أخرى يجب ألّا يتّحد لموعدين مختلفين وقعا في اليوم نفسِه على الساعة
 * نفسِها: يومُ الدار قد يجمع موعدَها الأصليَّ ولقاءين مُرحَّلين إليه من
 * يومين، ولو اتّحد المفتاحُ لَابتلع أوّلُها البواقيَ فلم يُذكَّر بها أحد.
 */
describe('مفتاح تذكير اللقاء', () => {
  const G = '651f000000000000000000aa';
  const YMD = '2026-03-14';

  test('ثابتٌ للموعد الواحد — فلا يتكرّر التذكير في دورتين', () => {
    expect(slotKey(G, YMD, 60, { time: '17:00' }))
      .toBe(slotKey(G, YMD, 60, { time: '17:00' }));
  });

  test('ويختلف باختلاف مهلة التذكير', () => {
    expect(slotKey(G, YMD, 60, { time: '17:00' }))
      .not.toBe(slotKey(G, YMD, 30, { time: '17:00' }));
  });

  test('وباختلاف الساعة', () => {
    expect(slotKey(G, YMD, 60, { time: '17:00' }))
      .not.toBe(slotKey(G, YMD, 60, { time: '19:00' }));
  });

  test('وباختلاف اليوم — ويومُ الدار لا يومُ الخادم', () => {
    expect(slotKey(G, YMD, 60, { time: '17:00' }))
      .not.toBe(slotKey(G, '2026-03-15', 60, { time: '17:00' }));
  });

  test('وباختلاف الحلقة', () => {
    expect(slotKey(G, YMD, 60, { time: '17:00' }))
      .not.toBe(slotKey('651f000000000000000000bb', YMD, 60, { time: '17:00' }));
  });

  test('**ولقاءان مُرحَّلان من يومين إلى ساعةٍ واحدة لا يبتلع أحدُهما الآخر**', () => {
    const a = slotKey(G, YMD, 60, { time: '17:00', from: '2026-03-11' });
    const b = slotKey(G, YMD, 60, { time: '17:00', from: '2026-03-12' });
    const original = slotKey(G, YMD, 60, { time: '17:00' });
    expect(new Set([a, b, original]).size).toBe(3);
  });

  test('والمُرحَّلُ يبقى هو نفسَه في الدورة التالية', () => {
    expect(slotKey(G, YMD, 60, { time: '17:00', from: '2026-03-11' }))
      .toBe(slotKey(G, YMD, 60, { time: '17:00', from: '2026-03-11' }));
  });
});

describe('قراءة الساعة', () => {
  test('تُقرأ دقائقَ من منتصف الليل', () => {
    expect(minutesOf('17:00')).toBe(1020);
    expect(minutesOf('7:05')).toBe(425);
    expect(minutesOf('00:00')).toBe(0);
  });

  test('وما ليس ساعةً يُردّ لا يُخمَّن', () => {
    for (const bad of ['', null, undefined, '25:00', '12:60', 'العصر', '12']) {
      expect(minutesOf(bad)).toBeNull();
    }
  });
});
