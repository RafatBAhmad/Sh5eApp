const { createHarakaWatcher, wav, MIN_MS } = require('../src/utils/liveHaraka');
const { pcmOf } = require('../src/services/geminiBridge');

const RATE = 16000;
/** عيّناتٌ صامتةٌ بطول كذا من الملّي ثانية */
const pcm = (ms) => Buffer.alloc(Math.round((ms / 1000) * RATE) * 2);

const wait = () => new Promise((resolve) => setImmediate(resolve));

describe('سامعُ الحركة', () => {
  test('ترويسةُ WAV تصف ما فيها', () => {
    const file = wav(pcm(1000), RATE);
    expect(file.slice(0, 4).toString()).toBe('RIFF');
    expect(file.slice(8, 12).toString()).toBe('WAVE');
    expect(file.readUInt32LE(24)).toBe(RATE);
    expect(file.readUInt16LE(22)).toBe(1);
    expect(file.readUInt16LE(34)).toBe(16);
    // طولُ البيانات = الملفُّ إلّا الترويسة
    expect(file.readUInt32LE(40)).toBe(file.length - 44);
  });

  test('المقطعُ القصيرُ لا يُرسَل — تنحنحٌ لا تلاوة', () => {
    const analyze = jest.fn();
    const w = createHarakaWatcher({ analyze, onError: jest.fn() });
    w.feed(pcm(MIN_MS - 200));
    expect(w.cut()).toBe(false);
    expect(analyze).not.toHaveBeenCalled();
  });

  test('والمقطعُ التامُّ يُرسَل ملفّاً', async () => {
    const analyze = jest.fn().mockResolvedValue({ errors: [] });
    const w = createHarakaWatcher({ analyze, onError: jest.fn() });
    w.feed(pcm(3000));
    expect(w.cut()).toBe(true);
    const sent = analyze.mock.calls[0][0];
    expect(sent.mimeType).toBe('audio/wav');
    expect(sent.audio.slice(0, 4).toString()).toBe('RIFF');
  });

  /// من وقف ثلاثاً في ثانيتين لم تُفتَح له ثلاثُ تحليلات: الكلفةُ
  /// حوسبةٌ تُدفَع بكلّ نداء
  test('ولا يُفتَح تحليلان في وقتٍ واحد', () => {
    const analyze = jest.fn(() => new Promise(() => {}));
    const w = createHarakaWatcher({ analyze, onError: jest.fn() });
    w.feed(pcm(3000));
    expect(w.cut()).toBe(true);
    w.feed(pcm(3000));
    expect(w.cut()).toBe(false);
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  test('وأوّلُ خطأٍ في الحركة يُقال، ولا تُقال أحكامُ التجويد هنا',
    async () => {
      const onError = jest.fn();
      const analyze = jest.fn().mockResolvedValue({
        errors: [
          { kind: 'tajweed', word: 'ٱلرَّحْمَٰنِ', expected: 'غنّة', said: '' },
          { kind: 'tashkeel', word: 'نَعْبُدُ', expected: 'دُ', said: 'دَ' },
          { kind: 'letter', word: 'ٱلضَّآلِّينَ', expected: 'ض', said: 'د' }
        ]
      });
      const w = createHarakaWatcher({ analyze, onError });
      w.feed(pcm(3000));
      w.cut();
      await wait();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0]).toMatchObject({
        kind: 'tashkeel', word: 'نَعْبُدُ'
      });
    });

  test('ولا يُقال الخطأُ نفسُه مرّتين في الجلسة', async () => {
    const one = { kind: 'tashkeel', word: 'نَعْبُدُ', expected: 'دُ', said: 'دَ' };
    const analyze = jest.fn().mockResolvedValue({ errors: [one] });
    const onError = jest.fn();
    const w = createHarakaWatcher({ analyze, onError });
    w.feed(pcm(3000));
    w.cut();
    await wait();
    w.feed(pcm(3000));
    w.cut();
    await wait();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  /// وسقوطُ خدمةِ التجويد لا يُقطَع به تسميع: المقاطعةُ على الكلمات
  /// ماضيةٌ، وهذه زيادةٌ عليها
  test('وسقوطُ التحليل لا يرمي ولا يُقال للطالب', async () => {
    const analyze = jest.fn().mockRejectedValue(new Error('down'));
    const onError = jest.fn();
    const onFail = jest.fn();
    const w = createHarakaWatcher({ analyze, onError, onFail });
    w.feed(pcm(3000));
    w.cut();
    await wait();
    await wait();
    expect(onError).not.toHaveBeenCalled();
    expect(onFail).toHaveBeenCalled();
  });

  test('وما بعد الإغلاق لا يُرسَل ولا يُقال', async () => {
    const analyze = jest.fn().mockResolvedValue({
      errors: [{ kind: 'tashkeel', word: 'نَعْبُدُ', expected: 'دُ', said: 'دَ' }]
    });
    const onError = jest.fn();
    const w = createHarakaWatcher({ analyze, onError });
    w.feed(pcm(3000));
    w.cut();
    w.close();
    await wait();
    expect(onError).not.toHaveBeenCalled();
  });
});

/// والصوتُ يُقتَطَع من الإطار بلا تفكيك JSON: القِطَعُ عشرٌ في الثانية
/// لكلّ جلسة
describe('اقتطاعُ العيّنات من إطار الصوت', () => {
  test('يُقرأ ما في الإطار', () => {
    const data = Buffer.from([1, 2, 3, 4]).toString('base64');
    const frame = JSON.stringify({
      realtimeInput: {
        mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data }]
      }
    });
    expect(pcmOf(frame)).toEqual(Buffer.from([1, 2, 3, 4]));
  });

  test('وإطارٌ بلا صوتٍ يردُّ فراغاً', () => {
    expect(pcmOf(JSON.stringify({ sh5e: 'segment' })).length).toBe(0);
    expect(pcmOf('ليس JSON أصلاً').length).toBe(0);
  });
});
