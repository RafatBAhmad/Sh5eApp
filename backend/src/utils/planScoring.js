const StudyPlan = require('../models/StudyPlan');
const Institute = require('../models/Institute');
const Recitation = require('../models/Recitation');
const User = require('../models/User');

/**
 * تقييم الطالب بنسبة إنجازه لخطته الشهرية.
 *
 * الفكرة: لا يُقارن الطالب بغيره بالمطلق — فصاحب الخطة الكبيرة يفوز دائماً
 * وصاحب الخطة الصغيرة لا يفوز أبداً — بل يُقارن بما طُلب منه هو.
 * من طُلب منه سبع تسميعات فأنجز ستاً = 86%، ومن طُلب منه ثلاث فأنجز ثلاثاً
 * = 100% وهو الأولى بالجائزة.
 *
 * الخطة تُقرأ بالأولوية المعتمدة في التطبيق: فردية ← حلقة ← دار (حسب نوع
 * فصل الطالب). ولا يدخل التقييم من لا خطة شهرية تنطبق عليه.
 *
 * الأهداف المقيسة: عدد الجلسات (تسميعات مكتملة) وعدد الأجزاء (أجزاء مُجازة).
 * أما الصفحات والسور فلا يسجّلها التطبيق بدقة تكفي للترتيب، فتُتجاهَل.
 */

/** الأهداف التي نستطيع قياسها من بيانات التسميع */
const MEASURABLE = ['sessions', 'parts'];

/**
 * الخطة الفعّالة للطالب: فردية ← حلقة ← دار.
 *
 * **ولا تُساق هذه عبر `planPriority` — وسؤالُها غيرُ سؤاله.**
 *
 * ذاك يسأل: «ما الذي ينطبق على هذا الطالب **في جلسة هذه الحلقة**؟»
 * فيرتّب بالحلقة، ويؤخّر ما نُسب إلى غيرها. وهذا يسأل: «بأيّ خطةٍ
 * يُقاس شهرُ هذا الطالب؟» — **ولا حلقةَ في سياقه**: التقريرُ للدار
 * كلِّها لا لحلقةٍ بعينها.
 *
 * فلو سِيق عبر تلك القاعدة لَغلبت **خطةُ الدار** خطتَه الفردية:
 *
 *     الفردية (مخصَّصة بحلقة) بلا سياق حلقة → ٤
 *     خطةُ الدار                            → ٢
 *
 * أي يُقاس بأهدافٍ عامّةٍ وله أهدافٌ وُضعت له باسمه. فتبقى الفرديةُ
 * أوّلاً هنا — مخصَّصةً بحلقةٍ كانت أو عامّة: هي أخصُّ ما كُتب له،
 * وبها يُقاس ما لم يُسأل عن حلقةٍ بعينها.
 *
 * **ولمن كان في حلقتين فرديّتان، ولا يُقاس شهرُه إلّا بواحدة.**
 *
 * فلكلّ طالبٍ في الترتيب سطرٌ واحدٌ ونسبةٌ واحدة، فتؤخَذ أحدثُ فرديّاته
 * (`indexed.byStudent` أدناه يُبقي الأحدث). وليس ذلك عطباً يُصلَح
 * بترتيبٍ أدقّ: السؤالُ نفسُه بلا جواب — أيُّ الشهرين شهرُه؟ وجوابُه
 * حكمٌ للدار لا استنباطٌ من الشيفرة. فإن أرادت الدارُ غيره — نسبتين
 * لحلقتين، أو الأعلى، أو متوسّطَهما — فذاك تبديلُ معنى الترتيب، يُطلَب
 * ويُبنى، ولا يُدَسّ في إصلاحٍ لسواه.
 */
const effectivePlanFor = (student, plans) => {
  const individual = plans.byStudent[student.id];
  if (individual) return { plan: individual, source: 'individual' };

  for (const gid of student.groupIds) {
    if (plans.byGroup[gid]) return { plan: plans.byGroup[gid], source: 'group' };
  }

  const general =
    plans.bySemester[student.semesterKind] || plans.bySemester.any;
  if (general) return { plan: general, source: 'general' };

  return { plan: null, source: null };
};

/**
 * نسبة الإنجاز = متوسط نسب الأهداف المقيسة المضبوطة في الخطة.
 * لا نسقفها عند 100% — من تجاوز خطته يستحق أن يتقدّم على من أتمّها بالضبط.
 */
const completionOf = (plan, done) => {
  const parts = [];
  for (const key of MEASURABLE) {
    const target = plan.targets?.[key];
    if (!target || target <= 0) continue;
    parts.push({
      key,
      target,
      achieved: done[key] || 0,
      ratio: (done[key] || 0) / target
    });
  }
  if (parts.length === 0) return null;

  const percent = parts.reduce((a, p) => a + p.ratio, 0) / parts.length;
  // الهدف المعروض: الأبعد عن الاكتمال — هو الذي يفسّر النسبة للطالب
  const weakest = parts.reduce((a, p) => (p.ratio < a.ratio ? p : a), parts[0]);
  return {
    percent: Math.round(percent * 1000) / 10,
    achieved: weakest.achieved,
    target: weakest.target,
    unit: weakest.key === 'sessions' ? 'تسميع' : 'جزء'
  };
};

