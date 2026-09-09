const crypto = require('crypto');
const DhikrCategory = require('../models/DhikrCategory');
const DhikrItem = require('../models/DhikrItem');
const logger = require('../utils/logger');

/**
 * **تحريرُ الأذكار من لوحة المطوّر.**
 *
 * كانت الأذكارُ تُزرَع بيدٍ في بذرةٍ تُشغَّل على الخادم: من أراد تصحيحَ
 * تشكيلةٍ في نصّ، أو زيادةَ ذكرٍ، أو تقديمَ بابٍ على باب، لزمه تعديلُ
 * ملفٍّ ونشرُ إصدار. وهذه أبوابٌ يقرؤها الناسُ كلَّ صباحٍ ومساء، وخطأٌ
 * في حرفٍ منها يبقى إلى أن يُنشَر الإصدار.
 *
 * ## والحذفُ هنا إخفاءٌ لا محو — وهو الصواب لا التساهل
 *
 * التطبيق يعمل بلا شبكة: نصوصُه مرفقةٌ فيه، ونسخةٌ منها محفوظةٌ على
 * الجهاز، والخادمُ يُسأل عمّا **تغيّر** بعد آخر مزامنة (`since`). فما
 * يُمحى من القاعدة لا يظهر في جواب المزامنة أصلاً — لا بوصفه محذوفاً
 * ولا بغيره — فيبقى في أجهزة الناس أبداً، ويبقى في `assets/dhikr.json`
 * المرفق فيعود بعد كلّ تثبيت.
 *
 * فالحذفُ يُكتب `isActive: false`: يمرّ في المزامنة كأيّ تغيير، ويُسقطه
 * التطبيق من العرض (`visibleCategories` و`itemsOf`)، ويُمكن ردُّه إن
 * حُذف خطأً. والوثيقةُ تبقى — وهي أسطرٌ لا يُعبأ بحجمها.
 *
 * ## والمفتاحُ هو العنوان لا `_id`
 *
 * لأنّ المزامنة تدمج بالمفتاح، والبذرةَ تُكتب به، والتطبيقَ يعرف البابَ
 * به ولو تغيّر اسمُه العربي. فمن حرّر بـ`_id` حرّر شيئاً لا يعرفه
 * الطرفُ الآخر.
 */

/** حروفُ المفتاح: لاتينيةٌ صغيرة وأرقامٌ وشرطتان */
const KEY_RE = /^[a-z0-9_-]{2,60}$/;

const cleanKey = (raw) => String(raw || '').trim().toLowerCase();

/**
 * مفتاحٌ يُولَّد لما لم يُسمَّ.
 *
 * والعناوينُ عربية والمفاتيحُ لاتينية، فلا تُشتقّ منها. ويُسبَق بالباب
 * ليُقرأ في القاعدة فيُعرَف موضعُه: `morning-9f3a1c2b`.
 */
const newKey = (prefix) => {
  const head = KEY_RE.test(cleanKey(prefix)) ? cleanKey(prefix) : 'dhikr';
  return `${head.slice(0, 40)}-${crypto.randomBytes(4).toString('hex')}`;
};

/** نصٌّ مُقلَّم بحدٍّ أعلى — و`undefined` لما لم يُذكر فلا يُدهَس */
const text = (v, max) => {
  if (v === undefined) return undefined;
  return String(v == null ? '' : v).trim().slice(0, max);
};

/** عددُ المرّات — والصفرُ ليس ذكراً، والألفُ حدُّ النموذج */
const repeatOf = (v) => {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(1000, n);
};

const bad = (res, message) => res.status(400).json({ success: false, message });
const missing = (res, message) => res.status(404).json({ success: false, message });

// ====================================================================
//  القراءة — الأبوابُ والأذكار كلُّها، مخفيَّها ومعروضَها
// ====================================================================

/**
 * ولا يُقصّ الجوابُ هنا كما يُقصّ في المسار العام (`MAX_ITEMS`).
 *
 * ذاك جوابٌ للناس كافّةً فيُحرَس من الاستنزاف، وهذا لمطوّرٍ واحدٍ يحرّر:
 * ولو قُصَّ عليه لَحرّر بعضاً وظنّه كلّاً — ورتّب ما لا يرى آخرَه.
 */
