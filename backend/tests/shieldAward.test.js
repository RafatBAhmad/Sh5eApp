const mongoose = require('mongoose');
const { createInstituteFixture } = require('./helpers');
const Certificate = require('../src/models/Certificate');
const Recitation = require('../src/models/Recitation');
const User = require('../src/models/User');
const {
  issueShieldIfDue,
  backfillShields,
  repairShieldRanges
} = require('../src/services/shieldAward');

/**
 * درع الإتقان: **درعٌ لكل كتلةٍ خماسية سُردت** يحمل مداها هي، ويُستدرك
 * لمن سرد قبل الميزة.
 *
 * كان يُصدر بالعدد التراكمي: من سرد ١–٥ ثم ٦–١٠ ناله «٥ أجزاء ١–٥»
 * و«١٠ أجزاء ١–١٠» — فيُنقش على الثاني ما نُقش على الأول، وينتظر الشيخ
 * درع الكتلة التي سمعها فيجد درعاً يبدأ من الجزء الأول.
 */

let fixture;

/** يجعل الطالب حافظاً لأجزاء بعينها قبل انضمامه */
async function setPriorMemorization(studentId, instituteId, parts) {
  await User.updateOne(
    { _id: studentId, 'memberships.institute': instituteId },
    { $set: { 'memberships.$.priorMemorization': { parts, note: '', recordedAt: new Date() } } }
  );
}

/** جلسة سرد ناجحة مكتملة (كما تُسجَّل نتيجتها) */
function completedReview({ student, teacher, institute, from, to, kind = 'block_review' }) {
  return Recitation.create({
    student,
    teacher,
    supervisor: teacher,
    institute,
    kind,
    reviewRange: { from, to },
    scheduledDate: new Date(),
    scheduledTime: '10:00',
    status: 'completed',
    result: { passed: true, grade: 'excellent', score: 95, completedAt: new Date() }
  });
}

beforeEach(async () => {
  fixture = await createInstituteFixture();
});

