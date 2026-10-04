const StudyPlan = require('../src/models/StudyPlan');
const { DAY_KEYS } = require('../src/utils/meetingDates');
const {
  __pickPlanFields: pickPlanFields,
  __applyDerivedMeetings: applyDerivedMeetings,
  __applyWeeklyCount: applyWeeklyCount
} = require('../src/controllers/studyPlanController');

/**
 * **أيامُ الخطة، وعددُ لقاءاتها المشتقّ منها.**
 *
 * شكا صاحبُ الدار أنّ خططاً تسبق طلابَها وأخرى تتأخّر عنهم، وهم
 * ملتزمون صفحةً بكلّ لقاء. ومن أسبابه اثنان ههنا:
 *
 * - **الأيامُ كانت للحلقة وحدَها.** فحلقةٌ دوامُها السبت وطالبٌ له
 *   خطّةٌ فردية ثلاثاءَ وخميساً: لا سبيلَ إلى كتابتها، وبطاقاتُ
 *   لقاءاته تُؤرَّخ بالسبوت وهو لا يحضر فيها.
 *
 * - **والعددُ كان يُورَّث مجرّداً** لا يعرف مدّةَ الفصل ولا أيامَه،
 *   فيقع أحدُ أمرين: جدولٌ يتجاوز نهايةَ الفصل بأسابيع، أو ينتهي
 *   قبلها فيبقى الطالبُ بلا مقرَّر.
 *
 * ولا يُسقط واحدٌ منهما شيئاً: تواريخُ تُقرأ ولا تصدق.
 */
