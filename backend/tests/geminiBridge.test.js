const http = require('http');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');

/**
 * الجسرُ لا يُجرَّب كاملاً بلا مفتاح Gemini — ولكنّ **بابَه** يُجرَّب.
 *
 * وما يُختبَر هنا ما قبل الوصلة إلى Gemini: من يُؤذَن له، وماذا يحدث
 * حين يتعثّر الفحصُ نفسُه. ولا يلزم لذلك مفتاحٌ ولا قاعدةُ بيانات:
 * `aiEntitlement` تُستبدَل، و`ws` يفتح خادماً في الذاكرة.
 */
jest.mock('../src/services/aiEntitlement');
const entitlement = require('../src/services/aiEntitlement');

process.env.JWT_SECRET = process.env.JWT_SECRET
  || 'test-secret-for-bridge-only-not-a-real-key';
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-key';

const { attachGeminiBridge } = require('../src/services/geminiBridge');

describe('بابُ الجسر الحيّ', () => {
  let server;
  let wss;
  let port;

  const token = () => jwt.sign({ id: '507f1f77bcf86cd799439011' },
    process.env.JWT_SECRET);

  /** يفتح قناةً وينتظر أوّلَ ما يصله منها، ثم يُغلقها */
  const knock = (auth, at = null) => new Promise((resolve, reject) => {
    const client = new WebSocket(`ws://127.0.0.1:${at || port}/ws/ai/live`, {
      headers: auth ? { Authorization: `Bearer ${auth}` } : {}
    });
    const timer = setTimeout(() => {
      client.terminate();
      reject(new Error('لم يصل شيءٌ من الجسر'));
    }, 4000);

    client.on('message', (raw) => {
      clearTimeout(timer);
      const message = JSON.parse(raw.toString());
      client.close();
      resolve(message);
    });
    client.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });

  beforeAll((done) => {
    server = http.createServer();
    wss = attachGeminiBridge(server);
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      done();
    });
  });

  afterAll(async () => {
    // تُنهى القنوات الباقية أوّلاً: `server.close` تنتظر آخرَ اتصالٍ
    // يُغلَق، ولو تُركت قناةٌ معلّقةً لَما رجعت أبداً
    for (const client of wss.clients) client.terminate();
    await new Promise((resolve) => wss.close(resolve));
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => jest.resetAllMocks());

  it('يردّ من لا رمزَ له قبل أن يمسّ القاعدة', async () => {
    const message = await knock(null);

    expect(message.type).toBe('denied');
    expect(message.code).toBe('unauthorized');
    // ولا يُسأل عن الإذن أصلاً: رمزٌ فاسدٌ لا يستحقّ رحلةً إلى القاعدة
    expect(entitlement.checkEntitlement).not.toHaveBeenCalled();
  });

  it('ويردّ من لا اشتراكَ له بسببه', async () => {
    entitlement.checkEntitlement.mockResolvedValue({
      ok: false, code: 'insufficient'
    });

    const message = await knock(token());
    expect(message.type).toBe('denied');
    expect(message.code).toBe('insufficient');
  });

  /**
   * المصافحةُ لا تمرّ بـExpress، فحدُّ الطلبات العامّ لا يحرسها.
   *
   * وكلُّ محاولةٍ رحلةٌ إلى القاعدة، فرمزٌ صالحٌ يفتح ويغلق بلا انقطاع
   * يُتعب القاعدةَ بلا أن يتكلّم صاحبُه كلمة.
   */
  it('ويُوقِف من أكثر الطَّرق قبل أن يمسّ القاعدة', async () => {
    // خادمٌ خاصٌّ بهذا الاختبار: عدّادُ الطَّرقات يخصّ كلَّ خادمٍ على
    // حدة، ولو استُهلك على المشترك لَرُدّت اختباراتٌ أخرى بلا ذنب
    const own = http.createServer();
    const ownWss = attachGeminiBridge(own);
    await new Promise((resolve) => own.listen(0, '127.0.0.1', resolve));
    const ownPort = own.address().port;

    entitlement.checkEntitlement.mockResolvedValue({
      ok: false, code: 'no_access'
    });

    try {
      let limited = null;
      // الحدُّ عشرون في الدقيقة، فالحادية والعشرون تُردّ
      for (let i = 0; i < 25 && limited === null; i += 1) {
        const message = await knock(token(), ownPort);
        if (message.code === 'rate_limited') limited = i;
      }

      expect(limited).toBe(20);
      // ولا تُسأل القاعدةُ عن المردودين — وهو المقصودُ من الحارس
      expect(entitlement.checkEntitlement).toHaveBeenCalledTimes(20);
    } finally {
      for (const c of ownWss.clients) c.terminate();
      await new Promise((resolve) => ownWss.close(resolve));
      await new Promise((resolve) => own.close(resolve));
    }
  });

  /**
   * الحارسُ الأهمّ في هذا الملفّ.
   *
   * المستمعُ على `connection` دالّةٌ غيرُ متزامنة، و`ws` لا ينتظر ما
   * تُرجعه. فلو صعد منها رفضٌ لصار `unhandledRejection`، و`server.js`
   * يقتل العمليةَ عنده — فاختلاجةٌ في قاعدة البيانات في أثناء فتح
   * قناةِ صوتٍ واحدة تُنزل التطبيقَ عن كل مستخدميه. والمقاسُ ليس مقاسَ
   * عطبٍ في مسار: مسارُ HTTP يردّ ٥٠٠ لصاحبه ويمضي.
   */
  it('وتعثّرُ الفحص يُغلق قناةً واحدة لا الخادمَ كلَّه', async () => {
    entitlement.checkEntitlement.mockRejectedValue(
      new Error('قاعدةُ البيانات لا تجيب')
    );

    const rejections = [];
    const watch = (reason) => rejections.push(reason);
    process.on('unhandledRejection', watch);

    try {
      const message = await knock(token());
      expect(message.type).toBe('error');

      // مهلةٌ تكفي لظهور رفضٍ لم يُلتقَط لو كان ثمّة رفض
      await new Promise((r) => setTimeout(r, 50));
      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', watch);
    }

    // والخادمُ باقٍ يستقبل بعدها
    entitlement.checkEntitlement.mockResolvedValue({
      ok: false, code: 'no_access'
    });
    const after = await knock(token());
    expect(after.code).toBe('no_access');
  });
});

