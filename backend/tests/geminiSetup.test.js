const { buildSetup, SYSTEM_PROMPT, RECITE_PROMPT } =
  require('../src/services/geminiBridge');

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

    delete process.env.GEMINI_LIVE_MODEL;
    expect(buildSetup('talk').setup.model).toContain('live');

    if (before === undefined) delete process.env.GEMINI_LIVE_MODEL;
    else process.env.GEMINI_LIVE_MODEL = before;
  });
});