describe('أيامُ الخطة', () => {
  describe('تنقيتُها', () => {
    const daysOf = (days) => pickPlanFields({ term: { days } }).term.days;

    test('**فيومٌ مكرَّرٌ يُوحَّد، وما ليس يوماً يُطرَح**', () => {
      expect(daysOf(['tuesday', 'tuesday', 'ليس يوماً', 'thursday']))
        .toEqual(['tuesday', 'thursday']);
    });

    /**
     * والترتيبُ ترتيبُ الأسبوع لا ترتيبُ الكتابة — فمن كتب الخميسَ قبل
     * الثلاثاء لا يُقرأ جدولُه معكوساً
     */
    test('وتُرتَّب على الأسبوع لا على ما كُتب', () => {
      expect(daysOf(['thursday', 'sunday', 'tuesday']))
        .toEqual(['sunday', 'tuesday', 'thursday']);
    });

    test('ويُقبل اليومُ بجدوله كما يُقبل مجرّداً', () => {
      expect(daysOf([{ day: 'thursday' }, 'tuesday']))
        .toEqual(['tuesday', 'thursday']);
    });

    test('وقائمةٌ فارغةٌ تبقى فارغةً — ومعناها «أيامُ حلقتي»', () => {
      expect(daysOf([])).toEqual([]);
    });

    /**
     * **وما ليس قائمةً فليس إرسالاً** — ولا يُقرأ محواً.
     *
     * فـ`days: 'tuesday'` نصٌّ لا قائمة، ولو نُقّي لَردّ فارغاً —
     * وفارغٌ معناه «أيامُ حلقتي»، فيُمحى تخصيصُ الخطة بطلبٍ معطوبٍ بلا
     * بيان: خطّةٌ ثلاثاءَ وخميساً ترجع إلى أيام حلقتها ولا يُدرى لِمَ.
     * وبين الوجهين فرقٌ مقصود: `[]` محوٌ يُرسله زرُّ «أيام الحلقة»،
     * وما ليس قائمةً لا يُذكَر أصلاً فتبقى الأيامُ على ما هي عليه.
     */
    test('**وما ليس قائمةً لا يُقرأ محواً**', () => {
      for (const bad of ['tuesday', 7, {}, true]) {
        expect(pickPlanFields({ term: { days: bad } }).term.days)
          .toBeUndefined();
      }
    });

    /**
     * **وقائمةٌ لا يبقى منها شيءٌ بعد التنقية لا تُقرأ محواً كذلك.**
     *
     * فـ`['Tues']` قائمةٌ صحيحةُ الصورة، وتنقيتُها تردُّ فارغاً —
     * وفارغٌ معناه «أيامُ حلقتي». فلو قُرئت محواً لَرجعت خطّةٌ خُصّت
     * بثلاثاءَ وخميسٍ إلى أيام حلقتها **بلا بيان**، بغلطةِ هجاءٍ في
     * عميلٍ قديم.
     *
     * والمحوُ المقصودُ فراغٌ صريح، وتنقيةٌ بقي منها يومٌ تُكتَب.
     */
    test('**وقائمةٌ لا يبقى منها يومٌ لا تُقرأ محواً**', () => {
      for (const bad of [['Tues'], ['ليس يوماً'], [''], [null], [{}]]) {
        expect(pickPlanFields({ term: { days: bad } }).term.days)
          .toBeUndefined();
      }
      // وبقي منها يومٌ — فتُكتَب، ويُطرَح ما ليس يوماً
      expect(pickPlanFields({ term: { days: ['Tues', 'thursday'] } }).term.days)
        .toEqual(['thursday']);
    });

    /**
     * **وما لم يُرسَل لا يُذكَر**: من رفع عددَ اللقاءات وحده لا يقصد
     * محوَ أيام خطّته — وبناءُ الكائن كاملاً يمحوها
     */
    test('**وما لم يُرسَل لا يُمحى**', () => {
      const out = pickPlanFields({ term: { totalMeetings: 9 } });
      expect(out.term.days).toBeUndefined();
      expect(out.term.totalMeetings).toBe(9);
    });
  });

  /**
   * **وإحصاءُ النموذج هو `DAY_KEYS` بعينه.**
   *
   * فبها تُنقّى الأيامُ في المناول وتُحسَب التواريخ، وبالإحصاء يُقبَل
   * الحفظُ. ولو افترقا يوماً لَوقع أحدُ أمرين: يومٌ يُنقّى ثمّ يرفضه
   * الحفظُ — وهو خطأٌ لا بيانَ له — أو يومٌ يُحفَظ ولا يعرفه الحسابُ
   * فلا يُؤرَّخ له لقاءٌ أبداً.
   */
  describe('إحصاءُ النموذج', () => {
    const enumOf = () => StudyPlan.schema.path('term.days').caster.options.enum;

    test('**فلا يفترقان يوماً**', () => {
      expect(enumOf()).toEqual(DAY_KEYS);
    });

    test('وكلُّ يومٍ تُنقّيه التنقيةُ يَقبله الحفظ', () => {
      const clean = pickPlanFields({ term: { days: [...DAY_KEYS] } }).term.days;
      expect(clean).toEqual(DAY_KEYS);
      const doc = new StudyPlan({
        institute: '000000000000000000000001',
        title: 'خطة',
        term: { days: clean }
      });
      expect(doc.validateSync()?.errors?.['term.days.0']).toBeUndefined();
    });
  });

  describe('اشتقاقُ عدد اللقاءات', () => {
    // فصلُ صاحب الدار: من ١/١٠ إلى ١/١١، ثلاثاءُ وخميس — تسعةُ لقاءات
    const term = () => ({
      startDate: new Date('2026-10-01'),
      endDate: new Date('2026-11-01'),
      term: { days: ['tuesday', 'thursday'], totalMeetings: null }
    });

    test('**فيُشتقّ من الأيام والمدى إن لم يُكتَب**', async () => {
      const f = term();
      await applyDerivedMeetings(f, { term: { days: ['tuesday', 'thursday'] } });
      expect(f.term.totalMeetings).toBe(9);
    });

    /**
     * **والمكتوبُ بيدٍ لا يُدهَس**: قد يريد صاحبُ الخطة أن يُتمّ الفصلَ
     * قبل آخره، أو يُبقي لقاءاتٍ احتياطاً. والتنبيهُ على ما لا يسعه
     * الفصلُ شأنُ الشاشة لا المنع
     */
    test('**ولا يدهس عدداً كتبه صاحبُ الخطة**', async () => {
      const f = term();
      await applyDerivedMeetings(f, { term: { totalMeetings: 20, days: [] } });
      expect(f.term.totalMeetings).toBeNull();
    });

    test('وصفرٌ أو فراغٌ ليس كتابةً — فيُشتقّ', async () => {
      for (const written of ['', null, undefined]) {
        const f = term(); // أيامُه ثلاثاءُ وخميس — تسعةُ لقاءات
        await applyDerivedMeetings(f, {
          term: { totalMeetings: written, days: ['tuesday', 'thursday'] }
        });
        expect(f.term.totalMeetings).toBe(9);
      }
    });

    /**
     * **ومن محا أيامَه الخاصّةَ رجع إلى أيام حلقته — لا إلى عددٍ
     * مشتقٍّ من أيامٍ لم تبقَ.**
     *
     * فخطّةٌ أيامُها ثلاثاءُ وخميس عددُها تسعة، فمُحيت أيامُها
     * (`days: []`) ودوامُ حلقتها الثلاثاءُ وحده — فلو بقي التسعةُ
     * لَكان عددُها محسوباً على يومين وتواريخُها على يوم: أربعةُ
     * لقاءاتٍ لها تاريخٌ وخمسةٌ بلا موضعٍ من التقويم. **ولا يُقرأ
     * ذلك عطباً**: جدولٌ تامُّ الصورة نصفُه معلَّقٌ أبداً.
     */
    test('**ومحوُ الأيام يرجع بالعدد إلى أيام الحلقة**', async () => {
      const f = { ...term(), term: { days: [], totalMeetings: 9 } };
      await applyDerivedMeetings(f, { term: { days: [] } }, {
        fallbackDays: () => Promise.resolve(['tuesday'])
      });
      expect(f.term.totalMeetings).toBe(4);
    });

    /**
     * **ولا تُقرأ حلقةٌ لا يُحتاج إليها.** فالأيامُ تُمرَّر دالّةً
     * لتُقرأ بعد الحوارس لا قبلها: تعديلُ عنوانٍ، أو خطّةٌ لها أيامُها،
     * أو عددٌ مكتوبٌ بيدٍ — كلُّها لا تُورِّث شيئاً، فلا يُزاد عليها
     * طلبٌ إلى قاعدة البيانات لا يُقرأ جوابُه
     */
    test('**ولا تُستدعى أيامُ الحلقة إلّا عند الحاجة**', async () => {
      const calls = [];
      const fallback = () => {
        calls.push(1);
        return Promise.resolve(['tuesday']);
      };

      // لها أيامُها — فلا تُورَث
      const own = term();
      await applyDerivedMeetings(own, { term: { days: ['tuesday', 'thursday'] } },
        { fallbackDays: fallback });
      expect(calls).toHaveLength(0);
      expect(own.term.totalMeetings).toBe(9);

      // وتعديلٌ لا يمسّ الجدول — فلا يُشتقّ أصلاً
      const idle = { ...term(), term: { days: [], totalMeetings: 40 } };
      await applyDerivedMeetings(idle, { title: 'عنوان' },
        { fallbackDays: fallback });
      expect(calls).toHaveLength(0);
      expect(idle.term.totalMeetings).toBe(40);

      // وعددٌ مكتوبٌ بيدٍ — فلا يُشتقّ
      const written = { ...term(), term: { days: [], totalMeetings: null } };
      await applyDerivedMeetings(written, { term: { totalMeetings: 7, days: [] } },
        { fallbackDays: fallback });
      expect(calls).toHaveLength(0);

      // وههنا يُحتاج إليها
      const inherit = { ...term(), term: { days: [], totalMeetings: 9 } };
      await applyDerivedMeetings(inherit, { term: { days: [] } },
        { fallbackDays: fallback });
      expect(calls).toHaveLength(1);
      expect(inherit.term.totalMeetings).toBe(4);
    });

    /**
     * **ومدُّ نهايةِ الفصل يُعيد الحسابَ على عددٍ محفوظٍ قديم — وهو
     * المقصود.**
     *
     * فالتواريخُ هي التي تُحدّد العدد: من مدّ نهايةَ فصله أسبوعين
     * وبقي عددُه القديمُ محفوظاً فقد عاد العطبُ بعينه — جدولٌ ينتهي
     * قبل الفصل فيبقى الطالبُ بلا مقرَّر. ومن أراد عدداً بعينه بعد
     * التبديل كتبه في الطلب نفسِه، وهو ما تفعله الشاشة.
     */
    test('**ومدُّ النهاية يُعيد الحسابَ على المحفوظ**', async () => {
      const f = {
        startDate: new Date('2026-10-01'),
        endDate: new Date('2026-11-15'),
        term: { days: ['tuesday', 'thursday'], totalMeetings: 9 }
      };
      await applyDerivedMeetings(f, { endDate: '2026-11-15' });
      expect(f.term.totalMeetings).toBe(13);
    });

    /**
     * **والحسابان متسلسلان**: يُشتقّ العددُ من الأيام والمدى، ثمّ
     * يُشتقّ نصيبُ الأسبوع من العدد. فمن قرأ أحدهما وحدَه لم يرَ أنّ
     * الثاني يبني على ما كتبه الأوّلُ في الطلب نفسِه
     */
    test('**ونصيبُ الأسبوع يُبنى على العدد المشتقّ لا على الموروث**', async () => {
      // تسعةُ لقاءاتٍ في اثنين وثلاثين يوماً ≈ أربعةُ أسابيعَ ونصف
      const f = { ...term(), term: { days: ['tuesday', 'thursday'] } };
      await applyDerivedMeetings(f, { term: { days: ['tuesday', 'thursday'] } },
        { always: true });
      applyWeeklyCount(f, { term: { days: ['tuesday', 'thursday'] } },
        { always: true });
      expect(f.term.totalMeetings).toBe(9);
      expect(f.term.meetingsPerWeek).toBe(2);
    });

    /**
     * وبلا أيامٍ لا اشتقاق: الخططُ القائمةُ كلُّها بلا أيام، فلو
     * اشتُقّ لها لَتبدّلت أعدادُها تحت أصحابها
     */
    test('**وبلا أيامٍ يبقى الموروثُ على حاله**', async () => {
      const f = { ...term(), term: { days: [], totalMeetings: 40 } };
      await applyDerivedMeetings(f, { startDate: '2026-10-01' });
      expect(f.term.totalMeetings).toBe(40);
    });

    /**
     * **ولا يُعاد الاشتقاقُ في تعديلٍ لا يمسّه.** فـ`plan.term` في
     * وثيقة mongoose لا تكون فارغةً أبداً، فلولا هذا الشرطُ لَكان
     * تغييرُ عنوانٍ أو تعطيلُ خطّةٍ يُعيد حسابَ عددها
     */
    test('**وتعديلٌ لا يمسّ الأيامَ ولا المدى لا يُعيد الحساب**', async () => {
      const f = { ...term(), term: { days: ['tuesday'], totalMeetings: 40 } };
      await applyDerivedMeetings(f, { title: 'عنوانٌ جديد' });
      expect(f.term.totalMeetings).toBe(40);
      // وعند الإنشاء يُحسَب دائماً
      await applyDerivedMeetings(f, { title: 'عنوانٌ جديد' }, { always: true });
      expect(f.term.totalMeetings).toBe(4);
    });

    test('ومدىً لا يسع لقاءً واحداً يبقي الموروث', async () => {
      const f = {
        startDate: new Date('2026-10-05'), // اثنين
        endDate: new Date('2026-10-06'), // ثلاثاء… والأيامُ جمعة
        term: { days: ['friday'], totalMeetings: 12 }
      };
      await applyDerivedMeetings(f, { term: { days: ['friday'] } });
      expect(f.term.totalMeetings).toBe(12);
    });
  });
});
