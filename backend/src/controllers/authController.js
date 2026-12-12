const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const OTP = require('../models/OTP');
const OtpRequest = require('../models/OtpRequest');
const RefreshToken = require('../models/RefreshToken');
const TrustedDevice = require('../models/TrustedDevice');
const Press = require('../models/Press');
const Institute = require('../models/Institute');
const { deleteAccount: deleteAccountData } = require('../services/accountDeletion');
const { sendSMS } = require('../utils/sms');
const { throttleState, limitsFromEnv } = require('../utils/otpThrottle');
const { isPlatformAdmin } = require('../utils/platformAdmin');
const {
  joinRejection,
  JOIN_MESSAGES
} = require('../utils/instituteJoinGate');
const { validateArabicFullName } = require('../utils/arabicName');
const { syncGeneralRoomAsync } = require('../services/chatRooms');
const logger = require('../utils/logger');

/**
 * أقصى ما يُحفَظ للحساب من رموز أجهزة — وما زاد يسقط أقدمُه استعمالاً.
 *
 * وعشرةٌ سعةٌ لا حدّ: هاتفٌ ولوحٌ وهاتفُ الزوجة وما استُبدل منها. ومن
 * تجاوزها فإنّما تراكمت عليه رموزُ أجهزةٍ لم تعد بيده.
 *
 * **وواحدٌ أدنى الحدّ — والسالبُ يقلب المعنى ولا يُخطئ.** فالحدُّ يدخل
 * `$slice` سالباً ليُؤخَذ **آخرُ** الرموز؛ فإن جاء سالباً انقلب موجباً
 * فأُخذ **أوّلُها** — أي يُحفَظ أقدمُ ما سُجِّل ويسقط الهاتفُ الذي بيده
 * الآن، عكسَ المقصود تماماً وبلا شكوى من أحد.
 */
/**
 * و**الصفرُ كغير المضبوط** — قصداً لا سهواً. فـ`|| 10` تردّه إلى
 * العشرة، ولو نفذ لَحَدَّه `Math.max(0, 1)` بواحدٍ على كلّ حال: إذ لا
 * معنى لحسابٍ لا يُحفَظ له رمزٌ واحد — لا تصله إشعاراتُه أبداً. وهو
 * عُرفُ المستودع في ستّة مواضعَ سواه، فلا يُفرَّد هذا بحكم.
 */
const MAX_DEVICE_TOKENS = Math.max(
  parseInt(process.env.MAX_DEVICE_TOKENS) || 10, 1
);

/**
 * أقصى طولٍ لرمز الجهاز — ورمزُ فايربيس دون المئتين حرفاً.
 *
 * والخمسُ مئةٍ سعةٌ لِما يُبدّله فايربيس من صيغ، وما جاوزها ليس رمزاً
 * على حال: يُثقل الوثيقةَ ويُثقل كلَّ إشعارٍ يُرسَل بعده.
 */
const MAX_TOKEN_LENGTH = 512;

/**
 * **عمرُ رمز الجهاز المأذون** — ومئةٌ وثمانون يوماً افتراضُه.
 *
 * فالغرضُ منه أن يُغني عن كتابة كلمة المرور لمن فتح تطبيقَه بعد أيّام،
 * فلو قَصُر عاد العطبُ الذي قام لعلاجه. ولا يُترَك بلا أجل: جهازٌ هُجر
 * يبقى مأذوناً له إلى الأبد، ومن وجده دخل به.
 *
 * ويُقوَّم كما يُقوَّم حدُّ رموز الإشعارات: يوماً أدناه، فالسالبُ والصفرُ
 * يُبطلان البابَ من أصله بلا أن يشتكي أحد.
 */
const TRUSTED_DEVICE_DAYS = Math.max(
  parseInt(process.env.TRUSTED_DEVICE_DAYS) || 180, 1
);
/** وحدُّ ما يُحفَظ من أجهزةٍ للحساب الواحد — كحدّ رموز الإشعارات */
const MAX_TRUSTED_DEVICES = Math.max(
  parseInt(process.env.MAX_TRUSTED_DEVICES) || 5, 1
);

/**
 * إنشاء Access Token (قصير المدى)
 */
const generateAccessToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '15m'
  });
};

/**
 * إنشاء Refresh Token (طويل المدى)
 */
const generateRefreshToken = async (userId, ipAddress) => {
  const token = crypto.randomBytes(40).toString('hex');

  /**
   * **ومدّتُه تسعون يوماً لا سبعة.**
   *
   * كانت سبعةً، ومعناها أنّ **من لم يفتح التطبيق أسبوعاً خرج من
   * حسابه** — ولو لم يُخطئ في شيء. والتجديدُ يُدوِّر الرمزَ فيجدّد
   * مدّتَه، لكنّه لا يجري إلّا عند فتح التطبيق. فوليُّ الأمر الذي
   * يفتحه مرّةً في الأسبوعين يُطالَب بالدخول في كلّ مرّة، والطالبُ
   * بعد عطلةٍ كذلك.
   *
   * وليس في طولها فتحُ باب: الرمزُ يُدوَّر في كلّ تجديدٍ ويُلغى
   * سابقُه، ويُلغى عند الخروج، ويُفحَص صاحبُه `isActive` في كلّ مرّة.
   * فالخطرُ جهازٌ ضائعٌ لم يُخرَج منه — وعلاجُه الخروجُ لا تقصيرُ
   * المدّة على الناس جميعاً.
   *
   * و`JWT_REFRESH_EXPIRE` في البيئة يَسبق هذا الافتراض: فإن كانت
   * مضبوطةً على `7d` فلا يُغني تبديلُ الافتراض شيئاً.
   */
  const expiresAt = new Date();
  const expireDays = parseInt(process.env.JWT_REFRESH_EXPIRE?.replace('d', '')) || 90;
  expiresAt.setDate(expiresAt.getDate() + expireDays);

  await RefreshToken.create({
    token,
    user: userId,
    expiresAt,
    createdByIp: ipAddress
  });

  return { token, expiresAt };
};

/**
 * إنشاء OTP عشوائي آمن مكون من 6 أرقام
 */
const generateOTP = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

// حالُ دار المستخدم: أمقبولةٌ هي أم معلَّقةٌ أم مرفوضة. ولها قراءةٌ واحدة
// في `/auth/me` وفي ردّ الدخول جميعاً، وإلّا تناقض البابان.
const instituteState = async (instituteId) => {
  if (!instituteId) {
    return { institutePending: false, instituteApprovalStatus: null, instituteRejectionReason: '' };
  }
  const inst = await Institute.findById(instituteId)
    .select('approvalStatus rejectionReason')
    .lean();
  const status = inst ? (inst.approvalStatus || 'approved') : 'approved';
  return {
    institutePending: status !== 'approved',
    instituteApprovalStatus: status,
    instituteRejectionReason: status === 'rejected' ? (inst.rejectionReason || '') : ''
  };
};

