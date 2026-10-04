const {
  __pickPlanFields: pickPlanFields,
  __applyDerivedMeetings: applyDerivedMeetings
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
      expect(daysOf('ليست قائمة')).toEqual([]);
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

  describe('اشتقاقُ عدد اللقاءات', () => {
    // فصلُ صاحب الدار: من ١/١٠ إلى ١/١١، ثلاثاءُ وخميس — تسعةُ لقاءات
    const term = () => ({
      startDate: new Date('2026-10-01'),
      endDate: new Date('2026-11-01'),
      term: { days: ['tuesday', 'thursday'], totalMeetings: null }
    });

    test('**فيُشتقّ من الأيام والمدى إن لم يُكتَب**', () => {
      const f = term();
      applyDerivedMeetings(f, { term: { days: ['tuesday', 'thursday'] } });
      expect(f.term.totalMeetings).toBe(9);
    });

    /**
     * **والمكتوبُ بيدٍ لا يُدهَس**: قد يريد صاحبُ الخطة أن يُتمّ الفصلَ
     * قبل آخره، أو يُبقي لقاءاتٍ احتياطاً. والتنبيهُ على ما لا يسعه
     * الفصلُ شأنُ الشاشة لا المنع
     */
    test('**ولا يدهس عدداً كتبه صاحبُ الخطة**', () => {
      const f = term();
      applyDerivedMeetings(f, { term: { totalMeetings: 20, days: [] } });
      expect(f.term.totalMeetings).toBeNull();
    });

    test('وصفرٌ أو فراغٌ ليس كتابةً — فيُشتقّ', () => {
      for (const written of ['', null, undefined]) {
        const f = term(); // أيامُه ثلاثاءُ وخميس — تسعةُ لقاءات
        applyDerivedMeetings(f, {
          term: { totalMeetings: written, days: ['tuesday', 'thursday'] }
        });
        expect(f.term.totalMeetings).toBe(9);
      }
    });

    /**
     * وبلا أيامٍ لا اشتقاق: الخططُ القائمةُ كلُّها بلا أيام، فلو
     * اشتُقّ لها لَتبدّلت أعدادُها تحت أصحابها
     */
    test('**وبلا أيامٍ يبقى الموروثُ على حاله**', () => {
      const f = { ...term(), term: { days: [], totalMeetings: 40 } };
      applyDerivedMeetings(f, { startDate: '2026-10-01' });
      expect(f.term.totalMeetings).toBe(40);
    });

    /**
     * **ولا يُعاد الاشتقاقُ في تعديلٍ لا يمسّه.** فـ`plan.term` في
     * وثيقة mongoose لا تكون فارغةً أبداً، فلولا هذا الشرطُ لَكان
     * تغييرُ عنوانٍ أو تعطيلُ خطّةٍ يُعيد حسابَ عددها
     */
    test('**وتعديلٌ لا يمسّ الأيامَ ولا المدى لا يُعيد الحساب**', () => {
      const f = { ...term(), term: { days: ['tuesday'], totalMeetings: 40 } };
      applyDerivedMeetings(f, { title: 'عنوانٌ جديد' });
      expect(f.term.totalMeetings).toBe(40);
      // وعند الإنشاء يُحسَب دائماً
      applyDerivedMeetings(f, { title: 'عنوانٌ جديد' }, { always: true });
      expect(f.term.totalMeetings).toBe(4);
    });

    test('ومدىً لا يسع لقاءً واحداً يبقي الموروث', () => {
      const f = {
        startDate: new Date('2026-10-05'), // اثنين
        endDate: new Date('2026-10-06'), // ثلاثاء… والأيامُ جمعة
        term: { days: ['friday'], totalMeetings: 12 }
      };
      applyDerivedMeetings(f, { term: { days: ['friday'] } });
      expect(f.term.totalMeetings).toBe(12);
    });
  });
});
