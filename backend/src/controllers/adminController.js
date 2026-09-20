const mongoose = require('mongoose');
const User = require('../models/User');
const Institute = require('../models/Institute');
const Recitation = require('../models/Recitation');
const Certificate = require('../models/Certificate');
const PlatformSettings = require('../models/PlatformSettings');
const RefreshToken = require('../models/RefreshToken');
const TrustedDevice = require('../models/TrustedDevice');
const { notify } = require('../utils/notify');
const { isPlatformAdmin } = require('../utils/platformAdmin');
const { deleteAccount: deleteAccountData } = require('../services/accountDeletion');
const { syncGeneralRoomAsync } = require('../services/chatRooms');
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

    // عدد الطلاب وحدهم — للعرض فقط (الفوترة على كل الأعضاء)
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

    const minimum = settings.minimumCharge || 0;

    const data = institutes.map((inst) => {
      const students = studentMap[inst._id.toString()] || 0;
      const members = countMap[inst._id.toString()] || 0;
      // فاتورة كل باقة: الأعضاء × سعر العضو شهرياً × أشهر الباقة (بحدٍّ أدنى)
      const quotes = {};
      for (const key of ['monthly', 'semiannual', 'yearly']) {
        const per = settings.pricing?.[key]?.pricePerMember || 0;
        const months = PlatformSettings.PLAN_MONTHS[key];
        const raw = per * members * months;
        quotes[key] = {
          pricePerMember: per,
          members,
          months,
          total: Math.max(raw, minimum),
          minimumApplied: raw < minimum,
          currency: settings.pricing?.[key]?.currency || 'ILS',
          label: settings.pricing?.[key]?.label || key,
          enabled: settings.pricing?.[key]?.enabled !== false
        };
      }
      return {
        ...inst,
        membersCount: countMap[inst._id.toString()] || 0,
        studentsCount: students,
        quotes,
        minimumCharge: minimum,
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
    const card = (i) => ({
      id: i._id,
      name: i.name,
      description: i.description,
      createdAt: i.createdAt,
      approvalStatus: i.approvalStatus,
      rejectionReason: i.rejectionReason || '',
      // ومتى بُتّ فيه — للمردود وحده: المعلَّقُ لم يُبتّ فيه بعد، فلا
      // يُكتب له تاريخُ بتٍّ يُقرأ على غير وجهه. و`updatedAt` بديلٌ
      // لِما رُدَّ قبل أن يُكتب `rejectedAt`
      decidedAt: i.approvalStatus === 'rejected'
        ? (i.rejectedAt || i.updatedAt || null)
        : null,
      requestedBy: i.requestedBy
        ? { name: i.requestedBy.name, phoneNumber: i.requestedBy.phoneNumber }
        : null
    });

    /**
     * **والمردودُ يخرج من الطابور إلى سجلّ.**
     *
     * كان يُردّ الطلبُ فيختفي أثرُه من اللوحة: لا يُعرَف من رُدَّ ولا
     * متى ولا بأيّ سبب، ولا يُراجَع الردُّ إن تبيّن أنّه في غير موضعه.
     * وصاحبُه يُخبَر بالردّ، فمن حقّ الإدارة أن ترى ما أخبرَته به.
     */
    const [pending, rejected] = await Promise.all([
      Institute.find({ approvalStatus: 'pending' })
        .populate('requestedBy', 'name phoneNumber')
        .sort({ createdAt: -1 })
        .limit(100),
      Institute.find({ approvalStatus: 'rejected' })
        .populate('requestedBy', 'name phoneNumber')
        // بلحظة الردّ لا بآخر كتابة — كما يُعرَض في البطاقة سواء، فلا
        // يختلف الترتيبُ عن التاريخ المكتوب فيه. و`updatedAt` تالياً
        // لِما رُدَّ قبل أن يُكتب `rejectedAt`
        .sort({ rejectedAt: -1, updatedAt: -1 })
        .limit(50)
    ]);

    res.status(200).json({
      success: true,
      data: pending.map(card),
      rejected: rejected.map(card)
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
    // وسببُ الردّ يُمحى مع القَبول: بقاؤه يجعل الدارَ مقبولةً وفي وثيقتها
    // «رُفضت لأنّ…» — يُقرأ في اللوحة فيُظنّ الردُّ قائماً
    institute.rejectionReason = '';
    institute.rejectedAt = null;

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

    /**
     * **والقَبولُ يَصِل من فصله الردُّ.**
     *
     * الردُّ يفصل صاحبَ الدار عنها كي يعود إلى شاشة الإعداد. فإن رُدّت
     * دارٌ ثم قُبلت — وهو ما يقع: يُراجَع الطلبُ ثانيةً فيُقبل — كانت
     * تُقبل الدارُ ولا يُعاد وصلُ صاحبها بها. فيقف على بابِ دارٍ صارت
     * له ولا يدخلها، والإدارةُ تراها مقبولةً في اللوحة ولا تفهم شكواه.
     *
     * ولا تُنتزع منه دارُه العاملة إن كان قد انضمّ إلى غيرها في أثناء
     * الردّ: تُضاف عضويّتُه ولا تُجعَل نشِطةً إلّا إن لم تكن له نشِطة.
     */
    const creatorId = institute.requestedBy || institute.owner;
    /**
     * ومن نُحّي بالردّ يعود بدورِه وحلقته. فإن لم يكن ثَمَّ سِجلٌّ —
     * دارٌ رُدَّت قبل أن يُكتب `detachedOnReject`، أو لم تُردّ أصلاً —
     * فالمُنشئُ وحدَه، مديراً، كما كان عند الإنشاء.
     */
    const back = institute.detachedOnReject?.length
      ? institute.detachedOnReject.map((d) => ({
        user: d.user, role: d.role || 'student', group: d.group || null
      }))
      : (creatorId
        ? [{ user: creatorId, role: 'super_admin', group: null }]
        : []);

    /**
     * ولا يُفرَغ السجلُّ إلّا بعد تمام الردّ — عكسُ ما يقع في الفصل.
     *
     * فالوصلُ يزيد ولا ينقص: لو تعثّر في وسطه بقي السجلُّ كما هو، فتعيد
     * المحاولةُ على الجميع — ومن عاد قبلها يتخطّاه فحصُ العضويّة
     * (`has`) فلا يُضاعَف. والترتيبُ هنا مقصودٌ كما هناك: يُحفَظ الخبرُ
     * حتى يتمّ العمل الذي يُغني عنه.
     */
    let restored = 0;
    for (const one of back) {
      const u = await User.findById(one.user);
      if (!u) continue;
      const has = u.memberships.some(
        (m) => String(m.institute) === String(institute._id)
      );
      if (has) continue;
      u.memberships.push({
        institute: institute._id, role: one.role, group: one.group
      });
      // ولا تُنتزع منه دارُه العاملة إن كان قد انضمّ إلى غيرها في
      // أثناء الانتظار: تُضاف العضويّةُ ولا تُجعَل نشِطةً إلّا لمن لا
      // نشِطةَ له
      if (!u.institute) {
        u.setActiveMembership(u.memberships[u.memberships.length - 1]);
      }
      await u.save();
      restored += 1;
    }
    if (institute.detachedOnReject?.length) {
      institute.detachedOnReject = [];
      await institute.save();
    }
    if (restored > 0) syncGeneralRoomAsync(institute._id);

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
    /**
     * **ولا يقع الردُّ على دارٍ مقبولة.**
     *
     * فالردُّ صار يفصل أهلَ الدار كلَّهم — مالكَها وشيوخَها وطلابَها —
     * بعد أن كان يفصل صاحبَ الطلب وحده. وذاك صوابٌ في الطلب المعلَّق،
     * وهلاكٌ في الدار العاملة: معرّفٌ خاطئ أو طلبٌ مُعاد يُفرغ داراً
     * قائمة من أهلها. فحُرِس البابُ بالحال: يُردّ ما لم يُبتّ فيه، ولا
     * تُهدَم دارٌ قُبلت — ومن أراد تعطيلها فبابُه التجميد لا الردّ.
     */
    if (institute.approvalStatus === 'approved') {
      return res.status(400).json({
        success: false,
        message: 'هذه الدار مقبولةٌ وعاملة — لا تُردّ. جمّدها إن أردت تعطيلها'
      });
    }
    institute.approvalStatus = 'rejected';
    institute.isActive = false;
    institute.rejectedAt = new Date();
    if (reason) institute.rejectionReason = reason;
    await institute.save();

    /**
     * **ويُفصَل عن الدار المردودة أهلُها كلُّهم — لا مُنشئُها وحده.**
     *
     * كان يُفصل `requestedBy` فقط، وفيه عطبان:
     *
     *   أوّلهما أنّ الحقل قد يخلو — الدورُ التي أُنشئت قبل أن يُوضَع،
     *   أو أُنشئت من غير المسار المعتاد — فلا يُفصَل أحد، فيبقى صاحبُها
     *   ملصَقاً بدارٍ مردودةٍ لا تُفتح: يرى شاشةَ الردّ كلَّما فتح
     *   التطبيق ولا يخرج منها. وهذا الذي وقع فعلاً.
     *
     *   وثانيهما أنّ من انضمّ إليها برمز الدعوة قبل البتّ في طلبها يبقى
     *   فيها بعد ردِّها — عضوٌ في دارٍ لا وجودَ لها.
     *
     * فيُفصَل كلُّ من له فيها عضويّة، ويُنقَل من كانت هي دارَه النشِطة
     * إلى غيرها إن كان له غيرُها.
     */
    const members = await User.find({ 'memberships.institute': institute._id });

    /**
     * **ويُكتب السجلُّ قبل الفصل لا بعده.**
     *
     * فالفصلُ يقع عضواً عضواً وكلٌّ يُحفَظ في حينه. فلو كُتب السجلُّ
     * بعد الحلقة كلِّها ثم تعثّر عضوٌ في وسطها — عطبُ حفظٍ أو انقطاعُ
     * خدمة — لَكان من قبله قد فُصل وحُفظ فصلُه، ولم يُكتب لهم سجلّ.
     * ثم لا تجدهم الإعادةُ لأنّها تسأل عمّن **لا يزال** موصولاً: فذهب
     * دورُهم وحلقتُهم بلا رجعة، فلا يعودون إن قُبلت الدار.
     *
     * فيُقيَّد الخبرُ أوّلاً ثم يُهدَم البناء. وإن تعثّرت الحلقةُ بعده
     * بقي مَن بعدهم موصولاً — تجده الإعادةُ فتُكمل عليه، ولا يضيع أحد.
     *
     * **ويُضَمّ إلى السجلّ ولا يُستبدَل به**، فإعادةُ الردّ تُكمل ما لم
     * يتمّ ولا تمحو ما تمّ.
     *
     * وبهذا يصير الردُّ مستأنَفاً: يُنحّي الخبرَ ولا يُتلفه، فإن رُوجع
     * الطلبُ فقُبل عاد أهلُها كما كانوا بأدوارهم وحلقاتهم — ولولا ذلك
     * لَعاد المُنشئ وحدَه (وهو معلومٌ من `owner`)، وبقي من انضمّ برمز
     * الدعوة مفصولاً بلا خبر ولا سبيلَ له إلّا رمزُ دعوةٍ قد انقضى.
     */
    const known = new Set(
      (institute.detachedOnReject || []).map((d) => String(d.user))
    );
    for (const u of members) {
      const mine = u.memberships.find(
        (m) => String(m.institute) === String(institute._id)
      );
      if (!mine || known.has(String(u._id))) continue;
      institute.detachedOnReject.push({
        user: u._id, role: mine.role, group: mine.group || null
      });
    }
    await institute.save();

    // ثم يُفصَلون — وقد صار لهم سجلٌّ يعودون به
    for (const u of members) {
      u.memberships = u.memberships.filter(
        (m) => String(m.institute) !== String(institute._id)
      );
      if (u.institute && String(u.institute) === String(institute._id)) {
        u.setActiveMembership(u.memberships[0] || null);
      }
      await u.save();
    }

    // ويُخبَر صاحبُ الطلب — وهو `owner` إن خلا `requestedBy`
    const creatorId = institute.requestedBy || institute.owner;
    if (creatorId) {
      notify({
        recipient: creatorId,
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

// ============================================================
//  إدارة الحسابات من لوحة المطوّر
//  تجميد فوري، أو حذف مؤجَّل 30 يوماً قابل للإلغاء، أو حذف نهائي فوري.
// ============================================================

/** لا يجوز لمطوّر المنصة أن يجمّد/يحذف نفسه أو مطوّراً آخر */
const guardTarget = (req, target) => {
  if (!target) return 'الحساب غير موجود';
  if (target._id.toString() === req.user._id.toString()) {
    return 'لا يمكنك تنفيذ هذا الإجراء على حسابك أنت';
  }
  if (isPlatformAdmin(target)) {
    return 'هذا حساب مطوّر منصة — أزل رقمه من PLATFORM_ADMIN_PHONES أولاً';
  }
  return null;
};

// @desc    قائمة الحسابات مع بحث (اسم أو رقم)
/**
 * تلخيصُ حال الذكاء من وثيقةٍ خام.
 *
 * و`lean()` تُعيد كائناً بلا طرائق، فلا تُستدعى `aiAccess` عليه. والقواعدُ
 * هي هي: اشتراكٌ انقضت مدّتُه ليس اشتراكاً وإن بقيت حالتُه `active`.
 */
const aiSummary = (ai) => {
  const expiresAt = ai?.subscription?.expiresAt || null;
  const subscribed = ai?.subscription?.status === 'active'
    && (!expiresAt || new Date(expiresAt) > new Date());
  const creditSeconds = Math.max(0, Number(ai?.creditSeconds) || 0);
  return {
    subscribed,
    expiresAt: subscribed ? expiresAt : null,
    creditSeconds,
    creditMinutes: Math.floor(creditSeconds / 60),
    usedMinutes: Math.floor(Math.max(0, Number(ai?.usedSeconds) || 0) / 60),
    allowed: subscribed || creditSeconds > 0
  };
};

// @route   GET /api/admin/accounts?search=&page=&limit=
exports.listAccounts = async (req, res) => {
  try {
    const { search, page, limit } = req.query;
    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 30, 1), 100);

    // الحسابات الرئيسية فقط — الملفات الفرعية تُدار من داخل حساب مالكها
    const query = { accountOwner: null };
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { phoneNumber: { $regex: escaped } }
      ];
    }

    const [total, users] = await Promise.all([
      User.countDocuments(query),
      User.find(query)
        .select('name phoneNumber isActive deletion memberships createdAt lastLogin ai')
        .populate('memberships.institute', 'name')
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean()
    ]);

    const ids = users.map((u) => u._id);
    const [profileCounts, ownedInstitutes] = await Promise.all([
      User.aggregate([
        { $match: { accountOwner: { $in: ids } } },
        { $group: { _id: '$accountOwner', count: { $sum: 1 } } }
      ]),
      Institute.find({ owner: { $in: ids } }).select('name owner').lean()
    ]);
    const profileMap = Object.fromEntries(
      profileCounts.map((p) => [p._id.toString(), p.count])
    );
    const ownedMap = ownedInstitutes.reduce((acc, i) => {
      (acc[i.owner.toString()] = acc[i.owner.toString()] || []).push(i.name);
      return acc;
    }, {});

    const data = users.map((u) => ({
      _id: u._id,
      name: u.name,
      phoneNumber: u.phoneNumber,
      isActive: u.isActive,
      isPlatformAdmin: isPlatformAdmin(u),
      profilesCount: profileMap[u._id.toString()] || 0,
      // الدور التي يملكها هذا الحساب — حذفه يحذفها معه
      ownedInstitutes: ownedMap[u._id.toString()] || [],
      institutes: (u.memberships || [])
        .map((m) => ({ name: m.institute?.name || '—', role: m.role })),
      deletionScheduledFor: u.deletion?.scheduledFor || null,
      /**
       * حالُ «شيخي AI» — تُعرَض في لوحة المطوّر بجوار كل حساب.
       *
       * وبدونها يمنح المطوّرُ رصيداً ولا يرى أثرَه، فلا يدري أوقع المنحُ
       * أم لا. و`aiAccess` طريقةُ الوثيقة، و`lean()` تُعيد كائناً خاماً
       * بلا طرائق — فيُحسب هنا بالقواعد نفسِها.
       */
      ai: aiSummary(u.ai),
      createdAt: u.createdAt,
      lastLogin: u.lastLogin || null
    }));

    res.status(200).json({
      success: true,
      count: data.length,
      data,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    logger.error('Error in listAccounts:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الحسابات' });
  }
};

// @desc    تجميد حساب / فك تجميده (يمنع الدخول فوراً بلا حذف بيانات)
// @route   POST /api/admin/accounts/:id/freeze   |  /unfreeze
/**
 * **تعيينُ كلمة سرٍّ جديدةٍ لحسابٍ نسي صاحبُه كلمتَه.**
 *
 * فمن نسيها تواصل مع المطوِّر، ولا سبيلَ إلى مساعدته: `changePassword`
 * يشترط القديمةَ لمن له قديمة — وهو شرطٌ في موضعه هناك (من ترك جهازَه
 * مفتوحاً لحظةً أُخذ حسابُه بغيره)، ولكنّه يسدّ البابَ على الناسي.
 *
 * **ولا تُقرأ القديمةُ ولا تُردّ**: هي مُجزَّأةٌ بـ`bcrypt` لا تُفَكّ،
 * وإنّما تُكتب جديدةٌ فوقها.
 *
 * **وجلساتُ الحساب تُنهى كلُّها** — بخلاف تغييرها من داخل الحساب. فهذا
 * بابُ «فقدتُها»، واحتمالُ أن يكون غيرُ صاحبها قد دخلها قائم: فتُبطَل
 * رموزُ التجديد ورموزُ الأجهزة المأذونة، فلا يبقى لأحدٍ دخولٌ إلّا
 * بالكلمة الجديدة.
 *
 * ولا يُفعَل هذا بملفٍّ فرعيّ: الدخولُ دخولُ الحساب المالك.
 */
exports.setAccountPassword = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select('+password name accountOwner');
    if (!user) {
      return res.status(404).json({ success: false, message: 'الحساب غير موجود' });
    }
    if (user.accountOwner) {
      return res.status(400).json({
        success: false,
        message: 'هذا ملفٌّ فرعيّ — كلمةُ السر لحساب مالكه'
      });
    }

    const newPassword = `${req.body?.newPassword ?? ''}`;
    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'كلمة السر الجديدة 6 أحرف على الأقل'
      });
    }

    user.password = newPassword; // تُجزّأ في pre-save
    await user.save();

    // ويُنهى ما كان من دخولٍ قائم — فهذا بابُ «فقدتُها»
    await Promise.all([
      RefreshToken.updateMany(
        { user: user._id, revoked: false },
        { $set: { revoked: true, revokedAt: new Date() } }
      ),
      TrustedDevice.updateMany(
        { user: user._id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      )
    ]);

    // **ويُسجَّل باسم من فعله**: بابٌ يُعيّن كلمةَ سرٍّ بلا إثباتٍ من
    // صاحبها لا يُترَك بلا أثرٍ يُراجَع
    logger.info(
      `Platform admin ${req.user._id} reset password for account ${user._id}`
    );

    res.status(200).json({
      success: true,
      message: `عُيّنت كلمةُ سرٍّ جديدة لـ${user.name} — وأُنهيت جلساتُه`
    });
  } catch (error) {
    logger.error('Error in setAccountPassword:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر تعيين كلمة السر' });
  }
};