const userPayload = async (user) => ({
  id: user._id,
  name: user.name,
  phoneNumber: user.phoneNumber,
  role: user.role,
  institute: user.institute,
  group: user.group,
  // يحتاج المستخدم لإنشاء دار أو الانضمام لدار قبل استخدام التطبيق
  needsOnboarding: !user.institute,
  // **وحالُ الدار من ردّ الدخول.** كانت تُترك لـ`/auth/me` وحده، فيَقرأ
  // الموجّهُ في تلك اللحظة داراً مقبولة — والغياب عنده كالقَبول — فيعبُر
  // صاحبُ الدار المعلّقة إلى الرئيسية ثم يُردّ إلى الانتظار.
  ...(await instituteState(user.institute)),
  // مطوّر المنصة — يرى لوحة تحكم المطوّر في التطبيق
  isPlatformAdmin: isPlatformAdmin(user),
  // هل عيّن كلمة سر؟ (الحسابات المنشأة إدارياً تدخل أول مرة بالكود)
  hasPassword: !!user.password
});

const issueTokens = async (req, user) => {
  const accessToken = generateAccessToken(user._id);
  const ipAddress = req.ip || req.connection.remoteAddress;
  const { token: refreshToken } = await generateRefreshToken(user._id, ipAddress);
  return { accessToken, refreshToken };
};

/**
 * **الدخولُ ببصمة الإصبع — رمزٌ للجهاز لا كلمةُ مرورٍ مخزَّنة.**
 *
 * جلسةُ المستخدم تنقضي بعد سبعة أيّام من تركها، فيُطلَب منه كتابةُ كلمة
 * مروره من جديد. والمطلوبُ أن يدخل ببصمته.
 *
 * **ولا تُحفَظ كلمةُ المرور في الجهاز لأجل ذلك**: هي واحدةٌ يُعيدها
 * الناسُ في مواضعَ أخرى، ومن كسر جهازاً بلغها، ولا تُبطَل عن بُعد إلّا
 * بتغييرها كلِّها. فيُمنَح الجهازُ رمزاً له وحده، يُحفَظ خلف بصمة صاحبه
 * في Keychain أو EncryptedSharedPreferences.
 *
 * **والبصمةُ حارسُ الجهاز لا حجّةٌ عند الخادم**: الخادمُ لا يعلم — ولا
 * ينبغي أن يُصدّق — أنّ لمساً وقع. إنّما يعلم أنّ الرمزَ الذي أصدره جاءه،
 * والبصمةُ هي التي فتحت خزانةَ الجهاز عنه. ولو صُدّق العميلُ في دعوى
 * البصمة لصارت بابَ التفافٍ على المصادقة لا حارساً لها.
 */

// @desc    إصدارُ رمز جهازٍ مأذونٍ له بالدخول بالبصمة
// @route   POST /api/auth/devices
// @access  Private
exports.enrollTrustedDevice = async (req, res) => {
  try {
    // ولصاحب الحساب لا للملفّ الفرعيّ: الدخولُ دخولُ الحساب
    const ownerId = accountOwnerId(req);

    const token = TrustedDevice.newToken();
    const expiresAt = new Date(
      Date.now() + TRUSTED_DEVICE_DAYS * 24 * 60 * 60 * 1000
    );
    const name = `${req.body?.name ?? ''}`.trim().slice(0, 60) || 'جهاز';
    const platform = ['android', 'ios'].includes(req.body?.platform)
      ? req.body.platform
      : 'other';

    const device = await TrustedDevice.create({
      user: ownerId,
      tokenHash: TrustedDevice.hash(token),
      name,
      platform,
      expiresAt
    });

    /**
     * **وما زاد على الحدّ يسقط أقدمُه استعمالاً.**
     *
     * فالرموزُ تتراكم كما تراكمت رموزُ الإشعارات حتى بلغت أربعين: يُعاد
     * تثبيتُ التطبيق فيُصدَر رمزٌ جديد، ويبقى القديمُ مأذوناً له ستّة
     * أشهر. وكلُّ رمزٍ باقٍ بابُ دخولٍ إلى الحساب.
     *
     * ويُبطَل ولا يُمحى: السجلُّ يُقرأ في «أجهزتي» فيُعرَف متى أُبطل.
     */
    const live = await TrustedDevice.find({
      user: ownerId, revokedAt: null, expiresAt: { $gt: new Date() }
    }).sort({ lastUsedAt: -1, createdAt: -1 }).select('_id').lean();
    if (live.length > MAX_TRUSTED_DEVICES) {
      const stale = live.slice(MAX_TRUSTED_DEVICES).map((d) => d._id);
      await TrustedDevice.updateMany(
        { _id: { $in: stale } }, { $set: { revokedAt: new Date() } }
      );
    }

    logger.info(`Trusted device enrolled for account ${ownerId}`);
    // **والرمزُ الخامُ يُردّ مرّةً واحدةً ولا يُكتب في مكان** — فالمخزون
    // جُزاءتُه، ومن قرأ القاعدةَ لم يجد ما يدخل به
    res.status(201).json({
      success: true,
      message: 'فُعِّل الدخول بالبصمة على هذا الجهاز',
      data: { deviceToken: token, deviceId: device._id, expiresAt }
    });
  } catch (error) {
    logger.error('Error in enrollTrustedDevice:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر تفعيل الدخول بالبصمة' });
  }
};

// @desc    الدخولُ برمز الجهاز (بعد أن تفتحه البصمةُ في الجهاز)
// @route   POST /api/auth/devices/login
// @access  Public
exports.loginWithTrustedDevice = async (req, res) => {
  try {
    const raw = `${req.body?.deviceToken ?? ''}`.trim();
    // **ورمزٌ لا يُعرَف كرمزٍ أُبطل**: لا يُفرَّق بينهما في الردّ، لئلّا
    // يُعرَف من التفريق أيُّ الرموز كان صحيحاً يوماً
    const deny = () => res.status(401).json({
      success: false,
      code: 'DEVICE_NOT_TRUSTED',
      message: 'انتهت صلاحية الدخول بالبصمة — ادخل بكلمة السر مرّةً'
    });
    if (!raw) return deny();

    const device = await TrustedDevice.findOne({
      tokenHash: TrustedDevice.hash(raw)
    });
    if (!device || !device.isActive()) return deny();

    const user = await User.findById(device.user);
    // وحسابٌ أُوقف لا يُفتَح برمزٍ قديم
    if (!user || !user.isActive) return deny();

    device.lastUsedAt = new Date();
    await device.save();

    const tokens = await issueTokens(req, user);
    logger.info(`Biometric login for account ${user._id}`);
    res.status(200).json({
      success: true,
      message: 'تم تسجيل الدخول',
      data: { ...tokens, user: await userPayload(user) }
    });
  } catch (error) {
    logger.error('Error in loginWithTrustedDevice:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر تسجيل الدخول' });
  }
};

