/**
 * **قاعدةُ الدار في تزاحم الخطط — مرّةً واحدةً لقارئَيها.**
 *
 * > خطةُ الحلقة عامّةٌ لكلّ من فيها، والفرديةُ خاصّةٌ بصاحبها — وإذا
 * > تعارضتا فالفرديةُ هي التي تُطبَّق.
 *
 * وأخطرُ ما فيها ليس العرضَ بل **التقديم**: كانت جلسةُ حلقةٍ تُقدّم
 * جداولَ الطالب كلَّها، فمن كان في حلقتين عُلّم في الثانية لقاءٌ لم
 * يقع — إنجازٌ لم يُنجزه، أو غيابٌ لم يغبه — ولا يظهر ذلك لأحدٍ حتى
 * يُقرأ تقريرُه فيُرى فيه ما لم يكن.
 */

const {
  rankOf, effectivePerTrack, effectiveKind
} = require('../src/services/planPriority');

const G1 = 'grp-1';
const G2 = 'grp-2';

const plan = (id, scope, group = null) => ({ _id: id, scope, group, title: id });

/** جدولُ طالبٍ في مسارٍ من خطّة */
const doc = (id, planId, track = 'memorize', group = null) => ({
  _id: id, plan: planId, track, group
});

const planOf = {
  pS: plan('pS', 'student'),
  pS1: plan('pS1', 'student', G1),
  pS2: plan('pS2', 'student', G2),
  pSany: plan('pSany', 'student'),
  pG1: plan('pG1', 'group', G1),
  pG2: plan('pG2', 'group', G2),
  pI: plan('pI', 'institute')
};

describe('مرتبةُ الخطة', () => {
  it('فرديةُ هذه الحلقة، فخطّتُها، فخطةُ الدار، فما نُسب إلى غيرها', () => {
    expect(rankOf(doc('a', 'pS1', 'memorize', G1), planOf.pS1, G1)).toBe(0);
    expect(rankOf(doc('b', 'pG1', 'memorize', G1), planOf.pG1, G1)).toBe(1);
    expect(rankOf(doc('d', 'pI'), planOf.pI, G1)).toBe(2);
    expect(rankOf(doc('c', 'pG2', 'memorize', G2), planOf.pG2, G1)).toBe(3);
    expect(rankOf(doc('e', 'pS2', 'memorize', G2), planOf.pS2, G1)).toBe(4);
  });

  /** خطةٌ كُتبت قبل أن تُسأل عن حلقتها، أو لطالبٍ لا حلقةَ له */
  it('وفرديةٌ بلا حلقةٍ تعمّ حلقاته — فلا يُكسَر ما كُتب قبل اليوم', () => {
    expect(rankOf(doc('a', 'pSany'), planOf.pSany, G1)).toBe(0);
    expect(rankOf(doc('a', 'pSany'), planOf.pSany, G2)).toBe(0);
  });

  /**
   * **والخطةُ أَولى بنفسها من نسخةٍ عنها.**
   *
   * `doc.group` صورةٌ تُؤخَذ يومَ الإسناد، و`plan.group` هو الأصل. فإذا
   * صُحِّحت حلقةُ الخطة بعد إسنادها بقيت الصورةُ على ما كانت — فكان
   * التصحيحُ يعمل **مقلوباً**: تُطبَّق الفرديةُ في الحلقة التي تُركت،
   * وتتأخّر في التي صُحِّحت إليها. وذاك يُبطل البابَ الذي فُتح لتصحيحها.
   */
  it('**وحلقةُ الخطة تُقرأ من الخطة لا من نسخةٍ جُمّدت يوم الإسناد**', () => {
    // أُسندت والطالبُ في «١»، ثمّ صُحِّحت حلقتُها إلى «٢»
    const frozen = doc('d1', 'pS2', 'memorize', G1);
    expect(rankOf(frozen, planOf.pS2, G2)).toBe(0);
    expect(rankOf(frozen, planOf.pS2, G1)).toBe(4);
  });

  /** وما لا حلقةَ لخطته يرجع إلى صورته — فلا يُكسَر إسنادٌ قديم */
  it('وخطةٌ بلا حلقةٍ يُقرأ لها ما جُمّد في الجدول', () => {
    expect(rankOf(doc('d1', 'pG', 'memorize', G1), plan('pG', 'group'), G1))
      .toBe(1);
  });

  it('وخطةٌ لا تُعرَف تبقى خلف ما يُعرَف ولا تُطرَح', () => {
    expect(rankOf(doc('e', 'gone'), null, G1)).toBe(5);
  });

  it('وبلا حلقةٍ في السياق تتأخّر خططُ الحلقات', () => {
    expect(rankOf(doc('b', 'pG1', 'memorize', G1), planOf.pG1, null)).toBe(3);
  });
});

