const mongoose = require('mongoose');
const Certificate = require('../models/Certificate');
const Institute = require('../models/Institute');
const PrintOrder = require('../models/PrintOrder');
const Recitation = require('../models/Recitation');
const User = require('../models/User');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');
const { normalizeParts } = require('../utils/quran');
const {
  sardStatus,
  priorSardReviews,
  memorizationDirection,
  BLOCK
} = require('../utils/sardPlan');

/**
 * درع الإتقان: عند إتمام سرد كل خمسة أجزاء يُجهَّز للطالب درع.
 *
 * الدرع يُطلب من مطبعة الدار كما تُطلب الشهادة — فلا مسار جديد للطباعة،
 * ولا يُطلب مرتين للعدد نفسه (نتحقق من درعٍ سابق بالعدد ذاته).
 *
 * ملاحظة على المعيار: العبرة بما **سُرد** لا بما حُفظ. الحفظ وحده لا
 * يستحق درعاً في نظام الدار: الدرع على الكتلة المسرودة كاملةً.
 */

/** كتل السرد المنجزة بترتيب إنجازها */
const sardedBlocks = (status) =>
  (status.milestones || []).filter(
    (m) => m.type === 'block_review' && m.completed
  );

/** الأجزاء المسرودة فعلاً = عدد كتل السرد المنجزة × ٥ */
const sardedParts = (status) => sardedBlocks(status).length * BLOCK;

/**
 * أجزاء درعٍ بعدد [parts]: الكتل الأولى في ترتيب السرد.
 *
 * الدرع لا يُنقش عليه عددٌ مجرّد بل مدى: «من الجزء ٢٦ إلى الجزء ٣٠».
 * فالطالب النازل يبدأ من آخر المصحف، وقول «خمسة أجزاء» وحده لا يُعرِّف
 * المطبعة أيَّ خمسة تنقش.
 *
 * @returns {{from:number, to:number, juz:number[]}|null}
 */
function shieldCoverage(status, parts) {
  const blocks = sardedBlocks(status).slice(0, parts / BLOCK);
  if (blocks.length === 0) return null;

  const juz = [];
  for (const b of blocks) {
    for (let n = b.from; n <= b.to; n += 1) juz.push(n);
  }
  juz.sort((a, b) => a - b);
  return { from: juz[0], to: juz[juz.length - 1], juz };
}

/** «درع إتقان ٥ أجزاء — من الجزء ٢٦ إلى الجزء ٣٠» */
const shieldLabel = (parts, coverage) =>
  coverage
    ? `درع إتقان ${parts} أجزاء — من الجزء ${coverage.from} إلى الجزء ${coverage.to}`
    : `درع إتقان ${parts} أجزاء`;

/**
 * يُصدر الدروع المستحقة (إن استُحقّت) بعد سرد ناجح.
 *
 * تُصدر كل المحطات الفائتة لا الأخيرة وحدها: من سرد عشرة أجزاء ولم يُصدر
 * له درع الخمسة (لأن جلسته سبقت هذه الميزة) يستحقّ الدرعين معاً.
 *
 * @param {Object} args
 * @param {Object} args.student وثيقة الطالب (أو ما يحمل _id واسمه)
 * @param {ObjectId} args.instituteId
 * @param {ObjectId} args.recitationId جلسة السرد التي استُحقّ بها
 * @param {ObjectId} args.requestedBy من سجّل النتيجة
 * @returns {Promise<number[]>} أعداد أجزاء الدروع التي أُصدرت الآن
 */
/**
 * حال مسار السرد لطالبٍ في دار: ما حفظه وما سرده ومحطاته.
 * @returns {Promise<{user:Object, status:Object}|null>}
 */
async function studentSardStatus(studentId, instituteId) {
  // ما حفظه (تسميعاً وقبل الانضمام) وما سرده — منهما تُعرف المحطات
  const [user, reviews, passed] = await Promise.all([
    User.findById(studentId).select('name memberships').lean(),
    Recitation.find({
      student: studentId,
      institute: instituteId,
      status: 'completed',
      kind: { $in: ['block_review', 'cumulative_review'] }
    }).select('kind reviewRange').lean(),
    Recitation.find({
      student: studentId,
      institute: instituteId,
      status: 'completed',
      kind: 'memorization'
    }).select('parts').lean()
  ]);
  if (!user) return null;

  const membership = (user.memberships || []).find(
    (m) => m.institute?.toString() === instituteId.toString()
  );
  const prior = (membership?.priorMemorization?.parts || []).map(Number);

  // ما سُرد فهو محفوظ بالضرورة — لا يسرد المرء ما لم يحفظ. نضمّه إلى
  // المحفوظ كي لا يضيع الدرع على من سُجّل سرده ولم يُسجَّل حفظه السابق
  const reviewed = reviews.flatMap((r) => {
    const from = Number(r.reviewRange?.from);
    const to = Number(r.reviewRange?.to);
    if (!from || !to || to < from) return [];
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });

  const memorizedParts = [
    ...new Set([
      ...prior,
      ...passed.flatMap((r) => (r.parts || []).map((p) => p.partNumber)),
      ...reviewed
    ])
  ];

  // ما سرده قبل الانضمام محطاتٌ منجزة كذلك — يستحق درعها كمن سردها هنا
  const priorSarded = (membership?.priorSard?.parts || []).map(Number);

  const status = sardStatus({
    memorizedParts,
    reviews: [
      ...priorSardReviews(priorSarded, memorizationDirection(memorizedParts)),
      ...reviews.map((r) => ({
        kind: r.kind,
        from: r.reviewRange?.from,
        to: r.reviewRange?.to
      }))
    ]
  });

  return { user, status };
}

