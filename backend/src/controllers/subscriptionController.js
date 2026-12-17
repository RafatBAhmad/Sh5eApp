const Institute = require('../models/Institute');
const PlatformSettings = require('../models/PlatformSettings');
const User = require('../models/User');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');
const { purgeInstitute } = require('../services/accountDeletion');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * عدد أعضاء الدار النشِطين — أساس احتساب الفاتورة.
 * يشمل كل الأدوار: مدير الدار والمشرف والشيخ وولي الأمر والطالب.
 */
const activeMembersCount = (instituteId) =>
  User.countDocuments({ isActive: true, ...User.memberQuery(instituteId) });

/**
 * فاتورة كل باقة لعدد أعضاء معيّن:
 *   الإجمالي = الأعضاء × سعر العضو شهرياً × عدد أشهر الباقة
 * بحد أدنى minimumCharge.
 */
const quoteForMembers = (settings, members) => {
  const out = {};
  for (const key of ['monthly', 'semiannual', 'yearly']) {
    const p = settings.pricing?.[key] || {};
    const perMember = p.pricePerMember || 0;
    const months = PlatformSettings.PLAN_MONTHS[key];
    const raw = perMember * members * months;
    out[key] = {
      label: p.label,
      currency: p.currency,
      enabled: p.enabled !== false,
      pricePerMember: perMember,
      members,
      months,
      total: Math.max(raw, settings.minimumCharge || 0),
      // نُعلم الواجهة أن الحد الأدنى هو ما رفع القيمة
      minimumApplied: raw < (settings.minimumCharge || 0)
    };
  }
  return out;
};

/** يُعيد معرّفات مدير الدار ومشرفيها (لإشعارات الاشتراك) */
const instituteManagerIds = async (instituteId) => {
  const managers = await User.find(
    User.memberQuery(instituteId, ['super_admin', 'admin'])
  ).select('_id').lean();
  return managers.map((m) => m._id);
};

// ===================== إعدادات المنصة والأسعار =====================

// @desc    قراءة إعدادات المنصة (الأسعار والمدد ورقم التواصل)
// @route   GET /api/admin/settings
// @access  Platform Admin
exports.getSettings = async (req, res) => {
  try {
    const settings = await PlatformSettings.get();
    res.status(200).json({ success: true, data: settings });
  } catch (error) {
    logger.error('Error in getSettings:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الإعدادات' });
  }
};

/**
 * إشعار كل عضوٍ بالنسخة الجديدة.
 *
 * والإشعار وحده لا يكفي — من يقرؤه قد لا يفهم ما يُطلب منه — ولذلك
 * يسأل التطبيق عند كل فتحٍ ويعرض نافذته. لكن الإشعار يبلغ من لا يفتح
 * التطبيق اليوم، وهو أوّل من يتخلّف عن النسخ.
 */
const announceRelease = async (settings, actorId) => {
  const release = settings.appRelease || {};
  const recipients = await User.find({ isActive: true }).select('_id').lean();
  if (recipients.length === 0) return;

  await notify({
    recipient: recipients.map((r) => r._id),
    sender: actorId,
    type: 'general',
    title: release.versionName
      ? `تحديث جديد للتطبيق (${release.versionName})`
      : 'تحديث جديد للتطبيق',
    message: release.notes ||
      'صدرت نسخة جديدة من التطبيق — حدّثها من المتجر لتعمل على الأحدث',
    data: { appUpdate: true },
    // خبرٌ عابر: من لم يفتح التطبيق ثلاثة أيام ستستقبله نافذةُ التحديث
    // نفسها عند فتحه، فلا يتراكم إشعارٌ انقضى وقته
    expiresInHours: 72
  });
};

