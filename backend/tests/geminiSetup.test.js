const {
  buildSetup, claimSession, clientIp, envInt, SYSTEM_PROMPT, RECITE_PROMPT
} = require('../src/services/geminiBridge');

/**
 * رسالةُ الإعداد التي تُرسَل إلى Gemini.
 *
 * ولا يُختبر هنا الجسرُ نفسُه — ذاك لا يُجرَّب بلا مفتاحٍ ولا شبكة —
 * وإنما تُختبر القطعةُ الوحيدة فيه التي هي حسابٌ صِرف: بأيّ إعدادٍ
 * تُفتَح الجلسة. وهي التي إن أخطأت لم يتكلّم المساعدُ أصلاً، أو تكلّم
 * على الطالب وهو يتلو.
 */
describe('إعدادُ جلسة Gemini', () => {
  describe('وضعُ المحادثة', () => {
    const { setup } = buildSetup('talk');

    it('يطلب صوتاً لا نصّاً — إنها محادثةٌ منطوقة', () => {
      expect(setup.generationConfig.responseModalities).toEqual(['AUDIO']);
      expect(setup.generationConfig.speechConfig).toBeDefined();
    });

    it('ويصفه معلّماً لا مصحّحاً', () => {
      expect(setup.systemInstruction.parts[0].text).toBe(SYSTEM_PROMPT);
    });

    it('ويطلب ترجمةَ الطرفين — بها تُعرَض الكلمةُ تحت الموجة', () => {
      expect(setup.inputAudioTranscription).toEqual({});
      expect(setup.outputAudioTranscription).toEqual({});
    });
  });

  describe('وضعُ التسميع', () => {
    const { setup } = buildSetup('recite');

    it('يطلب نصّاً لا صوتاً — الصامتُ لا يُطلَب صوتُه', () => {
      expect(setup.generationConfig.responseModalities).toEqual(['TEXT']);
      expect(setup.generationConfig.speechConfig).toBeUndefined();
      expect(setup.outputAudioTranscription).toBeUndefined();
    });

    it('ويُنهاه عن الكلام على الطالب وهو يتلو', () => {
      expect(setup.systemInstruction.parts[0].text).toBe(RECITE_PROMPT);
      expect(RECITE_PROMPT).toContain('لا تتكلّم');
    });

    it('ويبقى تحويلُ الصوت نصّاً — هو مدخلُ المقابلة كلِّها', () => {
      // بلا هذه لا نصَّ للطالب، وبلا نصٍّ لا مقابلةَ ولا تسميع
      expect(setup.inputAudioTranscription).toEqual({});
    });
  });

  it('وما ليس بوضعٍ معروف يُعامَل محادثةً — لا جلسةً صامتة', () => {
    // الافتراضُ يميل إلى الأنفع: من فتح جلسةً بوضعٍ لا نعرفه يجد
    // مساعداً يتكلّم، لا صامتاً يظنّه معطّلاً
    expect(buildSetup(undefined).setup.generationConfig.responseModalities)
      .toEqual(['AUDIO']);
  });

  it('والنموذجُ يُؤخذ من البيئة إن ضُبط', () => {
    const before = process.env.GEMINI_LIVE_MODEL;
    process.env.GEMINI_LIVE_MODEL = 'models/شيء-آخر';
    expect(buildSetup('talk').setup.model).toBe('models/شيء-آخر');

    if (before === undefined) delete process.env.GEMINI_LIVE_MODEL;
    else process.env.GEMINI_LIVE_MODEL = before;
  });

  /**
   * ولكلِّ وضعٍ نموذجُه — **وهذا ثمنُ درسٍ دُفع على السلك.**
   *
   * نماذجُ المحادثة لا تُخرج نصّاً (`1007: response modalities (TEXT) is
   * not supported`)، ووضعُ التسميع كلُّه نصّ. فلو جُمعا في نموذجٍ واحدٍ
   * لسقط أحدُهما دائماً — وقد كان يسقط.
   */
  it('ولكلِّ وضعٍ نموذجُه: الكلامُ غيرُ التفريغ', () => {
    const talk = buildSetup('talk').setup;
    const recite = buildSetup('recite').setup;

    expect(talk.model).not.toBe(recite.model);
    // والتسميعُ إلى نموذج تفريغٍ يقبل النصّ
    expect(recite.model).toContain('transcribe');
    expect(recite.generationConfig.responseModalities).toEqual(['TEXT']);
    expect(talk.generationConfig.responseModalities).toEqual(['AUDIO']);
  });
});

