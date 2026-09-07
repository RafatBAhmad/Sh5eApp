const DhikrCategory = require('../models/DhikrCategory');
const DhikrItem = require('../models/DhikrItem');
const logger = require('../utils/logger');

/**
 * الأذكار — مفتوحةٌ للناس كافّة.
 *
 * لا `protect` ولا `requireInstitute` هنا: من فتح التطبيق ولم يدخل فيه
 * بعدُ يقرأ أذكارَه، ومن لا دارَ له كذلك. والجوابُ لا يحمل خصوصية أحد،
 * فليس فيه إلا نصٌّ منشورٌ في كل كتاب.
 *
 * والتطبيق يعمل بلا شبكةٍ أصلاً — النصوص مرفقةٌ فيه — فهذه المسارات
 * لتحديثه لا لتشغيله: يسأل عمّا تغيّر بعد آخر مزامنةٍ عنده (`since`)
 * فيأخذ الجديد وحده.
 */

/** أقصى ما يُردّ في طلبٍ واحد — حارسٌ من طلبٍ يستنزف القاعدة */
const MAX_ITEMS = 500;

/** تاريخُ `since` إن صحّ، وإلا null */
const parseSince = (raw) => {
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * أحدثُ تعديلٍ في مجموعةٍ من الوثائق — يُردّ للعميل ليسأل به في المرة
 * القادمة. ولا يُؤخذ من ساعة الخادم: بينهما فرقٌ يُسقط ذِكراً عُدّل في
 * تلك الثواني فلا يصل أحداً أبداً.
 */
const latestStamp = (docs) => docs.reduce((newest, doc) => {
  const at = doc.updatedAt ? new Date(doc.updatedAt).getTime() : 0;
  return at > newest ? at : newest;
}, 0);

// @desc    أبواب الأذكار
// @route   GET /api/public/dhikr/categories
// @access  Public — بلا توثيق
exports.getCategories = async (req, res) => {
  try {
    const since = parseSince(req.query.since);
    const filter = since ? { updatedAt: { $gt: since } } : {};

    const categories = await DhikrCategory.find(filter)
      .select('key title subtitle icon layout kind order isActive updatedAt')
      .sort({ order: 1, key: 1 })
      .lean();

    const newest = latestStamp(categories);
    res.status(200).json({
      success: true,
      data: {
        categories,
        // مزامنةٌ ناقصة: أعطِ هذا في `since` المرّة القادمة
        syncedAt: newest > 0
          ? new Date(newest).toISOString()
          : (since ? since.toISOString() : null),
        count: categories.length
      }
    });
  } catch (error) {
    logger.error('Error in getCategories:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب أبواب الأذكار' });
  }
};

// @desc    أذكارُ بابٍ أو الأذكار كلُّها
// @route   GET /api/public/dhikr/items?category=morning&since=
// @access  Public — بلا توثيق
exports.getItems = async (req, res) => {
  try {
    const since = parseSince(req.query.since);
    const filter = {};
    if (since) filter.updatedAt = { $gt: since };
    if (req.query.category) {
      const key = String(req.query.category).trim().toLowerCase();
      if (!/^[a-z0-9_-]{2,40}$/.test(key)) {
        return res.status(400).json({
          success: false,
          message: 'مفتاح الباب غير صحيح'
        });
      }
      filter.category = key;
    }

    /**
     * الترتيب يختلف بحسب المقصود:
     *
     *   بلا `since` — عرضٌ أوّل: بالباب ثم بترتيب العرض.
     *   مع `since`  — مزامنة: **بالتعديل**، لأن الجواب قد يُقصّ عند
     *                 `MAX_ITEMS`. ولو قُصَّ وهو مرتَّبٌ بالعرض لكان
     *                 آخرُ ما فيه تاريخاً عشوائياً، فيستأنف العميل منه
     *                 ويقفز فوق أذكارٍ عُدّلت قبله ولم تصله — نقصٌ صامت
     *                 لا يظهر إلا بعد أن تكثر الأذكار.
     */
    const sort = since
      ? { updatedAt: 1, key: 1 }
      : { category: 1, order: 1, key: 1 };

    const items = await DhikrItem.find(filter)
      .select('key category title text repeat source virtue audioUrl order isActive updatedAt')
      .sort(sort)
      .limit(MAX_ITEMS)
      .lean();

    const newest = latestStamp(items);
    res.status(200).json({
      success: true,
      data: {
        items,
        syncedAt: newest > 0
          ? new Date(newest).toISOString()
          : (since ? since.toISOString() : null),
        count: items.length,
        // بلغ الحدَّ ← بقيت بقيّةٌ تُطلَب بـ`since` الجديد
        truncated: items.length === MAX_ITEMS
      }
    });
  } catch (error) {
    logger.error('Error in getItems:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب الأذكار' });
  }
};
