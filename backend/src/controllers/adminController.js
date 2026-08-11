const mongoose = require('mongoose');
const User = require('../models/User');
const Institute = require('../models/Institute');
const Recitation = require('../models/Recitation');
const Certificate = require('../models/Certificate');
const PlatformSettings = require('../models/PlatformSettings');
const { notify } = require('../utils/notify');
const logger = require('../utils/logger');

/**
 * لوحة تحكم مطوّر التطبيق (Platform Admin)
 * كل هذه المسارات محمية بـ requirePlatformAdmin — لمطوّري المنصة فقط.
 */

// @desc    نظرة عامة على المنصة كاملة
// @route   GET /api/admin/overview
exports.getOverview = async (req, res) => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [
      institutesCount,
      totalUsers,
      students,
      teachers,
      newUsersThisWeek,
      completedRecitations,
      scheduledRecitations,
      certificates,
      suspendedInstitutes
    ] = await Promise.all([
      Institute.countDocuments({ isActive: true }),
      User.countDocuments({ isActive: true }),
      User.countDocuments({ 'memberships.role': 'student', isActive: true }),
      User.countDocuments({ 'memberships.role': 'teacher', isActive: true }),
      User.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
      Recitation.countDocuments({ status: 'completed' }),
      Recitation.countDocuments({ status: { $in: ['scheduled', 'rescheduled'] } }),
      Certificate.countDocuments({}),
      Institute.countDocuments({ 'subscription.status': 'suspended' })
    ]);

    res.status(200).json({
      success: true,
      data: {
        institutes: institutesCount,
        suspendedInstitutes,
        totalUsers,
        students,
        teachers,
        newUsersThisWeek,
        completedRecitations,
        scheduledRecitations,
        certificates
      }
    });
  } catch (error) {
    logger.error('Error in admin getOverview:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الإحصائيات' });
  }
};

// @desc    قائمة كل الدور مع الاشتراكات وأعداد الأعضاء
// @route   GET /api/admin/institutes
exports.getInstitutes = async (req, res) => {
  try {
    const LIMIT = 200;
    const [total, institutes] = await Promise.all([
      Institute.countDocuments({}),
      Institute.find({})
        .populate('owner', 'name phoneNumber')
        .sort({ createdAt: -1 })
        .limit(LIMIT)
        .lean()
    ]);

    // أعداد الأعضاء لكل دار بعملية تجميع واحدة (عبر سجل العضويات)
    const counts = await User.aggregate([
      { $match: { isActive: true, 'memberships.0': { $exists: true } } },
      { $unwind: '$memberships' },
      { $group: { _id: '$memberships.institute', count: { $sum: 1 } } }
    ]);
    const countMap = Object.fromEntries(counts.map((c) => [c._id.toString(), c.count]));

    // عدد الطلاب النشِطين لكل دار — أساس الفوترة بالطالب
    const studentCounts = await User.aggregate([
      { $match: { isActive: true, 'memberships.0': { $exists: true } } },
      { $unwind: '$memberships' },
      { $match: { 'memberships.role': 'student' } },
      { $group: { _id: '$memberships.institute', count: { $sum: 1 } } }
    ]);
    const studentMap = Object.fromEntries(
      studentCounts.map((c) => [c._id.toString(), c.count])
    );

    // أسعار الباقات لحساب الفاتورة التقديرية لكل دار
    const settings = await PlatformSettings.get();

    const data = institutes.map((inst) => {
      const students = studentMap[inst._id.toString()] || 0;
      const quotes = {};
      for (const key of ['monthly', 'semiannual', 'yearly']) {
        const per = settings.pricing?.[key]?.pricePerStudent || 0;
        quotes[key] = Math.max(per * students, settings.minimumCharge || 0);
      }
      return {
        ...inst,
        membersCount: countMap[inst._id.toString()] || 0,
        studentsCount: students,
        quotes,
        currency: settings.pricing?.monthly?.currency || 'ILS'
      };
    });

    res.status(200).json({
      success: true,
      count: data.length,
      total,
      hasMore: total > data.length,
      data
    });
  } catch (error) {
    logger.error('Error in admin getInstitutes:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الدور' });
  }
};

