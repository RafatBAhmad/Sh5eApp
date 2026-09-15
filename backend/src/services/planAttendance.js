const PlanProgress = require('../models/PlanProgress');
const { plansOf, effectivePerTrack } = require('./planPriority');
const { redistribute } = require('../utils/planDistribution');
const logger = require('../utils/logger');

/**
 * ربطُ سجلّ الحضور بجدول الخطة.
 *
 * الشيخ لا يفتح شاشتين: يسجّل الحضور والعلامات في شاشةٍ واحدة، فيجب أن
 * يمضي الجدولُ بمضيّها. وهذا هو الموضع الذي تُقفَل به الحلقة التي
 * وصفتها الدار: لقاءٌ انعقد ← يُعلَّم منجزاً؛ لقاءٌ غاب عنه ← يُعلَّم
 * غياباً وتعود صفحاتُه إلى الوعاء ← وتُقسَم على ما بقي من لقاءات.
 *
 * ولكلّ مسارٍ حكمُه على حدة: «إن سمّع الحفظ ولم يسمّع المراجعة» فمسارُ
 * المراجعة وحده هو الذي يُعاد توزيعه، ومسارُ الحفظ يمضي. والدليل على
 * أنه سمّع مسارًا: علامةٌ وُضعت فيه أو مقدارٌ كُتب — وإلا فلم يُسمّعه.
 *
 * وكلُّ هذا **بأفضل جهد**: الحضور سُجّل فعلاً في قاعدة البيانات، فتعثّرُ
 * الجدول بعده لا يجوز أن يُفشل تسجيلَ الحضور — كما في إشعارات الغياب.
 */

/** هل سُمّع هذا المسار في الجلسة؟ علامةٌ أو مقدارٌ يدلّ عليه */
const recited = (portion) => {
  if (!portion) return false;
  if (typeof portion.grade === 'number') return true;
  return String(portion.amount || '').trim().length > 0;
};

/** نفس اليوم؟ — السجلّات تُخزَّن بتاريخٍ مُطبَّع فتكفي المطابقة باليوم */
const sameDay = (a, b) => {
  if (!a || !b) return false;
  const x = new Date(a);
  const y = new Date(b);
  return x.getUTCFullYear() === y.getUTCFullYear() &&
    x.getUTCMonth() === y.getUTCMonth() &&
    x.getUTCDate() === y.getUTCDate();
};

/**
 * تقديمُ جدول طالبٍ واحد بحسب ما جرى في جلسةٍ واحدة.
 *
 * @param {Object} args
 * @param {ObjectId} args.institute
 * @param {ObjectId|string} args.student
 * @param {Date} args.date يوم الجلسة
 * @param {string} args.status present|absent|late|excused
 * @param {Object} args.session ما سُجّل في الجلسة: { memorization, review }
 * @returns {Promise<{advanced:number, redistributed:number}>}
 */
async function applySessionToPlan({
  institute,
  student,
  date,
  status,
  session
} = {}) {
  const docs = await PlanProgress.find({
    institute,
    student,
    isActive: true
  });
  return advanceDocs(docs, { date, status, session });
}

/** تقديمُ جداولَ جاهزةٍ في اليد — قلبُ العمل، مجرّداً عن جلبها */
async function advanceDocs(docs, { date, status, session } = {}) {
  if (docs.length === 0) return { advanced: 0, redistributed: 0 };

  const present = status === 'present' || status === 'late';
  let advanced = 0;
  let redistributed = 0;

  for (const doc of docs) {
    const track = doc.track === 'review' ? 'review' : 'memorize';
    const portion = track === 'review'
      ? session?.review
      : session?.memorization;

    // لقاءُ هذا اليوم إن كان قد سُجّل قبلُ، وإلا فأوّلُ لقاءٍ لم يقع بعد.
    // والبحثُ باليوم أوّلاً هو ما يجعل التصحيح تصحيحاً لا خطوةً جديدة.
    let item = doc.items.find((i) => sameDay(i.sessionDate, date));
    if (!item) item = doc.items.find((i) => i.status === 'pending');
    if (!item) continue;

    const before = item.status;
    item.sessionDate = date;
    // حاضرٌ سمّع هذا المسار ← منجَز. وغائبٌ، أو حاضرٌ لم يُسمّعه ← غياب
    // في هذا المسار وحده، فتعود صفحاتُه إلى ما بقي من لقاءات.
    item.status = present && recited(portion) ? 'done' : 'absent';
    if (item.status === 'absent') {
      item.score = null;
    } else if (typeof portion?.grade === 'number') {
      // والعلامةُ تُنقَل إلى اللقاء: بطاقاتُ اللقاءات تعرضها، وكانت
      // تبقى خاليةً لأن الطريق الوحيد إليها كان تعديلَ اللقاء يدوياً —
      // فيضع الشيخ العلامة في كشف الحضور ولا يراها في بطاقتها
      item.score = portion.grade;
    }
    item.doneAt = new Date();
    if (before !== item.status) advanced += 1;

    // ولا يُعاد التوزيع إلا في الجدول الكمّي: الجدول المدَويّ عددُ
    // لقاءاته تابعٌ للمادّة، فمن غاب فيه انزاح ولم تُرفع كميّته
    if ((doc.config || {}).mode === 'quantity') {
      // **ويُمرَّر الإعدادُ كلُّه لا حقولٌ منتقاة** — كما في `rebalance`.
      // فانتقاءُ `firstPage` و`lastPage` يُسقط `sequence` و`unitKind`
      // و`direction`: يُبنى لجدولِ المراجعة المُدارِ على وعاءٍ تسلسلٌ
      // آخرُ غيرُ الذي أُسند، ويُقسَم بالصفحات ما قُسّم بالآيات. وهذا
      // هو المسارُ المطروق: يقع في كلّ تسجيل حضورٍ لا في التعديل وحده.
      const { changed } = redistribute(doc.items, doc.config);
      redistributed += changed;
    }

    await doc.save();
  }

  return { advanced, redistributed };
}