// @desc    إبطالُ إذن هذا الجهاز برمزه — لمن أطفأ البصمةَ من جهازه
// @route   POST /api/auth/devices/revoke-mine
// @access  Private
exports.revokeMyTrustedDevice = async (req, res) => {
  try {
    /**
     * وبالرمز لا بالمعرِّف: الجهازُ يحفظ رمزَه ولا يحفظ رقمَ سطره.
     *
     * **ويُقيَّد بالحساب مع ذلك**: الرمزُ وحده كافٍ للدلالة، ولكنّ
     * تقييدَه يمنع أن يُبطِل حاملُ رمزٍ مسروقٍ جهازاً لغير صاحبه.
     */
    const raw = `${req.body?.deviceToken ?? ''}`.trim();
    if (raw) {
      await TrustedDevice.updateOne(
        {
          tokenHash: TrustedDevice.hash(raw),
          user: accountOwnerId(req),
          revokedAt: null
        },
        { $set: { revokedAt: new Date() } }
      );
    }
    // **ويُردّ النجاحُ على كلّ حال**: الغرضُ أن يُطفأ البابُ، وقد مُحي
    // الرمزُ من الجهاز قبل النداء. ولو رُدّ خطأٌ لرأى المستخدمُ عطباً
    // في عمليةٍ تمّت عنده
    res.status(200).json({ success: true, message: 'أُطفئ الدخول بالبصمة' });
  } catch (error) {
    logger.error('Error in revokeMyTrustedDevice:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر إطفاء الدخول بالبصمة' });
  }
};

// @desc    أجهزةُ الحساب المأذون لها
// @route   GET /api/auth/devices
// @access  Private
exports.listTrustedDevices = async (req, res) => {
  try {
    const devices = await TrustedDevice.find({
      user: accountOwnerId(req), revokedAt: null, expiresAt: { $gt: new Date() }
    }).sort({ lastUsedAt: -1, createdAt: -1 })
      .select('name platform lastUsedAt createdAt expiresAt').lean();
    res.status(200).json({ success: true, data: devices });
  } catch (error) {
    logger.error('Error in listTrustedDevices:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب الأجهزة' });
  }
};

// @desc    إبطالُ إذن جهاز — للجهاز الضائع، ولمن أطفأ البصمة
// @route   DELETE /api/auth/devices/:id
// @access  Private
exports.revokeTrustedDevice = async (req, res) => {
  try {
    // **وبالحساب يُقيَّد لا بالمعرِّف وحده** — وإلّا أبطل أحدُهم أجهزةَ غيره
    const { modifiedCount } = await TrustedDevice.updateOne(
      { _id: req.params.id, user: accountOwnerId(req), revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    if (modifiedCount === 0) {
      return res.status(404).json({ success: false, message: 'الجهاز غير موجود' });
    }
    res.status(200).json({ success: true, message: 'أُبطل إذن الجهاز' });
  } catch (error) {
    logger.error('Error in revokeTrustedDevice:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر إبطال الجهاز' });
  }
};

// @desc    Request OTP for login/register
// @route   POST /api/auth/request-otp
// @access  Public
exports.requestOTP = async (req, res) => {
  try {
    const { phoneNumber, intent } = req.body;

    // شاشة «إنشاء حساب جديد» ترسل intent=register. الرقم الذي له حساب
    // يُردّ من هنا بدل أن يمضي في المسار كاملاً — اسماً وملفات ورمز دعوة —
    // ثم يجد نفسه داخل حسابه القديم بلا تفسير.
    if (intent === 'register') {
      const existing = await User.findOne({ phoneNumber }).select('_id');
      if (existing) {
        return res.status(409).json({
          success: false,
          code: 'PHONE_ALREADY_REGISTERED',
          message:
            'هذا الرقم له حساب بالفعل — سجّل الدخول بكلمة سرك أو استعدها'
        });
      }
    }

    // النيّةُ نصٌّ من العميل، فتُقصّ قبل أن تُكتَب في السجلّ
    const loggedIntent = String(intent || '').slice(0, 32);
    const ip = req.ip || '';

    // **وسقفٌ على الرقمِ لا على العنوان وحدَه.** فحدُّ `otpLimiter`
    // على الـIP، والرقمُ نفسُه كان بلا سقف: عشرةُ عناوينَ تُرسل خمسين
    // رسالةً إلى شخصٍ واحد — إزعاجاً له وفاتورةً على الدار.
    const limits = limitsFromEnv();
    const now = Date.now();
    const windowStart = new Date(now - limits.windowMs);

    const [lastSent, sentInWindow] = await Promise.all([
      OtpRequest.findOne({ phoneNumber, sent: true }).sort({ createdAt: -1 }),
      OtpRequest.countDocuments({
        phoneNumber,
        sent: true,
        createdAt: { $gte: windowStart }
      })
    ]);

    const verdict = throttleState({
      now,
      lastSentAt: lastSent ? new Date(lastSent.createdAt).getTime() : null,
      sentInWindow,
      ...limits
    });

    if (!verdict.allowed) {
      // **والمردودُ يُكتَب كالمقبول**: محاولةٌ مكبوحةٌ هي أوّلُ ما
      // يُنظَر فيه عند شكوى «رمزٌ لم أطلبه»
      await OtpRequest.create({
        phoneNumber,
        ip,
        intent: loggedIntent,
        sent: false,
        blockedReason: verdict.reason
      });
      logger.warn('OTP request throttled', {
        phoneNumber,
        ip,
        intent: loggedIntent,
        reason: verdict.reason
      });
      res.set('Retry-After', String(verdict.retryAfterSeconds));
      return res.status(429).json({
        success: false,
        code: 'OTP_THROTTLED',
        message:
          verdict.reason === 'cooldown'
            ? 'أُرسل رمزٌ قبل قليل — انتظر دقيقةً ثم أعد المحاولة'
            : 'تجاوزتَ عدد الرموز المسموح بها لهذا الرقم، حاول بعد ساعة',
        retryAfterSeconds: verdict.retryAfterSeconds
      });
    }

    const otp = generateOTP();

    // Delete any existing OTPs for this phone number
    await OTP.deleteMany({ phoneNumber });

    // Save new OTP (hashed — never stored in plain text)
    await OTP.createForPhone(phoneNumber, otp);

    // Send SMS
    let sent = false;
    if (process.env.NODE_ENV === 'production') {
      await sendSMS(phoneNumber, `رمز التحقق لتطبيق شيخي: ${otp}`);
      // **ولا يُعَدّ إلّا ما مضى**: لو رمت البوّابةُ خطأً لم تُرسَل
      // رسالةٌ ولم تُحسَب فاتورةٌ، فلا يُقيَّد صاحبُ الرقم بها
      sent = true;
    } else {
      // For local development only — the plain OTP is never logged in production
      console.log(`[DEV ONLY] OTP for ${phoneNumber}: ${otp}`);
    }

    await OtpRequest.create({
      phoneNumber,
      ip,
      intent: loggedIntent,
      sent,
      blockedReason: null
    });

    // **والعنوانُ والنيّةُ في السطر**: كان «OTP requested for <الرقم>»
    // وحدَه، فلمّا سُئل «من طلبه؟» لم يكن في السجلّ جواب
    logger.info('OTP requested', { phoneNumber, ip, intent: loggedIntent, sent });

    res.status(200).json({
      success: true,
      message: 'تم إرسال رمز التحقق إلى رقم هاتفك'
    });
  } catch (error) {
    logger.error('Error in requestOTP:', { error: error.message, stack: error.stack });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في إرسال رمز التحقق'
    });
  }
};

