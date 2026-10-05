const fs = require('fs');
const path = require('path');
const {
  meetingDates, meetingsFitting, dayName, dayKeysOf, MAX_MEETINGS
} = require('../src/utils/meetingDates');

const ymd = (d) => d.toISOString().slice(0, 10);

/**
 * تواريخُ اللقاءات — حلقةٌ دوامُها السبتَ والثلاثاءَ والخميس.
 *
 * وهذه حالُ «أبطال الإسلام» بعينها: فصلٌ يبدأ ٢٠٢٦/٠٧/٠١ (أربعاء)،
 * فاللقاءُ الأوّل الخميسُ الذي يليه لا الأربعاءُ نفسُه.
 */
describe('تواريخ اللقاءات', () => {
  const days = [
    { day: 'saturday', startTime: '18:00' },
    { day: 'tuesday', startTime: '18:00' },
    { day: 'thursday', startTime: '15:00' }
  ];

  it('تبدأ من أوّل يومٍ من أيام الحلقة يقع في البدء أو بعده', () => {
    // ٢٠٢٦/٠٧/٠١ أربعاء — وليس من أيامها، فأوّلُها الخميس ٠٢
    const out = meetingDates({ startDate: '2026-07-01', days, count: 4 });
    expect(out.map(ymd)).toEqual([
      '2026-07-02', // الخميس
      '2026-07-04', // السبت
      '2026-07-07', // الثلاثاء
      '2026-07-09' // الخميس
    ]);
  });

  it('ويومُ البدء نفسُه لقاءٌ إن كان من أيامها', () => {
    // ٢٠٢٦/٠٧/٠٤ سبت — وهو من أيامها، فهو اللقاء الأوّل
    const out = meetingDates({ startDate: '2026-07-04', days, count: 2 });
    expect(out.map(ymd)).toEqual(['2026-07-04', '2026-07-07']);
  });

  it('ولا تنقص عن العدد المطلوب ولو طال الفصل', () => {
    const out = meetingDates({ startDate: '2026-07-01', days, count: 40 });
    expect(out).toHaveLength(40);
    // ثلاثةٌ في الأسبوع: الأربعون تقع في نحوِ ثلاثةَ عشرَ أسبوعاً
    const weeks =
      (out[39].getTime() - out[0].getTime()) / (7 * 24 * 3600 * 1000);
    expect(weeks).toBeGreaterThan(12);
    expect(weeks).toBeLessThan(14);
  });

  it('ويومٌ واحدٌ في الأسبوع يُعطي أسبوعاً بين لقاءَين', () => {
    const out = meetingDates({
      startDate: '2026-07-01', days: ['friday'], count: 3
    });
    expect(out.map(ymd)).toEqual(['2026-07-03', '2026-07-10', '2026-07-17']);
  });

  it('وتُقبل الأيامُ مجرّدةً كما تُقبل بجدولها', () => {
    const a = meetingDates({ startDate: '2026-07-01', days, count: 3 });
    const b = meetingDates({
      startDate: '2026-07-01',
      days: ['saturday', 'tuesday', 'thursday'],
      count: 3
    });
    expect(a.map(ymd)).toEqual(b.map(ymd));
  });

  /**
   * وما لا يُحسَب لا يُخمَّن: حلقةٌ بلا أيام دوامٍ لا تواريخَ للقاءاتها،
   * فتُترك البطاقةُ بلا تاريخٍ ولا يُكتب لها يومٌ من عندنا.
   */
  it('وبلا أيامٍ أو بلا تاريخِ بدءٍ لا تُخترَع تواريخ', () => {
    expect(meetingDates({ startDate: '2026-07-01', days: [], count: 5 }))
      .toEqual([]);
    expect(meetingDates({ startDate: null, days, count: 5 })).toEqual([]);
    expect(meetingDates({ startDate: 'ليس تاريخاً', days, count: 5 }))
      .toEqual([]);
    expect(meetingDates({ startDate: '2026-07-01', days, count: 0 }))
      .toEqual([]);
  });

  it('ويومٌ مكرَّرٌ في الجدول لا يُعَدُّ مرّتين', () => {
    const out = meetingDates({
      startDate: '2026-07-01',
      days: [{ day: 'friday' }, { day: 'friday' }],
      count: 2
    });
    expect(out.map(ymd)).toEqual(['2026-07-03', '2026-07-10']);
  });

  /**
   * **ونهايةُ الفصل حدٌّ كالعدد.**
   *
   * شكا صاحبُ الدار أنّ خططاً تسبق طلابَها وأخرى تتأخّر. وأحدُ أسبابه
   * أنّ العددَ كان الحدَّ وحدَه: يُورَّث من خطة الحلقة، ثمّ تُفرَش به
   * التواريخُ حتى ينفد — سبقت نهايةَ الفصل أم تجاوزتها.
   */
  describe('حدُّ نهاية الفصل', () => {
    // فصلُ صاحب الدار بعينه: من ١/١٠ إلى ١/١١، ثلاثاءُ وخميس
    const term = {
      startDate: '2026-10-01',
      endDate: '2026-11-01',
      days: ['tuesday', 'thursday']
    };

    it('**فلا يُجاوِز اللقاءُ نهايةَ الفصل ولو نقص العدد**', () => {
      const out = meetingDates({ ...term, count: 20 });
      // تسعةٌ يسعها الفصل، والعشرون لا تسعه
      expect(out).toHaveLength(9);
      expect(ymd(out[0])).toBe('2026-10-01'); // خميس — وهو يومُ البدء
      expect(ymd(out[8])).toBe('2026-10-29');
      expect(out.every((d) => d <= new Date(term.endDate))).toBe(true);
    });

    it('ويومُ النهاية نفسُه لقاءٌ إن كان من أيامها', () => {
      // ٢٠٢٦/١٠/٢٩ خميس — ولو جُعل نهايةً لَكان آخرَ اللقاءات
      const out = meetingDates({
        ...term, endDate: '2026-10-29', count: 20
      });
      expect(ymd(out[out.length - 1])).toBe('2026-10-29');
    });

    it('**وبلا عددٍ يُعطي ما يسعه الفصلُ** — فالتواريخُ تحكم العدد', () => {
      expect(meetingDates(term)).toHaveLength(9);
      expect(meetingsFitting(term)).toBe(9);
    });

    it('والعددُ الأقلُّ هو الحدُّ إن كان دون ما يسعه', () => {
      expect(meetingDates({ ...term, count: 4 })).toHaveLength(4);
    });

    it('ونهايةٌ قبل البدء لا لقاءَ فيها', () => {
      expect(meetingDates({
        ...term, endDate: '2026-09-01', count: 20
      })).toEqual([]);
    });

    /**
     * ونهايةٌ غيرُ مقروءةٍ كلا نهاية: لا تُسقط الحسابَ ولا تُحَدُّ به.
     * فجدولٌ بلا تواريخَ أهونُ من جدولٍ بتواريخَ مخترَعة — ولكنّ
     * إسقاطَه كلَّه لأجل حقلٍ معطوبٍ أشدّ
     */
    it('ونهايةٌ معطوبةٌ لا تُسقط الحساب ولا تَحُدّه', () => {
      const out = meetingDates({
        ...term, endDate: 'ليس تاريخاً', count: 3
      });
      expect(out.map(ymd)).toEqual(['2026-10-01', '2026-10-06', '2026-10-08']);
    });

    it('وبلا عددٍ ولا نهايةٍ لا يُخمَّن حدّ', () => {
      expect(meetingDates({ startDate: term.startDate, days: term.days }))
        .toEqual([]);
      expect(meetingsFitting({ startDate: term.startDate, days: term.days }))
        .toBe(0);
    });

    /**
     * **ونهايةٌ لا تُعقَل لا تُدوِّر الحلقةَ بقدرها.**
     *
     * فمدّةُ الفصل تُكتب بيدٍ، وسهوُ إصبعٍ في حقل تاريخ يكتب سنةَ
     * ٩٩٩٩. وكان الحدُّ بلا عددٍ أيامَ المدّة وحدَها — ملايينَ تكرارٍ
     * ومصفوفةً بحجمها، **في كلّ حفظٍ لخطة**: فـ`meetingsFitting`
     * تُنادى في كلّ إنشاءٍ وتعديل.
     *
     * فيُقصَر الجوابُ على ما يُحفَظ أصلاً (`MAX_MEETINGS`) — وما زاد
     * لا موضعَ له في خطةٍ على كلّ حال.
     */
    it('**ونهايةٌ لا تُعقَل تُقصَر على ما يُحفَظ**', () => {
      const began = Date.now();
      const out = meetingDates({
        startDate: '2026-10-01',
        endDate: '9999-12-31',
        days: ['tuesday', 'thursday']
      });
      expect(out).toHaveLength(MAX_MEETINGS);
      expect(meetingsFitting({
        startDate: '2026-10-01',
        endDate: '9999-12-31',
        days: ['tuesday', 'thursday']
      })).toBe(MAX_MEETINGS);
      // والزمنُ شاهدٌ: الحسابُ الأوّلُ كان دقائقَ لا أجزاءَ ثانية
      expect(Date.now() - began).toBeLessThan(2000);
    });

    it('وعددٌ يتجاوز أقصى ما يُحفَظ يُقصَر عليه', () => {
      const out = meetingDates({
        startDate: '2026-10-01',
        days: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday'],
        count: MAX_MEETINGS + 100
      });
      expect(out).toHaveLength(MAX_MEETINGS);
    });
  });

  it('واسمُ اليوم عربيّ', () => {
    expect(dayName('2026-07-02')).toBe('الخميس');
    expect(dayName('2026-07-04')).toBe('السبت');
    expect(dayName('2026-07-07')).toBe('الثلاثاء');
    expect(dayName(null)).toBe('');
    expect(dayName('ليس تاريخاً')).toBe('');
  });

  /**
   * **وأيامُ جدولِ الحلقة مجرّدةً** — وكان التجريدُ يُكتَب في موضعين
   * بترشيحٍ مكرَّر، فمن أصلح أحدَهما بقي الآخرُ على عطبه.
   */
  describe('تجريدُ أيام الجدول', () => {
    it('**فيُجرَّد اليومُ من ساعته ويُرتَّب على الأسبوع**', () => {
      expect(dayKeysOf([
        { day: 'thursday', time: '18:00' },
        { day: 'tuesday', time: '18:00' }
      ])).toEqual(['tuesday', 'thursday']);
    });

    it('وما ليس يوماً يُطرَح، والمكرَّرُ يُوحَّد', () => {
      expect(dayKeysOf([
        { time: '18:00' }, { day: 7 }, null, { day: 'Tues' },
        { day: 'friday' }, 'friday'
      ])).toEqual(['friday']);
    });

    it('وبلا جدولٍ لا شيء', () => {
      expect(dayKeysOf([])).toEqual([]);
      expect(dayKeysOf()).toEqual([]);
    });
  });

  /**
   * **ولا تستدعي الأداتان نموذجاً** — وهو شرطٌ لا وصيّة.
   *
   * فالنماذجُ تقرأ منهما: `Institute` منطقتَها الافتراضية،
   * و`StudyPlan` أقصى لقاءاته ومفاتيحَ أيامه. فلو قرأت إحداهما من
   * نموذجٍ لَدار الاستدعاءُ على نفسه — **ودورانُ الاستدعاء في
   * CommonJS لا يرمي خطأً**: يُسلّم كائناً نصفَ مبنيٍّ، فيُقرأ
   * `undefined` موضعَ رقمٍ أو قائمةٍ بلا بيان. فيُحرَس بفحصٍ لا
   * بتعليق.
   */
  describe('المصدرُ لا يقرأ من قارئه', () => {
    const srcOf = (f) => fs.readFileSync(
      path.join(__dirname, '..', 'src', 'utils', f), 'utf8'
    );

    it.each(['meetingDates.js', 'zonedTime.js'])('**فـ%s بلا نموذج**', (f) => {
      expect(srcOf(f).match(/require\(['"][^'"]*models[^'"]*['"]\)/g)).toBeNull();
    });
  });
  /**
   * **ولا يُعلَّق شرحٌ على شرح.**
   *
   * فكتلةُ `/** *‌/` تُعلِّق نفسَها على أوّلِ تعريفٍ بعدها. فإن تلتها
   * كتلةٌ أخرى بلا كودٍ بينهما ضاعت الأولى: تُقرأ شرحاً لِما ليس
   * لها، ويبقى ما وُصفت به بلا وصف.
   *
   * **وأعدتُ هذا العطبَ في هذا الطلب خمسَ مرّات** — في
   * `studyPlanController` و`PlanProgress` و`meetingDates` و`zonedTime`
   * و`planProgressController` — وأُصلح في كلٍّ منها بتعليقٍ أو نقل.
   * **فما يُنسى خمساً لا يُحرَس بالعزم**، فيُحرَس بفحص.
   *
   * وأربعةُ مواضعَ في `planProgressController` من `main` قبل هذا
   * الطلب (`1e85c85`, `8ca3927`, `6b658b6`, `21cd9c7`) — فلا تُمسّ
   * ههنا، ويُمنَع أن تزيد.
   */
  describe('شرحٌ لا يُعلَّق على شرح', () => {
    const stacked = (f) => {
      const src = fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
      return (src.match(/\*\/[ \t]*\n[ \t]*\/\*\*/g) || []).length;
    };

    it.each([
      'utils/meetingDates.js',
      'utils/zonedTime.js',
      'controllers/studyPlanController.js',
      'models/StudyPlan.js',
      'models/PlanProgress.js',
      'models/Institute.js'
    ])('**فـ%s بلا شرحٍ معلَّقٍ على شرح**', (f) => {
      expect(stacked(f)).toBe(0);
    });

    it('ولا تزيد مواضعُ `planProgressController` الموروثةُ على أربعة', () => {
      expect(stacked('controllers/planProgressController.js')).toBeLessThanOrEqual(4);
    });
  });
});
