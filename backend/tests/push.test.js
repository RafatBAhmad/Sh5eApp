/**
 * حمولة إشعار FCM.
 *
 * ضغطة الإشعار كانت تُسقطه بصمت ولا تفتح شيئاً: الحمولة كانت تضبط
 * clickAction إلى FLUTTER_NOTIFICATION_CLICK، وهو فعل النيّة التي
 * يُطلقها أندرويد عند الضغط — ولا نشاط في التطبيق يُعلن ذلك الفعل،
 * فلا يجد أندرويد وجهةً للضغطة.
 */
describe('حمولة الإشعار', () => {
  let sent;

  beforeEach(() => {
    jest.resetModules();
    sent = null;

    // بديلٌ عن firebase-admin يلتقط الرسالة كما تُرسَل
    jest.doMock('firebase-admin', () => ({
      apps: [],
      credential: { cert: () => ({}), applicationDefault: () => ({}) },
      initializeApp: () => {},
      messaging: () => ({
        sendEachForMulticast: async (message) => {
          sent = message;
          return { successCount: 1, responses: [{ success: true }] };
        }
      })
    }));

    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      project_id: 'test'
    });
  });

  afterEach(() => {
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    jest.resetModules();
  });

  const send = async (data) => {
    const { sendPush } = require('../src/utils/push');
    return sendPush({ tokens: ['t1'], title: 'عنوان', body: 'نصّ', data });
  };

  it('does not set an unresolvable click action', async () => {
    await send({ deepLink: '/chat/abc' });

    expect(sent).toBeTruthy();
    expect(sent.android.notification.clickAction).toBeUndefined();
    expect(sent.data.click_action).toBeUndefined();
  });

  it('carries the deep link so the tap knows where to go', async () => {
    await send({ deepLink: '/chat/abc' });
    expect(sent.data.deepLink).toBe('/chat/abc');
  });

  it('stringifies data values as FCM requires', async () => {
    await send({ deepLink: '/chat/abc', count: 3, flag: true });
    expect(sent.data.count).toBe('3');
    expect(sent.data.flag).toBe('true');
  });

  it('keeps the sound channel that carries the alert tone', async () => {
    await send({});
    expect(sent.android.notification.channelId).toBe('sh5e_alerts_v2');
    expect(sent.android.notification.sound).toBe('default');
  });
});
