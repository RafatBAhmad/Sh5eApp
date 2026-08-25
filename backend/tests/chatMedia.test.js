const request = require('supertest');
const { createInstituteFixture, app } = require('./helpers');
const ChatMedia = require('../src/models/ChatMedia');

/**
 * وسائط المحادثة على خادم الدار — بديلاً عن Firebase Storage.
 *
 * الرابط حاملٌ لمفتاحه: من ملكه قرأ الملف، ولا جلسة تلزمه (يطلبه عارض
 * الصور ومشغّل الصوت بلا ترويسة تفويض).
 */

// صورة PNG صحيحة صغيرة (بكسل واحد)
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let fx;

beforeEach(async () => {
  fx = await createInstituteFixture();
});

const upload = (token, body) =>
  request(app)
    .post('/api/chat/media')
    .set('Authorization', `Bearer ${token}`)
    .send({
      chatId: 'room_1',
      kind: 'image',
      contentType: 'image/png',
      data: PNG_BASE64,
      ...body
    });

describe('وسائط المحادثة', () => {
  it('stores the file and hands back a bearer link', async () => {
    const res = await upload(fx.teacher.token);

    expect(res.statusCode).toBe(201);
    expect(res.body.data.url).toContain('/api/chat/media/');
    expect(res.body.data.url).toContain('?k=');
    expect(res.body.data.size).toBeGreaterThan(0);

    const stored = await ChatMedia.findById(res.body.data.id);
    expect(stored.institute.toString())
      .toBe((fx.institute._id || fx.institute.id).toString());
    expect(stored.contentType).toBe('image/png');
  });

  it('serves the bytes to whoever holds the key — with no session', async () => {
    const up = await upload(fx.teacher.token);
    const url = new URL(up.body.data.url);

    const res = await request(app).get(`${url.pathname}${url.search}`);

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(res.headers['cache-control']).toContain('immutable');
  });

  it('refuses a wrong key, and says nothing about the file', async () => {
    const up = await upload(fx.teacher.token);
    const url = new URL(up.body.data.url);

    const res = await request(app).get(`${url.pathname}?k=${'0'.repeat(48)}`);
    expect(res.statusCode).toBe(404);
  });

  it('refuses no key at all', async () => {
    const up = await upload(fx.teacher.token);
    const url = new URL(up.body.data.url);

    expect((await request(app).get(url.pathname)).statusCode).toBe(404);
  });

  it('refuses a format the kind does not allow', async () => {
    const res = await upload(fx.teacher.token, {
      kind: 'sticker',
      contentType: 'audio/mp4'
    });
    expect(res.statusCode).toBe(400);
  });

  it('refuses a file above the kind limit', async () => {
    // ملصق أكبر من ٨٠٠ ك.ب
    const big = Buffer.alloc(900 * 1024, 1).toString('base64');
    const res = await upload(fx.teacher.token, {
      kind: 'sticker',
      contentType: 'image/webp',
      data: big
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toContain('الحدّ المسموح');
  });

  it('accepts a data URI as well as raw base64', async () => {
    const res = await upload(fx.teacher.token, {
      data: `data:image/png;base64,${PNG_BASE64}`
    });
    expect(res.statusCode).toBe(201);
  });

  // ===== الفيديو والطلب الجزئي =====
  //
  // مشغّل الفيديو يطلب المقطع قطعاً لا دفعةً واحدة. فبلا Range يُنزّله
  // كاملاً قبل أن يبدأ، ولا يعمل السحب على شريط التقدّم.
  describe('الفيديو', () => {
    const video = (token, bytes) => request(app)
      .post('/api/chat/media')
      .set('Authorization', `Bearer ${token}`)
      .send({
        chatId: 'room_1',
        kind: 'video',
        contentType: 'video/mp4',
        data: Buffer.alloc(bytes, 7).toString('base64')
      });

    it('accepts a video within the limit', async () => {
      const res = await video(fx.teacher.token, 1024);
      expect(res.statusCode).toBe(201);
      expect(res.body.data.url).toMatch(/\.mp4\?k=/);
    });

    it('refuses a video above nine megabytes', async () => {
      // الحدّ ليس اختياراً: الوثيقة في MongoDB لا تتجاوز ١٦ م.ب
      const res = await video(fx.teacher.token, 9 * 1024 * 1024 + 1);
      expect(res.statusCode).toBe(400);
      expect(await ChatMedia.countDocuments({ kind: 'video' })).toBe(0);
    });

    it('refuses an audio type sent as a video', async () => {
      const res = await request(app)
        .post('/api/chat/media')
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({
          chatId: 'room_1',
          kind: 'video',
          contentType: 'audio/mpeg',
          data: Buffer.alloc(64, 1).toString('base64')
        });
      expect(res.statusCode).toBe(400);
    });

    it('announces that it accepts ranges', async () => {
      const up = await video(fx.teacher.token, 2048);
      const url = new URL(up.body.data.url);

      const res = await request(app).get(`${url.pathname}${url.search}`);

      expect(res.statusCode).toBe(200);
      expect(res.headers['accept-ranges']).toBe('bytes');
      expect(res.headers['content-length']).toBe('2048');
    });

    it('serves the asked-for slice, not the whole file', async () => {
      const up = await video(fx.teacher.token, 2048);
      const url = new URL(up.body.data.url);

      const res = await request(app)
        .get(`${url.pathname}${url.search}`)
        .set('Range', 'bytes=100-199');

      expect(res.statusCode).toBe(206);
      expect(res.headers['content-range']).toBe('bytes 100-199/2048');
      expect(res.headers['content-length']).toBe('100');
    });

    it('reads an open-ended range to the end of the file', async () => {
      const up = await video(fx.teacher.token, 500);
      const url = new URL(up.body.data.url);

      const res = await request(app)
        .get(`${url.pathname}${url.search}`)
        .set('Range', 'bytes=400-');

      expect(res.statusCode).toBe(206);
      expect(res.headers['content-range']).toBe('bytes 400-499/500');
    });

    it('refuses a range that starts past the end', async () => {
      const up = await video(fx.teacher.token, 500);
      const url = new URL(up.body.data.url);

      const res = await request(app)
        .get(`${url.pathname}${url.search}`)
        .set('Range', 'bytes=900-999');

      expect(res.statusCode).toBe(416);
      expect(res.headers['content-range']).toBe('bytes */500');
    });

    it('still guards the key on a partial request', async () => {
      const up = await video(fx.teacher.token, 500);
      const url = new URL(up.body.data.url);

      const res = await request(app)
        .get(`${url.pathname}?k=${'0'.repeat(48)}`)
        .set('Range', 'bytes=0-99');

      expect(res.statusCode).toBe(404);
    });
  });

  it('is closed to strangers', async () => {
    const res = await request(app)
      .post('/api/chat/media')
      .send({
        chatId: 'room_1',
        kind: 'image',
        contentType: 'image/png',
        data: PNG_BASE64
      });
    expect(res.statusCode).toBe(401);
  });
});