describe('أَولى الجداول بكلّ مسار', () => {
  it('**الفرديةُ تُطبَّق على خطة الحلقة عند التعارض**', () => {
    const out = effectivePerTrack(
      [doc('d1', 'pG1', 'memorize', G1), doc('d2', 'pS1', 'memorize', G1)],
      planOf, G1
    );
    expect(out.memorize.plan._id).toBe('pS1');
    expect(out.memorize.others).toBe(1);
  });

  /**
   * **والفرديةُ تُخصِّص ما وُضعت له لا ما سكتت عنه.**
   *
   * فليس شرطاً أن تكون لكلّ طالبٍ خطةٌ فردية، ولا أن تشمل مساريه: من
   * وُضعت له في الحفظ وحده يبقى على خطة حلقته في المراجعة.
   */
  it('ومن له فرديةٌ في الحفظ وحده بقي على حلقته في المراجعة', () => {
    const out = effectivePerTrack(
      [
        doc('d1', 'pS1', 'memorize', G1),
        doc('d2', 'pG1', 'memorize', G1),
        doc('d3', 'pG1', 'review', G1)
      ],
      planOf, G1
    );
    expect(out.memorize.plan._id).toBe('pS1');
    expect(out.review.plan._id).toBe('pG1');
  });

  it('**وخطةُ هذه الحلقة تتقدّم على خطة حلقته الأخرى**', () => {
    const out = effectivePerTrack(
      [doc('d1', 'pG2', 'memorize', G2), doc('d2', 'pG1', 'memorize', G1)],
      planOf, G1
    );
    expect(out.memorize.plan._id).toBe('pG1');

    // ونفسُها في كشف الحلقة الأخرى تُقدّم خطّتَها هي
    const other = effectivePerTrack(
      [doc('d1', 'pG2', 'memorize', G2), doc('d2', 'pG1', 'memorize', G1)],
      planOf, G2
    );
    expect(other.memorize.plan._id).toBe('pG2');
  });

  it('وخطةُ الحلقة تتقدّم على خطة الدار', () => {
    const out = effectivePerTrack(
      [doc('d1', 'pI'), doc('d2', 'pG1', 'memorize', G1)],
      planOf, G1
    );
    expect(out.memorize.plan._id).toBe('pG1');
  });

  /**
   * وكان هذا وحده يقلب الجواب: ما تُخرجه قاعدةُ البيانات أوّلاً يفوز.
   */
  it('ولا يتبدّل الجوابُ بتبدّل ترتيب الورود', () => {
    const a = [doc('d1', 'pG1', 'memorize', G1), doc('d2', 'pS1', 'memorize', G1)];
    const first = effectivePerTrack(a, planOf, G1).memorize.plan._id;
    const second = effectivePerTrack([...a].reverse(), planOf, G1)
      .memorize.plan._id;
    expect(second).toBe(first);
  });

  it('والمتساويان في المرتبة: أقدمُهما إسناداً، ثابتاً لا بالقرعة', () => {
    const two = [
      doc('zz', 'pG1', 'memorize', G1),
      doc('aa', 'pG1', 'memorize', G1)
    ];
    expect(effectivePerTrack(two, planOf, G1).memorize.doc._id).toBe('aa');
    expect(effectivePerTrack([...two].reverse(), planOf, G1).memorize.doc._id)
      .toBe('aa');
  });

  /**
   * **وهذا قرارُ الدار**: الفرديةُ خاصّةٌ بحلقةٍ بعينها. فمن كان في
   * حلقتين ووُضعت له فرديةٌ في إحداهما، طُبّقت فيها، وبقيت الأخرى على
   * خطّتها — ولا يمضي جدولُه الفرديُّ خطوتين في الأسبوع.
   */
  it('**والفرديةُ تُطبَّق في حلقتها وحدها**', () => {
    const docs = [
      doc('d1', 'pS1', 'memorize', G1),
      doc('d2', 'pG1', 'memorize', G1),
      doc('d3', 'pG2', 'memorize', G2)
    ];
    expect(effectivePerTrack(docs, planOf, G1).memorize.plan._id).toBe('pS1');
    // وفي حلقته الأخرى تبقى خطّتُها هي — لا الفردية
    expect(effectivePerTrack(docs, planOf, G2).memorize.plan._id).toBe('pG2');
  });

  it('وواحدٌ لا مزاحمَ له', () => {
    const out = effectivePerTrack([doc('d1', 'pG1', 'memorize', G1)], planOf, G1);
    expect(out.memorize.others).toBe(0);
  });

  it('ولا جدولَ فلا شيء', () => {
    expect(effectivePerTrack([], planOf, G1)).toEqual({});
  });

  /**
   * **وهذا هو الضررُ الذي لا يُرى**: أربعةُ جداولَ للطالب، وجلسةُ حلقةٍ
   * واحدة. فلا يُقدَّم منها إلّا اثنان — واحدٌ لكلّ مسار — وكانت
   * تُقدَّم الأربعةُ جميعاً.
   */
  it('**ولا يُقدَّم من جداوله إلّا ما ينطبق عليه في هذه الجلسة**', () => {
    const all = [
      doc('d1', 'pS1', 'memorize', G1),
      doc('d2', 'pG1', 'memorize', G1),
      doc('d3', 'pG2', 'memorize', G2),
      doc('d4', 'pG2', 'review', G2),
      doc('d5', 'pG1', 'review', G1)
    ];
    const picked = Object.values(effectivePerTrack(all, planOf, G1))
      .map((e) => e.doc._id);

    expect(picked).toHaveLength(2);
    expect(picked).toEqual(expect.arrayContaining(['d1', 'd5']));
    // وجدولا حلقته الأخرى لا يُمَسّان بجلسةٍ لم يحضرها فيها
    expect(picked).not.toContain('d3');
    expect(picked).not.toContain('d4');
  });
});

