const request = require('supertest');
const app = require('../src/server');
const ChatMedia = require('../src/models/ChatMedia');
const { loginUser, createInstituteFixture } = require('./helpers');

const ADMIN_PHONE = '+970590000001';
const DAY = 24 * 60 * 60 * 1000;

/**
 * مساحة القاعدة ووسائط المحادثة — لوحة المطوّر.
 *
 * الوسائط صارت تُحفظ عندنا لا في Firebase Storage، فمن يدير المنصّة
 * يرى ما استُهلك ويملك تقليمه قبل أن تمتلئ المساحة.
 */
describe('مساحة القاعدة', () => {
  let admin;
  let fx;

  /** وسيطة بحجمٍ وعمرٍ محدَّدين */
  const media = async ({ size = 1024, ageDays = 0, kind = 'image' } = {}) => {
    const doc = await ChatMedia.create({
      institute: fx.institute._id || fx.institute.id,
      uploadedBy: fx.teacher.id,
      chatId: 'room_1',
      kind,
      contentType: kind === 'voice' ? 'audio/mp4' : 'image/png',
      size,
      accessKey: 'k'.repeat(48),
      data: Buffer.alloc(size, 1)
    });
    // العمر يُضبط بعد الإنشاء، ومن السائق الأصلي لا من mongoose:
    // خيار timestamps تكتب createdAt عند الإدراج، وmongoose يُعلِّم الحقل
    // immutable فيُسقط أي $set عليه **بلا خطأ** — فتبقى الوسيطة جديدة
    // ويمرّ الاختبار على وهم. والسائق الأصلي لا يعرف هذه الطبقة.
    if (ageDays > 0) {
      await ChatMedia.collection.updateOne(
        { _id: doc._id },
        { $set: { createdAt: new Date(Date.now() - ageDays * DAY) } }
      );
    }
    return doc;
  };

  beforeEach(async () => {
    admin = await loginUser({
      phoneNumber: ADMIN_PHONE,
      name: 'مطور تطبيق شيخي الأول'
    });
    fx = await createInstituteFixture();
  });

  const asAdmin = (method, url) =>
    request(app)[method](url).set('Authorization', `Bearer ${admin.token}`);

  it('reports what the media actually take', async () => {
    await media({ size: 2048 });
    await media({ size: 1024, kind: 'voice' });

    const res = await asAdmin('get', '/api/admin/storage');

    expect(res.statusCode).toBe(200);
    expect(res.body.data.media.count).toBe(2);
    expect(res.body.data.media.bytes).toBe(3072);
    expect(res.body.data.media.humanBytes).toContain('ك.ب');
    expect(res.body.data.media.byKind).toHaveLength(2);
    expect(res.body.data.media.byInstitute[0].count).toBe(2);
  });

  it('lists files without ever shipping their bytes', async () => {
    await media({ size: 5000 });

    const res = await asAdmin('get', '/api/admin/storage/media');

    expect(res.statusCode).toBe(200);
    expect(res.body.data[0].humanSize).toBeTruthy();
    // البيانات نفسها لا تُعاد — قد تكون ميغابايتات لكل عنصر
    expect(res.body.data[0].data).toBeUndefined();
  });

  it('deletes one file and says what it freed', async () => {
    const m = await media({ size: 4096 });

    const res = await asAdmin('delete', `/api/admin/storage/media/${m._id}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.freed).toBe(4096);
    expect(await ChatMedia.countDocuments()).toBe(0);
  });

  it('previews a purge without deleting anything', async () => {
    await media({ ageDays: 120 });
    await media({ ageDays: 5 });

    const res = await asAdmin('post', '/api/admin/storage/media/purge')
      .send({ olderThanDays: 90, dryRun: true });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.count).toBe(1);
    expect(res.body.data.dryRun).toBe(true);
    // لم يُحذف شيء
    expect(await ChatMedia.countDocuments()).toBe(2);
  });

  it('purges only what is older than the cutoff', async () => {
    await media({ ageDays: 120 });
    await media({ ageDays: 100 });
    await media({ ageDays: 5 });

    const res = await asAdmin('post', '/api/admin/storage/media/purge')
      .send({ olderThanDays: 90 });

    expect(res.body.data.deleted).toBe(2);
    expect(await ChatMedia.countDocuments()).toBe(1);
  });

  it('purges one kind alone when asked', async () => {
    await media({ ageDays: 120, kind: 'image' });
    await media({ ageDays: 120, kind: 'voice' });

    await asAdmin('post', '/api/admin/storage/media/purge')
      .send({ olderThanDays: 90, kind: 'voice' });

    const left = await ChatMedia.find().select('kind').lean();
    expect(left).toHaveLength(1);
    expect(left[0].kind).toBe('image');
  });

  it('refuses a purge with no cutoff', async () => {
    const res = await asAdmin('post', '/api/admin/storage/media/purge')
      .send({ olderThanDays: 0 });
    expect(res.statusCode).toBe(400);
  });

  it('refuses a dryRun that is a string, not a boolean', async () => {
    // "false" نصّاً صادقٌ في جافاسكربت: لو مرّ لقُرئ طلبُ الحذف معاينةً
    await media({ ageDays: 120 });

    const res = await asAdmin('post', '/api/admin/storage/media/purge')
      .send({ olderThanDays: 90, dryRun: 'false' });

    expect(res.statusCode).toBe(400);
    expect(await ChatMedia.countDocuments()).toBe(1);
  });

  it('is closed to everyone but the platform admin', async () => {
    const res = await request(app)
      .get('/api/admin/storage')
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(res.statusCode).toBe(403);
  });

  // المساران المتلفان يعتمدان على نفس الحارس، لكنّ ما لا يُختبر يُكسَر
  it('closes the destructive routes to non-platform-admins too', async () => {
    const m = await media();

    const del = await request(app)
      .delete(`/api/admin/storage/media/${m._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    const purge = await request(app)
      .post('/api/admin/storage/media/purge')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ olderThanDays: 1 });

    expect(del.statusCode).toBe(403);
    expect(purge.statusCode).toBe(403);
    // ولم يُمسّ شيء
    expect(await ChatMedia.countDocuments()).toBe(1);
  });

  it('404s on a well-formed id that matches nothing', async () => {
    const res = await asAdmin(
      'delete', '/api/admin/storage/media/6a8cc1b03172dc50cf792698'
    );
    expect(res.statusCode).toBe(404);
  });
});