describe('اسمُ النموذج', () => {
  const bridge = require('../src/services/geminiBridge');

  test('البادئةُ تُزاد إن نُسيت، ولا تُكرَّر إن ذُكرت', () => {
    // هذا عينُ ما وقع: ضُبط المتغيّرُ باسمٍ مجرّدٍ فسقطت الجلسةُ صامتة
    expect(bridge.withPrefix('gemini-transcribe-live-1'))
      .toBe('models/gemini-transcribe-live-1');
    expect(bridge.withPrefix('models/gemini-live-1'))
      .toBe('models/gemini-live-1');
    expect(bridge.withPrefix('  gemini-live-1  '))
      .toBe('models/gemini-live-1');
  });

  test('الفارغُ يبقى فارغاً ولا يصير بادئةً وحدَها', () => {
    expect(bridge.withPrefix('')).toBe('');
    expect(bridge.withPrefix(undefined)).toBe('');
    expect(bridge.withPrefix(null)).toBe('');
  });

  test('الوضعان إلى نموذجين مختلفين، وكلاهما حيٌّ عند المزوّد', () => {
    const recite = JSON.parse(JSON.stringify(bridge.buildSetup('recite')));
    const talk = JSON.parse(JSON.stringify(bridge.buildSetup('talk')));
    expect(recite.setup.model).toBe('models/gemini-transcribe-live-1');
    expect(talk.setup.model).toBe('models/gemini-live-1');
    expect(recite.setup.model).not.toBe(talk.setup.model);
  });
});

describe('حدُّ النشاط في التسميع', () => {
  const bridge = require('../src/services/geminiBridge');

  // الوقفُ على رأس الآية ليس انتهاءَ كلام: فإن قُسّمت التلاوةُ أدواراً
  // بالكشف التلقائيّ ضاع ما يصل في أثناء توليد النموذج — وتلك كلماتٌ
  // قرأها الطالبُ وتُحسَب عليه متروكة.
  test('التسميعُ يُعطّل الكشفَ التلقائيَّ عن النشاط', () => {
    const recite = bridge.buildSetup('recite').setup;
    expect(recite.realtimeInputConfig.automaticActivityDetection.disabled)
      .toBe(true);
  });

  test('والمحادثةُ تُبقيه: بغيره لا يعرف المساعدُ متى يردّ', () => {
    const talk = bridge.buildSetup('talk').setup;
    expect(talk.realtimeInputConfig).toBeUndefined();
  });

  // ونُشر الخادمُ وحدَه فسقط التسميعُ في جهاز رأفت: نسختُه تقول
  // `audioStreamEnd` ولا تعرف النشاط، فمضى صوتُها خارجَ دورٍ فلم
  // يُفرَّغ منه حرف. فلا يُعلَّق العملُ على نسخة التطبيق بعد اليوم.
  test('audioStreamEnd من نسخةٍ قديمةٍ يصير activityEnd', () => {
    expect(bridge.reciteFrame(
      Buffer.from(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })),
      false
    )).toBe('end');
  });

  test('وactivityStart من نسخةٍ تعرفه يُسقَط: الجسرُ فتحه أصلاً', () => {
    expect(bridge.reciteFrame(
      Buffer.from(JSON.stringify({ realtimeInput: { activityStart: {} } })),
      false
    )).toBe('drop');
  });

  test('وإطارُ المقطع المختار يخصّ الجسرَ ولا يُرفَع', () => {
    const big = JSON.stringify({ sh5e: 'expect', text: 'بسم '.repeat(300) });
    // أطولُ من ٥١٢ بايتاً عمداً: يُعرَف بأوّله لا بحجمه
    expect(big.length).toBeGreaterThan(512);
    expect(bridge.reciteFrame(Buffer.from(big), false)).toBe('expect');
  });

  test('ووقفةُ الطالب إطارٌ يخصّ الجسرَ أيضاً', () => {
    // بها يُقطَع الدورُ فيصل التفريغُ أوّلاً بأوّل — ولولاه لم يصل
    // حرفٌ قبل «انتهيتُ» فلا يملك المُقرئُ أن يقاطع
    expect(bridge.reciteFrame(
      Buffer.from(JSON.stringify({ sh5e: 'segment' })), false
    )).toBe('segment');
  });

  test('وقطعةُ الصوت تمرّ بلا تفكيكِ JSON', () => {
    const chunk = Buffer.from(JSON.stringify({
      realtimeInput: { mediaChunks: [{ data: 'A'.repeat(4000) }] }
    }));
    expect(bridge.reciteFrame(chunk, false)).toBe('pass');
    expect(bridge.reciteFrame(Buffer.alloc(300), true)).toBe('pass');
  });

  test('والتفريغُ مطلوبٌ في الوضعين', () => {
    expect(bridge.buildSetup('recite').setup.inputAudioTranscription)
      .toBeDefined();
    expect(bridge.buildSetup('talk').setup.inputAudioTranscription)
      .toBeDefined();
  });
});