// @desc    تحديث الأسعار والمدد ورقم واتساب التواصل
// @route   PUT /api/admin/settings
// @access  Platform Admin
exports.updateSettings = async (req, res) => {
  try {
    const settings = await PlatformSettings.get();

    // الأسعار: نحدّث الباقات الممرَّرة فقط
    if (req.body.pricing) {
      for (const key of ['monthly', 'semiannual', 'yearly']) {
        const incoming = req.body.pricing[key];
        if (!incoming) continue;
        if (incoming.pricePerMember !== undefined) {
          const p = Number(incoming.pricePerMember);
          if (!Number.isFinite(p) || p < 0) {
            return res.status(400).json({
              success: false,
              message: `سعر غير صحيح للباقة ${key}`
            });
          }
          settings.pricing[key].pricePerMember = p;
        }
        if (incoming.currency !== undefined) {
          settings.pricing[key].currency = String(incoming.currency).trim();
        }
        if (incoming.label !== undefined) {
          settings.pricing[key].label = String(incoming.label).trim();
        }
        if (incoming.enabled !== undefined) {
          settings.pricing[key].enabled = !!incoming.enabled;
        }
      }
    }

    // المدد ورقم التواصل
    const numericFields = {
      trialDays: 0,
      graceHours: 0,
      deletionGraceDays: 1,
      expiryNoticeDays: 0,
      minimumCharge: 0
    };
    for (const [field, min] of Object.entries(numericFields)) {
      if (req.body[field] !== undefined) {
        const v = Number(req.body[field]);
        if (!Number.isFinite(v) || v < min) {
          return res.status(400).json({
            success: false,
            message: `قيمة غير صحيحة للحقل ${field}`
          });
        }
        settings[field] = v;
      }
    }
    if (req.body.contactWhatsapp !== undefined) {
      settings.contactWhatsapp = String(req.body.contactWhatsapp).trim();
    }

    // سعرُ شيخي AI — نصٌّ يُعرَض كما هو، وحدُّ طوله في النموذج
    const aiPricing = req.body.aiPricing;
    if (aiPricing && typeof aiPricing === 'object') {
      for (const field of ['monthly', 'pack', 'note']) {
        if (aiPricing[field] === undefined) continue;
        settings.aiPricing[field] = String(aiPricing[field]).trim();
      }
    }

    /**
     * باقاتُ الدقائق — **تُستبدَل كاملةً ولا تُدمَج.**
     *
     * فحذفُ باقةٍ من اللوحة يجب أن يحذفها، ولو دُمجت القائمتان لَبقيت
     * المحذوفةُ تُعرَض أبداً ولا سبيلَ إلى إزالتها.
     */
    if (Array.isArray(req.body.aiPacks)) {
      if (req.body.aiPacks.length > 12) {
        return res.status(400).json({
          success: false,
          message: 'الباقاتُ اثنتا عشرةَ فأقلّ'
        });
      }
      const packs = [];
      for (const raw of req.body.aiPacks) {
        if (!raw || typeof raw !== 'object') continue;
        const minutes = Number(raw.minutes);
        const price = Number(raw.price);
        if (!Number.isFinite(minutes) || minutes < 1 || minutes > 100000
            || !Number.isFinite(price) || price < 0 || price > 100000) {
          return res.status(400).json({
            success: false,
            message: 'دقائقُ الباقة وثمنُها أرقامٌ ضمن الحدّ'
          });
        }
        packs.push({
          minutes: Math.round(minutes),
          price: Math.round(price * 100) / 100,
          currency: String(raw.currency || 'USD').trim().slice(0, 8) || 'USD',
          label: String(raw.label || '').trim().slice(0, 60),
          enabled: raw.enabled !== false
        });
      }
      settings.aiPacks = packs;
    }

    // ما تكلّفه الدقيقةُ عند المزوّد — تقديرٌ تُترجَم به الثواني إلى مال
    const aiCost = req.body.aiCostPerMinute;
    if (aiCost && typeof aiCost === 'object') {
      for (const field of ['recite', 'talk', 'tajweed']) {
        if (aiCost[field] === undefined) continue;
        const v = Number(aiCost[field]);
        if (!Number.isFinite(v) || v < 0 || v > 10) {
          return res.status(400).json({
            success: false,
            message: 'تكلفةُ الدقيقة رقمٌ بين صفرٍ وعشرة'
          });
        }
        settings.aiCostPerMinute[field] = v;
      }
    }

    // النسخة المنشورة في المتجرين
    const release = req.body.appRelease;
    let announce = 0;
    if (release && typeof release === 'object') {
      for (const field of ['androidBuild', 'iosBuild']) {
        if (release[field] === undefined) continue;
        const v = Number(release[field]);
        if (!Number.isInteger(v) || v < 0) {
          return res.status(400).json({
            success: false,
            message: 'رقم البناء عددٌ صحيح غير سالب'
          });
        }
        // رقم البناء لا يرجع إلى الوراء: متجرٌ لا يقبل نسخةً أقدم،
        // وإرجاعُه هنا يُظهر نافذة تحديثٍ لمن هو على الأحدث
        if (v < settings.appRelease[field]) {
          return res.status(400).json({
            success: false,
            message: 'رقم البناء لا يقلّ عن المنشور حالياً'
          });
        }
        settings.appRelease[field] = v;
      }
      for (const field of ['versionName', 'notes', 'androidUrl', 'iosUrl']) {
        if (release[field] !== undefined) {
          settings.appRelease[field] = String(release[field]).trim();
        }
      }

      // أعلى بناءٍ منشور — به يُعرف أن نسخةً جديدة صدرت فعلاً
      const top = Math.max(
        settings.appRelease.androidBuild || 0,
        settings.appRelease.iosBuild || 0
      );
      if (top > (settings.appRelease.notifiedBuild || 0)) {
        announce = top;
        settings.appRelease.publishedAt = new Date();
        // يُعلَّم قبل الإرسال: الإشعار يُرسل مرّةً واحدة لكل بناء مهما
        // تكرّر حفظُ الإعدادات بعده
        settings.appRelease.notifiedBuild = top;
      }
    }

    settings.updatedBy = req.user._id;
    await settings.save();

    // إشعار الجميع بالنسخة الجديدة — بأفضل جهد وخارج المسار الحاسم:
    // الإعدادات حُفظت فعلاً، فتعذّرُ إشعارٍ تابعٍ لها لا يجوز أن يُفشلها
    if (announce > 0) {
      announceRelease(settings, req.user._id).catch((error) =>
        logger.error('Release announcement failed', { error: error.message })
      );
    }

    res.status(200).json({
      success: true,
      message: announce > 0
        ? 'تم تحديث الإعدادات وإشعار الأعضاء بالنسخة الجديدة'
        : 'تم تحديث إعدادات المنصة',
      data: settings
    });
  } catch (error) {
    logger.error('Error in updateSettings:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الإعدادات' });
  }
};

