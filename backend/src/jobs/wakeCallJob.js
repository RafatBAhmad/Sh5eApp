const WakeCall = require('../models/WakeCall');
const User = require('../models/User');
const logger = require('../utils/logger');
const { placeWakeCall, isConfigured } = require('../services/voiceCall');
const { localMinutesOfPrayer } = require('../services/prayerTimes');

/**
 * دورةُ منبّه الصلاة: تُطلِق المنبّهات في مواعيدها، وتُلحّ حتى يُجاب.
 *
 * وتجري **كل دقيقة**: هذا منبّهُ فجر، ودقيقةٌ في الفجر ليست كدقيقةٍ في
 * تذكير حلقة.
 *
 * وشرطُ الإذن يُفحَص عند كل إطلاق لا عند الجدولة وحدها: من انتهى
 * اشتراكه بعد أن جدول منبّهه لا يُتّصل به على حساب غيره.
 */

const DAYS = [
  'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'
];

/** دقائق منذ منتصف الليل من "HH:MM" (أو null إن كان الوقت غير صالح) */
const minutesOf = (time) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
};

/**
 * الساعةُ واليومُ عند صاحب المنبّه لا عند الخادم.
 *
 * الخادم قد يكون في قارّةٍ أخرى، فلو قيس الوقتُ عليه لرنّ هاتفُ الفجر
 * ظهراً. ويُزاح `now` بفارق التوقيت ثم يُقرأ بـUTC — فتُقرأ ساعتُه هو.
 */
function localNow(now, utcOffsetMinutes = 0) {
  const shifted = new Date(now.getTime() + utcOffsetMinutes * 60000);
  return {
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    day: DAYS[shifted.getUTCDay()],
    date: shifted.toISOString().slice(0, 10)
  };
}

/**
 * إطلاقُ المنبّهات التي حان وقتُها.
 *
 * والنافذةُ دقيقتان لا دقيقة: الدورةُ قد تتأخّر ثوانيَ فيفوتها الوقتُ
 * بالضبط، ومنبّهٌ يفوت ليس منبّهاً. ويمنع التكرارَ `current.day`.
 */
async function startDueAlarms(now = new Date(), windowMinutes = 2) {
  const alarms = await WakeCall.find({ isActive: true })
    .select('user phoneNumber prayer mode time location method madhab offsetMinutes utcOffsetMinutes days retryMinutes retryEveryMinutes current')
    .lean();

  let started = 0;
  for (const alarm of alarms) {
    const local = localNow(now, alarm.utcOffsetMinutes || 0);

    // القاعدةُ في النموذج لا هنا — «الفارغة تعني كل يوم» تُكتب مرّةً
    if (!WakeCall.runsOn(alarm.days, local.day)) continue;

    /**
     * ووقتُ الصلاة يُحسب **ليوم صاحبه** في كل دورة، لا يُخزَّن.
     *
     * ولمَ لا يُخزَّن؟ لأنّ الخزنَ يحتاج من يُجدّده كلَّ ليلةٍ لكل منبّه،
     * ويوماً يتعطّل فيرنّ المنبّهُ على وقت أمس. والحسابُ أرخصُ من ذلك
     * كلِّه: حسابٌ فلكيٌّ لمنبّهٍ واحدٍ في دورةٍ تجري كل دقيقة.
     */
    const at = WakeCall.canCompute(alarm)
      ? localMinutesOfPrayer({
        prayer: alarm.prayer,
        latitude: alarm.location.latitude,
        longitude: alarm.location.longitude,
        localDate: local.date,
        utcOffsetMinutes: alarm.utcOffsetMinutes || 0,
        method: alarm.method,
        madhab: alarm.madhab,
        offsetMinutes: alarm.offsetMinutes || 0
      })
      : minutesOf(alarm.time);
    // لا وقتَ له: ساعةٌ غيرُ صالحة، أو فجرٌ لا يطلع في عرضٍ عالٍ
    if (at == null) continue;

    // داخل النافذة؟ ولا تُطلَق قبل وقتها
    const late = local.minutes - at;
    if (late < 0 || late >= windowMinutes) continue;

    // أُطلق اليوم قبلُ
    if (alarm.current?.day === local.date) continue;

    const retryMinutes = Math.max(10, Number(alarm.retryMinutes) || 10);
    const set = {
      'current.day': local.date,
      'current.startedAt': now,
      'current.endsAt': new Date(now.getTime() + retryMinutes * 60000),
      // أوّلُ اتصالٍ الآن
      'current.nextAttemptAt': now,
      'current.calls': 0,
      'current.answeredAt': null,
      'current.confirmedAt': null,
      'current.lastError': ''
    };

    // شرطٌ على اليوم يمنع دورتين متزامنتين من إطلاق المنبّه مرّتين
    const claimed = await WakeCall.updateOne(
      { _id: alarm._id, 'current.day': { $ne: local.date } },
      { $set: set }
    );
    if (claimed.modifiedCount > 0) started += 1;
  }
  return { started };
}

