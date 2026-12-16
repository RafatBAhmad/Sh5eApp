const User = require('../models/User');
const ReciteDay = require('../models/ReciteDay');
const { SURAH_AYAHS, SURAH_FIRST_AYAH } = require('../utils/ayahs');
const logger = require('../utils/logger');

/**
 * الهدفُ اليومي وأيامُ المواظبة.
 *
 * **وهذا البابُ بلا `requireAiAccess` عمداً.** عدُّ الآيات وحفظُ يومٍ
 * في جدولٍ لا يكلّف تشغيلاً، والمدفوعُ هو ما يُستهلَك بالثانية. فمن لا
 * اشتراكَ له يضع هدفَه ويُواظب — وهو جمهورُ هذه الميزة الأول.
 *
 * **والبلاغُ من العميل، وهذا مقصودٌ لا تهاون.** من أراد أن يزيد عدّادَ
 * نفسِه زاده، ولا مالَ في الأمر ولا شهادةَ تُبنى عليه: هذه مواظبةُ
 * المرء مع نفسه. ولو رُبط العدُّ بالتسميع المصحَّح وحده لَانحصرت
 * الميزةُ في المشتركين، ولَبقي العدُّ بلاغاً من العميل كذلك — إذ
 * المقابلةُ لا تعرف أيَّ آيةٍ قُوبلت، إنما تعرف نصّاً بنصّ.
 */

/// أكثرُ ما يُنظَر إليه إلى الوراء عند حساب السلسلة.
///
/// وسلسلةٌ أطولُ من هذا تُقطَع عند حدّها لا أكثر، ولا يُجرّ تاريخُ
/// العضو كلُّه في كل قراءةِ شاشة.
const LOOKBACK_DAYS = 400;

const offsetOf = (value) => {
  const raw = parseInt(value, 10);
  if (!Number.isFinite(raw) || raw < -840 || raw > 840) return 0;
  return raw;
};

/**
 * ما تعرضه الشاشة: يومُ صاحبه، وما تلاه فيه، وهدفُه، وسلسلتُه، وأسبوعُه.
 */
async function summarize(userId, goal, utcOffsetMinutes) {
  const today = ReciteDay.dayKey(new Date(), utcOffsetMinutes);

  let oldest = today;
  for (let i = 0; i < LOOKBACK_DAYS; i += 1) {
    oldest = ReciteDay.previousDay(oldest);
  }

  const rows = await ReciteDay
    .find({ user: userId, day: { $gte: oldest, $lte: today } })
    .select('day ayahs goal checked read')
    .sort({ day: -1 })
    .lean();

  const counted = rows.map((r) => ({
    day: r.day,
    ayahs: (r.ayahs || []).length,
    goal: r.goal || 1,
    checked: r.checked || 0,
    read: r.read || 0
  }));

  const byDay = new Map(counted.map((d) => [d.day, d]));
  const blank = { ayahs: 0, goal, checked: 0, read: 0 };

  // أسبوعٌ من اليوم إلى الوراء — وأيامُ الفراغ تُملأ أصفاراً: شريطُ
  // الأسبوع بسبع خاناتٍ دائماً، فلا يتزحزح كلّما فاتَ يوم
  const week = [];
  let cursor = today;
  for (let i = 0; i < 7; i += 1) {
    const found = byDay.get(cursor) || { ...blank, day: cursor };
    week.push({
      day: cursor,
      ayahs: found.ayahs,
      goal: found.goal,
      met: found.ayahs >= found.goal
    });
    cursor = ReciteDay.previousDay(cursor);
  }

  const todayRow = byDay.get(today) || { ...blank, day: today };

  return {
    day: today,
    goal,
    today: {
      ayahs: todayRow.ayahs,
      checked: todayRow.checked,
      read: todayRow.read,
      met: todayRow.ayahs >= goal
    },
    streakDays: ReciteDay.streakOf(counted, today),
    // من الأقدم إلى اليوم: الشريطُ يُقرأ كالتقويم
    week: week.reverse()
  };
}

async function goalOf(userId) {
  const user = await User.findById(userId).select('ai.dailyGoal').lean();
  return user?.ai?.dailyGoal || 5;
}

