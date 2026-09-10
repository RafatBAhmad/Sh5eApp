/**
 * **وحدُّ الرموز السالبُ يقلب المعنى ولا يُخطئ.**
 *
 * الحدُّ يدخل `$slice` سالباً ليُؤخَذ **آخرُ** الرموز — أحدثُها استعمالاً.
 * فإن جاء الإعدادُ سالباً انقلب موجباً فأُخذ **أوّلُها**: يُحفَظ أقدمُ ما
 * سُجِّل، ويسقط الهاتفُ الذي بيد صاحبه الآن. عكسُ المقصود تماماً، وبلا
 * خطأٍ في مكان — فتنقطع عنه الإشعاراتُ ولا يُدرى لِمَ.
 *
 * **ويُضبَط الإعدادُ قبل تحميل الخادم** — فالحدُّ يُقرأ مرّةً عند
 * التحميل. ولذلك أُفرد هذا الملفّ: سجلُّ الوحدات في Jest لكلّ ملفٍّ
 * على حدة، فلا يُفسد هذا الضبطُ بقيّةَ الاختبارات.
 */

process.env.MAX_DEVICE_TOKENS = '-3';

const request = require('supertest');
const { loginUser, app } = require('./helpers');
const User = require('../src/models/User');

describe('حدُّ رموز الأجهزة إذا أُسيء ضبطُه', () => {
  it('**السالبُ يُقوَّم إلى واحدٍ ولا يُقلَب**', async () => {
    const me = await loginUser({
      phoneNumber: '+966500000092',
      name: 'رأفت بشير أحمد المُقوِّم'
    });

    for (const t of ['tok-old', 'tok-mid', 'tok-new']) {
      await request(app)
        .post('/api/auth/fcm-token')
        .set('Authorization', `Bearer ${me.token}`)
        .send({ fcmToken: t })
        .expect(200);
    }

    const after = (await User.findById(me.user.id)
      .select('fcmTokens').lean()).fcmTokens;

    // بلا الحارس لكانت `['tok-old', 'tok-mid', 'tok-new']` تُقَصّ من
    // أوّلها فيبقى `tok-old` — الهاتفُ الذي هُجر — ويسقط الذي بيده
    expect(after).toEqual(['tok-new']);
  });
});