// @desc    الأذكار كلُّها للتحرير
// @route   GET /api/admin/dhikr
// @access  Private (platform admin)
exports.listAll = async (req, res) => {
  try {
    const [categories, items] = await Promise.all([
      DhikrCategory.find({}).sort({ order: 1, key: 1 }).lean(),
      DhikrItem.find({}).sort({ category: 1, order: 1, key: 1 }).lean()
    ]);

    // عددُ أذكار كلّ باب — يُقرأ في اللوحة قبل فتحه
    const counts = items.reduce((map, i) => {
      const k = i.category;
      if (!map[k]) map[k] = { total: 0, active: 0 };
      map[k].total += 1;
      if (i.isActive) map[k].active += 1;
      return map;
    }, {});

    res.status(200).json({
      success: true,
      data: {
        categories: categories.map((c) => ({
          ...c,
          itemCount: counts[c.key]?.total || 0,
          activeItemCount: counts[c.key]?.active || 0
        })),
        items
      }
    });
  } catch (error) {
    logger.error('Error in dhikr listAll:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب الأذكار' });
  }
};

// ====================================================================
//  الأبواب
// ====================================================================

// @desc    بابٌ جديد
// @route   POST /api/admin/dhikr/categories
// @access  Private (platform admin)
exports.createCategory = async (req, res) => {
  try {
    const b = req.body || {};
    const title = text(b.title, 120);
    if (!title) return bad(res, 'عنوان الباب مطلوب');

    const key = b.key ? cleanKey(b.key) : newKey('bab');
    if (!KEY_RE.test(key)) {
      return bad(res, 'مفتاح الباب حروفٌ لاتينية صغيرة وأرقام (٢-٦٠)');
    }
    if (await DhikrCategory.exists({ key })) {
      return bad(res, 'هذا المفتاح مستعمَل في بابٍ آخر');
    }

    /**
     * والبابُ الجديد يُذيَّل لا يُصدَّر: يُوضَع بعد آخر الأبواب، فلا
     * يقفز فوق «أذكار الصباح» بابٌ أُنشئ للتجربة.
     */
    const last = await DhikrCategory.findOne({}).sort({ order: -1 }).select('order').lean();
    const category = await DhikrCategory.create({
      key,
      title,
      subtitle: text(b.subtitle, 200) || '',
      icon: text(b.icon, 60) || 'auto_awesome',
      layout: b.layout === 'page' ? 'page' : 'list',
      kind: b.kind === 'verse' ? 'verse' : 'prose',
      order: Number.isFinite(Number(b.order))
        ? Math.trunc(Number(b.order))
        : (last ? last.order + 10 : 100),
      isActive: b.isActive !== false
    });

    res.status(201).json({ success: true, message: 'أُضيف الباب', data: category });
  } catch (error) {
    logger.error('Error in createCategory:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر إضافة الباب' });
  }
};

// @desc    تعديل باب
// @route   PUT /api/admin/dhikr/categories/:key
// @access  Private (platform admin)
exports.updateCategory = async (req, res) => {
  try {
    const b = req.body || {};
    const category = await DhikrCategory.findOne({ key: cleanKey(req.params.key) });
    if (!category) return missing(res, 'الباب غير موجود');

    /**
     * **والمفتاح لا يُبدَّل.** هو ما تُدمَج به المزامنةُ في الأجهزة، وما
     * يُنسَب إليه كلُّ ذكرٍ في الباب. فلو بُدِّل لَظهر البابُ بابين في
     * الأجهزة القديمة — قديمٌ لا يصله تعديل، وجديدٌ بلا أذكار.
     */
    const title = text(b.title, 120);
    if (title !== undefined && !title) return bad(res, 'عنوان الباب مطلوب');
    if (title) category.title = title;

    const subtitle = text(b.subtitle, 200);
    if (subtitle !== undefined) category.subtitle = subtitle;
    const icon = text(b.icon, 60);
    if (icon !== undefined) category.icon = icon || 'auto_awesome';
    if (b.layout !== undefined) category.layout = b.layout === 'page' ? 'page' : 'list';
    if (b.kind !== undefined) category.kind = b.kind === 'verse' ? 'verse' : 'prose';
    if (b.order !== undefined && Number.isFinite(Number(b.order))) {
      category.order = Math.trunc(Number(b.order));
    }
    if (b.isActive !== undefined) category.isActive = b.isActive !== false;

    await category.save();
    res.status(200).json({ success: true, message: 'حُفظ الباب', data: category });
  } catch (error) {
    logger.error('Error in updateCategory:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر حفظ الباب' });
  }
};

