const WakeCall = require('../models/WakeCall');
const User = require('../models/User');
const logger = require('../utils/logger');
const {
  verifyTwilioSignature,
  wakeTwiml,
  confirmTwiml,
  isConfigured
} = require('../services/voiceCall');

/** أقصى ما يجدوله عضوٌ واحد — خمسُ صلواتٍ وزيادة */
const MAX_PER_USER = 10;

// @desc    منبّهاتي
// @route   GET /api/ai/wake-calls
// @access  Private
exports.list = async (req, res) => {
  try {
    const alarms = await WakeCall.find({ user: req.user._id })
      .sort({ time: 1 })
      .lean();
    res.status(200).json({
      success: true,
      data: {
        alarms,
        // تُعرَض الميزةُ معطّلةً إن لم يُهيّأ الاتصال، فلا يجدول أحدٌ
        // منبّهاً لا يرنّ
        voiceReady: isConfigured()
      }
    });
  } catch (error) {
    logger.error('Error in list wake calls:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب المنبّهات' });
  }
};

// @desc    جدولةُ منبّه
// @route   POST /api/ai/wake-calls
// @access  Private + requireAiAccess
exports.create = async (req, res) => {
  try {
    const count = await WakeCall.countDocuments({ user: req.user._id });
    if (count >= MAX_PER_USER) {
      return res.status(400).json({
        success: false,
        message: `لا يزيد عدد المنبّهات على ${MAX_PER_USER}`
      });
    }

    const b = req.body || {};
    const alarm = await WakeCall.create({
      user: req.user._id,
      phoneNumber: String(b.phoneNumber).trim(),
      prayer: WakeCall.PRAYERS.includes(b.prayer) ? b.prayer : 'fajr',
      time: String(b.time).trim(),
      utcOffsetMinutes: Number(b.utcOffsetMinutes) || 0,
      days: Array.isArray(b.days)
        ? b.days.filter((d) => WakeCall.DAYS.includes(d))
        : [],
      retryMinutes: Math.max(10, Math.min(60, Number(b.retryMinutes) || 10)),
      retryEveryMinutes:
        Math.max(1, Math.min(15, Number(b.retryEveryMinutes) || 2))
    });

    // الفحصُ قبل الإنشاء ليس ذرّياً مع الإنشاء: طلبان متزامنان يجتازانه
    // معاً فيتجاوزان الحدّ. فيُعاد العدُّ بعده، ويُرفع الزائدُ الذي
    // أنشأناه للتوّ — تعويضٌ أهونُ من فهرسٍ يُصان لأجل حدٍّ مجاملة.
    const after = await WakeCall.countDocuments({ user: req.user._id });
    if (after > MAX_PER_USER) {
      await WakeCall.deleteOne({ _id: alarm._id });
      return res.status(400).json({
        success: false,
        message: `لا يزيد عدد المنبّهات على ${MAX_PER_USER}`
      });
    }

    res.status(201).json({ success: true, message: 'تمّت الجدولة', data: alarm });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({
        success: false,
        message: Object.values(error.errors)[0]?.message || 'بيانات غير صحيحة'
      });
    }
    logger.error('Error in create wake call:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّرت الجدولة' });
  }
};

// @desc    تعديلُ منبّه أو تعطيلُه
// @route   PATCH /api/ai/wake-calls/:id
// @access  Private (صاحبُه وحده)
exports.update = async (req, res) => {
  try {
    const alarm = await WakeCall.findOne({
      _id: req.params.id,
      user: req.user._id
    });
    if (!alarm) {
      return res.status(404).json({ success: false, message: 'المنبّه غير موجود' });
    }

    const b = req.body || {};
    if (b.time !== undefined) alarm.time = String(b.time).trim();
    if (b.phoneNumber !== undefined) {
      alarm.phoneNumber = String(b.phoneNumber).trim();
    }
    if (b.prayer !== undefined && WakeCall.PRAYERS.includes(b.prayer)) {
      alarm.prayer = b.prayer;
    }
    if (b.utcOffsetMinutes !== undefined) {
      alarm.utcOffsetMinutes = Number(b.utcOffsetMinutes) || 0;
    }
    if (Array.isArray(b.days)) {
      alarm.days = b.days.filter((d) => WakeCall.DAYS.includes(d));
    }
    if (b.retryMinutes !== undefined) {
      alarm.retryMinutes =
        Math.max(10, Math.min(60, Number(b.retryMinutes) || 10));
    }
    if (b.retryEveryMinutes !== undefined) {
      alarm.retryEveryMinutes =
        Math.max(1, Math.min(15, Number(b.retryEveryMinutes) || 2));
    }
    if (b.isActive !== undefined) alarm.isActive = !!b.isActive;

    await alarm.save();
    res.status(200).json({ success: true, message: 'تم الحفظ', data: alarm });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({
        success: false,
        message: Object.values(error.errors)[0]?.message || 'بيانات غير صحيحة'
      });
    }
    logger.error('Error in update wake call:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر الحفظ' });
  }
};

