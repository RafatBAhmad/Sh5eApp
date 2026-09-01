const Certificate = require('../models/Certificate');
const Recitation = require('../models/Recitation');
const logger = require('../utils/logger');

/**
 * استدراك شهادات التسميع الفائتة.
 *
 * الدرع له زرُّ استدراكه، والشهادة لا — وعلّتُهما واحدة: جلساتٌ نجحت
 * قبل أن تُنشأ الشهادةُ تلقائياً، أو تعثّر إنشاؤها، فبقي صاحبها بلا
 * شهادةٍ وهو يستحقّها ولا سبيل إلى إصدارها إلا بتعديل النتيجة — أي
 * بالعبث بالسجلّ لأجل ورقة.
 *
 * **وما حُذف عمداً لا يُبعث**: الشهادة تُحذف اليوم حين تصدر خطأً، فلو
 * أعادها الاستدراك لعاد الخطأ مع كل كبسة. والفرق بينهما `
 * certificateRequestedAt`: يُثبَّت يوم تُنشأ الشهادة ولا يُمسح عند
 * حذفها. فمن كان له تاريخٌ ولا شهادة فقد حُذفت شهادته قصداً، ومن لا
 * تاريخ له لم تُنشأ له قطّ.
 */
async function backfillCertificates({ instituteId } = {}) {
  const query = {
    status: 'completed',
    'result.passed': true,
    // السرد مراجعةٌ لمحفوظ سابق فلا شهادة له — كما في تسجيل النتيجة
    kind: 'memorization',
    archived: { $ne: true },
    // لم تُنشأ لها شهادة قطّ (والحقل غائبٌ في السجلات القديمة)
    certificateRequestedAt: null
  };
  if (instituteId) query.institute = instituteId;

  const candidates = await Recitation.find(query)
    .select('_id student institute parts')
    .limit(2000)
    .lean();
  if (candidates.length === 0) return { certificates: 0, students: 0 };

  // حصانةٌ ثانية: شهادةٌ قائمة لجلسةٍ فقدت تاريخها لا تُكرَّر
  const existing = await Certificate.find({
    recitation: { $in: candidates.map((r) => r._id) }
  }).select('recitation').lean();
  const has = new Set(existing.map((c) => c.recitation.toString()));

  let certificates = 0;
  const students = new Set();

  for (const recitation of candidates) {
    if (has.has(recitation._id.toString())) continue;
    try {
      const number =
        `CERT-${Date.now()}-${String(recitation.student).slice(-6)}`;
      await Certificate.create({
        student: recitation.student,
        institute: recitation.institute,
        recitation: recitation._id,
        certificateNumber: number,
        partsCompleted: recitation.parts || [],
        status: 'requested'
      });
      // ويُختم سجلُّ الجلسة بما جرى، فلا يُستدرك مرّتين
      await Recitation.updateOne(
        { _id: recitation._id },
        {
          certificateRequested: true,
          certificateRequestedAt: new Date(),
          certificateStatus: 'requested'
        }
      );
      certificates += 1;
      students.add(String(recitation.student));
    } catch (error) {
      // جلسةٌ تعثّرت لا تمنع بقيّة الجلسات
      logger.error(`Certificate backfill failed for ${recitation._id}`, {
        error: error.message
      });
    }
  }

  if (certificates > 0) {
    logger.info(
      `Certificate backfill: ${certificates} for ${students.size} students`
    );
  }
  return { certificates, students: students.size };
}

module.exports = { backfillCertificates };