async function issueShieldIfDue({ student, instituteId, recitationId, requestedBy }) {
  try {
    const studentId = student._id || student;

    const current = await studentSardStatus(studentId, instituteId);
    if (!current) return [];
    const { user, status } = current;

    const parts = sardedParts(status);
    if (parts < BLOCK) return [];

    // كل المحطات حتى ما بلغه — لا الأخيرة وحدها
    const milestones = [];
    for (let p = BLOCK; p <= parts; p += BLOCK) milestones.push(p);

    // ما صدر من قبل لا يُكرَّر
    const issuedBefore = await Certificate.find({
      student: studentId,
      institute: instituteId,
      kind: 'shield',
      awardParts: { $in: milestones }
    }).select('awardParts').lean();
    const already = new Set(issuedBefore.map((c) => c.awardParts));

    const due = milestones.filter((p) => !already.has(p));
    if (due.length === 0) return [];

    const [institute, managers] = await Promise.all([
      Institute.findById(instituteId).select('press name').lean(),
      User.find(User.memberQuery(instituteId, ['super_admin', 'admin']))
        .select('_id').lean()
    ]);

    // طلب الطباعة يلزمه طالبٌ للطلب — وقد لا يكون ثمّة مسجِّل (كالاستدراك)
    const requester = requestedBy || managers[0]?._id || null;

    const issued = [];
    for (const p of due) {
      // كل محطة على حدة: تعثّر العاشرة لا يمحو أن الخامسة صدرت فعلاً،
      // وإلا أبلغنا المدير بعددٍ أقل مما في القاعدة
      try {
        // مدى الدرع: أيُّ أجزاءٍ سُردت — لا عددها المجرّد
        const coverage = shieldCoverage(status, p);
        const label = shieldLabel(p, coverage);

        const certificate = await Certificate.create({
          student: studentId,
          institute: instituteId,
          recitation: recitationId,
          certificateNumber: `SHIELD-${p}-${Date.now()}-${String(studentId).slice(-6)}`,
          kind: 'shield',
          awardParts: p,
          awardRange: coverage
            ? { from: coverage.from, to: coverage.to }
            : undefined,
          partsCompleted: normalizeParts(coverage?.juz || []),
          status: 'requested',
          notes: label
        });
        issued.push(p);
        logger.info(`Shield issued: ${label} for ${studentId}`);

        // مطبعة الدار — إن لم تكن مرتبطة تبقى الشهادة مطلوبةً بلا طلب طباعة.
        // وفشل الطلب لا يُلغي الدرع: يبقى مطلوباً في الشهادات
        let sentToPress = false;
        if (institute?.press && requester) {
          try {
            await PrintOrder.create({
              press: institute.press,
              institute: instituteId,
              certificate: certificate._id,
              requestedBy: requester,
              notes: `${label} — ${user.name}`
            });
            sentToPress = true;
          } catch (error) {
            logger.error('Shield print order failed', { error: error.message });
          }
        }

        await notify({
          recipient: [studentId, ...managers.map((m) => m._id)],
          sender: requester,
          type: 'certificate_ready',
          title: label,
          message: sentToPress
            ? `أتمّ ${user.name} سرد ${p} أجزاء${coverage ? ` (${coverage.from}–${coverage.to})` : ''} — أُرسل طلب الدرع إلى المطبعة`
            : `أتمّ ${user.name} سرد ${p} أجزاء${coverage ? ` (${coverage.from}–${coverage.to})` : ''} — يستحق درعاً (اربط مطبعة الدار لإرسال الطلب)`,
          data: { certificateId: certificate._id.toString() }
        });
      } catch (error) {
        logger.error(`Shield ${p} failed for ${studentId}`, { error: error.message });
      }
    }

    return issued;
  } catch (error) {
    // الدرع مكافأة تابعة — لا يُفشل تسجيل نتيجة السرد
    logger.error('issueShieldIfDue failed', { error: error.message });
    return [];
  }
}

/**
 * إكمال مدى الدروع التي صدرت بعددٍ مجرّد بلا أجزاء.
 *
 * أوّل الدروع صدر يحمل «٥ أجزاء» ولا يقول أيَّها، فبلغت المطبعة طلباتٌ
 * لا تُعرَف. نحسب المدى من سرد صاحبه ونُثبته في الدرع وفي طلب طباعته.
 *
 * @returns {Promise<number>} عدد ما أُصلح
 */
