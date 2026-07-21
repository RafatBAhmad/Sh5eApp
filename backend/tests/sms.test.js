const { sendSMS } = require('../src/utils/sms');

// اختبارات مزودي الرسائل — تعترض fetch العالمية بدل الاتصال الفعلي
describe('SMS providers', () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };

  let fetchCalls;

  const mockFetch = (responseText = 'OK', status = 200) => {
    fetchCalls = [];
    global.fetch = jest.fn(async (url, options) => {
      fetchCalls.push({ url, options });
      return {
        ok: status >= 200 && status < 300,
        status,
        text: async () => responseText
      };
    });
  };

  const resetSmsEnv = () => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('SMS_') || key.startsWith('TWEETSMS_') || key.startsWith('TWILIO_')) {
        delete process.env[key];
      }
    }
  };

  beforeEach(() => {
    resetSmsEnv();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
  });

  describe('TweetSMS provider', () => {
    beforeEach(() => {
      process.env.SMS_PROVIDER = 'tweetsms';
      process.env.TWEETSMS_API_KEY = 'test-key-123';
      process.env.TWEETSMS_SENDER = 'TweetTEST';
    });

    it('builds the request and treats result code 1 as success', async () => {
      // صيغة رد النجاح الفعلية: Result:SMS_ID:mobileNumber
      mockFetch('1:20031:970599000000');

      const result = await sendSMS('+970599000000', 'رمز التحقق: 123456');

      expect(result.provider).toBe('tweetsms');
      expect(result.smsId).toBe('20031');
      expect(fetchCalls).toHaveLength(1);

      const url = new URL(fetchCalls[0].url);
      expect(url.origin + url.pathname).toBe('https://tweetsms.ps/api.php');
      expect(url.searchParams.get('comm')).toBe('sendsms');
      expect(url.searchParams.get('api_key')).toBe('test-key-123');
      expect(url.searchParams.get('sender')).toBe('TweetTEST');
      expect(url.searchParams.get('to')).toBe('970599000000');
      expect(url.searchParams.get('message')).toBe('رمز التحقق: 123456');
    });

    it('honours a custom TWEETSMS_API_URL', async () => {
      process.env.TWEETSMS_API_URL = 'https://custom.gateway.example/send';
      mockFetch('1:20031:970599000000');

      await sendSMS('+970599000000', 'test');

      expect(fetchCalls[0].url.startsWith('https://custom.gateway.example/send?')).toBe(true);
    });

    it('maps failure result codes to Arabic reasons (e.g. -113 insufficient balance)', async () => {
      mockFetch('-113:null:970599000000');

      await expect(sendSMS('+970599000000', 'test'))
        .rejects.toThrow('code -113');
      await expect(sendSMS('+970599000000', 'test'))
        .rejects.toThrow('الرصيد غير كافٍ');
    });

    it('does NOT false-positive on a failed response that contains "1:" inside the SMS id', async () => {
      // -999:20031:.. يحتوي "1:" داخل رقم الـ SMS_ID — يجب أن يبقى فشلاً
      mockFetch('-999:20031:970599000000');

      await expect(sendSMS('+970599000000', 'test'))
        .rejects.toThrow('code -999');
    });

    it('fails on non-2xx HTTP status', async () => {
      mockFetch('server error', 500);

      await expect(sendSMS('+970599000000', 'test')).rejects.toThrow('HTTP 500');
    });

    it('fails clearly when credentials are missing', async () => {
      delete process.env.TWEETSMS_API_KEY;
      mockFetch('1');

      await expect(sendSMS('+970599000000', 'test')).rejects.toThrow('TweetSMS is not configured');
    });

    it('sends params as form body when TWEETSMS_METHOD=POST', async () => {
      process.env.TWEETSMS_METHOD = 'POST';
      mockFetch('1:20031:970599000000');

      await sendSMS('+970599000000', 'test');

      const call = fetchCalls[0];
      expect(call.url).toBe('https://tweetsms.ps/api.php');
      expect(call.options.method).toBe('POST');
      const body = new URLSearchParams(call.options.body);
      expect(body.get('api_key')).toBe('test-key-123');
      expect(body.get('to')).toBe('970599000000');
    });

    it('redacts the api key from unexpected error responses', async () => {
      // رد غير قياسي يعكس المفتاح — يجب أن يُخفى في رسالة الخطأ
      mockFetch('error bad key test-key-123 rejected');

      await expect(sendSMS('+970599000000', 'test'))
        .rejects.toThrow(/\*\*\*/);
      await expect(sendSMS('+970599000000', 'test'))
        .rejects.not.toThrow(/test-key-123/);
    });
  });

  describe('Generic HTTP provider', () => {
    beforeEach(() => {
      process.env.SMS_PROVIDER = 'http';
      process.env.SMS_HTTP_USER = 'user1';
      process.env.SMS_HTTP_PASS = 'pass1';
      process.env.SMS_HTTP_SENDER = 'Sender';
    });

    it('fills and URL-encodes the GET template', async () => {
      process.env.SMS_HTTP_URL =
        'https://gw.example/send?user={user}&pass={pass}&to={to}&message={message}&sender={sender}';
      mockFetch('sent');

      await sendSMS('+966501234567', 'مرحبا 123');

      const url = new URL(fetchCalls[0].url);
      expect(url.searchParams.get('user')).toBe('user1');
      expect(url.searchParams.get('to')).toBe('966501234567'); // + stripped by default
      expect(url.searchParams.get('message')).toBe('مرحبا 123');
    });

    it('keeps the + when SMS_HTTP_STRIP_PLUS=false (any casing)', async () => {
      process.env.SMS_HTTP_URL = 'https://gw.example/send?to={to}';
      process.env.SMS_HTTP_STRIP_PLUS = 'False';
      mockFetch('sent');

      await sendSMS('+966501234567', 'hi');

      const url = new URL(fetchCalls[0].url);
      expect(url.searchParams.get('to')).toBe('+966501234567');
    });

    it('JSON-escapes values in a custom POST body template', async () => {
      process.env.SMS_HTTP_URL = 'https://gw.example/send';
      process.env.SMS_HTTP_METHOD = 'POST';
      process.env.SMS_HTTP_BODY = '{"dest":"{to}","text":"{message}"}';
      mockFetch('sent');

      // رسالة تحتوي اقتباساً وسطراً جديداً — يجب ألا تكسر الـ JSON
      await sendSMS('+966501234567', 'quote " and\nnewline');

      const body = fetchCalls[0].options.body;
      expect(() => JSON.parse(body)).not.toThrow();
      expect(JSON.parse(body).text).toBe('quote " and\nnewline');
    });

    it('fails clearly when SMS_HTTP_URL is missing', async () => {
      mockFetch('sent');

      await expect(sendSMS('+966501234567', 'hi')).rejects.toThrow('SMS_HTTP_URL');
    });
  });

  describe('Provider auto-detection', () => {
    it('falls back to console provider when nothing is configured', async () => {
      const result = await sendSMS('+966501234567', 'dev message');
      expect(result.provider).toBe('console');
    });

    it('prefers TweetSMS when its key is present', async () => {
      process.env.TWEETSMS_API_KEY = 'k';
      process.env.TWEETSMS_SENDER = 's';
      mockFetch('1');

      const result = await sendSMS('+966501234567', 'hi');
      expect(result.provider).toBe('tweetsms');
    });
  });
});
