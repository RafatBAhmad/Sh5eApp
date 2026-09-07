const request = require('supertest');
const app = require('../src/server');
const DhikrCategory = require('../src/models/DhikrCategory');
const DhikrItem = require('../src/models/DhikrItem');
const PlatformSettings = require('../src/models/PlatformSettings');
const { seedDhikr } = require('../src/services/dhikrSeeder');
const { VERSION } = require('../src/data/dhikrSeed');

/**
 * الأذكار مفتوحةٌ للناس كافّة.
 *
 * وأهمُّ ما يُختبر هنا ليس شكلَ الجواب بل **انفتاحُ الباب**: لا رمزَ
 * دخولٍ ولا انتسابَ دار. وهي الخاصّية التي يسهل أن تُنقَض سهواً — يُضاف
 * `protect` إلى الموجّه كما في كل مسارٍ سواه فيُغلق الباب على الناس ولا
 * يظهر ذلك إلا في شكوى مستخدم.
 */
describe('الأذكار العامة', () => {
  describe('الوصول بلا توثيق', () => {
    it('تُقرأ الأبواب بلا رمز دخول', async () => {
      await DhikrCategory.create({ key: 'morning', title: 'أذكار الصباح' });

      const res = await request(app).get('/api/public/dhikr/categories');

      expect(res.statusCode).toBe(200);
      expect(res.body.data.categories).toHaveLength(1);
      expect(res.body.data.categories[0].key).toBe('morning');
    });

    it('وتُقرأ الأذكار بلا رمز دخول', async () => {
      await DhikrItem.create({
        key: 'tasbih_subhanallah',
        category: 'tasbih',
        text: 'سُبْحَانَ اللَّهِ',
        repeat: 33
      });

      const res = await request(app).get('/api/public/dhikr/items');

      expect(res.statusCode).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].repeat).toBe(33);
    });

    it('ورمزٌ فاسد لا يمنع القراءة — إذ لا يُنظَر فيه أصلاً', async () => {
      await DhikrCategory.create({ key: 'evening', title: 'أذكار المساء' });

      // ورمزُ الاختبار لاتينيّ: ترويسات HTTP لا تحمل إلا Latin-1،
      // فرمزٌ عربيٌّ يسقط في العميل قبل أن يبلغ الخادم
      const res = await request(app)
        .get('/api/public/dhikr/categories')
        .set('Authorization', 'Bearer not-a-real-token');

      expect(res.statusCode).toBe(200);
    });
  });

  describe('التصفية والمزامنة', () => {
    beforeEach(async () => {
      await DhikrItem.create([
        { key: 'a1', category: 'morning', text: 'ذكرُ صباح', order: 1 },
        { key: 'a2', category: 'evening', text: 'ذكرُ مساء', order: 1 }
      ]);
    });

    it('تُصفّى الأذكار بالباب', async () => {
      const res = await request(app)
        .get('/api/public/dhikr/items?category=morning');

      expect(res.statusCode).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].key).toBe('a1');
    });

    it('ولا تُقبل مفاتيحُ أبوابٍ غير صالحة', async () => {
      const res = await request(app)
        .get('/api/public/dhikr/items?category=' + encodeURIComponent('؛ drop'));
      expect(res.statusCode).toBe(400);
    });

    it('«ما تغيّر بعد» يردّ الجديد وحده', async () => {
      const all = await request(app).get('/api/public/dhikr/items');
      const stamp = all.body.data.syncedAt;
      expect(stamp).toBeTruthy();

      const none = await request(app)
        .get(`/api/public/dhikr/items?since=${encodeURIComponent(stamp)}`);
      expect(none.body.data.items).toHaveLength(0);

      // ذكرٌ جديد بعد المزامنة ← يصل وحده
      await DhikrItem.create({ key: 'a3', category: 'sleep', text: 'ذكرُ نوم' });
      const fresh = await request(app)
        .get(`/api/public/dhikr/items?since=${encodeURIComponent(stamp)}`);
      expect(fresh.body.data.items).toHaveLength(1);
      expect(fresh.body.data.items[0].key).toBe('a3');
    });

    it('والمزامنةُ تُرتَّب بالتعديل لا بترتيب العرض', async () => {
      // لأن الجواب يُقصّ عند حدٍّ: لو قُصَّ وهو مرتَّبٌ بالعرض لكان آخرُ
      // ما فيه تاريخاً عشوائياً، فيستأنف العميلُ منه ويقفز فوق ما عُدّل
      // قبله ولم يصله
      const start = new Date(Date.now() - 60000).toISOString();
      const res = await request(app)
        .get(`/api/public/dhikr/items?since=${encodeURIComponent(start)}`);

      expect(res.statusCode).toBe(200);
      const stamps = res.body.data.items
        .map((i) => new Date(i.updatedAt).getTime());
      const sorted = [...stamps].sort((a, b) => a - b);
      expect(stamps).toEqual(sorted);
    });

    it('وتاريخُ مزامنةٍ فاسد يُردّ لا يُتجاهَل', async () => {
      const res = await request(app)
        .get(`/api/public/dhikr/items?since=${encodeURIComponent('ليس تاريخاً')}`);
      expect(res.statusCode).toBe(400);
    });
  });

  describe('البذرة', () => {
    it('تزرع الأبواب والأذكار مرّةً واحدة', async () => {
      const first = await seedDhikr();
      expect(first.skipped).toBe(false);
      const categories = await DhikrCategory.countDocuments();
      const items = await DhikrItem.countDocuments();
      expect(categories).toBeGreaterThan(0);
      expect(items).toBeGreaterThan(0);

      // إعادةُ الإقلاع لا تزيد ذِكراً
      const second = await seedDhikr();
      expect(second.skipped).toBe(true);
      expect(await DhikrCategory.countDocuments()).toBe(categories);
      expect(await DhikrItem.countDocuments()).toBe(items);
    });

    it('ولا تُعاد إلا حين ترتفع نسختُها', async () => {
      await seedDhikr();
      const settings = await PlatformSettings.get();
      expect(settings.dhikrSeedVersion).toBe(VERSION);
    });

    /**
     * **ولا يُنشر نصٌّ بلا إسناد** — والإسنادُ موضعُه يختلف باختلاف
     * الباب، والقاعدةُ واحدة.
     *
     * فالأذكارُ مرجعُها حقلٌ مستقلّ («رواه البخاري»، «البقرة: ٢٥٥»).
     * وأمّا متونُ الحفظ فتخريجُها مذيَّلٌ بمتنها في أصلها المطبوع: خمسةَ
     * عشرَ حديثاً من الأربعين النووية ينتهي متنُها بـ«[رواه مسلم]» —
     * ولو انتُزع منه ليُوضَع في الحقل لَقُصَّ المتن، وقصُّ المتن بالحدس
     * أخطرُ من حقلٍ فارغ.
     *
     * فيُختبَر المعنى لا موضعُه: لكلّ نصٍّ إسنادٌ، في حقله أو في متنه.
     */
    it('وكلُّ ذكرٍ مُسنَد — النصوص لا تُنشر بلا مرجع', async () => {
      await seedDhikr();

      const paged = new Set(
        (await DhikrCategory.find({ layout: 'page' }).select('key').lean())
          .map((c) => c.key)
      );
      // نزعُ الشكل للمطابقة وحدها
      const bare = (t) => String(t).replace(/[\u064B-\u0652\u0670\u0640]/g, '');
      const ISNAD = /(رواه|رويناه|أخرجه|متفق عليه|الصحيحين|صحيحيهما|رواية)/;

      const items = await DhikrItem.find().lean();
      const unsourced = items.filter((i) => {
        if (String(i.source || '').trim()) return false;
        // والحقلُ لازمٌ لغير المتون: هو عُرفُها ولا يُستغنى عنه
        if (!paged.has(i.category)) return true;
        return !ISNAD.test(bare(i.text));
      });
      expect(unsourced.map((i) => i.key)).toEqual([]);
    });

    it('وكلُّ ذكرٍ في بابٍ موجود', async () => {
      await seedDhikr();
      const keys = (await DhikrCategory.find().select('key').lean())
        .map((c) => c.key);
      const orphans = await DhikrItem.find({ category: { $nin: keys } }).lean();
      expect(orphans).toEqual([]);
    });
  });
});
