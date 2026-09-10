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

/**
 * حروفُ المفتاح: لاتينيةٌ صغيرة وأرقامٌ وشرطتان.
 *
 * **وطولُه يتبع نموذجَه ولا يُوحَّد**: البابُ أربعون حرفاً والذكرُ ستّون،
 * كما في `DhikrCategory` و`DhikrItem`. ولو وُحّدا هنا على الأوسع لَمرّ
 * مفتاحُ بابٍ من واحدٍ وأربعين حرفاً من الحارس ثمّ ردّه النموذج، فيخرج
 * **خطأُ خادمٍ (٥٠٠)** في موضعِ ردٍّ مفهوم (٤٠٠) — والحارسُ إنّما وُضع
 * ليقول للمُرسِل ما أخطأ فيه لا ليُحيله على عطبٍ لا يفهمه.
 */
const CATEGORY_KEY_RE = /^[a-z0-9_-]{2,40}$/;
const ITEM_KEY_RE = /^[a-z0-9_-]{2,60}$/;

const cleanKey = (raw) => String(raw || '').trim().toLowerCase();

/**
 * مفتاحٌ يُولَّد لما لم يُسمَّ.
 *
 * والعناوينُ عربية والمفاتيحُ لاتينية، فلا تُشتقّ منها. ويُسبَق بالباب
 * ليُقرأ في القاعدة فيُعرَف موضعُه: `morning-9f3a1c2b`.
 */
const newKey = (prefix) => {
  const head = ITEM_KEY_RE.test(cleanKey(prefix)) ? cleanKey(prefix) : 'dhikr';
  // أربعون للرأس وتسعةٌ للذيل: تسعةٌ وأربعون — دون حدّ الذكر (٦٠)
  return `${head.slice(0, 40)}-${crypto.randomBytes(4).toString('hex')}`;
};

/** نصٌّ مُقلَّم — و`undefined` لما لم يُذكر فلا يُدهَس */
const text = (v) => {
  if (v === undefined) return undefined;
  return String(v == null ? '' : v).trim();
};

/**
 * **والطويلُ يُردّ ولا يُبتَر.**
 *
 * كان يُقصّ إلى حدّ النموذج **قبل أن يبلغه**، فلا يعمل `maxlength` أصلاً
 * ولا يُنبَّه المحرِّر. ونصُّ الذكر يُلصَق لصقاً من مصدرٍ آخر — فذكرٌ زاد
 * على أربعة آلاف حرفٍ كان يُحفَظ مبتوراً في آخره بلا خبر، ويقرؤه الناسُ
 * ناقصاً ولا يدري المحرِّرُ أنّه نقص.
 *
 * فيُقال له كم جاوز ويُترك النصُّ في يده يختصره: البترُ قرارٌ في نصٍّ
 * يُتعبَّد به، ولا يُتّخذ عن صاحبه.
 */
const tooLong = (label, value, max) => (
  value !== undefined && value.length > max
    ? `${label} أطول من ${max} حرفاً (جاء ${value.length}) — اختصره`
    : null
);

/**
 * عددُ المرّات — والصفرُ ليس ذكراً، والألفُ حدُّ النموذج.
 *
 * وهذا **تقويمٌ في المادّة**: من طلب صفرَ مرّةٍ أو ألفاً وواحدةً فقد
 * جاوز حدَّ ما يُقال في مجلس، فيُردّ إلى الحدّ.
 */
const repeatOf = (v) => {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(1000, n);
};

/**
 * **وأمّا ما ليس رقماً أصلاً فغلطٌ في الطلب لا حكمٌ في المادّة.**
 *
 * فمن كتب «ثلاث» مكانَ ٣ أراد ثلاثاً وأخذ واحدة، ولم يُقَل له — وهو
 * بعينه ما مُنع في `layout` و`order`. والحدُّ واحدٌ لا حدّان.
 */
const badRepeat = (v) => (
  given(v) && !Number.isFinite(Number(v))
    ? 'عدد المرّات رقمٌ من ١ إلى ١٠٠٠'
    : null
);

/**
 * أقصى ما يُقبَل في طلب ترتيبٍ واحد.
 *
 * والمسارُ خلف حارس اللوحة، فليس هذا حرزاً من غريب — إنّما من عميلٍ
 * معطوبٍ أو رمزٍ مسروق يُرسل قائمةً بلا آخر، فتُكتب دفعةٌ إلى القاعدة
 * بقدرها. وأبوابُ الأذكار وأذكارُها لا تبلغ هذا العدد.
 */
const MAX_ORDER_KEYS = 500;

