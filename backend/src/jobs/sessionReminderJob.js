const Group = require('../models/Group');
const SessionCancellation = require('../models/SessionCancellation');
const User = require('../models/User');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');

/**
 * تذكير طلاب الحلقة قبل موعدها.
 *
 * الحلقة موعدها في جدول الحلقة نفسها (يوم + ساعة)، ولم يكن أحد يُذكِّر به:
 * يمرّ الموعد فيتخلّف الطالب لا لأنه تكاسل بل لأنه نسي. نُرسل تنبيهين:
 * قبل نصف ساعة وقبل عشر دقائق.
 *
 * تُنفَّذ كل خمس دقائق، وتلتقط كل موعد يقع ضمن نافذة التذكير. ولئلا
 * يتكرّر التنبيه في كل دورة، نُعلِّم كل تذكير بمفتاح (الحلقة + اليوم +
 * مقدار التذكير) ونتحقق من عدم إرساله قبلاً.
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

/** مفتاح يمنع تكرار التذكير نفسه في دورات لاحقة */
const reminderKey = (groupId, date, lead) =>
  `${groupId}:${date.toISOString().slice(0, 10)}:${lead}`;

/**
 * دورة واحدة: تُرسل تذكيرات المواعيد الداخلة في النافذة.
 * @param {Date} now
 * @param {number[]} leads دقائق التذكير قبل الموعد
 * @param {number} windowMinutes سعة النافذة (يجب أن تساوي فترة التشغيل)
 */
async function runReminderCycle(now = new Date(), leads = [30, 10], windowMinutes = 5) {
  // Notification يُستورد هنا لا في الأعلى كي تبقى الدالة قابلة للاختبار
  const Notification = require('../models/Notification');

  const dayName = DAYS[now.getDay()];
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const groups = await Group.find({
    isActive: { $ne: false },
    'schedule.day': dayName
  })
    .select('name institute teacher schedule')
    .lean();

  let sent = 0;

  for (const group of groups) {
    for (const slot of group.schedule || []) {
      if (slot.day !== dayName) continue;
      const start = minutesOf(slot.startTime);
      if (start == null) continue;

      for (const lead of leads) {
        const untilStart = start - nowMinutes;
        // النافذة مفتوحة من اليمين: [lead, lead + دورة) — فلا يقع الموعد
        // بين دورتين ولا يُرسل مرتين في دورتين متتاليتين
        if (untilStart < lead || untilStart >= lead + windowMinutes) continue;

        const key = reminderKey(group._id, now, lead);
        const already = await Notification.exists({
          type: 'recitation_reminder',
          'data.reminderKey': key
        });
        if (already) continue;

        // حلقة مُلغاة اليوم لا يُذكَّر بها
        const dayStart = new Date(Date.UTC(
          now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        const cancelled = await SessionCancellation.exists({
          group: group._id,
          date: dayStart
        });
        if (cancelled) continue;

        const members = await User.find(
          User.inGroupQuery(group.institute, group._id)
        ).select('_id parentId').lean();

        const recipients = [];
        for (const m of members) {
          recipients.push(m._id);
          if (m.parentId) recipients.push(m.parentId);
        }
        if (group.teacher) recipients.push(group.teacher);
        if (recipients.length === 0) continue;

        await notify({
          recipient: recipients,
          type: 'recitation_reminder',
          title: `تذكير: حلقة ${group.name}`,
          message: lead >= 30
            ? `تبدأ حلقتك بعد نصف ساعة (${slot.startTime})`
            : `تبدأ حلقتك بعد ${lead} دقائق (${slot.startTime})`,
          data: {
            groupId: group._id.toString(),
            reminderKey: key
          },
          // التذكير عابر: ينتهي أجله بانتهاء اليوم فلا يتراكم في اللوحة
          expiresInHours: 12
        });
        sent += recipients.length;
      }
    }
  }

  if (sent > 0) logger.info(`Session reminders sent: ${sent}`);
  return sent;
}

const FIVE_MIN_MS = 5 * 60 * 1000;

function startSessionReminderJob({ intervalMs = FIVE_MIN_MS } = {}) {
  if (process.env.NODE_ENV === 'test') return null;
  const windowMinutes = Math.max(1, Math.round(intervalMs / 60000));
  const tick = () =>
    runReminderCycle(new Date(), [30, 10], windowMinutes).catch((error) =>
      logger.error('Session reminder cycle failed', { error: error.message })
    );
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  logger.info(`Session reminder job started (every ${windowMinutes} min)`);
  return timer;
}

module.exports = { startSessionReminderJob, runReminderCycle, minutesOf };
