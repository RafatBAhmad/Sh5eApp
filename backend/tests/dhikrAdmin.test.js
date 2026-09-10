const request = require('supertest');
const app = require('../src/server');
const DhikrCategory = require('../src/models/DhikrCategory');
const DhikrItem = require('../src/models/DhikrItem');
const { loginUser } = require('./helpers');

// رقم مطوّر المنصة معرّف في tests/setup.js عبر PLATFORM_ADMIN_PHONES
const ADMIN_PHONE = '+970590000001';

/**
 * **تحريرُ الأذكار من لوحة المطوّر.**
 *
 * وكانت تُزرَع بيدٍ في بذرةٍ تُشغَّل على الخادم، فتصحيحُ تشكيلةٍ في نصّ
 * يحتاج نشرَ إصدار. وهي أبوابٌ يقرؤها الناسُ كلَّ صباحٍ ومساء.
 *
 * وأكثرُ ما يُختبر هنا **المزامنة**: التطبيق يعمل بلا شبكة ويسأل عمّا
 * تغيّر بعد آخر مزامنة، فكلُّ تعديلٍ لا يُحرّك `updatedAt` تعديلٌ لا
 * يبلغ أحداً — وهذا هو الفخّ الذي يُسقط الترتيبَ خاصّةً.
 */
