const User = require('../models/User');
const PlatformSettings = require('../models/PlatformSettings');
const logger = require('../utils/logger');
const { platformAdminPhones } = require('../utils/platformAdmin');

// رقم واتساب بصيغة wa.me (أرقام فقط بلا + ولا مسافات)
const waDigits = (value) => String(value || '').replace(/[^\d]/g, '');

// @desc    بيانات التواصل مع مطوّر التطبيق (محادثة داخل التطبيق أو واتساب)
// @route   GET /api/support/contact
// @access  Private (super_admin, admin) — إدارة الدار وحدها
exports.getSupportContact = async (req, res) => {
  try {
    const settings = await PlatformSettings.get();
    const phones = platformAdminPhones();

    // حساب المطوّر (إن كان مسجَّلاً) — به تُفتح محادثة داخل التطبيق
    const developer = phones.length
      ? await User.findOne({ phoneNumber: { $in: phones }, isActive: true })
          .select('name avatar whatsapp phoneNumber')
          .sort({ createdAt: 1 })
      : null;

    // واتساب: رقم المطوّر إن وُجد، وإلا رقم التواصل في إعدادات المنصة
    const whatsapp = waDigits(
      developer?.whatsapp || developer?.phoneNumber || settings.contactWhatsapp
    );

    res.status(200).json({
      success: true,
      data: {
        developer: developer
          ? { id: developer._id, name: developer.name, avatar: developer.avatar || null }
          : null,
        // هل تتاح محادثة داخل التطبيق؟ (تحتاج حساب مطوّر مسجَّلاً)
        chatAvailable: !!developer,
        whatsapp: whatsapp || null
      }
    });
  } catch (error) {
    logger.error('Error in getSupportContact:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب بيانات الدعم' });
  }
};