/**
 * عنوانُ الطالب في المصافحة.
 *
 * وأخطأتُ فيه مرّتين: مرّةً صدّقتُ الترويسةَ بلا شرط، ومرّةً أخذتُ
 * أوّلَها. وأوّلُها هو ما **كتبه العميل** — والعميلُ يكتب ما شاء: يبعث
 * في كل مصافحةٍ عنواناً جديداً فلا يبلغ الحدَّ أبداً، أو يبعث عنوانَ
 * غيره فيُحرَم ذاك. وهذه الاختباراتُ تثبّت الصواب فلا يعود الخطأ.
 */
describe('عنوانُ الطالب', () => {
  const req = (xff, socket = '10.0.0.9') => ({
    headers: xff === null ? {} : { 'x-forwarded-for': xff },
    socket: { remoteAddress: socket }
  });

  const withProxy = (value, fn) => {
    const before = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = value;
    try {
      return fn();
    } finally {
      if (before === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = before;
    }
  };

  it('بلا وسيطٍ: المقبسُ وحده، ولا تُقرأ الترويسة', () => {
    // لا وسيطَ يكتبها، فكلُّ ما فيها من العميل
    withProxy('false', () => {
      expect(clientIp(req('1.2.3.4'))).toBe('10.0.0.9');
    });
  });

  it('وخلف وسيطٍ: آخرُ السلسلة لا أوّلُها', () => {
    withProxy('true', () => {
      // «١.٢.٣.٤» ما زعمه العميل، و«٥.٦.٧.٨» ما ألحقه وسيطُنا
      expect(clientIp(req('1.2.3.4, 5.6.7.8'))).toBe('5.6.7.8');
    });
  });

  it('فلا يتخطّى الحدَّ من زوّر أوّلَها', () => {
    withProxy('true', () => {
      const first = clientIp(req('عنوان-مزوّر-١, 5.6.7.8'));
      const second = clientIp(req('عنوان-مزوّر-٢, 5.6.7.8'));
      // مصافحتان بترويستين مختلفتين تُنسبان إلى عنوانٍ واحد
      expect(first).toBe(second);
    });
  });

  it('وترويسةٌ فارغةٌ أو غائبة تعود إلى المقبس', () => {
    withProxy('true', () => {
      expect(clientIp(req(null))).toBe('10.0.0.9');
      expect(clientIp(req('   '))).toBe('10.0.0.9');
      expect(clientIp(req(', ,'))).toBe('10.0.0.9');
    });
  });

  it('ومقبسٌ بلا عنوان لا يُسقط الحارس', () => {
    withProxy('false', () => {
      expect(clientIp({ headers: {}, socket: {} })).toBe('unknown');
    });
  });
});

/**
 * حجزُ الجلسة الوحيدة.
 *
 * وقيل لي إنّ مصافحتين متزامنتين قد تمرّان معاً فتُكتَب الثانيةُ فوق
 * الأولى، وتبقى الأولى قناةً حيّةً تُنفق لا يعرف بها أحد. وتتبّعتُه
 * فوجدتُه غيرَ واقع: لا `await` بين القراءة والكتابة، وNode لا يقطع
 * دورةً واحدة. **ولكنّه لم يكن واقعاً بالبناء بل بالموضع** — ومن أقحم
 * انتظاراً بينهما غداً جعله واقعاً ولا شيءَ ينبّهه.
 *
 * فأُفردت الدالّة، وهذه تحرسها.
 */
describe('حجزُ الجلسة الوحيدة', () => {
  const socket = () => ({
    readyState: 1, sent: [], closed: null,
    send(text) { this.sent.push(JSON.parse(text)); },
    close(code) { this.closed = code; }
  });

  it('يُغلق السابقةَ ويحلّ محلَّها', () => {
    const live = new Map();
    const first = socket();
    const second = socket();

    claimSession(live, 'عضو', first);
    claimSession(live, 'عضو', second);

    expect(first.closed).toBe(4002);
    // و`bridge` علامةُ الجسر: بها يُفرَّق كلامُه عن كلام Gemini في
    // القناة الواحدة
    expect(first.sent[0])
      .toEqual({ bridge: true, type: 'denied', code: 'replaced' });
    expect(live.get('عضو')).toBe(second);
    expect(live.size).toBe(1);
  });

  it('ولا يُغلق العضوُ نفسَه إن أُعيد حجزُه بالمقبس عينه', () => {
    const live = new Map();
    const only = socket();

    claimSession(live, 'عضو', only);
    claimSession(live, 'عضو', only);

    expect(only.closed).toBeNull();
    expect(live.get('عضو')).toBe(only);
  });

  it('وأعضاءٌ مختلفون لا يُغلق بعضُهم بعضاً', () => {
    const live = new Map();
    const a = socket();
    const b = socket();

    claimSession(live, 'أ', a);
    claimSession(live, 'ب', b);

    expect(a.closed).toBeNull();
    expect(b.closed).toBeNull();
    expect(live.size).toBe(2);
  });

  it('ومقبسٌ يرمي عند إغلاقه لا يمنع حلولَ الجديد محلَّه', () => {
    const live = new Map();
    const stubborn = socket();
    stubborn.close = () => { throw new Error('أُغلق قبلُ'); };
    const next = socket();

    claimSession(live, 'عضو', stubborn);
    expect(() => claimSession(live, 'عضو', next)).not.toThrow();
    expect(live.get('عضو')).toBe(next);
  });

  it('ويردّ حين يبلغ العددُ سقفَه', () => {
    const live = new Map();
    expect(claimSession(live, 'أ', socket(), 2)).toBe(true);
    expect(claimSession(live, 'ب', socket(), 2)).toBe(true);

    // الثالثُ يُردّ ولا يُكتَب
    expect(claimSession(live, 'ج', socket(), 2)).toBe(false);
    expect(live.size).toBe(2);
    expect(live.has('ج')).toBe(false);
  });

  it('ومن له جلسةٌ قائمة لا يُردّ بالسقف — يحلّ محلَّ نفسه', () => {
    const live = new Map();
    const first = socket();
    claimSession(live, 'أ', first, 1);

    // السقفُ واحد، وهو داخلَه بالفعل: لا يُعدّ زائداً عليه
    const again = socket();
    expect(claimSession(live, 'أ', again, 1)).toBe(true);
    expect(first.closed).toBe(4002);
    expect(live.size).toBe(1);
  });

  /**
   * الحارسُ الحقيقيّ: أن تبقى متزامنة.
   *
   * فأمانُها كلُّه في أنها تجري في دورةٍ واحدة لا تُقطَع. ودالّةٌ
   * `async` تُقطَع عند أوّل انتظارٍ فيها — فهذا يمنع أن تصير كذلك بلا
   * أن ينتبه أحد.
   */
  it('وتبقى متزامنةً — فيها أمانُها', () => {
    expect(claimSession.constructor.name).toBe('Function');
    expect(claimSession.constructor.name).not.toBe('AsyncFunction');
  });
});

/**
 * أعدادُ البيئة — والصفرُ فيها عددٌ لا غياب.
 *
 * وكان يُكتب `parseInt(...) || الافتراضيّ`، فيبتلع الصفرَ لأنه كاذبٌ في
 * جافاسكربت. فمن كتب `GEMINI_MAX_LIVE_SESSIONS=0` يريد إغلاقَ الميزة
 * وجد خمسين مفتوحة ولا شيءَ يقول له إن ضبطَه أُهمل — وإعدادٌ لا أثرَ
 * له أسوأُ من إعدادٍ لا وجودَ له. **وأظهره اختبارُ حلقة المحاسبة**: كنتُ
 * أضبط السقفَ صفراً لأرى القطع، فلم يُقطَع.
 */
describe('أعدادُ البيئة', () => {
  const withEnv = (value, fn) => {
    const before = process.env.SH5E_TEST_NUMBER;
    if (value === undefined) delete process.env.SH5E_TEST_NUMBER;
    else process.env.SH5E_TEST_NUMBER = value;
    try {
      return fn();
    } finally {
      if (before === undefined) delete process.env.SH5E_TEST_NUMBER;
      else process.env.SH5E_TEST_NUMBER = before;
    }
  };

  const read = (value) =>
    withEnv(value, () => envInt('SH5E_TEST_NUMBER', 50));

  it('الصفرُ صفر لا افتراضيّ', () => {
    expect(read('0')).toBe(0);
  });

  it('والعددُ كما هو', () => {
    expect(read('7')).toBe(7);
  });

  it('وما ليس عدداً يعود إلى الافتراضيّ', () => {
    expect(read(undefined)).toBe(50);
    expect(read('')).toBe(50);
    expect(read('ليس عدداً')).toBe(50);
  });

  it('والسالبُ يُقصّ عند الصفر ولا يُقلَب معنىً', () => {
    expect(read('-3')).toBe(0);
  });
});