// @desc    إخفاء باب (وأذكارَه معه) أو ردُّه
// @route   DELETE /api/admin/dhikr/categories/:key
// @access  Private (platform admin)
exports.removeCategory = async (req, res) => {
  try {
    const key = cleanKey(req.params.key);
    const category = await DhikrCategory.findOne({ key });
    if (!category) return missing(res, 'الباب غير موجود');

    category.isActive = false;
    await category.save();

    /**
     * وأذكارُه تُخفى معه — ولا يكفي إخفاءُ الباب وحدَه: المزامنةُ تنقل
     * الأذكارَ مستقلّةً عن أبوابها، فذكرٌ نشِطٌ في بابٍ مخفيّ يبقى في
     * الأجهزة، فإن رُدّ البابُ يوماً عاد معه ما ظُنّ محذوفاً.
     */
    const hidden = await DhikrItem.updateMany(
      { category: key, isActive: true },
      { $set: { isActive: false, updatedAt: new Date() } }
    );

    res.status(200).json({
      success: true,
      message: `أُخفي الباب و${hidden.modifiedCount} من أذكاره`,
      data: { key, hiddenItems: hidden.modifiedCount }
    });
  } catch (error) {
    logger.error('Error in removeCategory:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر إخفاء الباب' });
  }
};

// ====================================================================
//  الأذكار
// ====================================================================

// @desc    ذكرٌ جديد
// @route   POST /api/admin/dhikr/items
// @access  Private (platform admin)
exports.createItem = async (req, res) => {
  try {
    const b = req.body || {};
    const category = cleanKey(b.category);
    if (!KEY_RE.test(category)) return bad(res, 'مفتاح الباب غير صحيح');
    if (!(await DhikrCategory.exists({ key: category }))) {
      return missing(res, 'الباب غير موجود');
    }

    const body = text(b.text, 4000);
    if (!body) return bad(res, 'نصّ الذكر مطلوب');

    const key = b.key ? cleanKey(b.key) : newKey(category);
    if (!KEY_RE.test(key)) {
      return bad(res, 'مفتاح الذكر حروفٌ لاتينية صغيرة وأرقام (٢-٦٠)');
    }
    if (await DhikrItem.exists({ key })) {
      return bad(res, 'هذا المفتاح مستعمَل في ذكرٍ آخر');
    }

    const last = await DhikrItem.findOne({ category })
      .sort({ order: -1 }).select('order').lean();
    const item = await DhikrItem.create({
      key,
      category,
      title: text(b.title, 160) || '',
      text: body,
      repeat: repeatOf(b.repeat),
      source: text(b.source, 200) || '',
      virtue: text(b.virtue, 600) || '',
      audioUrl: text(b.audioUrl, 500) || '',
      order: Number.isFinite(Number(b.order))
        ? Math.trunc(Number(b.order))
        : (last ? last.order + 10 : 100),
      isActive: b.isActive !== false
    });

    res.status(201).json({ success: true, message: 'أُضيف الذكر', data: item });
  } catch (error) {
    logger.error('Error in createItem:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر إضافة الذكر' });
  }
};

// @desc    تعديل ذكر
// @route   PUT /api/admin/dhikr/items/:key
// @access  Private (platform admin)
exports.updateItem = async (req, res) => {
  try {
    const b = req.body || {};
    const item = await DhikrItem.findOne({ key: cleanKey(req.params.key) });
    if (!item) return missing(res, 'الذكر غير موجود');

    const body = text(b.text, 4000);
    if (body !== undefined && !body) return bad(res, 'نصّ الذكر مطلوب');
    if (body) item.text = body;

    // ونقلُ الذكر إلى بابٍ آخر تعديلٌ كغيره — والمفتاحُ وحده لا يُبدَّل
    if (b.category !== undefined) {
      const category = cleanKey(b.category);
      if (!KEY_RE.test(category)) return bad(res, 'مفتاح الباب غير صحيح');
      if (!(await DhikrCategory.exists({ key: category }))) {
        return missing(res, 'الباب غير موجود');
      }
      if (category !== item.category) {
        // ويُذيَّل في بابه الجديد لا يُقحَم في وسطه
        const last = await DhikrItem.findOne({ category })
          .sort({ order: -1 }).select('order').lean();
        item.order = last ? last.order + 10 : 100;
        item.category = category;
      }
    }

    const title = text(b.title, 160);
    if (title !== undefined) item.title = title;
    const source = text(b.source, 200);
    if (source !== undefined) item.source = source;
    const virtue = text(b.virtue, 600);
    if (virtue !== undefined) item.virtue = virtue;
    const audioUrl = text(b.audioUrl, 500);
    if (audioUrl !== undefined) item.audioUrl = audioUrl;
    if (b.repeat !== undefined) item.repeat = repeatOf(b.repeat);
    if (b.order !== undefined && Number.isFinite(Number(b.order))) {
      item.order = Math.trunc(Number(b.order));
    }
    if (b.isActive !== undefined) item.isActive = b.isActive !== false;

    await item.save();
    res.status(200).json({ success: true, message: 'حُفظ الذكر', data: item });
  } catch (error) {
    logger.error('Error in updateItem:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر حفظ الذكر' });
  }
};

