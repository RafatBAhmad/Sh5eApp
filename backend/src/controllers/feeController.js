const User = require('../models/User');
const Institute = require('../models/Institute');
const FeePayment = require('../models/FeePayment');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');
const { scopedStudentIds, canViewStudent } = require('../utils/studentScope');
const { zonedNow, DEFAULT_TZ } = require('../utils/zonedTime');
const {
  isValidMonth, dueCutoff, monthState, todayOf
} = require('../utils/feePeriod');

/**
 * **رسومُ الطلاب — من دفع، ومن لم يدفع، وكم بقي.**
 *
 * «الطالبُ يدفع للشيخ، فيفتح التطبيقَ عند اسمه ويكبس زرَّ دفع الرسوم.
 * ويظهر للشيخ من لم يدفع ومن دفع وكم باقٍ، ومن هم المتأخّرون.»
 */

/** إعدادُ الرسوم مقروءاً بافتراضاته — فوثيقةٌ قديمةٌ لا تحمله */
const feeSettingsOf = (institute) => {
  const f = (institute && institute.settings && institute.settings.studentFee) || {};
  return {
    enabled: f.enabled === true,
    amount: Math.max(0, Number(f.amount) || 0),
    currency: f.currency || '',
    dueDay: Math.min(31, Math.max(1, Math.trunc(Number(f.dueDay)) || 5))
  };
};

/**
 * **المستحقُّ على طالبٍ بعينه.**
 *
 * `feeAmount` في عضويته يَسبق رسمَ الدار: `null` يعني «رسمَ الدار»،
 * و`0` يعني **معفى**. وهما غيران — والمعفى لا يُعَدّ متأخّراً ولا
 * يدخل في «كم باقٍ».
 */
const dueFor = (membership, settings) => {
  const own = membership && membership.feeAmount;
  if (own === 0) return 0;
  if (typeof own === 'number' && own > 0) return own;
  return settings.amount;
};

/** أعضاءُ الدار الطلابُ الذين يراهم هذا المستخدم */
const scopedStudents = async (req) => {
  const scope = await scopedStudentIds(req);
  const q = User.memberQuery(req.user.institute, 'student');
  if (!scope.all) {
    if (!scope.ids || scope.ids.length === 0) return [];
    q._id = { $in: scope.ids };
  }
  return User.find(q).select('name phoneNumber memberships parentId').lean();
};

/** عضويةُ الطالب في هذه الدار — تُقرأ من وثيقةٍ `lean()` */
const membershipIn = (student, instituteId) =>
  (student.memberships || []).find(
    (m) => m.institute && m.institute.toString() === instituteId.toString()
  );