exports.setAccountFrozen = (frozen) => async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    const err = guardTarget(req, user);
    if (err) {
      return res.status(user ? 400 : 404).json({ success: false, message: err });
    }

    user.isActive = !frozen;
    // فك التجميد يدوياً يُلغي أي طلب حذف معلّق
    if (!frozen) {
      user.deletion = { requestedAt: null, scheduledFor: null, requestedBy: null };
    }
    await user.save();

    // الملفات الفرعية تتبع حساب مالكها
    await User.updateMany(
      { accountOwner: user._id },
      { $set: { isActive: !frozen } }
    );

    logger.warn(
      `Platform admin ${req.user.phoneNumber} ${frozen ? 'froze' : 'unfroze'} account ${user._id}`
    );

    res.status(200).json({
      success: true,
      message: frozen ? 'تم تجميد الحساب' : 'تم فك تجميد الحساب',
      data: { id: user._id, isActive: user.isActive }
    });
  } catch (error) {
    logger.error('Error in setAccountFrozen:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تنفيذ الإجراء' });
  }
};

// @desc    جدولة حذف حساب بعد مهلة (يُجمَّد فوراً ويُحذف تلقائياً بعدها)
// @route   POST /api/admin/accounts/:id/request-deletion
exports.requestAccountDeletion = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    const err = guardTarget(req, user);
    if (err) {
      return res.status(user ? 400 : 404).json({ success: false, message: err });
    }

    const settings = await PlatformSettings.get();
    const days = settings.deletionGraceDays || 30;
    const scheduledFor = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    user.isActive = false; // مجمَّد طوال المهلة
    user.deletion = {
      requestedAt: new Date(),
      scheduledFor,
      requestedBy: req.user._id
    };
    await user.save();
    await User.updateMany(
      { accountOwner: user._id },
      { $set: { isActive: false } }
    );

    logger.warn(
      `Account ${user._id} scheduled for deletion at ${scheduledFor.toISOString()}`
    );

    res.status(200).json({
      success: true,
      message: `تم تجميد الحساب وسيُحذف نهائياً بعد ${days} يوماً`,
      data: { id: user._id, scheduledFor }
    });
  } catch (error) {
    logger.error('Error in requestAccountDeletion:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جدولة الحذف' });
  }
};