// @desc    إنشاء حساب مباشرة بدون رمز تحقق
// @route   POST /api/admin/users
exports.createUser = async (req, res) => {
  try {
    const { name, phoneNumber, role, instituteId, password } = req.body;

    const existing = await User.findOne({ phoneNumber });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'هذا الرقم مسجل بالفعل'
      });
    }

    if (instituteId) {
      const institute = await Institute.findById(instituteId);
      if (!institute) {
        return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
      }
    }

    let user;
    try {
      user = await User.create({
        name: name.trim(),
        phoneNumber,
        // كلمة سر اختيارية: بها يدخل المستخدم مباشرة، وبدونها يدخل
        // برقمه ورمز تحقق يصله بالرسائل ثم يعيّن كلمة سره بنفسه
        ...(password ? { password } : {}),
        role: role || 'student',
        institute: instituteId || null,
        memberships: instituteId
          ? [{ institute: instituteId, role: role || 'student', group: null }]
          : [],
        isPhoneVerified: true,
        createdBy: req.user._id
      });
    } catch (error) {
      // سباق طلبين متزامنين لنفس الرقم — الفهرس الفريد يحسمه
      if (error.code === 11000) {
        return res.status(400).json({
          success: false,
          message: 'هذا الرقم مسجل بالفعل'
        });
      }
      throw error;
    }

    logger.info(`Platform admin ${req.user.phoneNumber} created user ${phoneNumber}`);

    res.status(201).json({
      success: true,
      message: password
        ? 'تم إنشاء الحساب — يدخل برقم هاتفه وكلمة السر التي عيّنتها'
        : 'تم إنشاء الحساب — يدخل برقم هاتفه ورمز التحقق ثم يعيّن كلمة سره',
      data: {
        id: user._id,
        name: user.name,
        phoneNumber: user.phoneNumber,
        role: user.role,
        institute: user.institute,
        hasPassword: !!password
      }
    });
  } catch (error) {
    logger.error('Error in admin createUser:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إنشاء الحساب' });
  }
};

// @desc    إرسال إشعار عام: للجميع، لدار محددة، أو لدور محدد
// @route   POST /api/admin/broadcast
exports.broadcast = async (req, res) => {
  try {
    const { title, message, target, instituteId, role } = req.body;

    const query = { isActive: true };
    if (target === 'institute') {
      if (!instituteId) {
        return res.status(400).json({ success: false, message: 'حدد الدار المستهدفة' });
      }
      query['memberships.institute'] = instituteId;
    } else if (target === 'role') {
      if (!role) {
        return res.status(400).json({ success: false, message: 'حدد الدور المستهدف' });
      }
      query['memberships.role'] = role;
    }
    // target === 'all' → بدون فلترة إضافية

    const recipients = await User.find(query).select('_id').lean();

    if (recipients.length === 0) {
      return res.status(400).json({ success: false, message: 'لا يوجد مستلمون مطابقون' });
    }

    await notify({
      recipient: recipients.map((r) => r._id),
      sender: req.user._id,
      type: 'general',
      title: title.trim(),
      message: message.trim(),
      data: { broadcast: true }
    });

    logger.info(`Platform admin broadcast to ${recipients.length} users (target: ${target})`);

    res.status(200).json({
      success: true,
      message: `تم إرسال الإشعار إلى ${recipients.length} مستخدماً`,
      data: { recipients: recipients.length }
    });
  } catch (error) {
    logger.error('Error in admin broadcast:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إرسال الإشعار' });
  }
};

// @desc    تحديث اشتراك دار (خطة، حالة، تاريخ انتهاء، ملاحظات)
// @route   PUT /api/admin/institutes/:id/subscription
exports.setSubscription = async (req, res) => {
  try {
    const { plan, status, expiresAt, notes, monthlyFee } = req.body;

    const institute = await Institute.findById(req.params.id);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    if (plan) institute.subscription.plan = plan;
    if (status) institute.subscription.status = status;
    if (expiresAt !== undefined) {
      institute.subscription.expiresAt = expiresAt ? new Date(expiresAt) : null;
    }
    if (notes !== undefined) institute.subscription.notes = notes;
    if (monthlyFee !== undefined) {
      institute.subscription.monthlyFee = Math.max(0, Number(monthlyFee) || 0);
    }

    await institute.save();

    // إشعار مدير الدار بتغيّر الرسوم/الاشتراك
    if (institute.owner) {
      const feeText = institute.subscription.monthlyFee > 0
        ? `رسوم شهرية ${institute.subscription.monthlyFee}`
        : 'مجانية';
      notify({
        recipient: institute.owner,
        sender: req.user._id,
        type: 'general',
        title: 'تحديث اشتراك الدار',
        message: `تم تحديث اشتراك دار «${institute.name}»: ${feeText}`,
        data: { instituteId: institute._id.toString() }
      }).catch(() => {});
    }

    logger.info(`Platform admin updated subscription for institute ${institute._id}: ` +
      `${institute.subscription.plan}/${institute.subscription.status}`);

    res.status(200).json({
      success: true,
      message: 'تم تحديث اشتراك الدار',
      data: {
        id: institute._id,
        name: institute.name,
        subscription: institute.subscription
      }
    });
  } catch (error) {
    logger.error('Error in admin setSubscription:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الاشتراك' });
  }
};

