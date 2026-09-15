const StudyPlan = require('../models/StudyPlan');

/**
 * **أيُّ خطةٍ تنطبق على الطالب في هذه الجلسة؟**
 *
 * للطالب جداولُ لا جدول، وقاعدةُ الدار فيها واحدة:
 *
 * > خطةُ الحلقة عامّةٌ لكلّ من فيها، والفرديةُ خاصّةٌ بصاحبها — وإذا
 * > تعارضتا **فالفرديةُ هي التي تُطبَّق**. وليس شرطاً أن يكون لكلّ
 * > طالبٍ خطةٌ فردية: إنّما تُوضَع لمن يُراد له شيءٌ مخصوص.
 *
 * وهي مرتَّبةٌ هاهنا مرّةً واحدةً ليقرأها القارئان معاً — كشفُ الحضور
 * حين يعرض المقرَّر، وتقديمُ الجدول حين يُحفَظ الحضور. **وافتراقُهما
 * أسوأُ من خطئهما**: أن يُملى على الشيخ مقرَّرُ خطّةٍ ويُعلَّم منجَزاً
 * في خطّةٍ أخرى.
 *
 * **والفرديةُ خاصّةٌ بحلقةٍ بعينها** — هذا قرارُ الدار. فمن كان في
 * حلقتين ووُضعت له فرديةٌ في إحداهما، طُبّقت فيها وحدها، وبقيت الأخرى
 * على خطّتها. وكانت تحلّ محلّ خطط حلقاته كلِّها، فتُعطَّل خطّتاهما معاً
 * ويمضي جدولُه الفرديُّ خطوتين في الأسبوع إن التقى بهما.
 *
 * **وخطةُ حلقةٍ أخرى ليست كخطة هذه الحلقة.** فالعضو قد ينتسب لحلقتين،
 * فيكون له جدولان من خطّتَي حلقتيه — وجلسةُ هذه الحلقة لا تُقدّم جدولَ
 * تلك: حضرها ولم يحضر تلك، وسمّع فيها ما فيها. وكان يُقدَّم الاثنان
 * معاً، فيُعلَّم في حلقته الأخرى لقاءٌ لم يقع — **يُكتب له إنجازٌ لم
 * يُنجزه، أو غيابٌ لم يغبه**.
 */

/**
 * مرتبةُ الجدول في التزاحم — أصغرُها أَولى:
 *
 *   ٠ فرديةٌ لهذه الحلقة (أو فرديةٌ بلا حلقة، فتعمّ)
 *   ١ خطةُ هذه الحلقة
 *   ٢ خطةُ الدار — تنطبق على الجميع، وهذا منهم
 *   ٣ خطةُ حلقةٍ أخرى
 *   ٤ فرديةٌ خاصّةٌ بحلقةٍ أخرى
 *   ٥ خطةٌ لا تُعرَف
 *
 * **والمنسوبُ إلى حلقةٍ أخرى يتأخّر عن خطة الدار** وإن كان أخصَّ منها:
 * فالخصوصُ إنّما يُقدَّم في موضعه، وخطةُ الدار تنطبق على هذه الجلسة
 * وتلك لا تنطبق. ولا يُطرَح بالكلّية: من لا جدولَ له سواه فمقرَّرٌ
 * يُراجَع خيرٌ من فراغٍ لا يُفسَّر، ومعه اسمُ خطّته فيُعرَف موضعُه.
 */
const rankOf = (doc, plan, groupId) => {
  const scope = plan && plan.scope;
  const its = doc.group || (plan && plan.group);
  const here = groupId && its && String(its) === String(groupId);

  if (scope === 'student') {
    // وفرديةٌ بلا حلقة: من لا حلقةَ له، أو خطةٌ كُتبت قبل أن تُسأل عنها
    if (!its) return 0;
    return here ? 0 : 4;
  }
  if (scope === 'group') return here ? 1 : 3;
  if (scope === 'institute') return 2;
  // خطةٌ لا تُعرَف — تبقى خلف ما يُعرَف ولا تُطرَح
  return 5;
};

/** أسماءُ خططٍ ومراتبُها، مقروءةً مرّةً لكلّ الجداول */
async function plansOf(docs) {
  const ids = [...new Set(docs.map((d) => String(d.plan)).filter(Boolean))];
  if (ids.length === 0) return {};
  const plans = await StudyPlan.find({ _id: { $in: ids } })
    .select('title scope group').lean();
  return Object.fromEntries(plans.map((p) => [String(p._id), p]));
}

/**
 * أَولى الجداول بكلّ مسارٍ من جداول طالبٍ واحد.
 *
 * ويُقرَّر لكلّ مسارٍ على حدة: من له فرديةٌ في الحفظ وحده يبقى على خطة
 * حلقته في المراجعة — فالفرديةُ تُخصِّص ما وُضعت له لا ما سكتت عنه.
 *
 * @returns {Object} `{ memorize?: entry, review?: entry }`
 *   و`entry` = `{ doc, plan, rank, others }`
 */
function effectivePerTrack(docs, planOf, groupId) {
  const out = {};
  for (const doc of docs) {
    const track = doc.track === 'review' ? 'review' : 'memorize';
    const plan = planOf[String(doc.plan)] || null;
    const rank = rankOf(doc, plan, groupId);
    const held = out[track];

    // والمتساويان في المرتبة: يُقدَّم أقدمُهما إسناداً — ترتيبٌ ثابتٌ
    // لا يتبدّل بتبدّل ما تُخرجه قاعدةُ البيانات
    if (held) {
      const older = String(held.doc._id || '') <= String(doc._id || '');
      if (held.rank < rank || (held.rank === rank && older)) {
        held.others += 1;
        continue;
      }
      out[track] = { doc, plan, rank, others: held.others + 1 };
      continue;
    }
    out[track] = { doc, plan, rank, others: 0 };
  }
  return out;
}

module.exports = { rankOf, plansOf, effectivePerTrack };