// @desc    حذفُ منبّه
// @route   DELETE /api/ai/wake-calls/:id
// @access  Private (صاحبُه وحده)
exports.remove = async (req, res) => {
  try {
    // ولا فحصَ للمعرّف هنا: الموجّه يفحصه بـ`isMongoId` قبل الوصول
    const alarm = await WakeCall.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id
    });
    if (!alarm) {
      return res.status(404).json({ success: false, message: 'المنبّه غير موجود' });
    }
    res.status(200).json({ success: true, message: 'تم الحذف' });
  } catch (error) {
    logger.error('Error in remove wake call:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر الحذف' });
  }
};

// @desc    إيقافُ إلحاح منبّهٍ جارٍ من التطبيق («استيقظتُ»)
// @route   POST /api/ai/wake-calls/:id/awake
// @access  Private (صاحبُه وحده)
//
// ومن استيقظ بالهاتف في يده لا يُعقَل أن يُنتظَر منه أن يردّ على مكالمة
// ليسكت الإلحاح — فله أن يقولها من التطبيق.
exports.markAwake = async (req, res) => {
  try {
    const alarm = await WakeCall.findOne({
      _id: req.params.id,
      user: req.user._id
    });
    if (!alarm) {
      return res.status(404).json({ success: false, message: 'المنبّه غير موجود' });
    }
    alarm.current.confirmedAt = new Date();
    alarm.current.nextAttemptAt = null;
    await alarm.save();
    res.status(200).json({ success: true, message: 'تم إيقاف الاتصال' });
  } catch (error) {
    logger.error('Error in markAwake:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر الإيقاف' });
  }
};

// ===== ما يطلبه Twilio =====

/** ردٌّ صوتيّ فارغ يُنهي المكالمة — يُستعمل عند كل حالٍ لا نصّ لها */
const HANGUP = '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>';

/**
 * حارسُ مسارات Twilio.
 *
 * مفتوحةٌ بلا رمز دخول — لأن Twilio يطلبها لا التطبيق — فيقوم التوقيعُ
 * مقامَ الرمز. ولولاه لَاستطاع أيُّ أحدٍ أن يُعلِّم منبّهاً أنه أُجيب،
 * فيسكت عن صاحبه ويفوته الفجر.
 */
const twilioGuard = (req, res) => {
  if (verifyTwilioSignature(req)) return true;
  res.status(403).type('text/xml').send(HANGUP);
  return false;
};

// @desc    ما يقوله الهاتف حين يُجاب
// @route   POST /api/ai/wake-calls/:id/twiml
// @access  Twilio (بالتوقيع)
exports.twiml = async (req, res) => {
  try {
    if (!twilioGuard(req, res)) return;

    const alarm = await WakeCall.findById(req.params.id)
      .select('user prayer').lean();
    if (!alarm) return res.type('text/xml').send(HANGUP);

    const user = await User.findById(alarm.user).select('name').lean();
    // الاسمُ الأول وحده: «يا محمد» أدفأ من «يا محمد أديب عثمان الأحمد»
    const first = String(user?.name || '').trim().split(/\s+/)[0] || '';

    res.type('text/xml').send(wakeTwiml({ prayer: alarm.prayer, name: first }));
  } catch (error) {
    logger.error('Error in twiml:', { error: error.message });
    res.type('text/xml').send(HANGUP);
  }
};

// @desc    ضغطَ مفتاحاً — أكّد استيقاظه
// @route   POST /api/ai/wake-calls/:id/confirm
// @access  Twilio (بالتوقيع)
exports.confirm = async (req, res) => {
  try {
    if (!twilioGuard(req, res)) return;

    // ضغطُ المفتاح هو التأكيد؛ ومن ردّ ولم يضغط يبقى الإلحاحُ عليه
    if (req.body?.Digits) {
      await WakeCall.updateOne(
        { _id: req.params.id },
        {
          $set: {
            'current.confirmedAt': new Date(),
            'current.nextAttemptAt': null
          }
        }
      );
    }
    res.type('text/xml').send(confirmTwiml());
  } catch (error) {
    logger.error('Error in confirm:', { error: error.message });
    res.type('text/xml').send(HANGUP);
  }
};

// @desc    حالُ المكالمة من Twilio
// @route   POST /api/ai/wake-calls/:id/status
// @access  Twilio (بالتوقيع)
//
// ويُسجَّل الردُّ ولا يُوقِف الإلحاح: النائم يردّ ثم يعود إلى نومه —
// ولذلك كان التأكيدُ بضغط مفتاحٍ لا بالردّ.
exports.status = async (req, res) => {
  try {
    if (!twilioGuard(req, res)) return;

    const callStatus = String(req.body?.CallStatus || '');
    if (callStatus === 'in-progress' || callStatus === 'answered') {
      await WakeCall.updateOne(
        { _id: req.params.id, 'current.answeredAt': null },
        { $set: { 'current.answeredAt': new Date() } }
      );
    }
    res.status(200).type('text/xml').send('<Response/>');
  } catch (error) {
    logger.error('Error in status:', { error: error.message });
    res.status(200).type('text/xml').send('<Response/>');
  }
};
