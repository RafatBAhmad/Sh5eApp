const Certificate = require('../models/Certificate');
const Institute = require('../models/Institute');
const PrintOrder = require('../models/PrintOrder');
const Recitation = require('../models/Recitation');
const User = require('../models/User');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');
const { sardStatus, BLOCK } = require('../utils/sardPlan');

/**
 * درع الإتقان: عند إتمام سرد كل خمسة أجزاء يُجهَّز للطالب درع.
 *
 * الدرع يُطلب من مطبعة الدار كما تُطلب الشهادة — فلا مسار جديد للطباعة،
 * ولا يُطلب مرتين للعدد نفسه (نتحقق من درعٍ سابق بالعدد ذاته).
 *
 * ملاحظة على المعيار: العبرة بما **سُرد** لا بما حُفظ. الحفظ وحده لا
 * يستحق درعاً في نظام الدار: الدرع على الكتلة المسرودة كاملةً.
 */

/** الأجزاء المسرودة فعلاً = عدد كتل السرد المنجزة × ٥ */
const sardedParts = (status) =>
  (status.milestones || []).filter(
    (m) => m.type === 'block_review' && m.completed
  ).length * BLOCK;

/**
 * يُصدر الدرع المستحق (إن استُحقّ) بعد سرد ناجح.
 *
 * @param {Object} args
 * @param {Object} args.student وثيقة الطالب (أو ما يحمل _id واسمه)
 * @param {ObjectId} args.instituteId
 * @param {ObjectId} args.recitationId جلسة السرد التي استُحقّ بها
 * @param {ObjectId} args.requestedBy من سجّل النتيجة
 * @returns {Promise<number|null>} عدد أجزاء الدرع، أو null إن لم يُستحقّ
 */
async function issueShieldIfDue({ student, instituteId, recitationId, requestedBy }) {
  try {
    const studentId = student._id || student;

    // ما حفظه (تسميعاً وقبل الانضمام) وما سرده — منهما تُعرف المحطات
    const [user, reviews] = await Promise.all([
      User.findById(studentId).select('name memberships').lean(),
      Recitation.find({
        student: studentId,
        institute: instituteId,
        status: 'completed',
        kind: { $in: ['block_review', 'cumulative_review'] }
      }).select('kind reviewRange').lean()
    ]);
    if (!user) return null;

    const membership = (user.memberships || []).find(
      (m) => m.institute?.toString() === instituteId.toString()
    );
    const prior = (membership?.priorMemorization?.parts || []).map(Number);

    const passed = await Recitation.find({
      student: studentId,
      institute: instituteId,
      status: 'completed',
      kind: 'memorization'
    }).select('parts').lean();

    const memorizedParts = [
      ...new Set([
        ...prior,
        ...passed.flatMap((r) => (r.parts || []).map((p) => p.partNumber))
      ])
    ];

    const status = sardStatus({
      memorizedParts,
      reviews: reviews.map((r) => ({
        kind: r.kind,
        from: r.reviewRange?.from,
        to: r.reviewRange?.to
      }))
    });

    const parts = sardedParts(status);
    if (parts < BLOCK) return null;

    // درعٌ لهذا العدد صدر من قبل؟ لا نكرّره
    const existing = await Certificate.findOne({
      student: studentId,
      institute: instituteId,
      kind: 'shield',
      awardParts: parts
    }).select('_id');
    if (existing) return null;

    const certificate = await Certificate.create({
      student: studentId,
      institute: instituteId,
      recitation: recitationId,
      certificateNumber: `SHIELD-${parts}-${Date.now()}-${String(studentId).slice(-6)}`,
      kind: 'shield',
      awardParts: parts,
      partsCompleted: [],
      status: 'requested',
      notes: `درع إتقان ${parts} أجزاء`
    });

    // مطبعة الدار — إن لم تكن مرتبطة تبقى الشهادة مطلوبةً بلا طلب طباعة
    const institute = await Institute.findById(instituteId).select('press name').lean();
    if (institute?.press) {
      await PrintOrder.create({
        press: institute.press,
        institute: instituteId,
        certificate: certificate._id,
        requestedBy,
        notes: `درع إتقان ${parts} أجزاء — ${user.name}`
      });
    }

    // إخبار الطالب وإدارة الدار
    const managers = await User.find(
      User.memberQuery(instituteId, ['super_admin', 'admin'])
    ).select('_id').lean();

    await notify({
      recipient: [studentId, ...managers.map((m) => m._id)],
      sender: requestedBy,
      type: 'certificate_ready',
      title: `درع إتقان ${parts} أجزاء`,
      message: institute?.press
        ? `أتمّ ${user.name} سرد ${parts} أجزاء — أُرسل طلب الدرع إلى المطبعة`
        : `أتمّ ${user.name} سرد ${parts} أجزاء — يستحق درعاً (اربط مطبعة الدار لإرسال الطلب)`,
      data: { certificateId: certificate._id.toString() }
    });

    logger.info(`Shield issued: ${parts} parts for ${studentId}`);
    return parts;
  } catch (error) {
    // الدرع مكافأة تابعة — لا يُفشل تسجيل نتيجة السرد
    logger.error('issueShieldIfDue failed', { error: error.message });
    return null;
  }
}

module.exports = { issueShieldIfDue, sardedParts };
