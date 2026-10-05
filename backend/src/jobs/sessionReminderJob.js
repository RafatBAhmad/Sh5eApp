const Group = require('../models/Group');
const Institute = require('../models/Institute');
const SessionCancellation = require('../models/SessionCancellation');
const User = require('../models/User');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');
const { zonedNow, zonedDayStart, DEFAULT_TZ } = require('../utils/zonedTime');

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

/**
 * مناطقُ الدور — تُقرأ مرّةً في الدورة لا مرّةً لكل حلقة.
 * @returns {Map<string,string>} معرّفُ الدار ← منطقتُها
 */
async function instituteZones() {
  const list = await Institute.find({})
    .select('settings.timezone')
    .lean();
  const out = new Map();
  for (const i of list) {
    out.set(i._id.toString(), i.settings?.timezone || DEFAULT_TZ);
  }
  return out;
}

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
 * مفتاح يمنع تكرار التذكير نفسه في دورات لاحقة.
 *
 * واليومُ فيه يومُ الدار لا يومُ الخادم — وإلّا انقلب المفتاح في منتصف
 * ليل UTC وأُرسل التذكيرُ مرّتين لحلقةٍ واحدة في أمسيةٍ واحدة.
 */
const reminderKey = (groupId, ymd, lead) => `${groupId}:${ymd}:${lead}`;

/**
 * مفتاحُ موعدٍ بعينه في يومٍ بعينه.
 *
 * ويحمل الساعةَ **ومصدرَ اللقاء**: قد يقع في اليوم الواحد موعدُه
 * الأصليُّ ولقاءان نُقلا إليه من يومين مختلفين على الساعة نفسِها —
 * والفهرسُ الفريد على «الحلقة واليوم» لا يمنع ذلك — فلو اتّحد المفتاحُ
 * ابتلع أوّلُها البواقي فلم يُذكَّر بها أحد.
 */
const slotKey = (groupId, ymd, lead, slot = {}) =>
  reminderKey(groupId, ymd, `${lead}@${slot.time}${slot.from ? `<${slot.from}` : ''}`);

/**
 * دورة واحدة: تُرسل تذكيرات المواعيد الداخلة في النافذة.
 * @param {Date} now
 * @param {number[]} leads دقائق التذكير قبل الموعد
 * @param {number} windowMinutes سعة النافذة (يجب أن تساوي فترة التشغيل)
 */