// @desc    إلغاء طلب حذف حساب وإعادة تفعيله
// @route   POST /api/admin/accounts/:id/cancel-deletion
exports.cancelAccountDeletion = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'الحساب غير موجود' });
    }
    if (!user.deletion?.scheduledFor) {
      return res.status(400).json({
        success: false,
        message: 'لا يوجد طلب حذف معلّق على هذا الحساب'
      });
    }

    user.deletion = { requestedAt: null, scheduledFor: null, requestedBy: null };
    user.isActive = true;
    await user.save();
    await User.updateMany(
      { accountOwner: user._id },
      { $set: { isActive: true } }
    );

    res.status(200).json({
      success: true,
      message: 'أُلغي طلب الحذف وأُعيد تفعيل الحساب'
    });
  } catch (error) {
    logger.error('Error in cancelAccountDeletion:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إلغاء الطلب' });
  }
};

// @desc    حذف حساب نهائياً وفوراً مع كل بياناته
// @route   DELETE /api/admin/accounts/:id
exports.deleteAccountNow = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select('name phoneNumber');
    const err = guardTarget(req, user);
    if (err) {
      return res.status(user ? 400 : 404).json({ success: false, message: err });
    }

    // نفس منطق حذف المستخدم لحسابه بنفسه — مصدر واحد للحقيقة
    const result = await deleteAccountData(user._id);

    logger.warn(
      `Platform admin ${req.user.phoneNumber} permanently deleted account ${req.params.id}`
    );

    res.status(200).json({
      success: true,
      message: `تم حذف حساب «${user.name}» وكل بياناته نهائياً`,
      data: result
    });
  } catch (error) {
    logger.error('Error in deleteAccountNow:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حذف الحساب' });
  }
};
