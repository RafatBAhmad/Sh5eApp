/**
 * **بأيّ خطّةٍ يُقاس شهرُ الطالب؟**
 *
 * له في الترتيب **سطرٌ واحدٌ ونسبةٌ واحدة**، وقد تكون له خططٌ شهريةٌ
 * عدّة: في حلقته الأساسية، وفي حلقة مسابقةٍ ضُمّ إليها. ومن كان في
 * الأحقاف وضُمّ إلى مسابقةٍ في الأنعام لم يستقم أن يُقاس شهرُه بالأنعام
 * — وهي عَرَضٌ يمضي — وتُترَك خطّتُه التي عليها مدارُ سنته.
 *
 * وكان **الأحدثُ** يفوز، فتغلب المسابقةُ لأنّها آخرُ ما كُتب: خطأٌ
 * صامتٌ لا يقصده أحدٌ ولا يظهر في مكان.
 *
 * فالحكمُ لصاحب الدار يضع العلامة، وإلّا فـ**أقدمُها إنشاءً**.
 */

const { scoredOf } = require('../src/utils/planScoring');

/** خطةٌ بتاريخ إنشائها، وقد تُعلَّم */
const plan = (id, day, isPrimary = false) => ({
  _id: id, title: id, isPrimary, createdAt: new Date(`2026-03-${day}T00:00:00Z`)
});

const ASASI = plan('الأحقاف', '01');          // خطةُ سنته، كُتبت أوّلاً
const MUSABAQA = plan('الأنعام', '20');       // مسابقةٌ لحقت بها

describe('حين لا علامةَ على شيء', () => {
  it('**الأقدمُ يُقاس به — وكان الأحدثُ يغلب**', () => {
    expect(scoredOf(ASASI, MUSABAQA)._id).toBe('الأحقاف');
    // ولا يتبدّل الجوابُ بتبدّل ترتيب ما يأتي من قاعدة البيانات
    expect(scoredOf(MUSABAQA, ASASI)._id).toBe('الأحقاف');
  });

  it('وأوّلُ خطّةٍ تُصادَف تُؤخَذ إذ لا مزاحمَ لها', () => {
    expect(scoredOf(null, MUSABAQA)._id).toBe('الأنعام');
  });

  /** خططٌ قديمةٌ كُتبت قبل هذا الحقل لا تاريخَ لها — فلا تُقدَّم على مؤرَّخ */
  it('وما لا تاريخَ له يتأخّر عمّا يُعرَف تاريخُه', () => {
    const undated = { _id: 'بلا تاريخ', isPrimary: false };
    expect(scoredOf(undated, ASASI)._id).toBe('الأحقاف');
    expect(scoredOf(ASASI, undated)._id).toBe('الأحقاف');
  });
});

describe('وحين يضع صاحبُ الدار العلامة', () => {
  it('**المُعلَّمةُ تتقدّم ولو كانت الأحدث**', () => {
    const marked = plan('الأنعام', '20', true);
    expect(scoredOf(ASASI, marked)._id).toBe('الأنعام');
    expect(scoredOf(marked, ASASI)._id).toBe('الأنعام');
  });

  it('وتتقدّم ولو كانت الأقدم', () => {
    const marked = plan('الأحقاف', '01', true);
    expect(scoredOf(marked, MUSABAQA)._id).toBe('الأحقاف');
  });

  /**
   * وعلامتان على موضعٍ واحد: لا يفسد بهما حكم — يُرجَع إلى الأقدم.
   * (والخادمُ يرفع المزاحِمةَ عند الوضع، فلا تجتمعان إلّا بكتابةٍ من
   * خارج التطبيق.)
   */
  it('وعلامتان تُرَدّان إلى الأقدم', () => {
    const a = plan('الأحقاف', '01', true);
    const b = plan('الأنعام', '20', true);
    expect(scoredOf(a, b)._id).toBe('الأحقاف');
    expect(scoredOf(b, a)._id).toBe('الأحقاف');
  });
});

/**
 * **والمتساويتان في التاريخ**: يقع في الكتابة بالجملة — بذرٌ أو نقلٌ من
 * دارٍ أخرى. فلولا فضُّ التساوي لَعاد الجوابُ إلى ما تُخرجه قاعدةُ
 * البيانات أوّلاً، وهو عينُ العلّة التي قام لها هذا العمل.
 */
describe('وتساوي التاريخ', () => {
  const same = (id) => ({
    _id: id, title: id, isPrimary: false,
    createdAt: new Date('2026-03-01T00:00:00Z')
  });

  it('**يُفَضّ بالمُعرِّف، فلا يتبدّل الجوابُ بترتيب القاعدة**', () => {
    const a = same('aaa');
    const b = same('bbb');
    expect(scoredOf(a, b)._id).toBe('aaa');
    expect(scoredOf(b, a)._id).toBe('aaa');
  });

  it('والعلامةُ تسبق التساويَ كلَّه', () => {
    const a = same('aaa');
    const b = { ...same('bbb'), isPrimary: true };
    expect(scoredOf(a, b)._id).toBe('bbb');
    expect(scoredOf(b, a)._id).toBe('bbb');
  });
});
