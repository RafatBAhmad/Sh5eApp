const {
  throttleState,
  limitsFromEnv,
  DEFAULT_MAX_PER_WINDOW
} = require('../src/utils/otpThrottle');

/**
 * **حسابُ السقفِ على الرقم** — خالصاً، بلا قاعدةٍ ولا بيئةٍ ولا ساعة.
 *
 * وأصلُها شكوى: رمزانِ وصلا صاحبَ الدار في أسبوعين ولم يطلبهما. وحدُّ
 * `otpLimiter` كان على الـIP وحدَه، فالرقمُ بلا سقف — عشرةُ عناوينَ
 * تُرسل خمسين رسالةً إلى شخصٍ واحد، إزعاجاً له وفاتورةً على الدار.
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const NOW = 1_700_000_000_000;

describe('المهلةُ بين رسالتين', () => {
  it('يُسمح لمن لم يُرسَل إليه شيءٌ قطّ', () => {
    const v = throttleState({ now: NOW, lastSentAt: null, sentInWindow: 0 });
    expect(v.allowed).toBe(true);
    expect(v.retryAfterSeconds).toBe(0);
  });

  it('يُردّ من أُرسل إليه قبل ثوانٍ', () => {
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW - 10 * 1000,
      sentInWindow: 1
    });
    expect(v.allowed).toBe(false);
    expect(v.reason).toBe('cooldown');
    // بقي خمسون ثانيةً من الدقيقة
    expect(v.retryAfterSeconds).toBe(50);
  });

  it('يُسمح بعد انقضاء الدقيقة بالتمام', () => {
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW - MIN,
      sentInWindow: 1
    });
    expect(v.allowed).toBe(true);
  });

  it('وقبلها بملّيٍّ واحدٍ يُردّ — فالحدُّ حدّ', () => {
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW - MIN + 1,
      sentInWindow: 1
    });
    expect(v.allowed).toBe(false);
    expect(v.reason).toBe('cooldown');
  });

  it('ومهلةٌ صفرٌ تُلغي هذا الفحصَ وحدَه', () => {
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW - 1,
      sentInWindow: 1,
      cooldownMs: 0
    });
    expect(v.allowed).toBe(true);
  });

  it('وساعةٌ رجعت إلى الوراء لا تفتح الباب', () => {
    // سجلٌّ «من المستقبل» — مزامنةُ وقتٍ على الخادم. والفرقُ سالبٌ،
    // فلو قُرئ «مضت مدّةٌ طويلة» لَفُتح البابُ على مصراعيه.
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW + 5 * MIN,
      sentInWindow: 1
    });
    expect(v.allowed).toBe(false);
    expect(v.reason).toBe('cooldown');
  });
});

describe('سقفُ الساعة', () => {
  it('يُردّ من بلغ الخمسَ وإن مضت المهلة', () => {
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW - 30 * MIN, // المهلةُ انقضت بكثير
      sentInWindow: DEFAULT_MAX_PER_WINDOW
    });
    expect(v.allowed).toBe(false);
    expect(v.reason).toBe('window');
  });

  it('والسقفُ يُفحَص قبل المهلة — فلا يُقال «انتظر دقيقة» ثم يُردّ', () => {
    // الاثنانِ مُخالَفان معاً: أُرسلت رسالةٌ قبل عشرِ ثوانٍ، والعددُ بلغ
    // السقف. فلو فُحصت المهلةُ أوّلاً لَقيل له «دقيقة» — فينتظرها ثم
    // يُردّ ساعةً كاملة، ولا يُدرى لماذا.
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW - 10 * 1000,
      sentInWindow: DEFAULT_MAX_PER_WINDOW
    });
    expect(v.reason).toBe('window');
    expect(v.retryAfterSeconds).toBeGreaterThan(60);
  });

  it('ومن دونه بواحدةٍ يُسمح له إن مضت المهلة', () => {
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW - 2 * MIN,
      sentInWindow: DEFAULT_MAX_PER_WINDOW - 1
    });
    expect(v.allowed).toBe(true);
  });

  it('وسقفٌ صفرٌ يُلغي هذا الفحصَ وحدَه لا الحارسَ كلَّه', () => {
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW - 10 * 1000,
      sentInWindow: 999,
      maxPerWindow: 0
    });
    // السقفُ أُلغي، والمهلةُ باقيةٌ تردّه
    expect(v.allowed).toBe(false);
    expect(v.reason).toBe('cooldown');
  });

  it('وما بقي من النافذة يُردّ موجباً دائماً', () => {
    const v = throttleState({
      now: NOW,
      lastSentAt: NOW - 3 * HOUR, // أقدمُ من النافذة
      sentInWindow: DEFAULT_MAX_PER_WINDOW
    });
    expect(v.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});

describe('قراءةُ الحدود من البيئة', () => {
  it('الافتراضيّات حين لا يُضبَط شيء', () => {
    const l = limitsFromEnv({});
    expect(l.cooldownMs).toBe(MIN);
    expect(l.windowMs).toBe(HOUR);
    expect(l.maxPerWindow).toBe(5);
  });

  it('وتُقرأ حين تُضبَط', () => {
    const l = limitsFromEnv({
      OTP_PHONE_COOLDOWN_SECONDS: '30',
      OTP_PHONE_WINDOW_MINUTES: '15',
      OTP_PHONE_MAX_PER_WINDOW: '3'
    });
    expect(l.cooldownMs).toBe(30 * 1000);
    expect(l.windowMs).toBe(15 * MIN);
    expect(l.maxPerWindow).toBe(3);
  });

  it('**وقيمةٌ فاسدةٌ لا تفتح الباب** بل تعود إلى الافتراضيّ', () => {
    // `parseInt('كلام')` = NaN، ولو مُرِّر لَقُرئ كلُّ مقارنةٍ كاذبةً
    // فسقط الحارسُ صامتاً — يمرّ كلُّ طلبٍ ولا يُعلَم
    const l = limitsFromEnv({
      OTP_PHONE_COOLDOWN_SECONDS: 'كلام',
      OTP_PHONE_MAX_PER_WINDOW: '-4'
    });
    expect(l.cooldownMs).toBe(MIN);
    expect(l.maxPerWindow).toBe(5);

    const v = throttleState({ now: NOW, lastSentAt: NOW - 1000, sentInWindow: 0, ...l });
    expect(v.allowed).toBe(false);
  });

  it('وصفرٌ صريحٌ يُحترَم — فهو إطفاءٌ مقصود', () => {
    const l = limitsFromEnv({ OTP_PHONE_MAX_PER_WINDOW: '0' });
    expect(l.maxPerWindow).toBe(0);
  });
});