/**
 * إجراءُ المكالمات المستحقّة — أوّلَ مرّةٍ وإعادةً.
 *
 * ويقف الإلحاح عند أحد ثلاثة: أن يؤكّد استيقاظه، أو تنقضي المدّة، أو
 * يسقط إذنُه.
 */
async function runPendingCalls(now = new Date()) {
  if (!isConfigured()) return { called: 0, skipped: 'not_configured' };

  const due = await WakeCall.find({
    isActive: true,
    'current.confirmedAt': null,
    'current.nextAttemptAt': { $ne: null, $lte: now },
    'current.endsAt': { $gt: now }
  }).select('user phoneNumber prayer retryEveryMinutes current');

  let called = 0;
  for (const alarm of due) {
    try {
      // الإذنُ يُفحَص عند كل مكالمة: كلُّ واحدةٍ تُكلِّف مالاً
      const user = await User.findById(alarm.user).select('ai isActive name');
      if (!user || user.isActive === false || !user.aiAccess().allowed) {
        alarm.current.nextAttemptAt = null;
        alarm.current.lastError = 'no_access';
        await alarm.save();
        continue;
      }

      const { sid } = await placeWakeCall({
        to: alarm.phoneNumber,
        wakeCallId: alarm._id
      });

      const gap = Math.max(1, Number(alarm.retryEveryMinutes) || 2);
      alarm.current.calls += 1;
      alarm.current.lastCallSid = sid;
      alarm.current.lastError = '';
      alarm.current.nextAttemptAt = new Date(now.getTime() + gap * 60000);
      await alarm.save();
      called += 1;
    } catch (error) {
      // مكالمةٌ تعثّرت لا توقف البقيّة، ولا تُنهي الإلحاح: تُؤجَّل
      logger.error('Wake call failed', {
        wakeCall: String(alarm._id),
        error: error.message
      });
      alarm.current.lastError = String(error.message).slice(0, 200);
      const gap = Math.max(1, Number(alarm.retryEveryMinutes) || 2);
      alarm.current.nextAttemptAt = new Date(now.getTime() + gap * 60000);
      await alarm.save();
    }
  }
  return { called };
}

/** دورةٌ كاملة: إطلاقٌ ثم اتصال */
async function runWakeCallCycle(now = new Date(), windowMinutes = 2) {
  const startedResult = await startDueAlarms(now, windowMinutes);
  const calledResult = await runPendingCalls(now);
  return { ...startedResult, ...calledResult };
}

function startWakeCallJob(intervalMs = 60 * 1000) {
  if (process.env.NODE_ENV === 'test') return null;
  const timer = setInterval(() => {
    runWakeCallCycle(new Date()).catch((error) =>
      logger.error('Wake call cycle failed', { error: error.message })
    );
  }, intervalMs);
  timer.unref?.();
  logger.info('Wake call job started (every minute)');
  return timer;
}

module.exports = {
  startWakeCallJob,
  runWakeCallCycle,
  startDueAlarms,
  runPendingCalls,
  localNow,
  minutesOf
};