/**
 * نتائج كل طلاب الدار في الشهر.
 * @returns {Promise<{scored: Array, withoutPlan: number}>}
 *   scored: [{ id, name, avatar, groupIds, percent, achieved, target, unit,
 *              planSource }] مرتّبة تنازلياً بالنسبة
 */
async function monthlyPlanScores(instituteId, from, to) {
  const [members, inst] = await Promise.all([
    User.find(User.memberQuery(instituteId, 'student'))
      .select('name avatar memberships')
      .lean(),
    Institute.findById(instituteId).select('semesterRules').lean()
  ]);
  if (members.length === 0) return { scored: [], withoutPlan: 0 };

  const threshold = inst?.semesterRules?.thresholdJuz ?? 15;
  const ids = members.map((m) => m._id);

  const [allTime, inMonth, plans] = await Promise.all([
    // أجزاء الطالب المُتقنة كلها — بها يُعرف نوع فصله
    Recitation.aggregate([
      { $match: { institute: instituteId, student: { $in: ids }, status: 'completed' } },
      { $unwind: '$parts' },
      { $group: { _id: { s: '$student', p: '$parts.partNumber' } } },
      { $group: { _id: '$_id.s', juz: { $sum: 1 } } }
    ]),
    // إنجاز الشهر: عدد الجلسات المكتملة وعدد الأجزاء المُجازة فيها
    Recitation.aggregate([
      {
        $match: {
          institute: instituteId,
          student: { $in: ids },
          status: 'completed',
          scheduledDate: { $gte: from, $lte: to }
        }
      },
      {
        $group: {
          _id: '$student',
          sessions: { $sum: 1 },
          parts: { $addToSet: '$parts.partNumber' }
        }
      },
      {
        $project: {
          sessions: 1,
          // لا نستعمل $unwind هنا كما في التجميع الذي قبله لأنه يضاعف
          // السجلّ بعدد أجزائه فيفسد عدّ الجلسات؛ فنجمع الأجزاء كما هي
          // ثم نُسطّح المصفوفات بـ$reduce ونحذف التكرار بـ$setUnion.
          // parts مصفوفة مصفوفات (كل تسميع قد يحمل أجزاء) — نُسطّحها
          parts: {
            $size: {
              $setUnion: [
                { $reduce: {
                  input: '$parts',
                  initialValue: [],
                  in: { $setUnion: ['$$value', '$$this'] }
                } },
                []
              ]
            }
          }
        }
      }
    ]),
    StudyPlan.find({
      institute: instituteId,
      isActive: true,
      period: 'monthly'
    }).sort({ createdAt: -1 }).lean()
  ]);

  const juzMap = Object.fromEntries(allTime.map((r) => [r._id.toString(), r.juz]));
  const doneMap = Object.fromEntries(
    inMonth.map((r) => [r._id.toString(), { sessions: r.sessions, parts: r.parts }])
  );

  // فهرسة الخطط — الأحدث يفوز عند التكرار (فرزناها تنازلياً بالإنشاء)
  const indexed = { byStudent: {}, byGroup: {}, bySemester: {} };
  for (const p of plans) {
    if (p.scope === 'student' && p.student) {
      const k = p.student.toString();
      if (!indexed.byStudent[k]) indexed.byStudent[k] = p;
    } else if (p.scope === 'group' && p.group) {
      const k = p.group.toString();
      if (!indexed.byGroup[k]) indexed.byGroup[k] = p;
    } else if (p.scope === 'institute') {
      const k = p.semesterKind || 'any';
      if (!indexed.bySemester[k]) indexed.bySemester[k] = p;
    }
  }

  const instituteKey = instituteId.toString();
  const scored = [];
  let withoutPlan = 0;

  for (const m of members) {
    const id = m._id.toString();
    const membership = (m.memberships || []).find(
      (x) => x.institute?.toString() === instituteKey
    );
    const groupIds = [];
    if (membership?.group) groupIds.push(membership.group.toString());
    for (const g of membership?.groups || []) {
      const gid = g?.toString();
      if (gid && !groupIds.includes(gid)) groupIds.push(gid);
    }

    const student = {
      id,
      groupIds,
      semesterKind: (juzMap[id] || 0) >= threshold ? 'atOrAbove' : 'below'
    };

    const { plan, source } = effectivePlanFor(student, indexed);
    if (!plan) {
      withoutPlan += 1;
      continue;
    }

    const result = completionOf(plan, doneMap[id] || {});
    if (!result) {
      withoutPlan += 1;
      continue;
    }

    scored.push({
      id,
      name: m.name,
      avatar: m.avatar || null,
      groupIds,
      planSource: source,
      planTitle: plan.title,
      ...result
    });
  }

  scored.sort((a, b) => b.percent - a.percent || a.name.localeCompare(b.name, 'ar'));
  return { scored, withoutPlan };
}

module.exports = { monthlyPlanScores, effectivePlanFor, completionOf };