// @desc    قائمة طلبات إنشاء الدور المعلّقة
// @route   GET /api/admin/institutes/pending
// @access  Platform Admin
exports.getPendingInstitutes = async (req, res) => {
  try {
    const pending = await Institute.find({ approvalStatus: 'pending' })
      .populate('requestedBy', 'name phoneNumber')
      .sort({ createdAt: -1 })
      .limit(100);

    res.status(200).json({
      success: true,
      data: pending.map((i) => ({
        id: i._id,
        name: i.name,
        description: i.description,
        createdAt: i.createdAt,
        requestedBy: i.requestedBy
          ? { name: i.requestedBy.name, phoneNumber: i.requestedBy.phoneNumber }
          : null
      }))
    });
  } catch (error) {
    logger.error('Error in getPendingInstitutes:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الطلبات' });
  }
};

// @desc    الموافقة على إنشاء دار
// @route   POST /api/admin/institutes/:id/approve
// @access  Platform Admin
exports.approveInstitute = async (req, res) => {
  try {
    const institute = await Institute.findById(req.params.id);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }
    institute.approvalStatus = 'approved';
    institute.isActive = true;

    // فترة تجريبية مجانية تبدأ لحظة الموافقة (٧ أيام افتراضياً).
    // لا نمنحها إن كانت الدار على باقة مدفوعة/معفاة أصلاً.
    const settings = await PlatformSettings.get();
    const plan = institute.subscription?.plan;
    if (!plan || plan === 'trial') {
      const now = new Date();
      institute.subscription.plan = 'trial';
      institute.subscription.status = 'active';
      institute.subscription.startedAt = now;
      institute.subscription.expiresAt =
        new Date(now.getTime() + settings.trialDays * 24 * 60 * 60 * 1000);
      institute.subscription.graceUntil = null;
      institute.subscription.expiryNoticeSentAt = null;
      institute.subscription.suspendReason = null;
    }

    await institute.save();

    if (institute.requestedBy) {
      const trialNote = institute.subscription.plan === 'trial'
        ? ` — لديك فترة تجريبية مجانية ${settings.trialDays} أيام`
        : '';
      notify({
        recipient: institute.requestedBy,
        sender: req.user._id,
        type: 'general',
        title: 'تمت الموافقة على دارك',
        message: `تمت الموافقة على دار «${institute.name}»${trialNote}`,
        data: { instituteId: institute._id.toString() }
      }).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: 'تمت الموافقة على الدار',
      data: institute.subscriptionSummary()
    });
  } catch (error) {
    logger.error('Error in approveInstitute:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في الموافقة' });
  }
};

// @desc    رفض إنشاء دار (يفصل المُنشئ فيعود لشاشة الإعداد)
// @route   POST /api/admin/institutes/:id/reject
// @access  Platform Admin
exports.rejectInstitute = async (req, res) => {
  try {
    const { reason } = req.body;
    const institute = await Institute.findById(req.params.id);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }
    institute.approvalStatus = 'rejected';
    institute.isActive = false;
    if (reason) institute.rejectionReason = reason;
    await institute.save();

    // فصل المُنشئ عن الدار المرفوضة كي يعود لشاشة الإعداد
    if (institute.requestedBy) {
      const creator = await User.findById(institute.requestedBy);
      if (creator) {
        creator.memberships = creator.memberships.filter(
          (m) => m.institute.toString() !== institute._id.toString()
        );
        if (creator.institute &&
            creator.institute.toString() === institute._id.toString()) {
          const next = creator.memberships[0] || null;
          creator.setActiveMembership(next);
        }
        await creator.save();
      }
      notify({
        recipient: institute.requestedBy,
        sender: req.user._id,
        type: 'general',
        title: 'رُفض طلب إنشاء الدار',
        message: reason
          ? `رُفض طلب دار «${institute.name}»: ${reason}`
          : `رُفض طلب إنشاء دار «${institute.name}»`,
        data: { instituteId: institute._id.toString() }
      }).catch(() => {});
    }

    res.status(200).json({ success: true, message: 'تم رفض الطلب' });
  } catch (error) {
    logger.error('Error in rejectInstitute:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في الرفض' });
  }
};
