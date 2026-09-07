const { _rebalance: rebalance } = require('../src/controllers/planProgressController');
const { buildMeetings } = require('../src/utils/planDistribution');
const { cycleSequence, cycleVessel, pageSequence } = require('../src/utils/planSchedule');

/**
 * إعادةُ التوزيع كما تُستدعى من الجدول نفسِه — لا من دالّةِ القسمة وحدها.
 *
 * والفرقُ بينهما هو موضعُ العطب: القسمةُ تُعطى الإعدادَ فتُحسن، وكان
 * الجدولُ **ينتقي** منها أربعةَ حقول فيُسقط `sequence` و`unitKind`، فلا
 * يظهر ذلك إلّا عند أوّل تعديلٍ بعد الإسناد — أوّلِ غيابٍ يُسجَّل.
 */
describe('إعادةُ التوزيع من الجدول', () => {
  const doc = (config, items) => ({ config, items });

  const absentAt = (items, n) => {
    for (let k = 0; k < n; k += 1) items[k].status = 'done';
    items[n].status = 'absent';
  };

  it('المدَويُّ لا تُرفع كميّتُه بالغياب — جدولُه ينزاح', () => {
    const items = buildMeetings({ firstPage: 1, lastPage: 20, meetings: 20 }).items;
    const before = items.map((i) => `${i.fromPage}-${i.toPage}`);
    absentAt(items, 10);

    expect(rebalance(doc({ mode: 'cycle', firstPage: 1, lastPage: 20 }, items)))
      .toBe(0);
    expect(items.map((i) => `${i.fromPage}-${i.toPage}`)).toEqual(before);
  });

  it('والكمّيُّ تُقسَم بقيّتُه على ما بقي من لقاءاته', () => {
    const cfg = { mode: 'quantity', firstPage: 1, lastPage: 20, meetings: 20 };
    const items = buildMeetings(cfg).items;
    absentAt(items, 10);

    expect(rebalance(doc(cfg, items))).toBeGreaterThan(0);
    const pending = items.filter((i) => i.status === 'pending');
    expect(pending.reduce((s, i) => s + i.pages, 0)).toBe(10);
    expect(pending[pending.length - 1].toPage).toBe(20);
  });

  /**
   * **والمقسومُ بالآيات يبقى مقسوماً بالآيات.**
   *
   * فلو سقط `unitKind` قُسمت البقيّةُ بالصفحات: يُقرأ `pages` مكيالاً
   * وهو كسرٌ، فيصير في اللقاء صفرُ صفحة، ويبقى `fromAyah` قديماً في
   * لقاءٍ أُعيد وسمُه — فيَقرأ الطالبُ «لا مقرّر» أو آياتٍ ليست له.
   */
  it('والمقسومُ بالآيات يبقى بالآيات بعد الغياب', () => {
    const cfg = {
      mode: 'quantity',
      firstPage: 542,
      pages: 40,
      direction: 'desc',
      meetings: 50,
      unitKind: 'ayah'
    };
    const items = buildMeetings(cfg).items;
    absentAt(items, 10);

    rebalance(doc(cfg, items));

    const pending = items.filter((i) => i.status === 'pending');
    expect(pending).toHaveLength(39);
    for (const i of pending) {
      expect(i.units).toBeGreaterThan(0);
      expect(i.toAyah - i.fromAyah + 1).toBe(i.units);
    }
  });

  /**
   * **والمُدارُ على وعاءٍ يبقى على وعائه.**
   *
   * جدولُ مراجعةٍ يُدير محفوظَ الطالب على لقاءات الفصل: تسلسلُه مكتوبٌ
   * في الإعداد لأنّه لا يُشتقّ من طرفين — يعود إلى أوّله ويكرّ. فلو
   * سقط `sequence` بُني من الطرفين تسلسلٌ آخرُ غيرُ الذي أُسند، فتبدّل
   * على الطالب مقرَّرُ كلِّ لقاءٍ باقٍ في أوّل غياب.
   */
  it('والمُدارُ على وعاءٍ لا يُبنى له تسلسلٌ آخر', () => {
    // وعاءُ المحفوظ: الجزءان الثلاثون والتاسع والعشرون — نازلاً بينهما
    const vessel = pageSequence({ firstPage: 582, pages: 42, direction: 'desc' });
    // ويُدار على ستّين لقاءً، فيعود إلى رأسه بعد الثانية والأربعين
    const sequence = cycleSequence(vessel, 60);
    const cfg = {
      mode: 'quantity',
      firstPage: sequence[0],
      pages: sequence.length,
      sequence,
      meetings: 60
    };
    const items = buildMeetings(cfg).items;
    expect(cycleVessel(sequence)).toEqual(vessel);

    absentAt(items, 10);
    rebalance(doc(cfg, items));

    // كلُّ صفحةٍ في الجدول من الوعاء نفسِه — لا من مدىً مُشتقٍّ من طرفين
    const inVessel = new Set(vessel);
    for (const i of items) {
      if (!(i.pages > 0)) continue;
      for (let p = i.fromPage; p <= i.toPage; p += 1) {
        expect(inVessel.has(p)).toBe(true);
      }
    }
    // وآخرُ لقاءٍ ينتهي حيث ينتهي التسلسلُ المُدار — لا حيث ينتهي المدى.
    // فالمُشتقُّ من طرفين يمضي صاعداً إلى ٦٤١ فيُقصّ عند آخر المصحف؛
    // والمُدارُ يعود إلى رأسه فيقف عند الصفحة ٥٩٩
    expect(items[items.length - 1].toPage).toBe(sequence[sequence.length - 1]);
  });
});
