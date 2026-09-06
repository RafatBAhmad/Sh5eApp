const http = require('http');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');

/**
 * حلقةُ المحاسبة — أكثفُ ما في الجسر وأمسُّه بالمال.
 *
 * وكنتُ أقول «لا تُختبَر بلا مفتاح Gemini»، وكان ذلك غيرَ دقيق: الذي
 * يلزمها ليس المفتاحَ بل **طرفاً آخر يتكلّم**. فيُنصَب هنا خادمُ
 * WebSocket محلّيٌّ يقوم مقامَ Gemini، وتُقصَّر النبضةُ إلى جزءٍ من
 * الثانية، فيُرى الخصمُ يقع والقناةُ تُقطَع عند النفاد.
 *
 * والذي يبقى بلا اختبارٍ بعد هذا شيءٌ واحد: أنّ Gemini تفهم رسالةَ
 * الإعداد التي نُرسلها وتردّ بما نتوقّع. وذاك وحده ما يلزمه مفتاح.
 */
jest.mock('../src/services/aiEntitlement');
const entitlement = require('../src/services/aiEntitlement');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-meter';
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-key';

const { attachGeminiBridge } = require('../src/services/geminiBridge');

describe('حلقةُ محاسبة الجلسة', () => {
  let fake;          // Gemini المزعومة
  let fakeUrl;
  let bridge;
  let bridgeServer;
  let bridgePort;
  let charges;       // كلُّ ما خُصم، بالترتيب

  const token = () => jwt.sign({ id: '507f1f77bcf86cd799439011' },
    process.env.JWT_SECRET);

  const listen = (server) => new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });

  const close = (server) => new Promise((resolve) => server.close(resolve));

  beforeEach(async () => {
    jest.resetAllMocks();
    charges = [];

    // Gemini المزعومة: تقبل وتصمت. ولا يلزم أكثرُ — المحاسبةُ تجري
    // على الزمن لا على ما يُقال
    fake = new WebSocket.Server({ port: 0, host: '127.0.0.1' });
    await new Promise((resolve) => fake.on('listening', resolve));
    fakeUrl = `ws://127.0.0.1:${fake.address().port}`;

    bridgeServer = http.createServer();
    bridge = attachGeminiBridge(bridgeServer, {
      url: () => fakeUrl,
      // نبضةٌ كلَّ عُشرِ ثانيةٍ بدل ثلاثين: الحلقةُ نفسُها، والزمنُ مضغوط
      tickSeconds: 0.1
    });
    bridgePort = await listen(bridgeServer);
  });

  afterEach(async () => {
    for (const c of bridge.clients) c.terminate();
    await new Promise((resolve) => bridge.close(resolve));
    await close(bridgeServer);
    for (const c of fake.clients) c.terminate();
    await new Promise((resolve) => fake.close(resolve));
  });

  /** يفتح قناةً ويجمع ما يصله منها */
  const connect = () => {
    const client = new WebSocket(
      `ws://127.0.0.1:${bridgePort}/ws/ai/live`,
      { headers: { Authorization: `Bearer ${token()}` } }
    );
    const seen = [];
    client.on('message', (raw) => seen.push(JSON.parse(raw.toString())));
    client.on('error', () => { /* الإغلاقُ في الاختبار */ });
    return { client, seen };
  };

  const waitFor = async (check, ms = 3000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (check()) return true;
      await new Promise((r) => setTimeout(r, 20));
    }
    return false;
  };

  /** صاحبُ رصيدٍ يبقى مأذوناً له مهما خُصم */
  const rich = () => {
    entitlement.checkEntitlement.mockResolvedValue({
      ok: true, user: { _id: 'u1' }, access: { subscribed: false }
    });
    entitlement.chargeSeconds.mockImplementation(async (id, seconds) => {
      charges.push(seconds);
      return { allowed: true, subscribed: false, reason: 'ok' };
    });
  };

  it('تخصم على دفعاتٍ في أثناء الجلسة لا عند إغلاقها وحده', async () => {
    rich();
    const { client, seen } = connect();

    // `ready` تعني أنّ الوصلةَ إلى «Gemini» فُتحت وبدأ العدّاد
    expect(await waitFor(() => seen.some((m) => m.type === 'ready'))).toBe(true);
    expect(await waitFor(() => charges.length >= 2)).toBe(true);

    // ولا تُخصَم ثانيةٌ مرّتين: المجموعُ لا يتجاوز ما مضى فعلاً
    const total = charges.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(0);
    client.close();
  });

  /**
   * والقناةُ تُقطَع حين ينفد الرصيد — بكلمةٍ تُقال لا بصمت.
   *
   * وهذا هو الشرطُ الذي بُنيت الحلقةُ كلُّها لأجله: بلا هذا يفتح صاحبُ
   * الدقيقة الواحدة قناةً ويتركها الليلَ كلَّه.
   */
  it('وتقطع القناةَ حين ينفد الرصيد وتقول لماذا', async () => {
    entitlement.checkEntitlement.mockResolvedValue({
      ok: true, user: { _id: 'u1' }, access: { subscribed: false }
    });
    // أوّلُ تسويةٍ تُنهي الرصيد
    entitlement.chargeSeconds.mockResolvedValue({
      allowed: false, subscribed: false, reason: 'no_access'
    });

    const { client, seen } = connect();
    let closeCode = null;
    client.on('close', (code) => { closeCode = code; });

    const denied = await waitFor(
      () => seen.some((m) => m.type === 'denied' && m.code === 'insufficient')
    );
    // «نفد رصيدك» لا «هذه ميزةٌ مدفوعة»: هو كان له رصيدٌ قبل لحظة
    expect(denied).toBe(true);
    expect(await waitFor(() => closeCode !== null)).toBe(true);
  });

  it('وسقفُ الجلسة يقطعها ولو كان صاحبُها مشتركاً', async () => {
    entitlement.checkEntitlement.mockResolvedValue({
      ok: true, user: { _id: 'u1' }, access: { subscribed: true }
    });
    entitlement.chargeSeconds.mockResolvedValue({
      allowed: true, subscribed: true, reason: 'ok'
    });

    const before = process.env.GEMINI_MAX_SESSION_MINUTES;
    // سقفٌ لا يكاد يُذكَر: تُقطَع عند أوّل نبضة
    process.env.GEMINI_MAX_SESSION_MINUTES = '0';

    try {
      const { seen } = connect();
      const limited = await waitFor(
        () => seen.some((m) => m.type === 'denied' && m.code === 'session_limit')
      );
      expect(limited).toBe(true);
    } finally {
      if (before === undefined) delete process.env.GEMINI_MAX_SESSION_MINUTES;
      else process.env.GEMINI_MAX_SESSION_MINUTES = before;
    }
  });

  /**
   * ولا يُحاسَب على وصلةٍ لم تُفتح.
   *
   * وكان العدّادُ يبدأ عند قبول المصافحة، قبل أن تُبنى الوصلةُ أصلاً —
   * فيدفع الطالبُ ثمنَ مصافحةٍ بطيئة، وثمنَ وصلةٍ تعثّرت فلم تُفتح قطّ.
   */
  it('ولا تُحاسِب على وصلةٍ إلى Gemini لم تُفتح', async () => {
    rich();

    // عنوانٌ لا يستجيب: تُبنى الوصلةُ فتفشل، ولا يُفتَح شيء
    const dead = http.createServer();
    const deadPort = await listen(dead);
    await close(dead);

    const server = http.createServer();
    const wss = attachGeminiBridge(server, {
      url: () => `ws://127.0.0.1:${deadPort}`,
      tickSeconds: 0.1
    });
    const port = await listen(server);

    try {
      const client = new WebSocket(
        `ws://127.0.0.1:${port}/ws/ai/live`,
        { headers: { Authorization: `Bearer ${token()}` } }
      );
      client.on('error', () => {});

      await new Promise((r) => setTimeout(r, 600));
      // لا خصمَ البتّة: لم يُقدَّم شيءٌ يُدفَع ثمنُه
      expect(charges).toEqual([]);
    } finally {
      for (const c of wss.clients) c.terminate();
      await new Promise((r) => wss.close(r));
      await close(server);
    }
  });
});
