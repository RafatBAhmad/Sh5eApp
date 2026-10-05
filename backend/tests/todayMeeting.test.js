const {
  __todayMeetingIndex: todayMeetingIndex,
  __meetingDaysOf: meetingDaysOf
} = require('../src/controllers/planProgressController');

/**
 * **تسميعُ اليوم يُكتَب في لقاء تاريخه.**
 *
 * وكان يُكتَب في **أوّل لقاءٍ معلَّق** أيّاً كان تاريخُه. فشكا صاحبُ
 * الدار أنّ خططاً تسبق طلابَها وأخرى تتأخّر عنهم، وهم ملتزمون صفحةً
 * بكلّ لقاء — وهذا أحدُ أسبابه:
 *
 * طالبٌ انضمّ في منتصف الفصل يجد أمامه لقاءاتٍ مضت تواريخُها ولم
 * تُعقَد له. فيُسمّع في العشرين من الشهر، ويُكتب تسميعُه في اللقاء
 * المؤرَّخ أوّلَه — **فتبقى خطّتُه متأخّرةً عنه بقدر ما فاته، أبداً**.
 *
 * وليست علّةَ المنضمِّ حديثاً وحدَه: كلُّ لقاءٍ غاب عنه ولم يُسجَّل
 * غيابُه يُزيح كلَّ ما بعده لقاءً إلى الوراء. ولا يُسقط ذلك شيئاً
 * يُرى: الأرقامُ متّصلة، والمادّةُ تُسمَّع، والتواريخُ وحدَها تكذب.
 */
describe('لقاءُ اليوم', () => {
  // فصلُ صاحب الدار: من ١/١٠ إلى ١/١١، ثلاثاءُ وخميس — تسعةُ لقاءات
  const term = {
    startDate: '2026-10-01',
    endDate: '2026-11-01',
    days: ['tuesday', 'thursday'],
    count: 9
  };

  describe('رقمُه من تاريخه', () => {
    test('**فأوّلُ أيام الفصل هو اللقاء الأوّل إن وافق يومَه**', () => {
      // ١/١٠/٢٠٢٦ خميس — وهو من أيام الجدول
      expect(todayMeetingIndex({ ...term, today: '2026-10-01' })).toBe(1);
    });

    test('ويومٌ في وسط الفصل يُعطي رقمَه لا رقمَ ما قبله', () => {
      expect(todayMeetingIndex({ ...term, today: '2026-10-06' })).toBe(2);
      expect(todayMeetingIndex({ ...term, today: '2026-10-20' })).toBe(6);
      expect(todayMeetingIndex({ ...term, today: '2026-10-29' })).toBe(9);
    });

    /**
     * **ويومٌ ليس من أيام الجدول لا رقمَ له** — فيرجع الشيخُ إلى أوّل
     * معلَّق. وهو الصوابُ في جلسة الاستدراك: من جمع لطالبه ما فاته في
     * يومٍ غيرِ يومه فأوّلُ ما فاته هو المقصود.
     */
    test('**ويومٌ ليس من أيامه لا رقمَ له**', () => {
      // السبت ١٠/١٠ — وأيامُ الجدول ثلاثاءُ وخميس
      expect(todayMeetingIndex({ ...term, today: '2026-10-10' })).toBeNull();
    });

    test('وما قبل الفصل وما بعده لا رقمَ له', () => {
      expect(todayMeetingIndex({ ...term, today: '2026-09-24' })).toBeNull();
      // ٥/١١ خميس — ولكنّه بعد نهاية الفصل
      expect(todayMeetingIndex({ ...term, today: '2026-11-05' })).toBeNull();
    });

    test('وبلا تاريخِ يومٍ لا يُخمَّن رقم', () => {
      expect(todayMeetingIndex({ ...term, today: null })).toBeNull();
      expect(todayMeetingIndex({ ...term, today: '' })).toBeNull();
    });

    test('وبلا أيامٍ أو بلا بدءٍ لا رقمَ له', () => {
      expect(todayMeetingIndex({ ...term, days: [], today: '2026-10-06' }))
        .toBeNull();
      expect(todayMeetingIndex({ ...term, startDate: null, today: '2026-10-06' }))
        .toBeNull();
    });

    /**
     * **ولا يُجاوِز عددَ لقاءات الجدول.** فجدولٌ من ثلاثة لقاءاتٍ في
     * فصلٍ يسع تسعةً لا لقاءَ له في العشرين من الشهر — ولو عُدّ
     * لَأُعطي رقمٌ لا وجودَ له في الجدول
     */
    test('**ولا يُجاوِز عددَ لقاءات الجدول**', () => {
      expect(todayMeetingIndex({ ...term, count: 3, today: '2026-10-20' }))
        .toBeNull();
      expect(todayMeetingIndex({ ...term, count: 3, today: '2026-10-08' }))
        .toBe(3);
    });
  });

  /**
   * وحالُ صاحب الدار بعينها: طالبٌ انضمّ ١٥/١٠ وسمّع يوم ٢٠/١٠.
   */
  describe('المنضمُّ في منتصف الفصل', () => {
    test('**فيُسمّع في اللقاء السادس لا في الأوّل**', () => {
      const at = todayMeetingIndex({ ...term, today: '2026-10-20' });
      expect(at).toBe(6);
      // وقبلَ هذا كان يُكتَب في أوّل معلَّقٍ — وهو الأوّل، المؤرَّخ ١/١٠
      expect(at).not.toBe(1);
    });

    test('والخمسةُ الأولى تبقى معلَّقةً تُستدرَك', () => {
      // ما مضى من تواريخَ قبل انضمامه: ١/١٠ و٦/١٠ و٨/١٠ و١٣/١٠ و١٥/١٠
      const before = ['2026-10-01', '2026-10-06', '2026-10-08',
        '2026-10-13', '2026-10-15'];
      expect(before.map((d) => todayMeetingIndex({ ...term, today: d })))
        .toEqual([1, 2, 3, 4, 5]);
    });
  });

  describe('أيامُ الجدول', () => {
    const group = { schedule: [{ day: 'saturday' }] };

    test('**فأيامُ الخطة أَولى من أيام الحلقة**', () => {
      const plan = { term: { days: ['tuesday', 'thursday'] } };
      expect(meetingDaysOf(plan, group)).toEqual(['tuesday', 'thursday']);
    });

    /**
     * **والخلوُّ يعني «أيامَ حلقتي» لا «لا أيامَ لي»**: فالخططُ
     * القائمةُ كلُّها بلا أيام، ولو قُرئت خلوّاً لَذهبت تواريخُها
     */
    test('**وخطّةٌ بلا أيامٍ تقرأ أيامَ حلقتها**', () => {
      expect(meetingDaysOf({ term: { days: [] } }, group))
        .toEqual(group.schedule);
      expect(meetingDaysOf({ term: {} }, group)).toEqual(group.schedule);
      expect(meetingDaysOf(null, group)).toEqual(group.schedule);
    });

    test('وبلا حلقةٍ ولا أيامٍ فلا أيام', () => {
      expect(meetingDaysOf(null, null)).toEqual([]);
    });
  });
});