// @desc    تسجيل الدخول بكلمة السر (المسار الاعتيادي)
// @route   POST /api/auth/login
// @access  Public
exports.login = async (req, res) => {
  try {
    const { phoneNumber, password } = req.body;

    const user = await User.findOne({ phoneNumber }).select('+password');

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'رقم الجوال أو كلمة السر غير صحيحة'
      });
    }

    if (!user.password) {
      // حساب أُنشئ إدارياً أو قديم بلا كلمة سر — الدخول الأول بالكود
      return res.status(403).json({
        success: false,
        code: 'NEEDS_PASSWORD_SETUP',
        message: 'لا توجد كلمة سر لهذا الحساب — ادخل برمز التحقق وعيّن كلمة سرك'
      });
    }

    if (!(await user.comparePassword(password))) {
      return res.status(401).json({
        success: false,
        message: 'رقم الجوال أو كلمة السر غير صحيحة'
      });
    }

    user.lastLogin = new Date();
    await user.save();

    const tokens = await issueTokens(req, user);
    logger.info(`User logged in (password): ${user._id}`);

    res.status(200).json({
      success: true,
      message: 'تم تسجيل الدخول بنجاح',
      data: { ...tokens, isNewUser: false, user: await userPayload(user) }
    });
  } catch (error) {
    logger.error('Error in login:', { error: error.message, stack: error.stack });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تسجيل الدخول'
    });
  }
};

// @desc    Verify OTP: تسجيل حساب جديد، أو استعادة/تعيين كلمة السر
// @route   POST /api/auth/verify-otp
// @access  Public
// ملاحظة أمنية: الدور (role) لا يُقبل من العميل إطلاقاً.
// كل مستخدم جديد يُسجَّل بدور student، وتُعيَّن الأدوار الأخرى من إدارة الدار.
/**
 * يحلّ رمز دعوة الدار إن أُرسل.
 *
 * **وكان يفحص الصلاحيةَ وحدَها**: لا إغلاقَ التسجيل ولا موافقةَ
 * الإدارة. فمن أغلق التسجيلَ في داره منع القديمَ (`joinInstitute`
 * يفحصه) ولم يمنع الجديد — يُنشئ حساباً بالرمز نفسِه فيدخل.
 * **والإغلاقُ الذي يُتجاوَز أسوأُ من عدمه**: صاحبُ الدار يحسب بابَه
 * مغلقاً وهو مفتوح. فصار الشرطُ من `instituteJoinGate` كالمسار الآخر.
 *
 * @returns {Promise<null|{rejection: string}|Object>} null بلا رمز،
 *          و`{rejection}` إن مُنع، وإلا وثيقة الدار.
 */
const resolveInviteCode = async (code) => {
  if (!code) return null;
  const institute = await Institute.findOne({
    inviteCode: String(code).toUpperCase().trim(),
    isActive: true
  });
  const rejection = joinRejection(institute);
  return rejection ? { rejection } : institute;
};

