const mongoose = require('mongoose');

/**
 * إعدادات المنصة — وثيقة مفردة (singleton) يديرها مطوّر التطبيق.
 * تضم أسعار الباقات ومدد التجربة والمهل ورقم واتساب التواصل للدفع.
 */
const platformSettingsSchema = new mongoose.Schema({
  // مفتاح ثابت يضمن وجود وثيقة واحدة فقط
  key: {
    type: String,
    default: 'main',
    unique: true,
    immutable: true
  },
  // التسعير لكل **عضو** في الدار (المدير والمشرف والشيخ وولي الأمر والطالب):
  // pricePerMember هو سعر العضو الواحد **شهرياً**، والإجمالي =
  //   عدد الأعضاء النشِطين × pricePerMember × عدد أشهر الباقة
  // (شهرية = 1، نصف سنوية = 6، سنوية = 12 — انظر PLAN_MONTHS أدناه).
  // لكل باقة سعرها الخاص فيمكن منح خصم للباقات الطويلة بخفض سعر شهرها.
  pricing: {
    monthly: {
      pricePerMember: { type: Number, default: 0, min: 0 },
      currency: { type: String, default: 'ILS', trim: true },
      label: { type: String, default: 'شهرية', trim: true },
      enabled: { type: Boolean, default: true }
    },
    semiannual: {
      pricePerMember: { type: Number, default: 0, min: 0 },
      currency: { type: String, default: 'ILS', trim: true },
      label: { type: String, default: 'نصف سنوية (6 أشهر)', trim: true },
      enabled: { type: Boolean, default: true }
    },
    yearly: {
      pricePerMember: { type: Number, default: 0, min: 0 },
      currency: { type: String, default: 'ILS', trim: true },
      label: { type: String, default: 'سنوية', trim: true },
      enabled: { type: Boolean, default: true }
    }
  },
  // حد أدنى للفاتورة مهما قلّ عدد الأعضاء (0 = بلا حد أدنى)
  minimumCharge: { type: Number, default: 0, min: 0 },
  // مدة التجربة المجانية بالأيام (تُمنح عند الموافقة على الدار)
  trialDays: { type: Number, default: 7, min: 0 },
  // مهلة السماح بعد انتهاء الاشتراك بالساعات
  graceHours: { type: Number, default: 72, min: 0 },
  // مهلة الحذف المؤجَّل بالأيام
  deletionGraceDays: { type: Number, default: 30, min: 1 },
  // قبل كم يوم يُرسل تنبيه قرب الانتهاء
  expiryNoticeDays: { type: Number, default: 3, min: 0 },
  // رقم واتساب التواصل مع المطوّر للدفع والتفعيل
  contactWhatsapp: { type: String, default: '+970598662581', trim: true },
  /**
   * سعرُ «شيخي AI» كما يُعرَض لصاحبه.
   *
   * **وفي الخادم لا في التطبيق**: السعرُ يتغيّر بسعر الصرف وبالسوق،
   * ولو كُتب في التطبيق لَلزم إصدارٌ في المتجر لكل تغيير.
   *
   * **ونصٌّ لا رقم**: العملةُ تختلف والصيغةُ تختلف («٢٠ ₪ في الشهر»،
   * «$5/mo»)، ومن وضع رقماً وعملةً في حقلين ثم أراد «شهران بسعر شهر»
   * لم يجد لعرضه موضعاً. والحسابُ الحقيقيُّ لا يقع هنا أصلاً: الرصيدُ
   * يُمنَح بالدقائق من لوحة المطوّر.
   *
   * وفراغُه ليس عطباً: ما لم يُكتَب سعرٌ تقول البوّابةُ «تواصلْ لمعرفة
   * السعر» كما كانت تقول — فلا يُعرَض رقمٌ لم يُقرَّر بعد.
   */
  aiPricing: {
    // ما يُعرَض على الاشتراك الشهري، مثل «٢٠ ₪ في الشهر»
    monthly: { type: String, default: '', trim: true, maxlength: 60 },
    // باقةُ الدقائق لمن لا يريد الالتزام، مثل «١٠٠ دقيقة بـ١٢ ₪»
    pack: { type: String, default: '', trim: true, maxlength: 60 },
    // سطرٌ يُفصّل ما يشمله، مثل «يشمل ٥٠٠ دقيقة تسميع في الشهر»
    note: { type: String, default: '', trim: true, maxlength: 160 }
  },
  /**
   * باقاتُ دقائق «شيخي AI» — **ما يُباع فعلاً، لا سطرُ عرضٍ.**
   *
   * و`aiPricing` فوقها سطرٌ يُعرَض ويُقرأ، وهذه أرقامٌ تُحسَب: لكلّ
   * باقةٍ دقائقُها وثمنُها، فيُرى في لوحة المطوّر ما تكلّفه الباقةُ
   * وما تُربحه، ويُمنَح الرصيدُ بدقائقها.
   *
   * **وقائمةٌ لا حقولٌ ثلاثة**: الباقاتُ تُزاد وتُنقَص بالسوق، ومن
   * ثبّتها في حقولٍ بأسمائها لزمه إصدارٌ في المتجر ليُضيف رابعة.
   */
  aiPacks: {
    type: [{
      _id: false,
      minutes: { type: Number, required: true, min: 1, max: 100000 },
      price: { type: Number, required: true, min: 0, max: 100000 },
      currency: { type: String, default: 'USD', trim: true, maxlength: 8 },
      label: { type: String, default: '', trim: true, maxlength: 60 },
      enabled: { type: Boolean, default: true }
    }],
    default: () => ([
      { minutes: 100, price: 3, currency: 'USD', label: '١٠٠ دقيقة', enabled: true },
      { minutes: 300, price: 7, currency: 'USD', label: '٣٠٠ دقيقة', enabled: true },
      { minutes: 500, price: 10, currency: 'USD', label: '٥٠٠ دقيقة', enabled: true },
      { minutes: 1000, price: 18, currency: 'USD', label: '١٠٠٠ دقيقة', enabled: true }
    ])
  },
  /**
   * ما تكلّفه الدقيقةُ بالدولار عند مزوّد النموذج — **تقديرٌ يُضبَط لا
   * يُحسَب.**
   *
   * فالأسعارُ تنزل وتُرفَع وتُبدَّل النماذج، ولو كُتبت في الشيفرة لزم
   * إصدارٌ لكلّ تعديل. وبها تُترجَم ثواني السجلّ إلى مالٍ في اللوحة:
   * بلا ترجمةٍ يرى صاحبُ التطبيق «٤٠ ألف ثانية» ولا يعرف أعليه دولارٌ
   * أم مئة.
   *
   * والافتراضاتُ من صفحة أسعار جوجل في ١٦ ديسمبر ٢٠٢٦: التسميع
   * `gemini-transcribe-live-1`، والمحادثةُ `gemini-live-1` عند كلامِ
   * مساعدٍ أربعين بالمئة، والتحليلُ `gemini-transcribe-1`.
   */
  aiCostPerMinute: {
    recite: { type: Number, default: 0.0064, min: 0, max: 10 },
    talk: { type: Number, default: 0.0122, min: 0, max: 10 },
    tajweed: { type: Number, default: 0.0032, min: 0, max: 10 }
  },
  // متى جرى استدراك دروع السرد الشامل — يُجرى مرّةً واحدة لا في كل إقلاع
  shieldBackfillAt: { type: Date, default: null },
  /**
   * نسخةُ بذرة الأذكار المزروعة — بها تُعاد البذرة عند تحديث نصوصها
   * ولا تُعاد في كل إقلاع.
   *
   * ولمَ لا يُكتفى بـ«إن كانت المجموعة فارغة»؟ لأن الزيادة على الأذكار
   * تأتي بعد الزرع الأول، فيبقى الشرطُ كاذباً أبداً ولا تصل الإضافةُ
   * إلى من زُرع عندهم مرّة.
   */
  dhikrSeedVersion: { type: Number, default: 0, min: 0 },
  /**
   * النسخة المنشورة في المتجرين.
   *
   * التطبيق لا يعرف أن نسخةً أحدث نُشرت: المستخدم يبقى على القديمة
   * شهوراً — أو حتى يُطفئ التحديث التلقائي في متجره — فيشتكي من عطبٍ
   * أُصلح، ويُسمّع على واجهةٍ تغيّرت.
   *
   * ورقم البناء (`+35`) لا اسم النسخة هو الحَكَم: هو الذي يتزايد أبداً
   * ولا يُعاد، واسمُ النسخة نصٌّ للعرض.
   */
  appRelease: {
    versionName: { type: String, default: '', trim: true, maxlength: 20 },
    // آخر بناءٍ منشور في كل متجر — صفرٌ يعني «لم يُنشر بعد فلا تُنبّه»
    androidBuild: { type: Number, default: 0, min: 0 },
    iosBuild: { type: Number, default: 0, min: 0 },
    // «ما الجديد» — يُعرض في نافذة التحديث وفي الإشعار
    notes: { type: String, default: '', trim: true, maxlength: 600 },
    androidUrl: {
      type: String,
      trim: true,
      default: 'https://play.google.com/store/apps/details?id=com.shi5i.app'
    },
    iosUrl: { type: String, default: '', trim: true },
    publishedAt: { type: Date, default: null },
    // آخر بناءٍ أُرسل به إشعار — كي لا يتكرّر الإشعار مع كل حفظٍ للإعدادات
    notifiedBuild: { type: Number, default: 0, min: 0 }
  },
  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

/** تُعيد الوثيقة المفردة، وتُنشئها بالقيم الافتراضية إن لم توجد. */
platformSettingsSchema.statics.get = async function () {
  let doc = await this.findOne({ key: 'main' });
  if (!doc) doc = await this.create({ key: 'main' });
  return doc;
};

const PlatformSettings = mongoose.model('PlatformSettings', platformSettingsSchema);

/** عدد أشهر كل باقة — ثابت لا يُضبط من اللوحة */
PlatformSettings.PLAN_MONTHS = { monthly: 1, semiannual: 6, yearly: 12 };

module.exports = PlatformSettings;
