const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Institute = require('../models/Institute');
const { isPlatformAdmin } = require('../utils/platformAdmin');
const logger = require('../utils/logger');

// Protect routes - verify JWT token
exports.protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'غير مصرح لك بالوصول إلى هذا المسار'
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = await User.findById(decoded.id).select('-password');

    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'المستخدم غير موجود'
      });
    }

    if (!req.user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'هذا الحساب غير نشط'
      });
    }

    // الملف النشط: التوكن يمثّل مالك الحساب، ويرسل التطبيق ترويسة
    // X-Active-Profile لتنفيذ العمليات باسم أحد الملفات الفرعية.
    const ownerId = req.user._id.toString();
    const activeProfileId = req.headers['x-active-profile'];
    if (activeProfileId && activeProfileId !== ownerId) {
      const profile = await User.findById(activeProfileId).select('-password');
      const belongs = profile && profile.isActive &&
        profile.accountOwner && profile.accountOwner.toString() === ownerId;
      if (belongs) {
        req.account = req.user; // مالك الحساب الموثَّق
        req.user = profile;     // تنفيذ العمليات باسم الملف النشط
      }
    }

    // ترحيل تلقائي للحسابات القديمة: دار نشطة بلا سجل عضويات
    if (req.user.institute && req.user.memberships.length === 0) {
      req.user.memberships.push({
        institute: req.user.institute,
        role: req.user.role,
        group: req.user.group
      });
      await req.user.save();
    }

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'رمز التوثيق غير صالح'
    });
  }
};

// Authorize specific roles
exports.authorize = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'غير مصرح لك بتنفيذ هذه العملية'
      });
    }
    next();
  };
};

// Require that the user belongs to an institute.
// All institute-scoped resources (recitations, groups, ...) need this.
// كما يتحقق من أن اشتراك الدار ساري المفعول (لم يُوقف ولم ينتهِ).
exports.requireInstitute = async (req, res, next) => {
  if (!req.user.institute) {
    return res.status(403).json({
      success: false,
      message: 'يجب إنشاء دار أو الانضمام لدار أولاً'
    });
  }

  try {
    const institute = await Institute.findById(req.user.institute)
      .select('subscription approvalStatus')
      .lean();

    // الدار بانتظار الموافقة أو مرفوضة → لا تُستخدم (إلا لمدير المنصة).
    // الدور القديمة بلا قيمة تُعامَل كمقبولة.
    if (institute && institute.approvalStatus &&
        institute.approvalStatus !== 'approved' &&
        !isPlatformAdmin(req.user)) {
      return res.status(403).json({
        success: false,
        code: institute.approvalStatus === 'rejected'
          ? 'INSTITUTE_REJECTED' : 'INSTITUTE_PENDING',
        message: institute.approvalStatus === 'rejected'
          ? 'رُفض طلب إنشاء دارك من إدارة التطبيق'
          : 'دارك بانتظار موافقة إدارة التطبيق'
      });
    }

    // حجب الدار المجمّدة، أو المنتهية التي تجاوزت مهلة السماح (72 ساعة).
    // المنتهية داخل المهلة تبقى تعمل حتى ينتهي وقتها — كي يتمكن المدير من
    // التجديد قبل التوقّف.
    const sub = institute?.subscription || {};
    const now = new Date();
    const isSuspended = sub.status === 'suspended';
    const isExpired = sub.expiresAt && new Date(sub.expiresAt) < now;
    const graceActive = sub.graceUntil && new Date(sub.graceUntil) > now;
    const blocked = institute && (isSuspended || (isExpired && !graceActive));

    if (blocked && !isPlatformAdmin(req.user)) {
      const pendingDeletion = sub.suspendReason === 'pending_deletion';
      return res.status(403).json({
        success: false,
        code: pendingDeletion ? 'INSTITUTE_PENDING_DELETION' : 'SUBSCRIPTION_EXPIRED',
        message: pendingDeletion
          ? 'دارك مجمّدة بداعي الحذف، يرجى التواصل مع إدارة التطبيق'
          : 'انتهى اشتراك الدار أو تم إيقافه، يرجى التواصل مع إدارة التطبيق'
      });
    }

    // تجميد عضوية الطالب لعدم سداد المستحقات — يُقيّد صلاحياته حتى فك التجميد.
    // (getMe لا يمرّ بهذه البوابة، فيبقى الطالب يرى تنبيه المبلغ في حسابه)
    const membership = req.user.membershipFor
      ? req.user.membershipFor(req.user.institute)
      : (req.user.memberships || []).find(
          (m) => m.institute?.toString() === req.user.institute?.toString());
    if (membership?.dues?.frozen && !isPlatformAdmin(req.user)) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_FROZEN',
        amount: membership.dues.amount || 0,
        note: membership.dues.note || '',
        message: `حسابك مجمّد لوجود مستحقات مالية (${membership.dues.amount || 0}). يرجى السداد ومراجعة إدارة الدار لفك التجميد`
      });
    }
  } catch (error) {
    // ⚠️ قرار متعمد (availability over strictness): عطل مؤقت في قاعدة
    // البيانات أثناء فحص الاشتراك لا يقفل التطبيق على كل الدور —
    // نسمح بالمرور ونسجل الخطأ. الإيقاف الفعلي يُفرض في الطلب التالي السليم.
    logger.error('Subscription check failed in requireInstitute (failing open):', { error: error.message });
  }

  next();
};

// Require platform admin (developer) — identified by PLATFORM_ADMIN_PHONES
exports.requirePlatformAdmin = (req, res, next) => {
  if (!isPlatformAdmin(req.user)) {
    return res.status(403).json({
      success: false,
      message: 'هذه الصلاحية لمطوّر التطبيق فقط'
    });
  }
  next();
};