async function runReminderCycle(now = new Date(), leads = [60, 30, 10], windowMinutes = 5) {
  // Notification يُستورد هنا لا في الأعلى كي تبقى الدالة قابلة للاختبار
  const Notification = require('../models/Notification');

  /**
   * **ولا يومَ واحدٌ للجميع ولا ساعةٌ واحدة.**
   *
   * كان اليومُ والساعة يُؤخَذان من ساعة الخادم، ومواعيدُ الحلقات مكتوبةٌ
   * بساعة الدار. فتنزاح التذكيراتُ كلُّها بمقدار فرق التوقيت — وفي دارٍ
   * على UTC+3 وخادمٍ على UTC يصل «تبدأ حلقتك بعد ساعة (18:00)» في
   * الثامنة مساءً، وقد انقضى اللقاء.
   *
   * وينزاح معه **اليوم**: يومُ الدار قد يكون غيرَ يوم الخادم في ساعات
   * الطرفين، فيُبحَث عن إلغاءِ يومٍ في يومٍ آخر — فيُذكَّر بلقاءٍ أُلغي.
   */
  const zones = await instituteZones();
  const zoneOf = (institute) =>
    zones.get(String(institute)) || DEFAULT_TZ;

  // الحلقاتُ كلُّها تُقرأ مرّةً، ثم يُنظَر في كلٍّ بيوم دارها هي
  const groups = await Group.find({ isActive: { $ne: false } })
    .select('name institute teacher schedule')
    .lean();
  if (groups.length === 0) return 0;

  /**
   * **وقراراتُ اليوم تُقرأ دفعةً واحدة لا استعلامَين لكلّ حلقة.**
   *
   * كان الاستعلامُ قبل هذا يُصفّي بيوم الأسبوع في القاعدة فيرجع حلقاتِ
   * اليوم وحدها. ولمّا صار يومُ كلِّ حلقةٍ تابعاً لمنطقة دارها لم يعد
   * ذلك ممكناً — فتُقرأ كلُّها. ولو تُرك لكلِّ حلقةٍ استعلاماها لَصارت
   * الدورةُ (كلَّ خمس دقائق) مئاتِ الرحلات إلى القاعدة.
   *
   * وأيامُ الدور محدودةٌ مهما كثرت الحلقات: منطقتان أو ثلاث، ويومان
   * على أكثر تقدير. فتُجمَع أيامُها ثم تُقرأ قراراتُها كلُّها بـ`$in`.
   */
  const dayOfGroup = new Map();
  const days = new Set();
  for (const g of groups) {
    const d = zonedDayStart(now, zoneOf(g.institute));
    dayOfGroup.set(String(g._id), d);
    days.add(d.getTime());
  }
  const dayList = [...days].map((t) => new Date(t));

  const decisions = await SessionCancellation.find({
    group: { $in: groups.map((g) => g._id) },
    $or: [
      { date: { $in: dayList } },
      { postponedDate: { $in: dayList } }
    ]
  }).select('group date postponedTo postponedDate').lean();

  /** قرارُ يومِ الحلقة نفسِه: «الحلقة:اليوم» ← القرار */
  const decisionOf = new Map();
  /** ما نُقل إلى يومِ الحلقة من أيامٍ أخرى */
  const movedInto = new Map();
  for (const d of decisions) {
    const g = String(d.group);
    decisionOf.set(`${g}:${new Date(d.date).getTime()}`, d);
    if (d.postponedDate && d.postponedTo) {
      const k = `${g}:${new Date(d.postponedDate).getTime()}`;
      if (!movedInto.has(k)) movedInto.set(k, []);
      movedInto.get(k).push(d);
    }
  }

  let sent = 0;

  for (const group of groups) {
    const zone = zoneOf(group.institute);
    const { dayName, minutes: nowMinutes, ymd } = zonedNow(now, zone);
    const dayStart = dayOfGroup.get(String(group._id));
    const at = `${group._id}:${dayStart.getTime()}`;

    // قرار اليوم في هذه الحلقة: إلغاءٌ فلا تذكير، أو تأجيلٌ فالتذكير
    // على الوقت الجديد — ومن ذُكِّر بموعدٍ أُجّل ذهب إلى لا أحد
    const decision = decisionOf.get(at) || null;
    // **وما نُقل إلى هذا اليوم من أيامٍ أخرى** — ولا موعدَ له في جدول
    // الحلقة، فلو لم يُسأل عنه صراحةً لم يُذكَّر به أحد
    const movedIn = movedInto.get(at) || [];

    /** مواعيدُ اليوم: ما في الجدول بعد طرح المنقول، وما نُقل إليه */
    const times = [];

    // نُقل لقاءُ اليوم إلى يومٍ آخر → لا موعدَ له هنا. أُجّل في يومه →
    // على ساعته الجديدة. أُلغي → لا شيء.
    const movedAway = !!decision?.postponedDate;
    if (!movedAway && (!decision || decision.postponedTo)) {
      for (const slot of group.schedule || []) {
        if (slot.day !== dayName) continue;
        times.push({
          time: decision?.postponedTo || slot.startTime,
          moved: !!decision?.postponedTo,
          from: null
        });
      }
    }
    for (const m of movedIn) {
      if (!m.postponedTo) continue;
      times.push({
        time: m.postponedTo,
        moved: true,
        from: m.date ? new Date(m.date).toISOString().slice(0, 10) : null
      });
    }
    if (times.length === 0) continue;

    for (const slot of times) {
      const time = slot.time;
      const start = minutesOf(time);
      if (start == null) continue;

      for (const lead of leads) {
        const untilStart = start - nowMinutes;
        // النافذة مفتوحة من اليمين: [lead, lead + دورة) — فلا يقع الموعد
        // بين دورتين ولا يُرسل مرتين في دورتين متتاليتين
        if (untilStart < lead || untilStart >= lead + windowMinutes) continue;

        const key = slotKey(group._id, ymd, lead, slot);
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
            + (slot.from
              ? ` — لقاءٌ مُرحَّلٌ من ${slot.from}`
              : (slot.moved ? ' — موعدٌ مؤجَّل' : '')),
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

  /**
   * وساعةُ الإرسال ساعةُ الدار أيضاً.
   *
   * «الثامنةُ صباحاً» شرطٌ وُضع كي لا يوقظ التذكيرُ البيتَ ليلاً. وكان
   * يُقاس بساعة الخادم: فثامنةُ UTC خامسةٌ صباحاً في دارٍ على UTC-3،
   * وحادية عشرةَ في دارٍ على UTC+3 — والغرضُ يسقط في الحالين.
   *
   * وكذلك «الغد»: غدُ الدار لا غدُ الخادم.
   */
  const zones = await instituteZones();
  const zoneOf = (institute) =>
    zones.get(String(institute)) || DEFAULT_TZ;

  // يومان يُقرآن ثم يُنخَل كلٌّ بمنطقة داره: غدُ دارٍ قد يكون بعد غدِ
  // أخرى بساعة، ولا يُعرَف ذلك إلا بعد معرفة الدار
  // ثلاثةُ أيام تُقرأ: غدُ دارٍ متأخّرةٍ عن UTC قد يكون يومَ UTC نفسَه،
  // وغدُ دارٍ متقدّمةٍ عليه قد يكون بعده بيومين
  const days = [
    zonedDayStart(now, 'UTC', 0),
    zonedDayStart(now, 'UTC', 1),
    zonedDayStart(now, 'UTC', 2)
  ];

  const sessions = await Recitation.find({
    scheduledDate: { $in: days },
    status: { $in: ['scheduled', 'rescheduled'] },
    archived: { $ne: true }
  })
    .select('student teacher substitute institute scheduledTime scheduledDate')
    .populate('student', 'name parentId')
    .lean();

  let sent = 0;

  for (const session of sessions) {
    const zone = zoneOf(session.institute);
    const zoned = zonedNow(now, zone);
    if (Math.floor(zoned.minutes / 60) < sendHour) continue;

    const tomorrow = zonedDayStart(now, zone, 1);
    if (new Date(session.scheduledDate).getTime() !== tomorrow.getTime()) {
      continue;
    }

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
  minutesOf,
  slotKey
};