exports.verifyOTP = async (req, res) => {
  try {
    const { phoneNumber, otp, name, password, newPassword, instituteInviteCode } = req.body;

    if (!otp) {
      return res.status(400).json({
        success: false,
        message: 'رمز التحقق مطلوب'
      });
    }

    // اسم الدار التي انضمّ إليها الآن بالرمز — ليُخبَر به بدل صمت مربك
    let joinedInstitute = null;

    // دفاع ثانٍ: رمز التحقق قد يُطلب من مسار آخر، فنفحص النيّة هنا أيضاً
    if (req.body.intent === 'register') {
      const existing = await User.findOne({ phoneNumber }).select('_id');
      if (existing) {
        return res.status(409).json({
          success: false,
          code: 'PHONE_ALREADY_REGISTERED',
          message: 'هذا الرقم له حساب بالفعل — سجّل الدخول بكلمة سرك'
        });
      }
    }

    const otpRecord = await OTP.findOne({
      phoneNumber,
      verified: false,
      expiresAt: { $gt: new Date() }
    });

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: 'رمز التحقق منتهي الصلاحية، يرجى طلب رمز جديد'
      });
    }

    // Check attempts before validating OTP
    if (otpRecord.attempts >= 5) {
      return res.status(400).json({
        success: false,
        message: 'تجاوزت الحد الأقصى من المحاولات، يرجى طلب رمز جديد'
      });
    }

    // Validate OTP against the stored hash
    if (!otpRecord.verifyCode(otp)) {
      otpRecord.attempts += 1;
      await otpRecord.save();

      return res.status(400).json({
        success: false,
        message: 'رمز التحقق غير صحيح'
      });
    }

    // رمز الدعوة يُفحص **قبل** استهلاك رمز التحقق: الأخير يُستعمل مرّة
    // واحدة، فردُّ الطلب لأجل دعوةٍ خاطئة بعد تعليمه مستهلَكاً كان يحرق
    // رمزاً سليماً ويُلزم صاحبه بطلب رمزٍ جديد بلا ذنب.
    const invited = await resolveInviteCode(instituteInviteCode);
    if (invited && invited.rejection) {
      /**
       * **والحارسُ يقول السببَ، وهذا المسارُ يختار رمزَ حالته.**
       *
       * فـ`JOIN_STATUS` عقدُ `joinInstitute`: ٤٠٤ لرمزٍ لا دارَ له.
       * وهذا المسارُ كان يردّ ٤٠٠ لكلّ رمزٍ لا يصحّ، فلمّا وُحِّدت
       * الرموزُ تبدّل عقدُه — **وكشفه `chatDirectory`** (٤٠٤ مكان
       * ٤٠٠). وتبديلُ عقدٍ قائمٍ بلا داعٍ يكسر عملاءَ لا نراهم.
       *
       * فالسببُ مشتركٌ والرمزُ لكلِّ بابٍ كما كان: ما لا يصحّ من
       * الرمز ٤٠٠، وما يصحّ ويُمنَع ٤٠٣. ويُقال سببُه بعينه، فمن
       * رُدّ بواحدٍ لأربعةٍ لا يدري أيَطلب رمزاً أم يكلّم الدار.
       */
      const status = ['invalid', 'expired'].includes(invited.rejection)
        ? 400
        : 403;
      return res.status(status).json({
        success: false,
        code: `INVITE_${invited.rejection.toUpperCase()}`,
        message: JOIN_MESSAGES[invited.rejection]
      });
    }

    // Mark OTP as verified (single use)
    otpRecord.verified = true;
    await otpRecord.save();

    // Check if user exists
    let user = await User.findOne({ phoneNumber }).select('+password');
    let isNewUser = false;

    if (!user) {
      // ----- تسجيل حساب جديد: يتطلب الاسم وكلمة سر -----
      // الاسم الرباعي بالعربية — سياسة الدور في السجلات والشهادات
      const checked = validateArabicFullName(name);
      if (!checked.ok) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_NAME',
          message: checked.message
        });
      }

      const chosenPassword = password || newPassword;
      if (!chosenPassword || chosenPassword.length < 6) {
        return res.status(400).json({
          success: false,
          code: 'PASSWORD_REQUIRED',
          message: 'كلمة السر مطلوبة للتسجيل (6 أحرف على الأقل)'
        });
      }

      const instituteId = invited ? invited._id : null;

      user = await User.create({
        phoneNumber,
        name: checked.name,
        password: chosenPassword,
        role: 'student',
        institute: instituteId,
        memberships: instituteId
          ? [{ institute: instituteId, role: 'student', group: null }]
          : [],
        isPhoneVerified: true,
        lastLogin: new Date()
      });
      isNewUser = true;
    } else {
      // ----- مستخدم موجود: استعادة/تعيين كلمة السر عبر الكود -----
      if (newPassword) {
        if (newPassword.length < 6) {
          return res.status(400).json({
            success: false,
            message: 'كلمة السر يجب أن تكون 6 أحرف على الأقل'
          });
        }
        user.password = newPassword; // تُجزّأ تلقائياً في pre-save
      }
      // رمز الدعوة كان يُتجاهَل لمن له حساب: يدخل الرمز فلا ينضمّ لشيء
      // ولا يُخبَر بذلك. الآن يُضمّ للدار كعضوٍ جديد ما لم يكن فيها.
      if (invited && !user.membershipFor(invited._id)) {
        user.memberships.push({
          institute: invited._id,
          role: 'student',
          group: null
        });
        user.setActiveMembership(user.memberships[user.memberships.length - 1]);
        joinedInstitute = invited.name;
        syncGeneralRoomAsync(invited._id);
      }

      user.isPhoneVerified = true;
      user.lastLogin = new Date();
      await user.save();
    }

    const tokens = await issueTokens(req, user);

    logger.info(`User logged in (OTP): ${user._id} (${user.phoneNumber})`);

    res.status(200).json({
      success: true,
      message: joinedInstitute
        ? `تم تسجيل الدخول وانضمامك إلى ${joinedInstitute}`
        : (isNewUser ? 'تم إنشاء حسابك بنجاح' : 'هذا الرقم مسجَّل — تم الدخول لحسابك'),
      data: {
        ...tokens,
        isNewUser,
        joinedInstitute,
        user: await userPayload(user)
      }
    });
  } catch (error) {
    logger.error('Error in verifyOTP:', { error: error.message, stack: error.stack });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في التحقق من الرمز'
    });
  }
};