/**
 * **وشارةُ السجلّ: أيَّ خطّةٍ يتبع؟**
 *
 * كانت تُحسَب بالعدّ لا بالقاعدة — «له فرديةٌ فهو يتبع الفردية» — وكان
 * صواباً يومَ كانت الفرديةُ تعمّ حلقاته. فلمّا صارت خاصّةً بواحدةٍ صار
 * العدُّ كذباً: من كان في حلقتين وله فرديةٌ في إحداهما يُقال له «يتبع
 * خطة فردية»، وهو في الأخرى على خطة حلقته. وهو عينُ العطب الذي قام له
 * هذا العمل، باقياً في شاشةٍ واحدة.
 */
describe('أيَّ خطّةٍ يتبع في سجلّه', () => {
  it('**فرديةٌ في إحدى حلقتيه ← يختلف، وكان يُقال «فردية» قطعاً**', () => {
    expect(effectiveKind(
      [plan('pS1', 'student', G1), plan('pG2', 'group', G2)], [G1, G2]
    )).toBe('mixed');
  });

  it('وفرديةٌ في حلقته الوحيدة ← فردية', () => {
    expect(effectiveKind([plan('pS1', 'student', G1)], [G1]))
      .toBe('individual');
  });

  it('وفرديةٌ بلا حلقةٍ تعمّ حلقاته كلَّها ← فردية', () => {
    expect(effectiveKind(
      [plan('pS', 'student'), plan('pG1', 'group', G1), plan('pG2', 'group', G2)],
      [G1, G2]
    )).toBe('individual');
  });

  it('وخطّتا حلقتيه بلا فردية ← حلقته، لا اختلاف', () => {
    expect(effectiveKind(
      [plan('pG1', 'group', G1), plan('pG2', 'group', G2)], [G1, G2]
    )).toBe('group');
  });

  /**
   * فرديةٌ في حلقةٍ فارقها: لا تنطبق عليه في شيء — وخطةُ الدار تنطبق.
   * فلا يُقال له «يتبع خطة فردية» عن خطّةٍ لا تعمل.
   */
  it('**وفرديةٌ في حلقةٍ فارقها ← خطةُ الدار هي العاملة**', () => {
    expect(effectiveKind(
      [plan('pS2', 'student', G2), plan('pI', 'institute')], [G1]
    )).toBe('general');
  });

  it('ومن لا حلقةَ له وفرديتُه بلا حلقة ← فردية', () => {
    expect(effectiveKind([plan('pS', 'student')], [])).toBe('individual');
  });

  it('ولا خطّةَ له ← خطةُ الدار', () => {
    expect(effectiveKind([], [G1])).toBe('general');
  });

  /** وحقلُ الحلقة يصل مملوءاً باسمه من `populate` — فلا تنقلب المرتبة */
  it('وتُقرأ الحلقةُ مملوءةً باسمها كما تُقرأ خاماً', () => {
    const filled = { _id: 'pS1', scope: 'student', group: { _id: G1, name: 'أ' } };
    expect(effectiveKind([filled, plan('pG2', 'group', G2)], [G1, G2]))
      .toBe('mixed');
    expect(effectiveKind([filled], [G1])).toBe('individual');
  });
});