/** حدُّ الترتيب المكتوب باليد — ولا سالبَ فيه ولا ما لا نهاية له */
const orderOf = (v) => {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return null;
  return Math.min(100000, Math.max(0, n));
};

/**
 * **وأينَ الحدُّ بين ما يُقوَّم وما يُردّ؟**
 *
 * قيل هنا: النصُّ الطويل يُردّ ولا يُبتَر. ثمّ كان `layout` الخطأ يعود
 * إلى الأصل صامتاً، و`order` المعطوب يُترَك ويُقال «حُفظ» — فتفاوت
 * العقدُ في الوثيقة الواحدة.
 *
 * والحدُّ الذي استقرّ عليه:
 *
 *   **يُردّ** ما كان غلطاً من المُرسِل يُخرج له غيرَ ما أراد: نصٌّ
 *   يُبتَر، أو هيئةٌ تُقلَب من «صفحة» إلى «قائمة»، أو ترتيبٌ يُطلَب فلا
 *   يقع ثمّ يُقال «حُفظ». فالسكوتُ عنها يُوهمه أنّ ما أراد وقع.
 *
 *   **ويُقوَّم** ما كان حكماً في المادّة نفسِها لا غلطاً في الطلب: عددُ
 *   المرّات لا ينزل عن واحدة — فذكرٌ يُقال صفرَ مرّةٍ ليس ذكراً — وهو
 *   تقويمٌ مقصودٌ له اختبارُه، لا سكوتٌ عن غلط.
 */
const oneOf = (label, value, allowed) => (
  value !== undefined && !allowed.includes(value)
    ? `${label}: القيمة غير معروفة (${allowed.join(' أو ')})`
    : null
);

/**
 * **و`null` ليس قيمةً هنا بل غياب.**
 *
 * `Number(null)` صفر، فكان `order: null` يمرّ من الحارس ثمّ يُكتب صفراً
 * — أي **يتصدّر البابُ إخوتَه** — ومن أرسله إنّما أراد «دعه كما هو» أو
 * «امحُ ما وضعتُ». وكذلك `repeat: null` كان يصير واحدة.
 *
 * فيُقرأ غياباً: ما لم يُذكر لا يُدهَس، وما ذُكر عُمل به. وهو أقربُ ما
 * يُفهَم من `null` في طلبٍ حقولُه كلُّها اختيارية.
 */
const given = (v) => v !== undefined && v !== null;

/** ترتيبٌ أُرسل ولم يصحّ — يُردّ ولا يُتجاهَل */
const badOrder = (label, v) => (
  given(v) && orderOf(v) === null ? `${label} رقمٌ صحيح` : null
);

/**
 * **ومفتاحٌ سبق إليه غيرُه يُردّ ردّاً مفهوماً.**
 *
 * الفحصُ (`exists`) ثمّ الكتابة (`create`) خطوتان لا واحدة، فبينهما
 * فُرجة. وليس السباقُ بين مطوّرَين أخشى ما يقع فيها — إنّما الطلبُ
 * يُعاد: تنقطع الشبكةُ بعد أن كُتب الباب، فيُعيد المحرِّرُ الكبسة
 * فيصطدم بالفهرس الفريد. فيخرج خطأُ خادمٍ (٥٠٠) في موضعٍ جوابُه معروف:
 * «هذا المفتاح مستعمَل».
 */
const DUPLICATE = 11000;
const isDuplicate = (error) => error && (
  error.code === DUPLICATE || error.cause?.code === DUPLICATE
);

/**
 * **إخفاءُ أذكار الباب تبعاً له — ورَدُّها.**
 *
 * والبابُ يُخفى من طريقين: `DELETE` و`PUT { isActive: false }`. وكان
 * الأوّلُ يُخفي أذكارَه والثاني لا — فبابٌ مخفيٌّ بالثاني تبقى أذكارُه
 * نشِطةً تُزامَن إلى الأجهزة تحت بابٍ لا يُعرَض. فجُمع الطريقان على
 * أداةٍ واحدة، فلا يفترقان في الأثر لأنّهما افترقا في اللفظ.
 *
 * والوسمُ (`hiddenWithCategory`) يُفرّق بين ما أُخفي تبعاً وما أُخفي
 * بذاته: الأوّلُ يعود بردّ بابه، والثاني يبقى — أراد المحرِّرُ إخفاءه.
 */
const hideItemsOf = async (key) => {
  const out = await DhikrItem.updateMany(
    { category: key, isActive: true },
    { $set: { isActive: false, hiddenWithCategory: true, updatedAt: new Date() } }
  );
  return out.modifiedCount || 0;
};

