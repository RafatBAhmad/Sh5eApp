/**
 * **سقفٌ على الرقمِ لا على العنوان.**
 *
 * كان حدُّ طلبِ الرمز على الـIP وحدَه (خمسٌ كلَّ ربع ساعة)، فالرقمُ
 * نفسُه بلا سقف: عشرةُ عناوينَ تُرسل خمسين رسالةً إلى شخصٍ واحد. وهذا
 * بابانِ معاً — إزعاجُ مَن تُصَبّ عليه الرسائل، **وفاتورةُ الرسائل**:
 * كلُّ واحدةٍ بمالٍ عند المزوّد.
 *
 * وهذه الدالّةُ خالصةٌ عمداً: لا قاعدةَ بياناتٍ ولا بيئةَ ولا ساعة —
 * يُمرَّر إليها ما قُرئ فتقول الحكم. فالحسابُ يُجرَّب وحدَه، والقراءةُ
 * من القاعدة تُجرَّب على مستوى المناول.
 *
 * **والمعدودُ ما أُرسل فعلاً** لا ما طُلب: المقصودُ كبحُ الرسائلِ لا
 * كبحُ النداءات — ومحاولةٌ مردودةٌ لم تُكلِّف رسالةً فلا تُحسَب، وإلّا
 * أقفل فيضٌ واحدٌ الرقمَ على صاحبه ساعةً كاملة.
 */

/** ثانيةٌ واحدةٌ بالملّي — تُقرأ أوضحَ من 1000 مبثوثةً في الحساب */
const SECOND = 1000;

/** الافتراضيّات: دقيقةٌ بين رسالتين، وخمسٌ في الساعة */
const DEFAULT_COOLDOWN_MS = 60 * SECOND;
const DEFAULT_WINDOW_MS = 60 * 60 * SECOND;
const DEFAULT_MAX_PER_WINDOW = 5;

/**
 * أيُسمح بإرسال رسالةٍ أخرى إلى هذا الرقم؟
 *
 * @param {object}  input
 * @param {number}  input.now              اللحظةُ الآن (ملّي)
 * @param {?number} input.lastSentAt       لحظةُ آخرِ رسالةٍ أُرسلت (ملّي)، أو null
 * @param {number}  input.sentInWindow     عددُ ما أُرسل في النافذة
 * @param {number} [input.cooldownMs]      أقلُّ ما بين رسالتين
 * @param {number} [input.windowMs]        طولُ النافذة
 * @param {number} [input.maxPerWindow]    أقصى ما يُرسَل في النافذة
 * @returns {{allowed: boolean, reason: ?string, retryAfterSeconds: number}}
 */
const throttleState = ({
  now,
  lastSentAt = null,
  sentInWindow = 0,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  windowMs = DEFAULT_WINDOW_MS,
  maxPerWindow = DEFAULT_MAX_PER_WINDOW
}) => {
  // **والسقفُ يُفحَص قبل المهلة**: من بلغ حدَّ الساعة لا يُقال له
  // «انتظر دقيقة» ثمّ يُردّ بعدها — يُقال له متى يُفتَح البابُ حقّاً.
  if (maxPerWindow > 0 && sentInWindow >= maxPerWindow) {
    // ولا يُعرَف موضعُ أقدمِ رسالةٍ في النافذة من هذه المدخلات، فيُردّ
    // بما بقي من النافذة محسوباً من آخرِ رسالة — وهو تقديرٌ لا ينقص
    const since = lastSentAt === null ? windowMs : now - lastSentAt;
    return {
      allowed: false,
      reason: 'window',
      retryAfterSeconds: Math.max(1, Math.ceil((windowMs - since) / SECOND))
    };
  }

  if (cooldownMs > 0 && lastSentAt !== null) {
    const since = now - lastSentAt;
    // **وساعةُ الخادمِ قد ترجع** (مزامنةُ وقتٍ، أو سجلٌّ من المستقبل):
    // فسالبٌ يُقرأ «لم تمضِ مدّة» لا «مضت دهور»
    if (since < cooldownMs) {
      return {
        allowed: false,
        reason: 'cooldown',
        retryAfterSeconds: Math.max(1, Math.ceil((cooldownMs - since) / SECOND))
      };
    }
  }

  return { allowed: true, reason: null, retryAfterSeconds: 0 };
};

/** تُقرأ الحدودُ من البيئة مرّةً عند كلّ طلب — فتُضبَط بلا نشرٍ جديد */
const limitsFromEnv = (env = process.env) => {
  const num = (raw, fallback) => {
    const n = parseInt(raw, 10);
    // **وقيمةٌ فاسدةٌ لا تفتح الباب**: `parseInt('كلام')` = NaN، ولو
    // مُرِّر لَقُرئ كلُّ فحصٍ كاذباً فسقط الحارسُ صامتاً
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    cooldownMs: num(env.OTP_PHONE_COOLDOWN_SECONDS, 60) * SECOND,
    windowMs: num(env.OTP_PHONE_WINDOW_MINUTES, 60) * 60 * SECOND,
    maxPerWindow: num(env.OTP_PHONE_MAX_PER_WINDOW, DEFAULT_MAX_PER_WINDOW)
  };
};

module.exports = {
  throttleState,
  limitsFromEnv,
  DEFAULT_COOLDOWN_MS,
  DEFAULT_WINDOW_MS,
  DEFAULT_MAX_PER_WINDOW
};
