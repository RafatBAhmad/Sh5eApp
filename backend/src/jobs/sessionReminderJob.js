const Group = require('../models/Group');
const SessionCancellation = require('../models/SessionCancellation');
const User = require('../models/User');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');

/**
 * تذكير طلاب الحلقة قبل موعدها.
 *
 * الحلقة موعدها في جدول الحلقة نفسها (يوم + ساعة)، ولم يكن أحد يُذكِّر به:
 * يمرّ الموعد فيتخلّف الطالب لا لأنه تكاسل بل لأنه نسي. نُرسل ثلاثة
 * تنبيهات: قبل ساعة، وقبل نصف ساعة، وقبل عشر دقائق. والساعةُ أُضيفت
 * لأنها المهلة التي يتصرّف فيها الطالب فعلاً: من عَلِم قبل عشر دقائق
 * لا يستطيع أن يعتذر ولا أن يستعدّ.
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
async function runReminderCycle(now = new Date(), leads = [60, 30, 10], windowMinutes = 5) {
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
  const dayStart = new Date(Date.UTC(
    now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  for (const group of groups) {
    // قرار اليوم في هذه الحلقة: إلغاءٌ فلا تذكير، أو تأجيلٌ فالتذكير
    // على الوقت الجديد — ومن ذُكِّر بموعدٍ أُجّل ذهب إلى لا أحد
    const decision = await SessionCancellation.findOne({
      group: group._id,
      date: dayStart
    }).select('postponedTo').lean();
    if (decision && !decision.postponedTo) continue;

    for (const slot of group.schedule || []) {
      if (slot.day !== dayName) continue;
      const time = decision?.postponedTo || slot.startTime;
      const start = minutesOf(time);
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
          message: (lead >= 60
            ? `تبدأ حلقتك بعد ساعة (${time})`
            : lead >= 30
              ? `تبدأ حلقتك بعد نصف ساعة (${time})`
              : `تبدأ حلقتك بعد ${lead} دقائق (${time})`)
            + (decision?.postponedTo ? ' — موعدٌ مؤجَّل' : ''),
          data: {
            groupId: group._id.toString(),
            reminderKey: key,
            // يفتح التطبيقُ عليها ورقةَ الاعتذار وزرَّي الشيخ
            sessionDate: dayStart.toISOString().slice(0, 10)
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


/**
 * تذكير بموعد التسميع قبله بيوم — للطالب ووليّ أمره والشيخ والبديل
 * وإدارة الدار.
 *
 * تذكيرُ الحلقة قبل ساعةٍ لا يكفي للتسميع: التسميع يُستعدّ له، ومن
 * عَلِم قبل ساعةٍ لم يبقَ له وقتٌ يراجع فيه.
 *
 * ويُرسَل في ساعةٍ مدنيّة لا عند منتصف الليل: الدورة تعمل كل خمس دقائق،
 * فلولا هذا القيد لوصل التذكير الثانيةَ صباحاً وأيقظ البيت كلَّه.
 */
async function runDayBeforeCycle(now = new Date(), sendHour = 8) {
  const Notification = require('../models/Notification');
  const Recitation = require('../models/Recitation');

  if (now.getUTCHours() < sendHour) return 0;

  // الغد تقويمياً — والمواعيد مخزَّنة تواريخَ تقويمية محضة
  const tomorrow = new Date(Date.UTC(
    now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

  const sessions = await Recitation.find({
    scheduledDate: tomorrow,
    status: { $in: ['scheduled', 'rescheduled'] },
    archived: { $ne: true }
  })
    .select('student teacher substitute institute scheduledTime')
    .populate('student', 'name parentId')
    .lean();

  let sent = 0;

  for (const session of sessions) {
    const key = `recitation:${session._id}:day`;
    const already = await Notification.exists({
      type: 'recitation_reminder',
      'data.reminderKey': key
    });
    if (already) continue;

    const recipients = [session.teacher];
    if (session.substitute) recipients.push(session.substitute);
    if (session.student?._id) recipients.push(session.student._id);
    if (session.student?.parentId) recipients.push(session.student.parentId);

    // الإدارة تُذكَّر أيضاً — هي من يتابع أن الموعد وقع فعلاً
    const admins = await User.find(
      User.memberQuery(session.institute, ['super_admin', 'admin'])
    ).select('_id').lean();
    admins.forEach((a) => recipients.push(a._id));

    const unique = [...new Set(recipients.filter(Boolean).map((r) => r.toString()))];
    if (unique.length === 0) continue;

    await notify({
      recipient: unique,
      type: 'recitation_reminder',
      title: 'تذكير: تسميع غداً',
      message: `${session.student?.name || 'الطالب'} له تسميع غداً `
        + `الساعة ${session.scheduledTime}`,
      data: {
        recitationId: session._id.toString(),
        reminderKey: key
      },
      // ينتهي أجله بانقضاء الموعد فلا يتراكم في اللوحة
      expiresInHours: 36
    });
    sent += unique.length;
  }

  if (sent > 0) logger.info(`Day-before recitation reminders sent: ${sent}`);
  return sent;
}

const FIVE_MIN_MS = 5 * 60 * 1000;

function startSessionReminderJob({ intervalMs = FIVE_MIN_MS } = {}) {
  if (process.env.NODE_ENV === 'test') return null;
  const windowMinutes = Math.max(1, Math.round(intervalMs / 60000));
  const tick = () => {
    const now = new Date();
    runReminderCycle(now, [60, 30, 10], windowMinutes).catch((error) =>
      logger.error('Session reminder cycle failed', { error: error.message })
    );
    // تذكير الغد يجري في الدورة نفسها: مؤقّتٌ ثانٍ لدورةٍ يومية إسرافٌ،
    // والمفتاح يمنع التكرار مهما تكرّرت الدورة
    runDayBeforeCycle(now).catch((error) =>
      logger.error('Day-before reminder cycle failed', { error: error.message })
    );
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  logger.info(`Session reminder job started (every ${windowMinutes} min)`);
  return timer;
}

module.exports = {
  startSessionReminderJob,
  runReminderCycle,
  runDayBeforeCycle,
  minutesOf
};