const restoreItemsOf = async (key) => {
  const out = await DhikrItem.updateMany(
    { category: key, hiddenWithCategory: true },
    { $set: { isActive: true, hiddenWithCategory: false, updatedAt: new Date() } }
  );
  return out.modifiedCount || 0;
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
    const title = text(b.title);
    const subtitle = text(b.subtitle);
    const icon = text(b.icon);
    if (!title) return bad(res, 'عنوان الباب مطلوب');
    const long = tooLong('عنوان الباب', title, 120)
      || tooLong('وصف الباب', subtitle, 200)
      || tooLong('اسم الأيقونة', icon, 60)
      || oneOf('هيئة الباب', b.layout, ['list', 'page'])
      || oneOf('صنعة النصّ', b.kind, ['prose', 'verse'])
      || badOrder('ترتيب الباب', b.order);
    if (long) return bad(res, long);

    const key = b.key ? cleanKey(b.key) : newKey('bab');
    if (!CATEGORY_KEY_RE.test(key)) {
      return bad(res, 'مفتاح الباب حروفٌ لاتينية صغيرة وأرقام (٢-٤٠)');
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
      subtitle: subtitle || '',
      icon: icon || 'auto_awesome',
      layout: b.layout === 'page' ? 'page' : 'list',
      kind: b.kind === 'verse' ? 'verse' : 'prose',
      order: (given(b.order) ? orderOf(b.order) : null)
        ?? (last ? last.order + 10 : 100),
      isActive: b.isActive !== false
    });

    res.status(201).json({ success: true, message: 'أُضيف الباب', data: category });
  } catch (error) {
    if (isDuplicate(error)) return bad(res, 'هذا المفتاح مستعمَل في بابٍ آخر');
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
    const title = text(b.title);
    const subtitle = text(b.subtitle);
    const icon = text(b.icon);
    if (title !== undefined && !title) return bad(res, 'عنوان الباب مطلوب');
    const long = tooLong('عنوان الباب', title, 120)
      || tooLong('وصف الباب', subtitle, 200)
      || tooLong('اسم الأيقونة', icon, 60)
      || oneOf('هيئة الباب', b.layout, ['list', 'page'])
      || oneOf('صنعة النصّ', b.kind, ['prose', 'verse'])
      || badOrder('ترتيب الباب', b.order);
    if (long) return bad(res, long);

    if (title) category.title = title;
    if (subtitle !== undefined) category.subtitle = subtitle;
    if (icon !== undefined) category.icon = icon || 'auto_awesome';
    if (b.layout !== undefined) category.layout = b.layout === 'page' ? 'page' : 'list';
    if (b.kind !== undefined) category.kind = b.kind === 'verse' ? 'verse' : 'prose';
    if (given(b.order)) {
      const at = orderOf(b.order);
      if (at !== null) category.order = at;
    }
    // ويُقرأ التحوّلُ قبل الكتابة: بعدها يستوي القديمُ والجديد
    const hiding = b.isActive === false && category.isActive === true;
    const restoring = b.isActive === true && category.isActive === false;
    if (b.isActive !== undefined) category.isActive = b.isActive !== false;

    await category.save();

    /**
     * **وردُّ الباب يردّ ما أُخفي تبعاً له.**
     *
     * وإلّا كان الوعدُ نصفَ وعد: يُخفى البابُ وأذكارُه، ثمّ يُردّ وحدَه
     * فيجده المحرِّرُ فارغاً ويلتمس أذكارَه واحداً واحداً.
     *
     * ولا يُردّ ما أخفاه بذاته قبل ذلك — وعلامتُه أنّه بلا وسم التبعيّة.
     */
    const restored = restoring ? await restoreItemsOf(category.key) : 0;
    const hidden = hiding ? await hideItemsOf(category.key) : 0;

    let message = 'حُفظ الباب';
    if (restored > 0) message = `حُفظ الباب وعاد ${restored} من أذكاره`;
    else if (hidden > 0) message = `حُفظ الباب وأُخفي ${hidden} من أذكاره`;

    res.status(200).json({
      success: true,
      message,
      data: category,
      ...(restored > 0 ? { restoredItems: restored } : {}),
      ...(hidden > 0 ? { hiddenItems: hidden } : {})
    });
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
    const hidden = await hideItemsOf(key);

    res.status(200).json({
      success: true,
      message: `أُخفي الباب و${hidden} من أذكاره`,
      data: { key, hiddenItems: hidden }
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
    if (!CATEGORY_KEY_RE.test(category)) return bad(res, 'مفتاح الباب غير صحيح');

    // وما يُفحَص بلا قاعدةٍ يُفحَص قبلها: نصٌّ ناقصٌ أو طويلٌ يُردّ بلا
    // استعلامٍ عن بابٍ لن يُكتب فيه شيء
    const body = text(b.text);
    const title = text(b.title);
    const source = text(b.source);
    const virtue = text(b.virtue);
    const audioUrl = text(b.audioUrl);
    if (!body) return bad(res, 'نصّ الذكر مطلوب');
    const long = tooLong('نصّ الذكر', body, 4000)
      || tooLong('عنوان الذكر', title, 160)
      || tooLong('المرجع', source, 200)
      || tooLong('الفضل', virtue, 600)
      || tooLong('رابط التلاوة', audioUrl, 500)
      || badOrder('ترتيب الذكر', b.order)
      || badRepeat(b.repeat);
    if (long) return bad(res, long);

    if (!(await DhikrCategory.exists({ key: category }))) {
      return missing(res, 'الباب غير موجود');
    }

    const key = b.key ? cleanKey(b.key) : newKey(category);
    if (!ITEM_KEY_RE.test(key)) {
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
      title: title || '',
      text: body,
      repeat: repeatOf(b.repeat),
      source: source || '',
      virtue: virtue || '',
      audioUrl: audioUrl || '',
      order: (given(b.order) ? orderOf(b.order) : null)
        ?? (last ? last.order + 10 : 100),
      isActive: b.isActive !== false
    });

    res.status(201).json({ success: true, message: 'أُضيف الذكر', data: item });
  } catch (error) {
    if (isDuplicate(error)) return bad(res, 'هذا المفتاح مستعمَل في ذكرٍ آخر');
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

    const body = text(b.text);
    const title = text(b.title);
    const source = text(b.source);
    const virtue = text(b.virtue);
    const audioUrl = text(b.audioUrl);
    if (body !== undefined && !body) return bad(res, 'نصّ الذكر مطلوب');
    const long = tooLong('نصّ الذكر', body, 4000)
      || tooLong('عنوان الذكر', title, 160)
      || tooLong('المرجع', source, 200)
      || tooLong('الفضل', virtue, 600)
      || tooLong('رابط التلاوة', audioUrl, 500)
      || badOrder('ترتيب الذكر', b.order)
      || badRepeat(b.repeat);
    if (long) return bad(res, long);
    if (body) item.text = body;

    // ونقلُ الذكر إلى بابٍ آخر تعديلٌ كغيره — والمفتاحُ وحده لا يُبدَّل
    if (b.category !== undefined) {
      const category = cleanKey(b.category);
      if (!CATEGORY_KEY_RE.test(category)) return bad(res, 'مفتاح الباب غير صحيح');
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

    if (title !== undefined) item.title = title;
    if (source !== undefined) item.source = source;
    if (virtue !== undefined) item.virtue = virtue;
    if (audioUrl !== undefined) item.audioUrl = audioUrl;
    if (given(b.repeat)) item.repeat = repeatOf(b.repeat);
    if (given(b.order)) {
      const at = orderOf(b.order);
      if (at !== null) item.order = at;
    }
    if (b.isActive !== undefined) {
      item.isActive = b.isActive !== false;
      // ومن رُدَّ بذاته لم يعد تابعاً في إخفائه
      item.hiddenWithCategory = false;
    }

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
    // وما أُخفي بذاته لا يعود بردّ بابه: أراد المحرِّرُ إخفاءه
    item.hiddenWithCategory = false;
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
const applyOrder = async (Model, keys, keyRe, extraFilter = {}) => {
  const clean = [...new Set(
    (Array.isArray(keys) ? keys : []).map(cleanKey).filter((k) => keyRe.test(k))
  )].slice(0, MAX_ORDER_KEYS);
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
    const out = await applyOrder(DhikrCategory, keys, CATEGORY_KEY_RE);
    res.status(200).json({
      success: true,
      // ويُقال ما وقع لا ما طُلب: مفتاحٌ قديمٌ أو مُخفىً في القائمة
      // المُرسَلة لا يُكتب له شيء، فعدُّه في الجواب دعوى نجاحٍ لم يقع
      message: `رُتِّب ${out.ordered} باباً`,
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
    if (!CATEGORY_KEY_RE.test(key)) return bad(res, 'مفتاح الباب غير صحيح');
    if (!Array.isArray(keys) || keys.length === 0) {
      return bad(res, 'أرسل ترتيب الأذكار');
    }
    /**
     * ويُقيَّد الترتيبُ ببابه: لو أُرسل مفتاحُ ذكرٍ من بابٍ آخر — سهواً
     * أو عبثاً — لَأُعيد ترتيبُه في بابه هو بأرقام هذا الباب، فيُقلَب
     * ترتيبُ بابٍ لم يُفتَح أصلاً.
     */
    const out = await applyOrder(DhikrItem, keys, ITEM_KEY_RE, { category: key });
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