/**
 * تقديمُ جداول جلسةٍ كاملة.
 *
 * الجداول تُجلَب دفعةً واحدة بـ`$in` لا طالباً طالباً: هذا يجري في
 * المسار المنتظَر لتسجيل الحضور، والحلقةُ ثلاثون طالباً — فثلاثون
 * استعلاماً تُبطئ كلَّ حفظٍ بقدر عدد أهلها. والحفظ يبقى لكل وثيقةٍ على
 * حدة (كلٌّ تغيّرت وحدها)، وتعثّرُ طالبٍ لا يُفشل البقيّة.
 *
 * @param {Array} records سجلّات الحضور كما وصلت من الشاشة
 */
async function applySessionToPlans({ institute, date, groupId, records = [] } = {}) {
  if (records.length === 0) return { advanced: 0, redistributed: 0 };
  /**
   * **وحلقةُ الجلسة شرطٌ يُفحَص هاهنا لا في جوف الحلقة.**
   *
   * فالترتيبُ كلُّه مبنيٌّ عليها، و`effectivePerTrack` يردّ النداءَ
   * بفقدها. ولو تُرك الردُّ لموضعه في المجرى لوقع داخل `Promise.all`
   * فأسقط الدفعةَ كلَّها من حيث وُضع لئلّا يُسقِط تعثّرُ طالبٍ غيرَه —
   * وهي ليست زلّةَ طالبٍ في بياناته بل نقصٌ في النداء كلِّه، فيُفحَص
   * مرّةً قبل أن يُقسَم العملُ على الطلاب.
   */
  if (!groupId) {
    throw new Error('applySessionToPlans: لا تُقدَّم الجداول بلا حلقةٍ للجلسة');
  }

  const docs = await PlanProgress.find({
    institute,
    student: { $in: records.map((r) => r.studentId) },
    isActive: true
  });

  const planOf = await plansOf(docs);
  const byStudent = new Map();
  for (const doc of docs) {
    const key = String(doc.student);
    if (!byStudent.has(key)) byStudent.set(key, []);
    byStudent.get(key).push(doc);
  }

  // ثم يمضي الطلاب معاً لا واحداً بعد واحد: لكلٍّ وثائقُه فلا يتزاحمون،
  // والحفظُ المتسلسل يجعل زمنَ حفظ الحضور بقدر عدد أهل الحلقة. وكلُّ
  // طالبٍ في `try` خاصّته فلا يُفشل تعثّرُه البقيّة.
  const outcomes = await Promise.all(records.map(async (record) => {
    const all = byStudent.get(String(record.studentId));
    if (!all || all.length === 0) return { advanced: 0, redistributed: 0 };

    /**
     * **ولا يُقدَّم إلّا ما ينطبق عليه في هذه الجلسة.**
     *
     * كانت جداولُه كلُّها تُقدَّم: الفرديةُ وخطةُ حلقته وخطةُ حلقته
     * الأخرى وخطةُ الدار. فمن كان في حلقتين عُلّم في الثانية لقاءٌ لم
     * يقع — **إنجازٌ لم يُنجزه أو غيابٌ لم يغبه** — لأنّه حضر الأولى.
     * ومن له فرديةٌ تُخصِّصه مضى معها جدولُ خطة حلقته بمادّةٍ لم
     * يسمّعها، ثمّ يُقرأ تقريرُه فيه ما لم يكن.
     *
     * فيُقدَّم أَولاها بالقاعدة نفسِها التي يُملي بها الكشفُ المقرَّر
     * (`planPriority`) — فلا يُملى من خطّةٍ ويُعلَّم في أخرى.
     */
    const picked = effectivePerTrack(all, planOf, groupId);
    const mine = Object.values(picked).map((e) => e.doc);
    if (mine.length === 0) return { advanced: 0, redistributed: 0 };
    try {
      return await advanceDocs(mine, {
        date,
        status: record.status,
        session: {
          memorization: record.memorization,
          review: record.review
        }
      });
    } catch (error) {
      logger.error('Plan advance failed for a student', {
        student: String(record.studentId),
        error: error.message
      });
      return { advanced: 0, redistributed: 0 };
    }
  }));

  return outcomes.reduce(
    (sum, o) => ({
      advanced: sum.advanced + o.advanced,
      redistributed: sum.redistributed + o.redistributed
    }),
    { advanced: 0, redistributed: 0 }
  );
}

module.exports = { applySessionToPlan, applySessionToPlans, sameDay };