describe('درع الإتقان', () => {
  test('يُصدر درع خمسة أجزاء بعد سرد كتلة كاملة', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    // حفظه نازل: من الجزء 30 إلى 16
    await setPriorMemorization(
      fixture.student.id,
      instituteId,
      Array.from({ length: 15 }, (_, i) => 16 + i)
    );

    const recitation = await completedReview({
      student: fixture.student.id,
      teacher: fixture.teacher.id,
      institute: instituteId,
      from: 26,
      to: 30
    });

    const issued = await issueShieldIfDue({
      student: fixture.student.id,
      instituteId,
      recitationId: recitation._id,
      requestedBy: fixture.owner.id
    });

    expect(issued).toEqual([{ from: 26, to: 30 }]);

    const shields = await Certificate.find({ kind: 'shield' }).lean();
    expect(shields).toHaveLength(1);
    expect(shields[0].awardParts).toBe(5);
    expect(shields[0].status).toBe('requested');
    // المدى لا العدد المجرّد: النازل خمسته ٢٦–٣٠ لا ١–٥
    expect(shields[0].awardRange).toMatchObject({ from: 26, to: 30 });
    expect(shields[0].partsCompleted.map((p) => p.partNumber))
      .toEqual([26, 27, 28, 29, 30]);
    expect(shields[0].notes).toContain('من الجزء 26 إلى الجزء 30');
  });

  test('لا يُكرَّر درعٌ صدر لنفس الكتلة', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    await setPriorMemorization(
      fixture.student.id,
      instituteId,
      Array.from({ length: 15 }, (_, i) => 16 + i)
    );
    const recitation = await completedReview({
      student: fixture.student.id,
      teacher: fixture.teacher.id,
      institute: instituteId,
      from: 26,
      to: 30
    });

    const args = {
      student: fixture.student.id,
      instituteId,
      recitationId: recitation._id,
      requestedBy: fixture.owner.id
    };
    await issueShieldIfDue(args);
    const second = await issueShieldIfDue(args);

    expect(second).toEqual([]);
    expect(await Certificate.countDocuments({ kind: 'shield' })).toBe(1);
  });

  test('السرد وحده يكفي ولو لم يُسجَّل الحفظ السابق', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    // لا priorMemorization ولا تسميع حفظ — جلسة سرد فحسب
    const recitation = await completedReview({
      student: fixture.student.id,
      teacher: fixture.teacher.id,
      institute: instituteId,
      from: 26,
      to: 30
    });

    const issued = await issueShieldIfDue({
      student: fixture.student.id,
      instituteId,
      recitationId: recitation._id,
      requestedBy: fixture.owner.id
    });

    expect(issued).toEqual([{ from: 26, to: 30 }]);
  });

  test('العضو في دارين يستحق درع كلٍّ منهما', async () => {
    // نضمن بناء الفهارس قبل الاعتماد عليها (بناؤها في الخلفية عادةً)
    await Certificate.syncIndexes();
    const instituteId = fixture.institute._id || fixture.institute.id;
    const other = new mongoose.Types.ObjectId();

    const shield = (institute, suffix) => ({
      student: fixture.student.id,
      institute,
      recitation: new mongoose.Types.ObjectId(),
      certificateNumber: `SHIELD-5-${suffix}`,
      kind: 'shield',
      awardParts: 5,
      awardRange: { from: 1, to: 5 },
      status: 'requested'
    });

    await Certificate.create(shield(instituteId, 'a'));
    // الفهرس الفريد يشمل الدار، فلا يمنع درع الدار الأخرى
    await expect(Certificate.create(shield(other, 'b'))).resolves.toBeDefined();
    expect(await Certificate.countDocuments({ kind: 'shield' })).toBe(2);
  });

  test('يستحق درع ما سرده قبل الانضمام', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    const parts = Array.from({ length: 10 }, (_, i) => i + 1);

    // حفظ عشرة أجزاء وسردها في حلقته قبل التطبيق — لا جلسة له هنا
    await User.updateOne(
      { _id: fixture.student.id, 'memberships.institute': instituteId },
      {
        $set: {
          'memberships.$.priorMemorization': { parts, note: '', recordedAt: new Date() },
          'memberships.$.priorSard': { parts, note: '', recordedAt: new Date() }
        }
      }
    );

    const issued = await issueShieldIfDue({
      student: fixture.student.id,
      instituteId,
      recitationId: new mongoose.Types.ObjectId(),
      requestedBy: fixture.owner.id
    });

    // كتلتان مسرودتان = درعان، لكلٍّ كتلتُه هي
    expect(issued).toEqual([{ from: 1, to: 5 }, { from: 6, to: 10 }]);
    const shields = (await Certificate.find({ kind: 'shield' }).lean())
      .sort((a, b) => a.awardRange.from - b.awardRange.from);
    expect(shields.map((c) => c.awardParts)).toEqual([5, 5]);
    expect(shields[0].awardRange).toMatchObject({ from: 1, to: 5 });
    expect(shields[1].awardRange).toMatchObject({ from: 6, to: 10 });
  });

  // العطب الذي أبلغت عنه الدار: سمع الشيخ كتلة ٦–١٠ فوجد درعَي
  // «٥ أجزاء ١–٥» و«١٠ أجزاء ١–١٠» — ولا درعَ للكتلة التي سمعها
  test('كتلتان متتاليتان = درعان بمدَييهما لا درعٌ يبتلعهما', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    await setPriorMemorization(
      fixture.student.id,
      instituteId,
      Array.from({ length: 10 }, (_, i) => i + 1)
    );

    for (const [from, to] of [[1, 5], [6, 10]]) {
      await completedReview({
        student: fixture.student.id,
        teacher: fixture.teacher.id,
        institute: instituteId,
        from,
        to
      });
    }

    const issued = await issueShieldIfDue({
      student: fixture.student.id,
      instituteId,
      recitationId: new mongoose.Types.ObjectId(),
      requestedBy: fixture.owner.id
    });
    expect(issued).toEqual([{ from: 1, to: 5 }, { from: 6, to: 10 }]);

    const shields = (await Certificate.find({ kind: 'shield' }).lean())
      .sort((a, b) => a.awardRange.from - b.awardRange.from);
    expect(shields).toHaveLength(2);
    expect(shields.map((c) => c.awardParts)).toEqual([5, 5]);
    expect(shields[1].awardRange).toMatchObject({ from: 6, to: 10 });
    expect(shields[1].notes).toContain('من الجزء 6 إلى الجزء 10');
    // ولا درعَ عشرةٍ يبدأ من الجزء الأول
    expect(shields.some((c) => c.awardParts === 10)).toBe(false);
  });

  // كتلٌ متفرّقة: كان الدرع العاشر يدّعي «١ إلى ١٥» وفيها ٦–١٠ لم تُسرد
  test('الكتل المتفرّقة لكلٍّ درعُها ولا يُدّعى ما لم يُسرد', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    await setPriorMemorization(
      fixture.student.id,
      instituteId,
      Array.from({ length: 15 }, (_, i) => i + 1)
    );

    for (const [from, to] of [[1, 5], [11, 15]]) {
      await completedReview({
        student: fixture.student.id,
        teacher: fixture.teacher.id,
        institute: instituteId,
        from,
        to
      });
    }

    await issueShieldIfDue({
      student: fixture.student.id,
      instituteId,
      recitationId: new mongoose.Types.ObjectId(),
      requestedBy: fixture.owner.id
    });

    const ranges = (await Certificate.find({ kind: 'shield' }).lean())
      .map((c) => `${c.awardRange.from}-${c.awardRange.to}`)
      .sort();
    expect(ranges).toEqual(['1-5', '11-15']);
  });

  // دروع التراث تبقى، ولا تمنع الكتلة درعَها
  test('درعٌ قديم يبتلع كتلتين لا يمنع الكتلة الثانية درعَها', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    await setPriorMemorization(
      fixture.student.id,
      instituteId,
      Array.from({ length: 10 }, (_, i) => i + 1)
    );
    for (const [from, to] of [[1, 5], [6, 10]]) {
      await completedReview({
        student: fixture.student.id,
        teacher: fixture.teacher.id,
        institute: instituteId,
        from,
        to
      });
    }

    // ما صدر بالنظام القديم: درعا ٥ (١–٥) و١٠ (١–١٠)
    await Certificate.create({
      student: fixture.student.id,
      institute: instituteId,
      recitation: new mongoose.Types.ObjectId(),
      certificateNumber: 'SHIELD-5-legacy',
      kind: 'shield',
      awardParts: 5,
      awardRange: { from: 1, to: 5 },
      status: 'requested'
    });
    await Certificate.create({
      student: fixture.student.id,
      institute: instituteId,
      recitation: new mongoose.Types.ObjectId(),
      certificateNumber: 'SHIELD-10-legacy',
      kind: 'shield',
      awardParts: 10,
      awardRange: { from: 1, to: 10 },
      status: 'requested'
    });

    const issued = await issueShieldIfDue({
      student: fixture.student.id,
      instituteId,
      recitationId: new mongoose.Types.ObjectId(),
      requestedBy: fixture.owner.id
    });

    // الأولى نالت درعها فلا تُعاد، والثانية تناله الآن
    expect(issued).toEqual([{ from: 6, to: 10 }]);
  });

  test('لا درع قبل إتمام كتلة السرد', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    await setPriorMemorization(fixture.student.id, instituteId, [1, 2, 3, 4, 5]);

    const issued = await issueShieldIfDue({
      student: fixture.student.id,
      instituteId,
      recitationId: null,
      requestedBy: fixture.owner.id
    });

    expect(issued).toEqual([]);
    expect(await Certificate.countDocuments({ kind: 'shield' })).toBe(0);
  });

  test('الاستدراك يُصدر دروع الجلسات السابقة ولا يكرّرها', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    await setPriorMemorization(
      fixture.student.id,
      instituteId,
      Array.from({ length: 15 }, (_, i) => 16 + i)
    );
    await completedReview({
      student: fixture.student.id,
      teacher: fixture.teacher.id,
      institute: instituteId,
      from: 26,
      to: 30
    });

    const first = await backfillShields({ instituteId });
    expect(first).toEqual({ students: 1, shields: 1, repaired: 0 });

    // المرور ثانيةً لا يُصدر شيئاً
    const second = await backfillShields({ instituteId });
    expect(second).toEqual({ students: 0, shields: 0, repaired: 0 });
    expect(await Certificate.countDocuments({ kind: 'shield' })).toBe(1);
  });

  test('يُصدر الكتل الفائتة كلها لا الأخيرة وحدها', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    await setPriorMemorization(
      fixture.student.id,
      instituteId,
      Array.from({ length: 15 }, (_, i) => 16 + i)
    );
    // سرد كتلتين قبل إضافة الميزة: 26–30 و21–25
    await completedReview({
      student: fixture.student.id,
      teacher: fixture.teacher.id,
      institute: instituteId,
      from: 26,
      to: 30
    });
    await completedReview({
      student: fixture.student.id,
      teacher: fixture.teacher.id,
      institute: instituteId,
      from: 21,
      to: 25
    });

    const result = await backfillShields({ instituteId });
    expect(result.shields).toBe(2);

    const shields = (await Certificate.find({ kind: 'shield' }).lean())
      .sort((a, b) => b.awardRange.from - a.awardRange.from);
    // درعان خماسيّان: كتلة النازل الأولى ٢٦–٣٠ ثم ٢١–٢٥ — ولا درعَ
    // «عشرة أجزاء ٢١–٣٠» يبتلعهما
    expect(shields.map((c) => c.awardParts)).toEqual([5, 5]);
    expect(shields[0].awardRange).toMatchObject({ from: 26, to: 30 });
    expect(shields[1].awardRange).toMatchObject({ from: 21, to: 25 });
  });

  test('يُكمل مدى درعٍ صدر بعددٍ مجرّد', async () => {
    const instituteId = fixture.institute._id || fixture.institute.id;
    await completedReview({
      student: fixture.student.id,
      teacher: fixture.teacher.id,
      institute: instituteId,
      from: 26,
      to: 30
    });

    // درعٌ قديم بلا مدى (كما صدر قبل هذا التحديث)
    const old = await Certificate.create({
      student: fixture.student.id,
      institute: instituteId,
      recitation: new mongoose.Types.ObjectId(),
      certificateNumber: 'SHIELD-5-legacy',
      kind: 'shield',
      awardParts: 5,
      status: 'requested',
      notes: 'درع إتقان 5 أجزاء'
    });

    const fixed = await repairShieldRanges({ instituteId });
    expect(fixed).toBe(1);

    const updated = await Certificate.findById(old._id).lean();
    expect(updated.awardRange).toMatchObject({ from: 26, to: 30 });
    expect(updated.partsCompleted).toHaveLength(5);
    expect(updated.notes).toContain('من الجزء 26 إلى الجزء 30');

    // ولا يُعاد إصلاح ما استقام
    expect(await repairShieldRanges({ instituteId })).toBe(0);
  });
});