describe('أذكارُ لوحة المطوّر', () => {
  let admin;

  const auth = (req) => req.set('Authorization', `Bearer ${admin.token}`);
  const post = (path, body) => auth(request(app).post(`/api/admin${path}`)).send(body);
  const put = (path, body) => auth(request(app).put(`/api/admin${path}`)).send(body);
  const del = (path) => auth(request(app).delete(`/api/admin${path}`));

  const makeCategory = (over = {}) => post('/dhikr/categories', {
    key: 'morning', title: 'أذكار الصباح', ...over
  });

  const makeItem = (over = {}) => post('/dhikr/items', {
    category: 'morning', text: 'أَصْبَحْنَا وَأَصْبَحَ المُلْكُ للهِ', ...over
  });

  beforeEach(async () => {
    admin = await loginUser({ phoneNumber: ADMIN_PHONE, name: 'مطور تطبيق شيخي الأول' });
  });

  // ================= الحارس =================
  describe('حارسُ اللوحة', () => {
    it('لا يحرّرها إلا مطوّر المنصّة', async () => {
      const other = await loginUser({
        phoneNumber: '+970590000098', name: 'مستخدم عادي بلا صلاحية'
      });
      const res = await request(app)
        .post('/api/admin/dhikr/categories')
        .set('Authorization', `Bearer ${other.token}`)
        .send({ key: 'morning', title: 'أذكار الصباح' });

      expect(res.statusCode).toBe(403);
      expect(await DhikrCategory.countDocuments({})).toBe(0);
    });

    it('ولا يحرّرها من لا حسابَ له', async () => {
      const res = await request(app)
        .post('/api/admin/dhikr/categories')
        .send({ key: 'morning', title: 'أذكار الصباح' });
      expect(res.statusCode).toBe(401);
    });

    // والقراءةُ للناس تبقى مفتوحةً بلا توثيق — ولا يُغلق هذا البابُ بذاك
    it('وقراءتُها تبقى مفتوحةً لمن لا حسابَ له', async () => {
      await makeCategory();
      const res = await request(app).get('/api/public/dhikr/categories');
      expect(res.statusCode).toBe(200);
      expect(res.body.data.categories).toHaveLength(1);
    });
  });

  // ================= الأبواب =================
  describe('الأبواب', () => {
    it('يُضاف بابٌ بعنوانه', async () => {
      const res = await makeCategory({ subtitle: 'تُقال بعد الفجر' });
      expect(res.statusCode).toBe(201);
      expect(res.body.data.key).toBe('morning');
      expect(res.body.data.isActive).toBe(true);
    });

    it('ولا بابَ بلا عنوان', async () => {
      expect((await makeCategory({ title: '   ' })).statusCode).toBe(400);
    });

    it('ولا يتكرّر مفتاح', async () => {
      await makeCategory();
      const again = await makeCategory({ title: 'بابٌ آخر' });
      expect(again.statusCode).toBe(400);
      expect(await DhikrCategory.countDocuments({})).toBe(1);
    });

    // والمفتاحُ يُولَّد لمن لم يُسمِّه: العناوينُ عربيةٌ والمفاتيحُ لاتينية
    it('ويُولَّد المفتاحُ لمن لم يُسمِّه', async () => {
      const res = await post('/dhikr/categories', { title: 'أذكارٌ جديدة' });
      expect(res.statusCode).toBe(201);
      expect(res.body.data.key).toMatch(/^[a-z0-9_-]{2,60}$/);
    });

    /**
     * والبابُ الجديد يُذيَّل لا يُصدَّر — فلا يقفز بابٌ أُنشئ للتجربة
     * فوق «أذكار الصباح» في شاشة الناس.
     */
    it('والجديدُ يُذيَّل لا يُصدَّر', async () => {
      await makeCategory({ order: 10 });
      const res = await post('/dhikr/categories', { title: 'أذكارٌ جديدة' });
      expect(res.body.data.order).toBeGreaterThan(10);
    });

    it('ويُعدَّل عنوانُه وهيئتُه', async () => {
      await makeCategory();
      const res = await put('/dhikr/categories/morning', {
        title: 'أذكار الصباح والمساء', layout: 'page', kind: 'verse'
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.data.title).toBe('أذكار الصباح والمساء');
      expect(res.body.data.layout).toBe('page');
      expect(res.body.data.kind).toBe('verse');
    });

    // وما لم يُذكر في الطلب لا يُدهَس: تعديلُ العنوان لا يمحو الوصف
    it('وما لم يُذكر لا يُدهَس', async () => {
      await makeCategory({ subtitle: 'تُقال بعد الفجر', icon: 'wb_sunny' });
      await put('/dhikr/categories/morning', { title: 'أذكار الصباح والمساء' });
      const doc = await DhikrCategory.findOne({ key: 'morning' }).lean();
      expect(doc.subtitle).toBe('تُقال بعد الفجر');
      expect(doc.icon).toBe('wb_sunny');
    });

    /**
     * **وحدُّ المفتاح يُردّ ردّاً مفهوماً لا خطأَ خادم.**
     *
     * البابُ أربعون حرفاً في نموذجه والذكرُ ستّون. وكان الحارسُ يقبل
     * الستّين للاثنين، فمفتاحُ بابٍ من واحدٍ وأربعين يمرّ منه ثمّ يردّه
     * النموذج — فيخرج ٥٠٠ في موضعِ ٤٠٠، ولا يعرف المُرسِل ما أخطأ فيه.
     */
    it('ومفتاحٌ يجاوز حدَّ الباب يُردّ لا يُعطِب', async () => {
      const res = await makeCategory({ key: 'b'.repeat(41) });
      expect(res.statusCode).toBe(400);
      expect(await DhikrCategory.countDocuments({})).toBe(0);
    });

    it('وأربعون حرفاً تمرّ', async () => {
      expect((await makeCategory({ key: 'b'.repeat(40) })).statusCode).toBe(201);
    });

    /**
     * **والطويلُ يُردّ ولا يُبتَر.**
     *
     * كان النصُّ يُقصّ إلى حدّ النموذج قبل أن يبلغه، فلا يُنبَّه المحرِّر
     * ولا يعمل `maxlength`. ونصُّ الذكر يُلصَق لصقاً من مصدرٍ آخر، فيُحفَظ
     * مبتوراً في آخره ويقرؤه الناسُ ناقصاً ولا يدري المحرِّرُ أنّه نقص.
     */
    it('وعنوانٌ يجاوز حدَّه يُردّ ولا يُبتَر', async () => {
      const res = await makeCategory({ title: 'ع'.repeat(121) });
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('اختصره');
      expect(await DhikrCategory.countDocuments({})).toBe(0);
    });

    /**
     * **وما يُخرج غيرَ ما أراد المُرسِل يُردّ، لا يُقوَّم صامتاً.**
     *
     * وكان النصُّ الطويل يُردّ و«الهيئةُ» المعطوبة تعود إلى الأصل
     * صامتاً — فمن طلب «صفحةً لكلّ نصّ» وأخطأ حرفاً أخذ قائمةً ويُقال
     * له «حُفظ». وكذلك الترتيبُ المعطوب: يُترَك ويُقال «حُفظ».
     */
    it('وهيئةٌ لا تُعرَف تُردّ ولا تعود إلى الأصل صامتة', async () => {
      const res = await makeCategory({ layout: 'paeg' });
      expect(res.statusCode).toBe(400);
      expect(await DhikrCategory.countDocuments({})).toBe(0);
    });

    it('وصنعةٌ لا تُعرَف تُردّ', async () => {
      expect((await makeCategory({ kind: 'verses' })).statusCode).toBe(400);
    });

    it('وترتيبٌ معطوبٌ يُردّ ولا يُتجاهَل', async () => {
      await makeCategory();
      const res = await put('/dhikr/categories/morning', { order: 'كثير' });
      expect(res.statusCode).toBe(400);
    });

    // ويُقوَّم ما كان حكماً في المادّة لا غلطاً في الطلب — انظر `repeat`
    it('والسالبُ يُقوَّم إلى صفرٍ ولا يُردّ', async () => {
      const res = await makeCategory({ order: -5 });
      expect(res.statusCode).toBe(201);
      expect(res.body.data.order).toBe(0);
    });

    /**
     * **و`null` غيابٌ لا قيمة.**
     *
     * `Number(null)` صفر، فكان `order: null` يمرّ ثمّ يُكتب صفراً — أي
     * **يتصدّر البابُ إخوتَه** — ومن أرسله إنّما أراد «دعه كما هو».
     */
    it('و`null` في الترتيب لا يُصدِّر البابَ', async () => {
      await makeCategory({ key: 'evening', title: 'أذكار المساء', order: 10 });
      const res = await post('/dhikr/categories', {
        title: 'أذكارٌ جديدة', order: null
      });
      expect(res.statusCode).toBe(201);
      // يُذيَّل كمن لم يذكر ترتيباً، ولا يقع في الصفر
      expect(res.body.data.order).toBeGreaterThan(10);
    });

    it('وبابٌ لا وجودَ له يُردّ', async () => {
      expect((await put('/dhikr/categories/nothing', { title: 'x' })).statusCode).toBe(404);
    });
  });

  // ================= الأذكار =================
  describe('الأذكار', () => {
    beforeEach(async () => {
      await makeCategory();
    });

    it('يُضاف ذكرٌ بنصّه', async () => {
      const res = await makeItem({ title: 'آية الكرسي', repeat: 3 });
      expect(res.statusCode).toBe(201);
      expect(res.body.data.category).toBe('morning');
      expect(res.body.data.repeat).toBe(3);
    });

    it('ولا ذكرَ بلا نصّ', async () => {
      expect((await makeItem({ text: '  ' })).statusCode).toBe(400);
    });

    it('ولا ذكرَ في بابٍ لا وجودَ له', async () => {
      const res = await makeItem({ category: 'nothing' });
      expect(res.statusCode).toBe(404);
      expect(await DhikrItem.countDocuments({})).toBe(0);
    });

    // ولا يتكرّر مفتاحُ ذكرٍ كما لا يتكرّر مفتاحُ باب
    it('ولا يتكرّر مفتاحُ ذكر', async () => {
      expect((await makeItem({ key: 'ayat-alkursi' })).statusCode).toBe(201);
      const again = await makeItem({ key: 'ayat-alkursi', text: 'نصٌّ آخر' });
      expect(again.statusCode).toBe(400);
      expect(await DhikrItem.countDocuments({})).toBe(1);
    });

    /**
     * **وما ليس رقماً غلطٌ في الطلب لا حكمٌ في المادّة.**
     *
     * فمن كتب «ثلاث» مكانَ ٣ أراد ثلاثاً وأخذ واحدة ولم يُقَل له —
     * وهو بعينه ما مُنع في الهيئة والترتيب. والحدُّ واحدٌ لا حدّان.
     */
    it('وعددُ مرّاتٍ ليس رقماً يُردّ', async () => {
      const res = await makeItem({ repeat: 'ثلاث' });
      expect(res.statusCode).toBe(400);
      expect(await DhikrItem.countDocuments({})).toBe(0);
    });

    // والصفرُ ليس ذكراً: المسبحةُ تدور مرّةً على الأقلّ
    it('وعددُ المرّات لا ينزل عن واحدة', async () => {
      const res = await makeItem({ repeat: 0 });
      expect(res.body.data.repeat).toBe(1);
    });

    // ونصُّ الذكر مثلُه: يُردّ ولا يُحفَظ ناقصاً
    it('ونصٌّ يجاوز أربعة آلافٍ يُردّ ولا يُبتَر', async () => {
      const res = await makeItem({ text: 'ذ'.repeat(4001) });
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('اختصره');
      expect(await DhikrItem.countDocuments({})).toBe(0);
    });

    it('وأربعةُ آلافٍ تمرّ كاملةً بلا نقص', async () => {
      const body = 'ذ'.repeat(4000);
      const res = await makeItem({ text: body });
      expect(res.statusCode).toBe(201);
      const doc = await DhikrItem.findOne({ key: res.body.data.key }).lean();
      expect(doc.text).toHaveLength(4000);
    });

    it('ويُعدَّل نصُّه ومرجعُه', async () => {
      const key = (await makeItem()).body.data.key;
      const res = await put(`/dhikr/items/${key}`, {
        text: 'نصٌّ مصحَّح', source: 'رواه مسلم'
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.data.text).toBe('نصٌّ مصحَّح');
      expect(res.body.data.source).toBe('رواه مسلم');
    });

    /**
     * ونقلُ الذكر إلى بابٍ آخر يُذيَّله فيه لا يُقحمه في وسطه — وإلا
     * ساوى ترتيبُه ترتيبَ ذكرٍ قائم، فوقعا في موضعٍ واحد.
     */
    // ولا يُنقَل إلى بابٍ لا وجودَ له: يبقى حيث هو ولا يضيع
    it('ولا يُنقَل إلى بابٍ لا وجودَ له', async () => {
      const key = (await makeItem()).body.data.key;
      const res = await put(`/dhikr/items/${key}`, { category: 'nothing' });
      expect(res.statusCode).toBe(404);
      const doc = await DhikrItem.findOne({ key }).lean();
      expect(doc.category).toBe('morning');
    });

    it('ولا إلى مفتاحِ بابٍ معطوب', async () => {
      const key = (await makeItem()).body.data.key;
      const res = await put(`/dhikr/items/${key}`, { category: 'A B!' });
      expect(res.statusCode).toBe(400);
      const doc = await DhikrItem.findOne({ key }).lean();
      expect(doc.category).toBe('morning');
    });

    it('ويُنقَل إلى بابٍ آخر فيُذيَّل فيه', async () => {
      await post('/dhikr/categories', { key: 'evening', title: 'أذكار المساء' });
      await post('/dhikr/items', {
        category: 'evening', text: 'أَمْسَيْنَا وَأَمْسَى المُلْكُ للهِ', order: 50
      });

      const key = (await makeItem()).body.data.key;
      const res = await put(`/dhikr/items/${key}`, { category: 'evening' });

      expect(res.body.data.category).toBe('evening');
      expect(res.body.data.order).toBeGreaterThan(50);
    });
  });

  // ================= الحذف =================
  /**
   * **والحذفُ إخفاءٌ لا محو.**
   *
   * التطبيق يعمل بلا شبكة ويسأل عمّا تغيّر بعد آخر مزامنة. فما يُمحى من
   * القاعدة لا يظهر في جواب المزامنة أصلاً — لا محذوفاً ولا غيرَه —
   * فيبقى في أجهزة الناس أبداً. والإخفاءُ يمرّ كأيّ تغيير.
   */
  describe('الحذفُ إخفاءٌ يبلغ الأجهزة', () => {
    beforeEach(async () => {
      await makeCategory();
    });

    it('الذكرُ المحذوف يبقى ويُوسَم مخفيّاً', async () => {
      const key = (await makeItem()).body.data.key;
      expect((await del(`/dhikr/items/${key}`)).statusCode).toBe(200);

      const doc = await DhikrItem.findOne({ key }).lean();
      expect(doc).toBeTruthy();
      expect(doc.isActive).toBe(false);
    });

    // وهو يبلغ الأجهزةَ في المزامنة — وهذا هو المقصود من الإبقاء
    it('ويصل التطبيقَ في المزامنة بوصفه مخفيّاً', async () => {
      const key = (await makeItem()).body.data.key;
      const before = new Date().toISOString();
      await new Promise((r) => setTimeout(r, 10));
      await del(`/dhikr/items/${key}`);

      const res = await request(app)
        .get('/api/public/dhikr/items')
        .query({ since: before });

      expect(res.statusCode).toBe(200);
      const synced = res.body.data.items.find((i) => i.key === key);
      expect(synced).toBeTruthy();
      expect(synced.isActive).toBe(false);
    });

    /**
     * وأذكارُ البابِ تُخفى معه: المزامنةُ تنقل الأذكارَ مستقلّةً عن
     * أبوابها، فذكرٌ نشِطٌ في بابٍ مخفيّ يبقى في الأجهزة — فإن رُدّ
     * البابُ يوماً عاد معه ما ظُنّ محذوفاً.
     */
    it('وإخفاءُ الباب يُخفي أذكارَه معه', async () => {
      await makeItem();
      await makeItem({ text: 'ذكرٌ ثانٍ' });

      const res = await del('/dhikr/categories/morning');
      expect(res.statusCode).toBe(200);
      expect(res.body.data.hiddenItems).toBe(2);
      expect(await DhikrItem.countDocuments({ isActive: true })).toBe(0);
    });

    /**
     * **والبابُ يُخفى من طريقين، فلا يفترقان في الأثر.**
     *
     * `DELETE` و`PUT { isActive: false }` كلاهما يُخفي الباب. وكان
     * الأوّلُ يُخفي أذكارَه والثاني لا — فبابٌ مخفيٌّ بالثاني تبقى
     * أذكارُه نشِطةً تُزامَن إلى الأجهزة تحت بابٍ لا يُعرَض.
     */
    it('وإخفاؤه بالتعديل يُخفي أذكارَه كإخفائه بالحذف', async () => {
      await makeItem();
      await makeItem({ text: 'ذكرٌ ثانٍ' });

      const res = await put('/dhikr/categories/morning', { isActive: false });
      expect(res.statusCode).toBe(200);
      expect(res.body.hiddenItems).toBe(2);
      expect(await DhikrItem.countDocuments({ isActive: true })).toBe(0);
    });

    // ويعودان معاً كذلك — فالطريقان سواءٌ ذهاباً وإياباً
    it('وتعود بردّه كما تعود بعد الحذف', async () => {
      await makeItem();
      await put('/dhikr/categories/morning', { isActive: false });
      const res = await put('/dhikr/categories/morning', { isActive: true });
      expect(res.body.restoredItems).toBe(1);
      expect(await DhikrItem.countDocuments({ isActive: true })).toBe(1);
    });

    /**
     * **وردُّ الباب يردّ ما أُخفي تبعاً له.**
     *
     * وإلّا كان الوعدُ في شاشة التأكيد نصفَ وعد: «يُخفى البابُ وأذكارُه…
     * ويُمكن ردُّه» — ثمّ يُردّ وحدَه فيجده المحرِّرُ فارغاً ويلتمس
     * أذكارَه واحداً واحداً.
     */
    it('وردُّ الباب يردّ أذكارَه التي أُخفيت به', async () => {
      await makeItem();
      await makeItem({ text: 'ذكرٌ ثانٍ' });
      await del('/dhikr/categories/morning');
      expect(await DhikrItem.countDocuments({ isActive: true })).toBe(0);

      const res = await put('/dhikr/categories/morning', { isActive: true });
      expect(res.statusCode).toBe(200);
      expect(res.body.restoredItems).toBe(2);
      expect(await DhikrItem.countDocuments({ isActive: true })).toBe(2);
    });

    /**
     * **ولا يُردّ ما أخفاه المحرِّرُ بذاته.**
     *
     * أراد إخفاءه فيبقى مخفيّاً وإن رُدَّ بابُه — فالرَّدُّ يُعيد ما
     * أُخفي تبعاً، لا ما قُصد إخفاؤه.
     */
    it('ولا يُردّ ما أُخفي بذاته قبل بابه', async () => {
      const mine = (await makeItem()).body.data.key;
      await makeItem({ text: 'ذكرٌ ثانٍ' });
      await del(`/dhikr/items/${mine}`);
      await del('/dhikr/categories/morning');

      await put('/dhikr/categories/morning', { isActive: true });
      const doc = await DhikrItem.findOne({ key: mine }).lean();
      expect(doc.isActive).toBe(false);
      expect(await DhikrItem.countDocuments({ isActive: true })).toBe(1);
    });

    // ويُردّ ما حُذف خطأً — وهي ثمرةُ الإبقاء
    it('ويُردّ ما أُخفي خطأً', async () => {
      const key = (await makeItem()).body.data.key;
      await del(`/dhikr/items/${key}`);
      const res = await put(`/dhikr/items/${key}`, { isActive: true });
      expect(res.body.data.isActive).toBe(true);
    });
  });

  // ================= الترتيب =================
  describe('الترتيب', () => {
    it('تُرتَّب الأبوابُ بالترتيب المُرسَل', async () => {
      await makeCategory();
      await post('/dhikr/categories', { key: 'evening', title: 'أذكار المساء' });
      await post('/dhikr/categories', { key: 'sleep', title: 'أذكار النوم' });

      const res = await put('/dhikr/categories/order', {
        keys: ['sleep', 'morning', 'evening']
      });
      expect(res.statusCode).toBe(200);

      const docs = await DhikrCategory.find({}).sort({ order: 1 }).lean();
      expect(docs.map((c) => c.key)).toEqual(['sleep', 'morning', 'evening']);
    });

    /**
     * **والترتيبُ يجب أن يُحرّك `updatedAt`** — وإلا بقي في الخادم ولم
     * يبلغ جهازاً واحداً: المزامنةُ كلُّها مبنيّةٌ عليه، وهو تعديلٌ لا
     * يمسّ نصّاً فيسهل أن يُنسى.
     */
    it('ويبلغ الأجهزةَ: يُحرّك ختمَ التعديل', async () => {
      await makeCategory();
      await post('/dhikr/categories', { key: 'evening', title: 'أذكار المساء' });

      const before = new Date().toISOString();
      await new Promise((r) => setTimeout(r, 10));
      await put('/dhikr/categories/order', { keys: ['evening', 'morning'] });

      const res = await request(app)
        .get('/api/public/dhikr/categories')
        .query({ since: before });
      expect(res.body.data.categories).toHaveLength(2);
    });

    it('وتُرتَّب أذكارُ الباب', async () => {
      await makeCategory();
      const a = (await makeItem({ text: 'الأول' })).body.data.key;
      const b = (await makeItem({ text: 'الثاني' })).body.data.key;
      const c = (await makeItem({ text: 'الثالث' })).body.data.key;

      await put('/dhikr/items/order', { category: 'morning', keys: [c, a, b] });
      const docs = await DhikrItem.find({}).sort({ order: 1 }).lean();
      expect(docs.map((i) => i.key)).toEqual([c, a, b]);
    });

    /**
     * ويُقيَّد الترتيبُ ببابه: مفتاحُ ذكرٍ من بابٍ آخر — سهواً أو عبثاً —
     * لا يُعاد ترتيبُه بأرقام هذا الباب، فيُقلَب ترتيبُ بابٍ لم يُفتَح.
     */
    it('ولا يُقلَب بابٌ بمفتاحٍ دُسَّ من غيره', async () => {
      await makeCategory();
      await post('/dhikr/categories', { key: 'evening', title: 'أذكار المساء' });
      const mine = (await makeItem()).body.data.key;
      const stranger = (await post('/dhikr/items', {
        category: 'evening', text: 'ذكرُ المساء', order: 70
      })).body.data.key;

      await put('/dhikr/items/order', {
        category: 'morning', keys: [stranger, mine]
      });

      const other = await DhikrItem.findOne({ key: stranger }).lean();
      expect(other.order).toBe(70);
      expect(other.category).toBe('evening');
    });

    /**
     * **ويُقال ما وقع لا ما طُلب.**
     *
     * كان جوابُ ترتيب الأبواب يعدّ المفاتيحَ المُرسَلة، فمفتاحٌ قديمٌ أو
     * مُخفىً في القائمة يُعَدّ في الجواب وهو لم يُكتب له شيء — دعوى
     * نجاحٍ لم يقع. (وترتيبُ الأذكار كان يقول الصوابَ، فافترقا.)
     */
    it('وجوابُ الترتيب يعدّ ما كُتب لا ما أُرسل', async () => {
      await makeCategory();
      await post('/dhikr/categories', { key: 'evening', title: 'أذكار المساء' });

      const res = await put('/dhikr/categories/order', {
        keys: ['evening', 'morning', 'ghost-key']
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.data.ordered).toBe(2);
      expect(res.body.message).toContain('2');
    });

    it('وترتيبٌ فارغ يُردّ', async () => {
      expect((await put('/dhikr/categories/order', { keys: [] })).statusCode).toBe(400);
    });

    // «order» كلمةٌ في المسار لا مفتاحُ باب — ولولا ترتيبُ التسجيل
    // لَابتلعها المسارُ المتغيّر فرُدّ «الباب غير موجود» على كل ترتيب
    it('ولا يبتلع المسارُ المتغيّرُ كلمةَ الترتيب', async () => {
      await makeCategory();
      const res = await put('/dhikr/categories/order', { keys: ['morning'] });
      expect(res.statusCode).toBe(200);
    });
  });

  // ================= الكشف =================
  describe('كشفُ التحرير', () => {
    it('يردّ المخفيَّ والمعروضَ معاً وعددَ أذكار كلّ باب', async () => {
      await makeCategory();
      await makeItem();
      const hidden = (await makeItem({ text: 'ذكرٌ سيُخفى' })).body.data.key;
      await del(`/dhikr/items/${hidden}`);

      const res = await auth(request(app).get('/api/admin/dhikr'));
      expect(res.statusCode).toBe(200);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.categories[0].itemCount).toBe(2);
      // والمعروضُ منها واحدٌ — فيعرف المطوّرُ ما يراه الناس
      expect(res.body.data.categories[0].activeItemCount).toBe(1);
    });
  });
});