// @desc    Get current logged in user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('+password')
      .populate('institute',
        'name logo inviteCode inviteCodeExpiresAt approvalStatus rejectionReason')
      // صورة الحلقة تظهر في بطاقة «حلقتي» بالصفحة الرئيسية
      .populate('group', 'name image')
      .populate('memberships.institute', 'name logo');

    // رمز الدعوة يُكشف فقط للمشرف/مدير الدار — لا يُسرَّب لبقية الأعضاء
    let institute = user.institute;
    const canManage = ['super_admin', 'admin'].includes(user.role);
    if (institute && !canManage && institute.toObject) {
      const obj = institute.toObject();
      delete obj.inviteCode;
      delete obj.inviteCodeExpiresAt;
      institute = obj;
    }

    // هل يملك المستخدم مطبعة؟ (يظهر له مدخل لوحة المطبعة)
    const ownsPress = !!(await Press.exists({ owner: user._id }));

    // عددُ ملفّات الحساب — المالكُ ومن تحته. ويُعدّ من المالك لا من
    // الملفّ النشط، إذ لا فروعَ تحت الفرعيّ
    const ownerId = req.account ? req.account._id : user._id;
    const profileCount = 1 + await User.countDocuments({
      accountOwner: ownerId,
      isActive: true
    });

    // أبناؤه المرتبطون به — ولاية الأمر ليست حكراً على دور «ولي أمر»،
    // فالمشرف أو الشيخ قد يكون ولي أمر ابنه في الدار نفسها
    // محصورون بالدار النشطة — الحساب قد يكون عضواً في أكثر من دار
    const children = user.institute
      ? await User.find({
          parentId: user._id,
          ...User.memberQuery(user.institute, 'student')
        }).select('name').lean()
      : [];

    // المستحقات المالية وحالة التجميد للعضوية النشطة (لعرض تنبيه للطالب)
    const activeMembership = user.membershipFor
      ? user.membershipFor(user.institute)
      : null;
    const dues = activeMembership?.dues
      ? {
          amount: activeMembership.dues.amount || 0,
          frozen: !!activeMembership.dues.frozen,
          note: activeMembership.dues.note || ''
        }
      : { amount: 0, frozen: false, note: '' };

    res.status(200).json({
      success: true,
      data: {
        id: user._id,
        name: user.name,
        phoneNumber: user.phoneNumber,
        role: user.role,
        institute,
        group: user.group,
        // كل حلقات العضو في داره النشطة (قد ينتسب لأكثر من حلقة)
        groups: activeMembership?.groups?.length
          ? activeMembership.groups
          : (user.group ? [user.group] : []),
        avatar: user.avatar,
        whatsapp: user.whatsapp,
        needsOnboarding: !user.institute,
        // الدار النشطة بانتظار موافقة الإدارة أو مرفوضة (لعرض شاشة انتظار)
        institutePending: !!(institute && institute.approvalStatus &&
          institute.approvalStatus !== 'approved'),
        instituteApprovalStatus: institute ? (institute.approvalStatus || 'approved') : null,
        // سببُ الرفض إن رُفضت — تعرضه شاشةُ الانتظار، فلا يبقى صاحبُها
        // ينتظر موافقةً لن تأتي وهو لا يدري لِمَ لم تأتِ
        instituteRejectionReason:
          institute && institute.approvalStatus === 'rejected'
            ? (institute.rejectionReason || '')
            : '',
        isPlatformAdmin: isPlatformAdmin(user),
        ownsPress,
        dues,
        children: children.map((c) => c.name),
        childrenIds: children.map((c) => c._id),
        isSubProfile: !!user.accountOwner,
        /**
         * **كم ملفّاً تحت هذا الحساب؟**
         *
         * به يعرف التطبيقُ أنّ عليه أن يسأل «أيُّ ملفٍّ أنت؟» بعد
         * الدخول بدل أن يقع على المالك صامتاً. وأبٌ أنشأ لابنه حساباً
         * من هاتفه ثمّ جعل نفسَه ملفّاً فرعيّاً فيه يدخل برقمه فيقع
         * على ابنه — فيرى طالباً واحداً ويظنّ بقيّة أبنائه ضاعوا.
         *
         * ويُعدّ من **مالك الحساب** لا من الملفّ النشط: فالفرعيُّ لا
         * فروعَ تحته، ولو عُدَّ منه لَرجع واحداً فلم يُسأل أحدٌ أبداً.
         */
        profilesCount: profileCount,
        hasPassword: !!user.password,
        memberships: user.memberships.map((m) => ({
          instituteId: m.institute?._id || m.institute,
          instituteName: m.institute?.name || '',
          role: m.role
        }))
      }
    });
  } catch (error) {
    logger.error('Error in getMe:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات المستخدم'
    });
  }
};

// @desc    Refresh access token
// @route   POST /api/auth/refresh-token
// @access  Public
exports.refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token مطلوب'
      });
    }

    const tokenDoc = await RefreshToken.findOne({ token: refreshToken });

    if (!tokenDoc) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token غير صالح'
      });
    }

    if (!tokenDoc.isActive()) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token منتهي الصلاحية أو ملغي'
      });
    }

    const user = await User.findById(tokenDoc.user);

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'المستخدم غير موجود أو غير نشط'
      });
    }

    const newAccessToken = generateAccessToken(user._id);

    // Rotation: إنشاء refresh token جديد وإلغاء القديم
    const ipAddress = req.ip || req.connection.remoteAddress;
    const { token: newRefreshToken } = await generateRefreshToken(user._id, ipAddress);

    tokenDoc.revoked = true;
    tokenDoc.revokedAt = new Date();
    tokenDoc.revokedByIp = ipAddress;
    tokenDoc.replacedByToken = newRefreshToken;
    await tokenDoc.save();

    logger.info(`Tokens refreshed for user: ${user._id}`);

    res.status(200).json({
      success: true,
      message: 'تم تحديث الجلسة بنجاح',
      data: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken
      }
    });
  } catch (error) {
    logger.error('Error in refreshToken:', { error: error.message, stack: error.stack });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث الجلسة'
    });
  }
};

// @desc    Logout user and revoke refresh token
// @route   POST /api/auth/logout
// @access  Private
exports.logout = async (req, res) => {
  try {
    const { refreshToken, fcmToken } = req.body;

    if (refreshToken) {
      const tokenDoc = await RefreshToken.findOne({ token: refreshToken });

      if (tokenDoc && tokenDoc.isActive()) {
        tokenDoc.revoked = true;
        tokenDoc.revokedAt = new Date();
        tokenDoc.revokedByIp = req.ip || req.connection.remoteAddress;
        await tokenDoc.save();
      }
    }

    // Remove this device's FCM token (stored on the account owner).
    // ويُشذَّب كما شُذِّب عند التسجيل: المحفوظُ هو المشذَّب، فالنزعُ
    // بالخام لا يُصيبه
    if (typeof fcmToken === 'string' && fcmToken.trim() !== '') {
      const ownerId = req.account ? req.account._id : req.user._id;
      await User.findByIdAndUpdate(
        ownerId, { $pull: { fcmTokens: fcmToken.trim() } }
      );
    }

    logger.info(`User logged out: ${req.user.id}`);

    res.status(200).json({
      success: true,
      message: 'تم تسجيل الخروج بنجاح'
    });
  } catch (error) {
    logger.error('Error in logout:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تسجيل الخروج'
    });
  }
};

// @desc    Revoke a specific refresh token
// @route   POST /api/auth/revoke-token
// @access  Private
exports.revokeToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token مطلوب'
      });
    }

    const tokenDoc = await RefreshToken.findOne({ token: refreshToken, user: req.user.id });

    if (!tokenDoc) {
      return res.status(404).json({
        success: false,
        message: 'Refresh token غير موجود'
      });
    }

    if (tokenDoc.revoked) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token ملغي بالفعل'
      });
    }

    tokenDoc.revoked = true;
    tokenDoc.revokedAt = new Date();
    tokenDoc.revokedByIp = req.ip || req.connection.remoteAddress;
    await tokenDoc.save();

    res.status(200).json({
      success: true,
      message: 'تم إلغاء الجلسة بنجاح'
    });
  } catch (error) {
    logger.error('Error in revokeToken:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في إلغاء الجلسة'
    });
  }
};