async function repairShieldRanges({ instituteId } = {}) {
  const query = {
    kind: 'shield',
    awardParts: { $gt: 0 },
    $or: [
      { 'awardRange.from': null },
      { 'awardRange.from': { $exists: false } }
    ]
  };
  if (instituteId) query.institute = instituteId;

  const stale = await Certificate.find(query)
    .select('student institute awardParts')
    .limit(1000);

  let fixed = 0;
  for (const cert of stale) {
    try {
      const current = await studentSardStatus(cert.student, cert.institute);
      if (!current) continue;
      const coverage = shieldCoverage(current.status, cert.awardParts);
      if (!coverage) continue;

      const label = shieldLabel(cert.awardParts, coverage);
      cert.awardRange = { from: coverage.from, to: coverage.to };
      cert.partsCompleted = normalizeParts(coverage.juz);
      cert.notes = label;
      await cert.save();

      await PrintOrder.updateMany(
        { certificate: cert._id },
        { notes: `${label} — ${current.user.name}` }
      );
      fixed += 1;
    } catch (error) {
      logger.error('Shield range repair failed', { error: error.message });
    }
  }

  if (fixed > 0) logger.info(`Shield ranges repaired: ${fixed}`);
  return fixed;
}

/**
 * استدراك الدروع الفائتة.
 *
 * الجلسات التي سُجّلت نتائجها قبل هذه الميزة لم يُصدر لها درع، وأصحابها
 * يستحقّونه. نمرّ على كل من له سردٌ ناجح فنُصدر ما فاته — والإصدار لا
 * يتكرّر، فالمرور آمنٌ ولو أُعيد. ونُكمل في المرور نفسه مدى ما صدر ناقصاً.
 *
 * @param {Object} [args]
 * @param {ObjectId} [args.instituteId] قصر الاستدراك على دارٍ بعينها
 * @returns {Promise<{students: number, shields: number, repaired: number}>}
 */
async function backfillShields({ instituteId } = {}) {
  const match = {
    status: 'completed',
    kind: { $in: ['block_review', 'cumulative_review'] }
  };
  // التجميع لا يُحوّل الأنواع كما تفعل find: المعرّف نصّاً لا يطابق ObjectId
  if (instituteId) {
    match.institute = new mongoose.Types.ObjectId(String(instituteId));
  }

  // آخر جلسة سرد لكل (طالب، دار) — إليها يُنسب الدرع
  const pairs = await Recitation.aggregate([
    { $match: match },
    { $sort: { createdAt: 1 } },
    {
      $group: {
        _id: { student: '$student', institute: '$institute' },
        recitation: { $last: '$_id' }
      }
    }
  ]);

  let shields = 0;
  let students = 0;
  for (const pair of pairs) {
    // بلا مسجِّل: يتولّى الإصدار نسبة الطلب إلى إدارة الدار
    const issued = await issueShieldIfDue({
      student: pair._id.student,
      instituteId: pair._id.institute,
      recitationId: pair.recitation,
      requestedBy: null
    });
    if (issued.length > 0) {
      students += 1;
      shields += issued.length;
    }
  }

  // ما صدر ناقص المدى يُكمَل في المرور نفسه
  const repaired = await repairShieldRanges({ instituteId });

  if (shields > 0) {
    logger.info(`Shield backfill: ${shields} shields for ${students} students`);
  }
  return { students, shields, repaired };
}

/**
 * الاستدراك الشامل مرّةً واحدة في عمر المنصّة.
 *
 * الميزة أُضيفت بعد أن سُجّلت جلسات سردٍ ناجحة، فيلزم مرورٌ واحد يُنصف
 * أصحابها. أمّا تكراره في كل إقلاع فمسحٌ لكل السجلات بلا طائل: ما بعده
 * يلتقطه تسجيل النتيجة نفسه، وما شذّ يلتقطه زرّ المدير.
 */
async function runShieldBackfillOnce() {
  const PlatformSettings = require('../models/PlatformSettings');

  // إكمال المدى يجري في كل إقلاع: استعلامٌ واحد يعود فارغاً متى استقام كل
  // شيء، وبه يُصلَح ما صدر ناقصاً قبل هذا التحديث
  const repaired = await repairShieldRanges();

  const settings = await PlatformSettings.get();
  if (settings.shieldBackfillAt) return { students: 0, shields: 0, repaired };

  const result = await backfillShields();
  settings.shieldBackfillAt = new Date();
  await settings.save();

  logger.info(
    `Shield backfill (one-time): ${result.shields} shields for ${result.students} students`
  );
  return result;
}

module.exports = {
  issueShieldIfDue,
  backfillShields,
  repairShieldRanges,
  runShieldBackfillOnce,
  shieldCoverage,
  sardedParts
};