// @desc    إخفاء ذكر
// @route   DELETE /api/admin/dhikr/items/:key
// @access  Private (platform admin)
exports.removeItem = async (req, res) => {
  try {
    const item = await DhikrItem.findOne({ key: cleanKey(req.params.key) });
    if (!item) return missing(res, 'الذكر غير موجود');
    item.isActive = false;
    await item.save();
    res.status(200).json({ success: true, message: 'أُخفي الذكر', data: item });
  } catch (error) {
    logger.error('Error in removeItem:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر إخفاء الذكر' });
  }
};

// ====================================================================
//  الترتيب
// ====================================================================

/**
 * **الترتيبُ يُعاد كتابتُه كلَّه لا يُزحزَح واحدُه.**
 *
 * تُرسَل المفاتيحُ بترتيبها الذي أراده المطوّر، فتُكتب أرقامُها عشرةً
 * عشرة (١٠، ٢٠، ٣٠…). وهذا أسلمُ من تبديل رقمين: قد تتساوى أرقامُ
 * القديم (كلُّها ١٠٠ في الأصل) فلا يُعرف أيُّها قبل، والتبديلُ حينئذٍ
 * لا يُغيّر شيئاً في العرض.
 *
 * **ويُكتب `updatedAt` صراحةً** وإن كان النموذجُ يحمل `timestamps`:
 * هو مدارُ المزامنة كلِّها (`since`)، فلا يُترك لِما تفعله المكتبةُ في
 * `bulkWrite` — ولو لم يُكتب لَبقي الترتيبُ الجديد في الخادم ولم يبلغ
 * جهازاً واحداً.
 */
const applyOrder = async (Model, keys, extraFilter = {}) => {
  const clean = [...new Set(
    (Array.isArray(keys) ? keys : []).map(cleanKey).filter((k) => KEY_RE.test(k))
  )];
  if (clean.length === 0) return { ordered: 0, keys: [] };

  const now = new Date();
  const ops = clean.map((key, index) => ({
    updateOne: {
      filter: { key, ...extraFilter },
      update: { $set: { order: (index + 1) * 10, updatedAt: now } }
    }
  }));
  const result = await Model.bulkWrite(ops, { ordered: false });
  return { ordered: result.modifiedCount || 0, keys: clean };
};

// @desc    ترتيب الأبواب
// @route   PUT /api/admin/dhikr/categories/order
// @access  Private (platform admin)
exports.reorderCategories = async (req, res) => {
  try {
    const { keys } = req.body || {};
    if (!Array.isArray(keys) || keys.length === 0) {
      return bad(res, 'أرسل ترتيب الأبواب');
    }
    const out = await applyOrder(DhikrCategory, keys);
    res.status(200).json({
      success: true,
      message: `رُتِّب ${out.keys.length} باباً`,
      data: out
    });
  } catch (error) {
    logger.error('Error in reorderCategories:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر ترتيب الأبواب' });
  }
};

// @desc    ترتيب أذكار باب
// @route   PUT /api/admin/dhikr/items/order
// @access  Private (platform admin)
exports.reorderItems = async (req, res) => {
  try {
    const { category, keys } = req.body || {};
    const key = cleanKey(category);
    if (!KEY_RE.test(key)) return bad(res, 'مفتاح الباب غير صحيح');
    if (!Array.isArray(keys) || keys.length === 0) {
      return bad(res, 'أرسل ترتيب الأذكار');
    }
    /**
     * ويُقيَّد الترتيبُ ببابه: لو أُرسل مفتاحُ ذكرٍ من بابٍ آخر — سهواً
     * أو عبثاً — لَأُعيد ترتيبُه في بابه هو بأرقام هذا الباب، فيُقلَب
     * ترتيبُ بابٍ لم يُفتَح أصلاً.
     */
    const out = await applyOrder(DhikrItem, keys, { category: key });
    res.status(200).json({
      success: true,
      message: `رُتِّب ${out.ordered} ذكراً`,
      data: { category: key, ...out }
    });
  } catch (error) {
    logger.error('Error in reorderItems:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر ترتيب الأذكار' });
  }
};