// ===================== تفعيل الباقات =====================

// @desc    تفعيل باقة لدار (شهرية/سنوية/مدى الحياة) بتواريخ محسوبة
// @route   POST /api/admin/institutes/:id/activate
// @access  Platform Admin
exports.activatePlan = async (req, res) => {
  try {
    const { plan, amountPaid, startDate, notes } = req.body;

    if (!['monthly', 'semiannual', 'yearly', 'free'].includes(plan)) {
      return res.status(400).json({
        success: false,
        message: 'الباقة غير صحيحة (monthly / semiannual / yearly / free)'
      });
    }

    const institute = await Institute.findById(req.params.id);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    const start = startDate ? new Date(startDate) : new Date();
    if (isNaN(start.getTime())) {
      return res.status(400).json({ success: false, message: 'تاريخ البداية غير صحيح' });
    }

    // المجانية (منحة) بلا تاريخ انتهاء
    let expiresAt = null;
    if (plan === 'monthly') {
      expiresAt = new Date(start);
      expiresAt.setMonth(expiresAt.getMonth() + 1);
    } else if (plan === 'semiannual') {
      expiresAt = new Date(start);
      expiresAt.setMonth(expiresAt.getMonth() + 6);
    } else if (plan === 'yearly') {
      expiresAt = new Date(start);
      expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    }

    institute.subscription.plan = plan;
    institute.subscription.status = 'active';
    institute.subscription.startedAt = start;
    institute.subscription.expiresAt = expiresAt;
    institute.subscription.graceUntil = null;
    institute.subscription.expiryNoticeSentAt = null;
    institute.subscription.suspendReason = null;
    // نُثبّت عدد الطلاب وسعر الطالب لحظة التفعيل (سجلّ للفوترة)
    const settings = await PlatformSettings.get();
    const members = await activeMembersCount(institute._id);
    const quote = quoteForMembers(settings, members)[plan];
    institute.subscription.membersAtActivation = members;
    institute.subscription.pricePerMember = quote?.pricePerMember || 0;
    // المبلغ: ما أدخله المطوّر، وإلا المحسوب تلقائياً
    institute.subscription.amountPaid = amountPaid !== undefined
      ? Math.max(0, Number(amountPaid) || 0)
      : (quote?.total || 0);
    if (notes !== undefined) institute.subscription.notes = notes;

    // التفعيل يُلغي أي طلب حذف معلّق
    institute.deletion = { requestedAt: null, scheduledFor: null, requestedBy: null };

    await institute.save();

    // إشعار المدير والمشرفين بالتفعيل
    const managers = await instituteManagerIds(institute._id);
    const until = expiresAt
      ? `حتى ${expiresAt.toLocaleDateString('ar-EG')}`
      : 'بلا تاريخ انتهاء';
    for (const uid of managers) {
      notify({
        recipient: uid,
        sender: req.user._id,
        type: 'general',
        title: 'تم تفعيل اشتراك الدار',
        message: `تم تفعيل اشتراك دار «${institute.name}» ${until}`,
        data: { instituteId: institute._id.toString(), screen: 'subscription' }
      }).catch(() => {});
    }

    logger.info(`Platform admin activated ${plan} for institute ${institute._id}`);

    res.status(200).json({
      success: true,
      message: 'تم تفعيل الباقة',
      data: institute.subscriptionSummary()
    });
  } catch (error) {
    logger.error('Error in activatePlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تفعيل الباقة' });
  }
};