// @desc    حالُ الرسوم لشهرٍ بعينه — لكلِّ طالبٍ في نطاق من يسأل
// @route   GET /api/fees/status?year=&month=
// @access  Private (الشيخُ لحلقاته، والإدارةُ للدار)
exports.getStatus = async (req, res) => {
  try {
    const institute = await Institute.findById(req.user.institute).lean();
    const settings = feeSettingsOf(institute);

    // **واليومُ يُقرأ بتقويم الدار لا بلحظة الخادم.** فالخادمُ على
    // UTC، ولو قيس الاستحقاقُ به لَصار الطالبُ متأخّراً قبل أن يَطلع
    // يومُه عند أهله — أو بقي غيرَ متأخّرٍ بعد أن غاب.
    const now = todayOf(
      zonedNow(new Date(), institute?.settings?.timezone || DEFAULT_TZ).ymd
    );
    const year = Number(req.query.year) || now.getUTCFullYear();
    const month = Number(req.query.month) || now.getUTCMonth() + 1;
    if (!isValidMonth(year, month)) {
      return res.status(400).json({ success: false, message: 'شهر غير صحيح' });
    }

    const students = await scopedStudents(req);
    const ids = students.map((s) => s._id);
    const payments = await FeePayment.find({
      institute: req.user.institute,
      student: { $in: ids },
      year,
      month
    }).select('student amount').lean();

    // **وتُجمَع دفعاتُ الشهر ولا تُستبدَل**: من دفع نصفَه ثمّ أتمّه له صفّان
    const paidBy = new Map();
    for (const p of payments) {
      const k = p.student.toString();
      paidBy.set(k, (paidBy.get(k) || 0) + (Number(p.amount) || 0));
    }

    const cutoff = dueCutoff(year, month, settings.dueDay);
    const rows = students.map((s) => {
      const due = dueFor(membershipIn(s, req.user.institute), settings);
      const paid = paidBy.get(s._id.toString()) || 0;
      const { state, remaining } = monthState({ due, paid, cutoff, now });
      return {
        student: { id: s._id, name: s.name },
        due, paid, remaining, state
      };
    });

    const counted = rows.filter((r) => r.state !== 'exempt');
    res.status(200).json({
      success: true,
      data: {
        year, month, settings,
        rows,
        summary: {
          students: counted.length,
          exempt: rows.length - counted.length,
          paid: counted.filter((r) => r.state === 'paid').length,
          late: counted.filter((r) => r.state === 'late').length,
          // **والمحصَّلُ ما قُبض فعلاً، والباقي ما لم يُقبَض** — ولا
          // يُحسَب المعفى في واحدٍ منهما
          collected: Math.round(counted.reduce((a, r) => a + r.paid, 0) * 100) / 100,
          remaining: Math.round(counted.reduce((a, r) => a + r.remaining, 0) * 100) / 100,
          expected: Math.round(counted.reduce((a, r) => a + r.due, 0) * 100) / 100
        }
      }
    });
  } catch (error) {
    logger.error('Error in getStatus (fees):', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب حال الرسوم' });
  }
};

// @desc    تسجيلُ دفعة — «يفتح عند اسمه ويكبس زرّ دفع الرسوم»
// @route   POST /api/fees/pay
// @access  Private (super_admin, admin, teacher لطلابه)
exports.pay = async (req, res) => {
  try {
    const { studentId, amount, note } = req.body;
    const institute = await Institute.findById(req.user.institute).lean();
    const settings = feeSettingsOf(institute);
    if (!settings.enabled) {
      return res.status(400).json({
        success: false,
        message: 'رسومُ الطلاب غير مُفعَّلة في إعدادات الدار'
      });
    }

    // **والنطاقُ يُفحَص**: الشيخُ يقبض من طلابه لا من طلاب غيره
    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرّح' });
    }
    const student = await User.findOne({
      _id: studentId,
      ...User.memberQuery(req.user.institute)
    }).select('memberships').lean();
    if (!student) {
      return res.status(404).json({ success: false, message: 'الطالب غير موجود في الدار' });
    }

    // **واليومُ يُقرأ بتقويم الدار لا بلحظة الخادم.** فالخادمُ على
    // UTC، ولو قيس الاستحقاقُ به لَصار الطالبُ متأخّراً قبل أن يَطلع
    // يومُه عند أهله — أو بقي غيرَ متأخّرٍ بعد أن غاب.
    const now = todayOf(
      zonedNow(new Date(), institute?.settings?.timezone || DEFAULT_TZ).ymd
    );
    const year = Number(req.body.year) || now.getUTCFullYear();
    const month = Number(req.body.month) || now.getUTCMonth() + 1;
    if (!isValidMonth(year, month)) {
      return res.status(400).json({ success: false, message: 'شهر غير صحيح' });
    }

    // المبلغُ: ما كُتب، وإلّا الباقي على الطالب في هذا الشهر
    const due = dueFor(membershipIn(student, req.user.institute), settings);
    let value = Number(amount);
    if (amount === undefined || amount === null || amount === '') {
      const prior = await FeePayment.aggregate([
        {
          $match: {
            institute: req.user.institute,
            student: student._id,
            year,
            month
          }
        },
        { $group: { _id: null, sum: { $sum: '$amount' } } }
      ]);
      value = Math.max(0, due - ((prior[0] && prior[0].sum) || 0));
    }
    if (!Number.isFinite(value) || value <= 0) {
      return res.status(400).json({
        success: false,
        message: 'المبلغ يجب أن يكون أكبر من صفر'
      });
    }

    const payment = await FeePayment.create({
      institute: req.user.institute,
      student: studentId,
      year,
      month,
      amount: Math.round(value * 100) / 100,
      currency: settings.currency,
      recordedBy: req.user._id,
      note: String(note || '').slice(0, 200)
    });

    res.status(201).json({
      success: true,
      message: 'سُجّلت الدفعة',
      data: { payment }
    });
  } catch (error) {
    logger.error('Error in pay (fees):', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر تسجيل الدفعة' });
  }
};

// @desc    حذفُ دفعة — خطأٌ في القبض يُصحَّح
// @route   DELETE /api/fees/:id
// @access  Private (super_admin, admin)
//
// **وللإدارة وحدَها**: مالٌ قُبض باليد، فلا يُمحى أثرُه بيد كلِّ من
// يقبض. والشيخُ يُسجّل ويُراجِع الإدارةَ إن أخطأ.
exports.remove = async (req, res) => {
  try {
    const { deletedCount } = await FeePayment.deleteOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (deletedCount === 0) {
      return res.status(404).json({ success: false, message: 'الدفعة غير موجودة' });
    }
    res.status(200).json({ success: true, message: 'حُذفت الدفعة' });
  } catch (error) {
    logger.error('Error in remove (fees):', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر حذف الدفعة' });
  }
};

// @desc    تذكيرُ المتأخّرين — إشعارٌ للطالب ولوليّه
// @route   POST /api/fees/remind
// @access  Private (super_admin, admin)
exports.remind = async (req, res) => {
  try {
    const institute = await Institute.findById(req.user.institute).lean();
    const settings = feeSettingsOf(institute);
    if (!settings.enabled) {
      return res.status(400).json({
        success: false,
        message: 'رسومُ الطلاب غير مُفعَّلة في إعدادات الدار'
      });
    }

    // **واليومُ يُقرأ بتقويم الدار لا بلحظة الخادم.** فالخادمُ على
    // UTC، ولو قيس الاستحقاقُ به لَصار الطالبُ متأخّراً قبل أن يَطلع
    // يومُه عند أهله — أو بقي غيرَ متأخّرٍ بعد أن غاب.
    const now = todayOf(
      zonedNow(new Date(), institute?.settings?.timezone || DEFAULT_TZ).ymd
    );
    const year = Number(req.body.year) || now.getUTCFullYear();
    const month = Number(req.body.month) || now.getUTCMonth() + 1;
    if (!isValidMonth(year, month)) {
      return res.status(400).json({ success: false, message: 'شهر غير صحيح' });
    }

    const students = await scopedStudents(req);
    const payments = await FeePayment.find({
      institute: req.user.institute,
      year,
      month
    }).select('student amount').lean();
    const paidBy = new Map();
    for (const p of payments) {
      const k = p.student.toString();
      paidBy.set(k, (paidBy.get(k) || 0) + (Number(p.amount) || 0));
    }

    const cutoff = dueCutoff(year, month, settings.dueDay);
    // ومن اختِيروا بأعيانهم يُذكَّرون وحدَهم، وإلّا فكلُّ متأخّر
    const picked = Array.isArray(req.body.studentIds)
      ? new Set(req.body.studentIds.map(String))
      : null;

    const late = students.filter((s) => {
      if (picked && !picked.has(s._id.toString())) return false;
      const due = dueFor(membershipIn(s, req.user.institute), settings);
      const paid = paidBy.get(s._id.toString()) || 0;
      return monthState({ due, paid, cutoff, now }).state === 'late';
    });

    if (late.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'لا متأخّرين في هذا الشهر',
        data: { reminded: 0 }
      });
    }

    const unit = settings.currency ? ` ${settings.currency}` : '';
    await Promise.all(late.map(async (s) => {
      const due = dueFor(membershipIn(s, req.user.institute), settings);
      const remaining = Math.max(0, due - (paidBy.get(s._id.toString()) || 0));
      // **ووليُّ الأمر يُذكَّر مع ابنه**: هو الذي يدفع
      const to = [s._id];
      if (s.parentId) to.push(s.parentId);
      await notify({
        recipient: to,
        sender: req.user._id,
        type: 'fee_reminder',
        title: 'تذكيرٌ برسوم الدار',
        message: `بقي من رسوم شهر ${month}/${year}: ${remaining}${unit}`,
        data: { studentId: s._id, year, month },
        expiresInHours: 24 * 14
      });
    }));

    res.status(200).json({
      success: true,
      message: `أُرسل التذكيرُ إلى ${late.length}`,
      data: { reminded: late.length }
    });
  } catch (error) {
    logger.error('Error in remind (fees):', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر إرسال التذكير' });
  }
};

// @desc    ضبطُ إعداد الرسوم
// @route   PUT /api/fees/settings
// @access  Private (super_admin, admin)
exports.updateSettings = async (req, res) => {
  try {
    const { enabled, amount, currency, dueDay } = req.body;
    const institute = await Institute.findById(req.user.institute);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }
    const cur = feeSettingsOf(institute.toObject());
    institute.settings.studentFee = {
      enabled: enabled === undefined ? cur.enabled : enabled === true,
      amount: amount === undefined ? cur.amount : Math.max(0, Number(amount) || 0),
      currency: currency === undefined
        ? cur.currency
        : String(currency).trim().slice(0, 12),
      dueDay: dueDay === undefined
        ? cur.dueDay
        : Math.min(31, Math.max(1, Math.trunc(Number(dueDay)) || 5))
    };
    await institute.save();
    res.status(200).json({
      success: true,
      message: 'حُفظ إعداد الرسوم',
      data: { settings: feeSettingsOf(institute.toObject()) }
    });
  } catch (error) {
    logger.error('Error in updateSettings (fees):', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر حفظ الإعداد' });
  }
};

// @desc    رسمُ طالبٍ بعينه — إعفاءٌ أو مبلغٌ يخالف رسمَ الدار
// @route   PUT /api/fees/student/:id
// @access  Private (super_admin, admin)
exports.setStudentFee = async (req, res) => {
  try {
    const { amount } = req.body;
    // `null` يعني «رسمَ الدار»، و`0` يعني معفى
    const value = amount === null || amount === undefined || amount === ''
      ? null
      : Math.max(0, Number(amount) || 0);
    if (value !== null && !Number.isFinite(value)) {
      return res.status(400).json({ success: false, message: 'مبلغ غير صحيح' });
    }

    const { modifiedCount } = await User.updateOne(
      { _id: req.params.id, 'memberships.institute': req.user.institute },
      { $set: { 'memberships.$.feeAmount': value } }
    );
    if (modifiedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'العضو غير موجود في الدار'
      });
    }
    res.status(200).json({
      success: true,
      message: value === null
        ? 'رجع إلى رسم الدار'
        : (value === 0 ? 'أُعفي من الرسوم' : 'حُفظ رسمُه الخاصّ')
    });
  } catch (error) {
    logger.error('Error in setStudentFee:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر حفظ الرسم' });
  }
};

module.exports.feeSettingsOf = feeSettingsOf;
module.exports.dueFor = dueFor;
