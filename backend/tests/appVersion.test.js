const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const PlatformSettings = require('../src/models/PlatformSettings');
const Notification = require('../src/models/Notification');

/**
 * «يوجد تحديث» — نسخة التطبيق المنشورة.
 *
 * المستخدم قد يبقى شهوراً على نسخةٍ قديمة، فيشتكي من عطبٍ أُصلح ويُسمّع
 * على واجهةٍ تغيّرت. ولا سبيل لبلوغه من داخل التطبيق إلا أن يُقال له.
 */
describe('نسخة التطبيق المنشورة', () => {
  let fx;
  let dev;

  const settle = () => new Promise((r) => setTimeout(r, 80));

  const ask = (qs) => request(app).get(`/api/app/version${qs}`);

  const publish = (body) =>
    request(app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${dev.token}`)
      .send({ appRelease: body });

  beforeEach(async () => {
    fx = await createInstituteFixture();
    // مطوّر المنصّة — رقمه في PLATFORM_ADMIN_PHONES بـ tests/setup.js
    dev = await loginUser({
      phoneNumber: '+970590000001',
      name: 'رأفت بشير أحمد المطوّر'
    });
  });

  describe('السؤال مفتوحٌ بلا توثيق', () => {
    it('يُجاب بلا رمز دخول', async () => {
      const res = await ask('?platform=android&build=10');
      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveProperty('updateAvailable');
    });

    it('لا تحديثَ ما لم تُنشر نسخة', async () => {
      const res = await ask('?platform=android&build=1');
      expect(res.body.data.updateAvailable).toBe(false);
    });
  });

  describe('بعد نشر نسخة', () => {
    beforeEach(async () => {
      const res = await publish({
        versionName: '1.9.0',
        androidBuild: 40,
        notes: 'عدّاد الحلقة القادمة',
        androidUrl: 'https://play.google.com/store/apps/details?id=com.shi5i.app'
      });
      expect(res.statusCode).toBe(200);
      await settle();
    });

    it('الأقدم يُدعى للتحديث بنصّه ورابطه', async () => {
      const { body } = await ask('?platform=android&build=35');
      expect(body.data.updateAvailable).toBe(true);
      expect(body.data.versionName).toBe('1.9.0');
      expect(body.data.notes).toContain('عدّاد');
      expect(body.data.storeUrl).toContain('play.google.com');
    });

    it('من هو على المنشورة لا يُدعى', async () => {
      expect((await ask('?platform=android&build=40')).body.data.updateAvailable)
        .toBe(false);
    });

    it('ومن هو على أحدث منها — نسخةُ تجربةٍ عند المطوّر — لا يُدعى', async () => {
      expect((await ask('?platform=android&build=41')).body.data.updateAvailable)
        .toBe(false);
    });

    it('آيفون لا يُدعى بنسخة أندرويد', async () => {
      expect((await ask('?platform=ios&build=35')).body.data.updateAvailable)
        .toBe(false);
    });

    it('متجرٌ بلا رابط لا نافذةَ له — لا يُطلب ما لا يُستطاع', async () => {
      await publish({ iosBuild: 40, iosUrl: '' });
      expect((await ask('?platform=ios&build=35')).body.data.updateAvailable)
        .toBe(false);
    });

    it('سائلٌ بلا رقم بناء لا يُدعى', async () => {
      expect((await ask('?platform=android')).body.data.updateAvailable)
        .toBe(false);
      expect((await ask('?platform=android&build=abc')).body.data.updateAvailable)
        .toBe(false);
    });
  });

  describe('إشعار الأعضاء', () => {
    it('يصل الجميع مرّةً واحدة لكل بناء', async () => {
      await publish({ versionName: '1.9.0', androidBuild: 40 });
      await settle();

      const updates = () => Notification.countDocuments({
        recipient: fx.student.id,
        'data.appUpdate': true
      });
      expect(await updates()).toBe(1);

      // حفظٌ ثانٍ بلا رفع الرقم لا يُعيد الإشعار
      await publish({ notes: 'تصحيح النصّ' });
      await settle();
      expect(await updates()).toBe(1);
    });

    it('ورفعُ الرقم من جديد يُشعِر من جديد', async () => {
      await publish({ androidBuild: 40 });
      await settle();
      await publish({ androidBuild: 41 });
      await settle();

      expect(await Notification.countDocuments({
        recipient: fx.student.id,
        'data.appUpdate': true
      })).toBe(2);
    });

    it('عنوان الإشعار يحمل اسم النسخة ونصَّها', async () => {
      await publish({
        versionName: '2.0.0',
        androidBuild: 50,
        notes: 'شهادة آخر الفصل'
      });
      await settle();

      const note = await Notification.findOne({
        recipient: fx.student.id,
        'data.appUpdate': true
      }).lean();
      expect(note.title).toContain('2.0.0');
      expect(note.message).toContain('شهادة');
    });
  });

  describe('حراسة رقم البناء', () => {
    it('لا يرجع إلى الوراء', async () => {
      await publish({ androidBuild: 40 });
      const back = await publish({ androidBuild: 39 });
      expect(back.statusCode).toBe(400);

      const settings = await PlatformSettings.get();
      expect(settings.appRelease.androidBuild).toBe(40);
    });

    it('ليس كسراً ولا سالباً', async () => {
      expect((await publish({ androidBuild: 1.5 })).statusCode).toBe(400);
      expect((await publish({ androidBuild: -1 })).statusCode).toBe(400);
    });

    it('ولا ينشره إلا مطوّر المنصّة', async () => {
      const res = await request(app)
        .put('/api/admin/settings')
        .set('Authorization', `Bearer ${fx.owner.token}`)
        .send({ appRelease: { androidBuild: 99 } });
      expect(res.statusCode).toBe(403);
    });
  });
});