// ===================== التجميد وفك التجميد =====================

// @desc    تجميد دار يدوياً (تبقى مجمّدة حتى يعيد المطوّر تفعيلها)
// @route   POST /api/admin/institutes/:id/freeze
// @access  Platform Admin
exports.freezeInstitute = async (req, res) => {
  try {
    const institute = await Institute.findById(req.params.id);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    institute.subscription.status = 'suspended';
    institute.subscription.suspendReason = 'manual';
    if (req.body.notes !== undefined) institute.subscription.notes = req.body.notes;
    await institute.save();

    const managers = await instituteManagerIds(institute._id);
    for (const uid of managers) {
      notify({
        recipient: uid,
        sender: req.user._id,
        type: 'general',
        title: 'تم تجميد الدار',
        message: `تم تجميد دار «${institute.name}». تواصل مع إدارة التطبيق للتفعيل.`,
        data: { instituteId: institute._id.toString(), screen: 'subscription' }
      }).catch(() => {});
    }

    logger.info(`Platform admin froze institute ${institute._id}`);
    res.status(200).json({
      success: true,
      message: 'تم تجميد الدار',
      data: institute.subscriptionSummary()
    });
  } catch (error) {
    logger.error('Error in freezeInstitute:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تجميد الدار' });
  }
};

// @desc    فك تجميد دار (يُلغي أيضاً طلب الحذف إن وُجد)
// @route   POST /api/admin/institutes/:id/unfreeze
// @access  Platform Admin
exports.unfreezeInstitute = async (req, res) => {
  try {
    const institute = await Institute.findById(req.params.id);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    institute.subscription.status = 'active';
    institute.subscription.suspendReason = null;
    institute.deletion = { requestedAt: null, scheduledFor: null, requestedBy: null };
    await institute.save();

    const managers = await instituteManagerIds(institute._id);
    for (const uid of managers) {
      notify({
        recipient: uid,
        sender: req.user._id,
        type: 'general',
        title: 'تم إعادة تفعيل الدار',
        message: `عادت دار «${institute.name}» للعمل.`,
        data: { instituteId: institute._id.toString(), screen: 'subscription' }
      }).catch(() => {});
    }

    logger.info(`Platform admin unfroze institute ${institute._id}`);
    res.status(200).json({
      success: true,
      message: 'تم إعادة تفعيل الدار',
      data: institute.subscriptionSummary()
    });
  } catch (error) {
    logger.error('Error in unfreezeInstitute:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إعادة التفعيل' });
  }
};

// ===================== الحذف المؤجَّل =====================

// @desc    طلب حذف دار: تُجمَّد فوراً وتُحذف نهائياً بعد مهلة (30 يوماً)
// @route   POST /api/admin/institutes/:id/request-deletion
// @access  Platform Admin
exports.requestDeletion = async (req, res) => {
  try {
    const institute = await Institute.findById(req.params.id);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    const settings = await PlatformSettings.get();
    const now = new Date();
    const scheduledFor = new Date(now.getTime() + settings.deletionGraceDays * DAY_MS);

    institute.subscription.status = 'suspended';
    institute.subscription.suspendReason = 'pending_deletion';
    institute.deletion = {
      requestedAt: now,
      scheduledFor,
      requestedBy: req.user._id
    };
    await institute.save();

    const managers = await instituteManagerIds(institute._id);
    const whenText = scheduledFor.toLocaleDateString('ar-EG');
    for (const uid of managers) {
      notify({
        recipient: uid,
        sender: req.user._id,
        type: 'general',
        title: 'طلب حذف الدار',
        message: `دار «${institute.name}» مجمّدة بداعي الحذف، وستُحذف نهائياً ` +
          `بتاريخ ${whenText} إن لم يُلغَ الطلب.`,
        data: { instituteId: institute._id.toString(), screen: 'subscription' }
      }).catch(() => {});
    }

    logger.warn(`Platform admin requested deletion of institute ${institute._id}, ` +
      `scheduled ${scheduledFor.toISOString()}`);

    res.status(200).json({
      success: true,
      message: `تم جدولة حذف الدار بعد ${settings.deletionGraceDays} يوماً`,
      data: institute.subscriptionSummary()
    });
  } catch (error) {
    logger.error('Error in requestDeletion:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في طلب الحذف' });
  }
};