// @desc    Register/refresh this device's FCM token for push notifications
// @route   POST /api/auth/fcm-token
// @access  Private
exports.registerFcmToken = async (req, res) => {
  try {
    const { fcmToken } = req.body;

    /**
     * **ونصّاً لا غير — والأنبوبُ لا يُقوّم ما يُكتب به.**
     *
     * كان `$addToSet` يمرّ بتقويم Mongoose على شكل الحقل (`[String]`)،
     * فما جاء غيرَ نصٍّ رُدّ أو قُوّم. والأنبوبُ (`update pipeline`)
     * يُكتَب خاماً بلا تقويم — فجسمٌ فيه `{"fcmToken": {...}}` يُكتب
     * كائناً في مصفوفة الرموز، فيفسد الحقلُ ويرمي `sendPush` بعد حين
     * على مستخدمٍ لا ذنبَ له.
     *
     * فما ضمنه الشكلُ يضمنه الحارسُ بعد أن تُرك الشكل.
     */
    if (!fcmToken || typeof fcmToken !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'FCM token مطلوب'
      });
    }

    /**
     * **ويُشذَّب ويُحَدّ.**
     *
     * فالفراغُ وحدَه يمرّ من الحارس أعلاه — `' '` نصٌّ غيرُ فارغ — فيُكتب
     * رمزاً لا يدلّ على جهاز. ولا حدَّ لطوله كذلك: رمزُ فايربيس دون
     * المئتين حرفاً، فما جاوز الخمسَ مئةٍ ليس رمزاً على حال — وحفظُه
     * يُثقل الوثيقةَ ويُثقل كلَّ إشعارٍ يُرسَل بعده.
     */
    const token = fcmToken.trim();
    if (token === '' || token.length > MAX_TOKEN_LENGTH) {
      return res.status(400).json({
        success: false,
        message: 'FCM token غير صالح'
      });
    }

    // الجهاز يخصّ مالك الحساب — إشعارات كل الملفات تصل لهاتفه
    const ownerId = req.account ? req.account._id : req.user._id;

    /**
     * **ورموزُ الأجهزة تُقلَّم بالحدّ — وكانت تتراكم بلا نهاية.**
     *
     * كان `$addToSet` يضيف ولا يُخرج شيئاً، ورمزُ الجهاز يتبدّل: يُعاد
     * تثبيتُ التطبيق، أو تُمحى بياناتُه، أو يُبنى بناءٌ جديد — فيُولَد
     * رمزٌ جديدٌ ويبقى القديمُ إلى الأبد. فبلغت في حسابٍ واحدٍ أربعين،
     * أكثرُها لأجهزةٍ وبناءاتٍ لم تعد موجودة.
     *
     * وضررُه ليس في الحجم: كلُّ إشعارٍ يُرسَل إلى الأربعين، فيُثقَل
     * الإرسالُ ويمتلئ سجلُّ الأعطال بأخطاءِ رموزٍ ميّتة تُخفي ما يهمّ.
     *
     * والتقليمُ بالموت وحده لا يكفي (`invalidTokens`): رمزٌ فشل
     * لعلّةٍ في الإعداد — `third-party-auth-error` مثلاً — ليس ميّتاً
     * ولا يجوز حذفُه، فيبقى وإن كان لجهازٍ هُجر.
     *
     * فيُحفَظ **آخرُ ما استُعمل** منها: يُنزَع الرمزُ إن كان ثمّ يُلحَق
     * بالآخر ثمّ يُقتصَر على العدد. فالجهازُ الذي يفتح التطبيقَ يتقدّم،
     * ومن لم يُفتَح منذ عشرة أجهزةٍ يسقط من ذيلها.
     *
     * وفي أنبوبٍ واحد (`update pipeline`) لا في أمرين: أمران بينهما
     * فرجةٌ يقع فيها إقلاعان متزامنان فيُنزَع الرمزُ ولا يُلحَق.
     */
    await User.updateOne({ _id: ownerId }, [
      {
        $set: {
          fcmTokens: {
            $slice: [
              {
                $concatArrays: [
                  {
                    $filter: {
                      input: { $ifNull: ['$fcmTokens', []] },
                      cond: { $ne: ['$$this', token] }
                    }
                  },
                  [token]
                ]
              },
              -MAX_DEVICE_TOKENS
            ]
          }
        }
      }
    ]);

    res.status(200).json({
      success: true,
      message: 'تم تسجيل الجهاز للإشعارات'
    });
  } catch (error) {
    logger.error('Error in registerFcmToken:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تسجيل الجهاز'
    });
  }
};

// معرّف مالك الحساب من الطلب (سواء كان الملف النشط المالك أو ملفاً فرعياً)
const accountOwnerId = (req) => (req.account ? req.account._id : req.user._id);

const MAX_PROFILES = parseInt(process.env.MAX_PROFILES) || 8;

// كلمة التأكيد التي يكتبها المستخدم قبل حذف حسابه نهائياً
const DELETE_CONFIRM_WORD = 'حذف';

// @desc    قائمة ملفات الحساب (المالك + الملفات الفرعية)
// @route   GET /api/auth/profiles
// @access  Private
exports.getProfiles = async (req, res) => {
  try {
    const ownerId = accountOwnerId(req);
    const profiles = await User.find({
      $or: [{ _id: ownerId }, { accountOwner: ownerId }],
      isActive: true
    })
      .select('name avatar role institute accountOwner')
      .populate('institute', 'name')
      .sort({ accountOwner: 1, createdAt: 1 });

    res.status(200).json({
      success: true,
      data: profiles.map((p) => ({
        id: p._id,
        name: p.name,
        avatar: p.avatar,
        role: p.role,
        isOwner: !p.accountOwner,
        instituteName: p.institute?.name || null,
        needsOnboarding: !p.institute
      }))
    });
  } catch (error) {
    logger.error('Error in getProfiles:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الملفات' });
  }
};

// @desc    إنشاء ملف فرعي جديد تحت الحساب (بلا رقم/كلمة سر)
// @route   POST /api/auth/profiles
// @access  Private
exports.createProfile = async (req, res) => {
  try {
    const { name } = req.body;
    const checked = validateArabicFullName(name);
    if (!checked.ok) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_NAME',
        message: checked.message
      });
    }
    const ownerId = accountOwnerId(req);
    const count = await User.countDocuments({ accountOwner: ownerId });
    if (count >= MAX_PROFILES) {
      return res.status(400).json({
        success: false,
        message: `الحد الأقصى ${MAX_PROFILES} ملفات لكل حساب`
      });
    }
    const profile = await User.create({
      name: checked.name,
      accountOwner: ownerId,
      role: 'student',
      isPhoneVerified: true
    });
    res.status(201).json({
      success: true,
      message: 'تم إنشاء الملف',
      data: { id: profile._id, name: profile.name }
    });
  } catch (error) {
    logger.error('Error in createProfile:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إنشاء الملف' });
  }
};