/**
 * **و`groupId` شرطٌ لا زينة**: إن سقط صار جدولُ حلقة الطالب نفسِه «خطةَ
 * حلقةٍ أخرى» فتسبقه خطةُ الدار — يُملى المقرَّرُ الخطأ، أو يُعلَّم
 * اللقاءُ منجَزاً في الجدول الخطأ. فيُرفَض السؤالُ من أصله.
 */
describe('لا تُرتَّب الخطط بلا حلقة', () => {
  it('**نداءٌ بلا حلقةٍ يُرَدّ ولا يُجاب بجوابٍ مقلوب**', () => {
    expect(() => effectivePerTrack(
      [doc('d1', 'pG1', 'memorize', G1)], planOf, null
    )).toThrow(/حلقة/);
  });

  it('ولو خلت الجداول', () => {
    expect(() => effectivePerTrack([], planOf, undefined)).toThrow();
  });
});

/**
 * **والمزاحِمُ يُعَدّ في حلقته لا في حلقات غيرها.**
 *
 * العددُ المعروض تحت المقرَّر («وله خطةٌ أخرى») وُضع ليعرف الشيخُ أين
 * يُصلح إن خالف المقرَّرُ ظنَّه. وكان يُحصي جداولَ الطالب كلَّها — ومنها
 * ما هو معلَّقٌ بحلقاتٍ أخرى لا يراها ولا يملك ردَّها.
 */
describe('عددُ المزاحِمين', () => {
  /** حالُ الدار: ثلاثُ حلقاتٍ لكلٍّ خطّتان — حلقةٌ وفردية */
  const threeCircles = () => {
    const planOf3 = {};
    const docs = [];
    for (const [i, g] of [G1, G2, 'grp-3'].entries()) {
      for (const scope of ['group', 'student']) {
        const id = `p${scope}${i}`;
        planOf3[id] = plan(id, scope, g);
        docs.push(doc(`d${scope}${i}`, id, 'memorize', g));
      }
    }
    return { planOf3, docs };
  };

  it('**ثلاثُ حلقاتٍ بستّ خطط: يُعَدّ واحدٌ لا خمسة**', () => {
    const { planOf3, docs } = threeCircles();
    const picked = effectivePerTrack(docs, planOf3, G1).memorize;

    // الفرديّةُ المخصوصةُ بهذه الحلقة تُملي
    expect(picked.plan._id).toBe('pstudent0');
    // ويُعَدّ خطّةُ هذه الحلقة وحدَها — وكانت تُعَدّ الخمسُ جميعاً
    expect(picked.others).toBe(1);
  });

  it('ولا يتبدّل العددُ بتبدّل ترتيب قاعدة البيانات', () => {
    const { planOf3, docs } = threeCircles();
    const reversed = effectivePerTrack([...docs].reverse(), planOf3, G1);
    expect(reversed.memorize.others).toBe(1);
    expect(reversed.memorize.plan._id).toBe('pstudent0');
  });

  it('وخطةُ الدار تُعَدّ: تنطبق على هذه الجلسة', () => {
    const out = effectivePerTrack(
      [doc('a', 'pG1', 'memorize', G1), doc('b', 'pI', 'memorize', null)],
      planOf, G1
    );
    expect(out.memorize.plan._id).toBe('pG1');
    expect(out.memorize.others).toBe(1);
  });

  it('ومن لا خطّةَ له ها هنا يُملى من حلقةٍ أخرى بلا مزاحم', () => {
    const out = effectivePerTrack(
      [doc('a', 'pG2', 'memorize', G2)], planOf, G1
    );
    expect(out.memorize.plan._id).toBe('pG2');
    expect(out.memorize.others).toBe(0);
  });
});