// @desc    حذف دار نهائياً الآن — بلا انتظار مهلة الحذف المؤجَّل
// @route   DELETE /api/admin/institutes/:id
// @access  Platform Admin
//
// المهلة رحمةٌ بمن طلب الحذف وهو غير عازم: يُراجع نفسه فيسترجع داره.
// لكنّ المطوّر يُنشئ داراً للتجربة فيريد محوها الآن، ودارٌ أُنشئت خطأً
// تبقى شهراً في القوائم تُربك من يقرؤها. فالمهلة تبقى هي الأصل، وهذا
// بابٌ يُفتح بقصد.
//
// ويُشترط كتابة اسم الدار: حذفُ دارٍ لا يُستدرك، وزرٌّ وحده قد يُكبَس
// بالخطأ على دارٍ في القائمة جارةٍ للمقصودة.
exports.deleteInstituteNow = async (req, res) => {
  try {
    const institute = await Institute.findById(req.params.id).select('name');
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    const typed = String(req.body?.confirmName || '').trim();
    if (typed !== institute.name.trim()) {
      return res.status(400).json({
        success: false,
        message: 'اكتب اسم الدار كما هو للتأكيد'
      });
    }

    const name = institute.name;
    const managers = await instituteManagerIds(institute._id);

    // الإشعار قبل الحذف: بعده لا تبقى عضويةٌ يُعرف بها من كان فيها
    for (const uid of managers) {
      notify({
        recipient: uid,
        sender: req.user._id,
        type: 'general',
        title: 'حُذفت الدار',
        message: `حُذفت دار «${name}» وكل بياناتها نهائياً من إدارة التطبيق.`
      }).catch(() => {});
    }

    await purgeInstitute(institute._id);

    logger.warn(
      `Platform admin ${req.user.phoneNumber} permanently deleted institute `
      + `${req.params.id} («${name}») with no grace period`
    );

    res.status(200).json({
      success: true,
      message: `حُذفت دار «${name}» وكل بياناتها نهائياً`
    });
  } catch (error) {
    logger.error('Error in deleteInstituteNow:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حذف الدار' });
  }
};

// @desc    استعادة دار من الحذف المؤجَّل (تعود مجمّدة يدوياً لا نشِطة)
// @route   POST /api/admin/institutes/:id/cancel-deletion
// @access  Platform Admin
exports.cancelDeletion = async (req, res) => {
  try {
    const institute = await Institute.findById(req.params.id);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }
    if (!institute.deletion?.scheduledFor) {
      return res.status(400).json({
        success: false,
        message: 'لا يوجد طلب حذف معلّق لهذه الدار'
      });
    }

    institute.deletion = { requestedAt: null, scheduledFor: null, requestedBy: null };
    // تبقى مجمّدة (يدوياً) — فك التجميد قرار منفصل
    institute.subscription.suspendReason = 'manual';
    await institute.save();

    logger.info(`Platform admin cancelled deletion of institute ${institute._id}`);
    res.status(200).json({
      success: true,
      message: 'تم إلغاء طلب الحذف — الدار مجمّدة، فكّ تجميدها لإعادتها للعمل',
      data: institute.subscriptionSummary()
    });
  } catch (error) {
    logger.error('Error in cancelDeletion:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إلغاء الحذف' });
  }
};

// ===================== حالة الاشتراك لمدير الدار =====================

// @desc    حالة اشتراك داري + الأسعار ورقم التواصل (لشاشة الاشتراك)
// @route   GET /api/institutes/me/subscription
// @access  Private (super_admin, admin)
exports.getMySubscription = async (req, res) => {
  try {
    const institute = await Institute.findById(req.user.institute);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }
    const settings = await PlatformSettings.get();
    const members = await activeMembersCount(institute._id);

    res.status(200).json({
      success: true,
      data: {
        institute: { id: institute._id, name: institute.name },
        subscription: institute.subscriptionSummary(),
        activeMembers: members,
        // فاتورة كل باقة محسوبة على عدد أعضاء الدار الحالي
        quotes: quoteForMembers(settings, members),
        minimumCharge: settings.minimumCharge || 0,
        contactWhatsapp: settings.contactWhatsapp,
        aiPricing: {
          monthly: settings.aiPricing?.monthly || '',
          pack: settings.aiPricing?.pack || '',
          note: settings.aiPricing?.note || ''
        },
        graceHours: settings.graceHours
      }
    });
  } catch (error) {
    logger.error('Error in getMySubscription:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب حالة الاشتراك' });
  }
};