// @desc    حذف ملف فرعي (لا يمكن حذف المالك)
// @route   DELETE /api/auth/profiles/:id
// @access  Private
exports.deleteProfile = async (req, res) => {
  try {
    const ownerId = accountOwnerId(req).toString();
    const profile = await User.findById(req.params.id);
    if (!profile || !profile.accountOwner ||
        profile.accountOwner.toString() !== ownerId) {
      return res.status(404).json({ success: false, message: 'الملف غير موجود' });
    }
    // منع حذف ملف يملك داراً (كي لا تبقى دار بلا مالك)
    const ownsDar = profile.memberships.some((m) => m.role === 'super_admin');
    if (ownsDar) {
      return res.status(400).json({
        success: false,
        message: 'هذا الملف مدير دار — انقل الإدارة أو احذف الدار أولاً'
      });
    }
    await User.findByIdAndDelete(profile._id);
    res.status(200).json({ success: true, message: 'تم حذف الملف' });
  } catch (error) {
    logger.error('Error in deleteProfile:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حذف الملف' });
  }
};

// @desc    ماذا سيُحذف مع حسابي؟ (تُعرض للمستخدم قبل التأكيد)
// @route   GET /api/auth/delete-account/preview
// @desc    تغيير كلمة السر من داخل الحساب
// @route   POST /api/auth/change-password
// @access  Private
//
// كلمة السر تخصّ الحساب لا الملف: الملفات الفرعية (الإخوة والأبناء) تدخل
// بكلمة سرٍ واحدة، فنقرأها ونكتبها على المالك أياً كان الملف المفتوح.
exports.changePassword = async (req, res) => {
  try {
    const owner = await User.findById(accountOwnerId(req)).select('+password');
    if (!owner) {
      return res.status(404).json({ success: false, message: 'الحساب غير موجود' });
    }

    const newPassword = `${req.body.newPassword ?? ''}`;
    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'كلمة السر الجديدة 6 أحرف على الأقل'
      });
    }

    // من له كلمة سر يُثبت أنه صاحبها: بلا هذا يكفي أن يترك جهازه مفتوحاً
    // لحظةً ليأخذ غيرُه الحساب كلَّه. ومن لا كلمة له (حساب أنشأته الإدارة)
    // يعيّنها الآن بلا سؤال عن قديمة لا وجود لها.
    if (owner.password) {
      const current = `${req.body.currentPassword ?? ''}`;
      if (!current) {
        return res.status(400).json({
          success: false,
          code: 'CURRENT_PASSWORD_REQUIRED',
          message: 'أدخل كلمة السر الحالية'
        });
      }
      const ok = await owner.comparePassword(current);
      if (!ok) {
        return res.status(401).json({
          success: false,
          code: 'CURRENT_PASSWORD_WRONG',
          message: 'كلمة السر الحالية غير صحيحة'
        });
      }
      if (current === newPassword) {
        return res.status(400).json({
          success: false,
          message: 'كلمة السر الجديدة مطابقة للحالية'
        });
      }
    }

    owner.password = newPassword; // تُجزّأ في pre-save
    await owner.save();

    // جلسات الأجهزة الأخرى تبقى قائمة عمداً: تغيير كلمة السر هنا ليس
    // «فقدتُها»، وإخراج المستخدم من كل أجهزته يفاجئه بلا سبب.
    logger.info(`Password changed for account ${owner._id}`);
    res.status(200).json({ success: true, message: 'تم تغيير كلمة السر' });
  } catch (error) {
    logger.error('Error in changePassword:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تغيير كلمة السر' });
  }
};

// @access  Private
exports.previewAccountDeletion = async (req, res) => {
  try {
    const rootId = accountOwnerId(req);
    const owner = await User.findById(rootId).select('+password');
    if (!owner) {
      return res.status(404).json({ success: false, message: 'الحساب غير موجود' });
    }

    const profiles = await User.find({
      $or: [{ _id: rootId }, { accountOwner: rootId }]
    }).select('name memberships');

    const ids = profiles.map((p) => p._id);
    const owned = await Institute.find({ owner: { $in: ids } }).select('name');

    // عدد الأعضاء الذين ستُحذف بياناتهم في تلك الدور
    let affectedMembers = 0;
    if (owned.length) {
      affectedMembers = await User.countDocuments({
        'memberships.institute': { $in: owned.map((i) => i._id) },
        _id: { $nin: ids }
      });
    }

    res.status(200).json({
      success: true,
      data: {
        profiles: profiles.map((p) => p.name),
        // الدور التي يملكها الحساب — ستُحذف هي وبياناتها بالكامل
        ownedInstitutes: owned.map((i) => i.name),
        affectedMembers,
        // هل يلزم إدخال كلمة السر للتأكيد؟
        requiresPassword: !!owner.password,
        confirmWord: DELETE_CONFIRM_WORD
      }
    });
  } catch (error) {
    logger.error('Error in previewAccountDeletion:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب بيانات الحذف' });
  }
};

// @desc    حذف الحساب نهائياً مع كل بياناته (متطلّب App Store 5.1.1(v))
// @route   POST /api/auth/delete-account
// @access  Private
exports.deleteAccount = async (req, res) => {
  try {
    const rootId = accountOwnerId(req);
    const owner = await User.findById(rootId).select('+password');
    if (!owner) {
      return res.status(404).json({ success: false, message: 'الحساب غير موجود' });
    }

    // خطوة تأكيد نصّية تمنع الحذف بالخطأ (مسموح بها في إرشادات Apple)
    const confirm = `${req.body.confirm ?? ''}`.trim();
    if (confirm !== DELETE_CONFIRM_WORD) {
      return res.status(400).json({
        success: false,
        message: `اكتب كلمة «${DELETE_CONFIRM_WORD}» للتأكيد`
      });
    }

    // إعادة توثيق بكلمة السر لمن عيّنها (الحسابات المنشأة إدارياً بلا كلمة سر)
    if (owner.password) {
      const password = `${req.body.password ?? ''}`;
      if (!password) {
        return res.status(400).json({
          success: false,
          message: 'كلمة السر مطلوبة لتأكيد الحذف'
        });
      }
      const ok = await owner.comparePassword(password);
      if (!ok) {
        return res.status(401).json({
          success: false,
          message: 'كلمة السر غير صحيحة'
        });
      }
    }

    const result = await deleteAccountData(rootId);

    res.status(200).json({
      success: true,
      message: 'تم حذف حسابك وكل بياناته نهائياً',
      data: result
    });
  } catch (error) {
    logger.error('Error in deleteAccount:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حذف الحساب' });
  }
};