// @desc    هدفي اليومي وما تلوتُه اليوم وأيامُ مواظبتي
// @route   GET /api/ai/recite-days?utcOffsetMinutes=120
// @access  Private (كل عضو — ولو بلا اشتراك)
exports.getSummary = async (req, res) => {
  try {
    const offset = offsetOf(req.query.utcOffsetMinutes);
    const goal = await goalOf(req.user._id);
    res.status(200).json({
      success: true,
      data: await summarize(req.user._id, goal, offset)
    });
  } catch (error) {
    logger.error('Error in getSummary:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب المواظبة' });
  }
};

// @desc    تسجيلُ مدى آياتٍ تُلي اليوم
// @route   POST /api/ai/recite-days
// @access  Private (كل عضو — ولو بلا اشتراك)
exports.record = async (req, res) => {
  try {
    const surah = Math.trunc(Number(req.body.surah));
    const from = Math.trunc(Number(req.body.from));
    const to = Math.trunc(Number(req.body.to));
    const source = req.body.source === 'check' ? 'check' : 'read';
    const offset = offsetOf(req.body.utcOffsetMinutes);

    // المدى يُقابَل بالمصحف لا يُصدَّق: من أرسل «البقرة ٣٠٠» لم يتلُها،
    // ولو حُفظ رقمٌ خارج الترقيم لَاختلّ عدُّ الأيام بعدُ
    const count = SURAH_AYAHS[surah - 1];
    if (!count || from < 1 || to < from || to > count) {
      return res.status(400).json({
        success: false,
        message: 'مدى الآيات خارج السورة'
      });
    }
    const first = SURAH_FIRST_AYAH[surah - 1];
    const numbers = [];
    for (let ayah = from; ayah <= to; ayah += 1) {
      numbers.push(first + ayah - 1);
    }

    const goal = await goalOf(req.user._id);
    const day = ReciteDay.dayKey(new Date(), offset);

    // الصفُّ يُنشَأ أو يُزاد في عمليةٍ واحدة: طلبان متزامنان من هاتفٍ
    // واحد (ضغطةٌ مكرّرة) لا يُنشئان صفَّين — الفهرسُ الفريد يمنع
    const before = await ReciteDay.findOne({ user: req.user._id, day })
      .select('ayahs')
      .lean();
    const had = new Set((before?.ayahs || []).map(Number));
    const fresh = numbers.filter((n) => !had.has(n));

    const room = Math.max(0, ReciteDay.MAX_DAY_AYAHS - had.size);
    const toAdd = fresh.slice(0, room);

    await ReciteDay.updateOne(
      { user: req.user._id, day },
      {
        $setOnInsert: { user: req.user._id, day },
        $set: { goal, lastAt: new Date() },
        $addToSet: { ayahs: { $each: toAdd } },
        // الجديدُ وحده يُعدّ في بابه: من أعاد آيةً تلاها اليومَ لم
        // يزد عددَه، فلا يزيد تفصيلُه
        $inc: source === 'check'
          ? { checked: toAdd.length }
          : { read: toAdd.length }
      },
      { upsert: true }
    );

    res.status(200).json({
      success: true,
      data: {
        added: toAdd.length,
        ...(await summarize(req.user._id, goal, offset))
      }
    });
  } catch (error) {
    logger.error('Error in record:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر تسجيل التلاوة' });
  }
};

// @desc    تغييرُ هدفي اليومي
// @route   PATCH /api/ai/recite-days/goal
// @access  Private (كل عضو — ولو بلا اشتراك)
exports.setGoal = async (req, res) => {
  try {
    const goal = Math.trunc(Number(req.body.goal));
    const offset = offsetOf(req.body.utcOffsetMinutes);

    await User.updateOne(
      { _id: req.user._id },
      { $set: { 'ai.dailyGoal': goal } }
    );

    // ويُحدَّث هدفُ اليومِ الجاري وحدَه إن كان له صفّ: من رفع هدفه
    // صباحاً أراد يومَه كلَّه على الهدف الجديد. وما مضى لا يُمَسّ.
    const day = ReciteDay.dayKey(new Date(), offset);
    await ReciteDay.updateOne({ user: req.user._id, day }, { $set: { goal } });

    res.status(200).json({
      success: true,
      data: await summarize(req.user._id, goal, offset)
    });
  } catch (error) {
    logger.error('Error in setGoal:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر حفظ الهدف' });
  }
};