/**
 * عنوان المكرمة كما تقرؤه المطبعة.
 *
 * «١ جزء» لا تقول للناقش أيَّ جزءٍ ينقش — والرقم هو المقصود لا العدد.
 */
describe('عنوان الشهادة للمطبعة', () => {
  const cert = (parts) => new Certificate({
    student: new mongoose.Types.ObjectId(),
    institute: new mongoose.Types.ObjectId(),
    certificateNumber: 'CERT-TEST',
    partsCompleted: parts.map((n) => ({ partNumber: n }))
  });

  it('names the single juz, not the count', () => {
    expect(cert([15]).title).toBe('شهادة إتمام الجزء 15');
  });

  it('shortens contiguous juz into a range', () => {
    expect(cert([14, 15, 16]).title)
      .toBe('شهادة إتمام الأجزاء من 14 إلى 16');
  });

  it('lists scattered juz by their numbers', () => {
    expect(cert([5, 12, 30]).title).toBe('شهادة إتمام الأجزاء 5، 12، 30');
  });

  it('sorts before deciding, so order of entry does not matter', () => {
    expect(cert([16, 14, 15]).title)
      .toBe('شهادة إتمام الأجزاء من 14 إلى 16');
  });

  it('falls back when no juz is recorded', () => {
    expect(cert([]).title).toBe('شهادة تسميع');
  });

  // الدرع يذكر مداه — وقد كان يذكر عدده وحده
  it('keeps naming the shield range', () => {
    const shield = new Certificate({
      student: new mongoose.Types.ObjectId(),
      institute: new mongoose.Types.ObjectId(),
      certificateNumber: 'CERT-SHIELD',
      kind: 'shield',
      awardParts: 5,
      awardRange: { from: 26, to: 30 }
    });
    expect(shield.title).toContain('من الجزء 26 إلى الجزء 30');
  });
});
