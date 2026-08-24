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
