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

/**
 * **ما فشل يُسمَّى.**
 *
 * كانت أخطاءُ التسليم تُصنَّف صامتةً: ما دلّ على رمزٍ ميّت يُقلَّم، وما
 * سواه يُطرَح ولا يُسجَّل. فإذا رفض فايربيس التسليمَ إلى آبل — لغياب
 * مفتاح APNs أو انتهائه — لم يظهر لذلك أثرٌ في مكان: لا خطأ في الخادم
 * ولا في الجهاز، وأندرويد يعمل فيُظنّ الأمرُ بخير.
 */
describe('تسميةُ ما فشل', () => {
  const withResponses = (responses) => {
    jest.resetModules();
    jest.doMock('firebase-admin', () => ({
      apps: [],
      credential: { cert: () => ({}), applicationDefault: () => ({}) },
      initializeApp: () => {},
      messaging: () => ({
        sendEachForMulticast: async () => ({
          successCount: responses.filter((r) => r.success).length,
          responses
        })
      })
    }));
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      project_id: 'test'
    });
    const { sendPush } = require('../src/utils/push');
    return sendPush({ tokens: ['t1'], title: 'ع', body: 'ن' });
  };

  afterEach(() => {
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    jest.resetModules();
  });

  it('يُسمّي رفضَ آبل ولا يُقلّم الرمز من أجله', async () => {
    const res = await withResponses([
      { success: false, error: { code: 'messaging/third-party-auth-error' } }
    ]);
    expect(res.failures).toContain('messaging/third-party-auth-error');
    // العلّةُ في المفتاح لا في الجهاز: حذفُ رمزه يُضيّع جهازاً سليماً
    expect(res.invalidTokens).toHaveLength(0);
    expect(res.sent).toBe(0);
  });

  it('يُقلّم الرمزَ الميّت', async () => {
    const res = await withResponses([
      {
        success: false,
        error: { code: 'messaging/registration-token-not-registered' }
      }
    ]);
    expect(res.invalidTokens).toEqual(['t1']);
  });

  it('لا خطأ فلا قائمةَ أخطاء', async () => {
    const res = await withResponses([{ success: true }]);
    expect(res.failures).toHaveLength(0);
    expect(res.sent).toBe(1);
  });

  it('يفرّق بين «لا اعتمادَ» و«لا جهاز»', async () => {
    jest.resetModules();
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    const { sendPush } = require('../src/utils/push');
    const noCreds = await sendPush({ tokens: ['t1'], title: 'ع', body: 'ن' });
    expect(noCreds.failures).toEqual(['no-credentials']);

    const noTokens = await withResponses([]).then(() => {
      const { sendPush: s } = require('../src/utils/push');
      return s({ tokens: [], title: 'ع', body: 'ن' });
    });
    expect(noTokens.failures).toEqual(['no-tokens']);
  });
});
