# دليل النشر — تطبيق شيخي

<div dir="rtl">

## 1. نشر قاعدة البيانات (MongoDB Atlas)

1. أنشئ حساباً على [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) وأنشئ Cluster مجاني (M0) للبداية.
2. من **Database Access** أنشئ مستخدماً بكلمة سر قوية.
3. من **Network Access** أضف عناوين IP الخادم (أو `0.0.0.0/0` مؤقتاً للتجربة).
4. انسخ رابط الاتصال (Connection String) — سيكون بالشكل:
   `mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/sh5eapp`
5. Atlas يعمل كـ replica set تلقائياً، لذا **الـ transactions مفعّلة** (نتيجة التسميع + الشهادة تُكتبان بشكل ذري).
6. فعّل النسخ الاحتياطي: خطة M10 فما فوق توفر نسخاً تلقائياً؛ على M0 استخدم `mongodump` مجدولاً.

## 2. نشر الخادم (Backend API)

### الخيار أ: Railway (المُعتمد) 🚂

1. من [railway.app](https://railway.app) اختر **New Project → Deploy from GitHub repo** واربط `RafatBAhmad/Sh5eApp`.
2. من إعدادات الخدمة → **Settings → Root Directory** ضع `backend` — سيكتشف Railway ملف الـ Dockerfile تلقائياً ويبني منه.
3. من تبويب **Variables** أضف متغيرات البيئة (الجدول أدناه) — وأهمها `TRUST_PROXY=true` لأن Railway يعمل خلف proxy.
4. من **Settings → Networking → Generate Domain** ولّد الدومين العام (مثل `sh5eapp-production.up.railway.app`) — HTTPS تلقائي.
5. ضع الرابط في تطبيق Flutter: `API_URL=https://xxxx.up.railway.app/api` في `mobile/.env`.
6. تحقق: افتح `https://xxxx.up.railway.app/health` — يجب أن يظهر `"database": {"status": "connected"}`.

> 💡 يمكن أيضاً إضافة خدمة MongoDB من داخل Railway نفسه (New → Database → MongoDB)، لكن **Atlas أفضل** لأنه replica set يدعم الـ transactions ويوفر نسخاً احتياطياً.

### الخيار ب: VPS مع Docker

```bash
# على الخادم
git clone https://github.com/RafatBAhmad/Sh5eApp.git
cd Sh5eApp/backend
docker build -t sh5e-api .
docker run -d --name sh5e-api -p 5000:5000 --env-file .env --restart unless-stopped sh5e-api
# ثم ضع nginx/caddy أمامه مع شهادة TLS (إلزامي للإنتاج)
```

### الخيار ج: تشغيل محلي كامل للتجربة

```bash
docker compose up --build
# API على http://localhost:5000 مع MongoDB كـ replica set
```

### متغيرات البيئة المطلوبة في الإنتاج

| المتغير | إلزامي | الوصف |
|---------|--------|-------|
| `NODE_ENV` | ✅ | `production` |
| `MONGODB_URI` | ✅ | رابط Atlas |
| `JWT_SECRET` | ✅ | `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` |
| `JWT_EXPIRE` | ✅ | `15m` |
| `JWT_REFRESH_EXPIRE` | — | `7d` (افتراضي) |
| `SMS_PROVIDER` | ✅ | `http` (بوابة محلية مثل Tweet Tech) أو `twilio` |
| `SMS_HTTP_URL` + بياناته | ✅ مع http | انظر قسم الرسائل أدناه |
| `TRUST_PROXY` | ✅ | `true` (خلف Railway/nginx) |
| `PLATFORM_ADMIN_PHONES` | — | أرقام مطوّري المنصة (E.164، مفصولة بفواصل) — يرون لوحة المطوّر في التطبيق |
| `OTP_EXPIRY_MINUTES` | — | صلاحية رمز التحقق بالدقائق (افتراضي 15) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | — | لتفعيل الإشعارات الفورية (JSON بسطر واحد) |
| `SENTRY_DSN` | — | لمراقبة الأخطاء |
| `FRONTEND_URL` | — | origins مسموحة للـ CORS (للوحة ويب مستقبلاً) |

> ⚠️ **مهم:** في `production` لن يُطبع OTP في الـ logs أبداً — يُرسل SMS فقط. بدون مزود رسائل صالح لن يستطيع أحد الدخول.

## 3. خدمة الرسائل (SMS OTP) — TweetSMS

المزود المعتمد هو **TweetSMS** — نفس الإعداد المستخدم في مشروعك الآخر:

```env
SMS_PROVIDER=tweetsms
TWEETSMS_API_KEY=مفتاح_API_من_لوحة_TweetSMS
TWEETSMS_SENDER=اسم_المرسل_المعتمد
# TWEETSMS_API_URL=https://tweetsms.ps/api.php   ← عدّله إن كان رابط واجهتك مختلفاً
# TWEETSMS_METHOD=POST   ← فعّله إن دعمته البوابة (انظر الملاحظة الأمنية)
```

> نجاح الإرسال يُكتشف تلقائياً من كود رد TweetSMS (`Result=1` في `Result:SMS_ID:number`)، وأكواد الأخطاء (-110 مفتاح خاطئ، -113 رصيد غير كافٍ، -115/-116 مشكلة اسم المرسل...) تُترجم لرسائل واضحة في السجلات.

> 🔐 **ملاحظة أمنية:** الافتراضي `GET` يضع المفتاح ورمز التحقق ضمن رابط الطلب، وقد يُسجَّلان في سجلات وسيطة. إن كانت بوابة TweetSMS تدعم `POST` (بنفس المعاملات) فاضبط `TWEETSMS_METHOD=POST` — المفتاح يُخفى تلقائياً من رسائل أخطاء التطبيق في الحالتين.

> ⚠️ أسماء المعاملات المستخدمة: `comm=sendsms&api_key&to&message&sender` — **قارنها بتوثيق TweetSMS لديك**؛
> إن اختلفت، استخدم المزود العام `SMS_PROVIDER=http` مع قالب مخصص:

```env
SMS_PROVIDER=http
SMS_HTTP_URL=https://<رابط-البوابة>/sendsms?api_key={pass}&to={to}&message={message}&sender={sender}
SMS_HTTP_PASS=المفتاح
SMS_HTTP_SENDER=اسم_المرسل
SMS_HTTP_METHOD=GET            # أو POST مع قالب JSON في SMS_HTTP_BODY
SMS_HTTP_SUCCESS_MATCH=        # نص يظهر في رد البوابة عند النجاح
SMS_HTTP_STRIP_PLUS=true       # معظم البوابات المحلية تريد الرقم بدون +
```

المتغيرات `{to}` و`{message}` تُستبدل وتُرمّز تلقائياً لكل رسالة. **اختبر أولاً** بطلب OTP لرقمك وتأكد من وصول الرسالة، وراقب رد البوابة في الـ logs.

> 🔐 **ملاحظة أمنية:** مع `GET` تظهر بيانات الاعتماد ضمن رابط الطلب وقد تُسجَّل في سجلات وسيطة — إن كانت بوابتك تدعم `POST` فاستخدمه (`SMS_HTTP_METHOD=POST`) فهو أكثر أماناً.

- **Twilio** يبقى بديلاً جاهزاً: `SMS_PROVIDER=twilio` مع بيانات اعتماده.
- كل تسجيل دخول = رسالة واحدة — راقب الاستهلاك لدى المزود.

## 4. الإشعارات الفورية (Firebase)

1. أنشئ مشروعاً على [Firebase Console](https://console.firebase.google.com).
2. **للخادم:** من Project Settings → Service accounts → Generate new private key، ثم ضع محتوى الملف في `FIREBASE_SERVICE_ACCOUNT_JSON`.
3. **لتطبيق Android:** أضف تطبيق Android بمعرف `com.shi5i.app`، ثم نزّل `google-services.json` إلى `mobile/android/app/` فقط — يُفعَّل Google Services plugin تلقائياً بمجرد وجود الملف (لا حاجة لتعديل أي gradle يدوياً).
4. **لتطبيق iOS:** أضف تطبيق iOS، نزّل `GoogleService-Info.plist` إلى `ios/Runner/`.
5. بدون هذه الخطوات يعمل التطبيق طبيعياً لكن **بدون** إشعارات push (الإشعارات داخل التطبيق تعمل دائماً).

## 5. ربط التطبيق بالخادم

عدّل `mobile/.env`:
```
API_URL=https://api.your-domain.com/api
```
ثم أعد البناء. (أثناء التطوير اتركه فارغاً — يستخدم التطبيق عناوين المحاكي تلقائياً).

## 6. المراقبة

- **Sentry (backend):** أنشئ مشروع Node.js وضع `SENTRY_DSN` — التهيئة تلقائية.
- **Crashlytics (تطبيق):** بعد ربط Firebase أضف حزمة `firebase_crashlytics` وفعّل الأسطر الموسومة TODO في `mobile/lib/main.dart`.
- **Health check:** `GET /health` يرجع حالة الخادم وقاعدة البيانات — اربطه بـ UptimeRobot أو ما يعادله.

## 7. قائمة تحقق ما قبل الإطلاق

- [ ] `JWT_SECRET` عشوائي وقوي (الخادم يرفض الإقلاع بقيم افتراضية)
- [ ] HTTPS مفعّل على دومين الـ API
- [ ] Twilio يرسل فعلياً لأرقام الدولة المستهدفة
- [ ] نسخ احتياطي مجدول لقاعدة البيانات
- [ ] Sentry يستقبل الأخطاء
- [ ] اختبار E2E على جهاز حقيقي: تسجيل ← إنشاء دار ← دعوة ← حجز ← نتيجة ← شهادة PDF

</div>


## شيخي AI — جسر الصوت الحيّ

**الميزةُ لا تعمل بلا `GEMINI_API_KEY`، ولا يُخبرك الخادمُ بذلك إلا في
سجلّه.** فهو يُقلع كما هو، ويكتب `Gemini live bridge disabled` تحذيراً،
ولا يُركّب مسار `/ws/ai/live` أصلاً — فمن فتح شاشةَ المحادثة في التطبيق
وجد «تعذّر الاتصال بالمساعد» ولا يدري أنّ العلّة في الإعداد لا في شبكته.

| المتغيّر | لازم؟ | ماذا يفعل |
|---|---|---|
| `GEMINI_API_KEY` | **نعم** | بدونه لا جسرَ ولا محادثةَ ولا تسميع |
| `GEMINI_LIVE_MODEL` | لا | نموذجُ المحادثة — `models/gemini-2.5-flash-native-audio-latest` |
| `GEMINI_TRANSCRIBE_MODEL` | لا | نموذجُ التسميع — `models/gemini-3.5-transcribe-live` |
| `GEMINI_LIVE_HOST` | لا | لا يُغيَّر إلا إن غيّرته Google |
| `GEMINI_MAX_SESSION_MINUTES` | لا | سقفُ الجلسة (٦٠) — يلزم للمشتركين خاصّة |
| `GEMINI_MAX_LIVE_SESSIONS` | لا | سقفُ الجلسات معاً في العملية (٥٠) — لا يُرفَع فوق سقف حسابك عند Google |
| `RECITATION_RATE_LIMIT_MAX` | لا | مقابلات التلاوة لكلّ عضو في الدقيقة (٢٠) |

### حرّاسٌ في الذاكرة لا في قاعدة البيانات

**أربعةٌ، وهذه قائمتُها كاملةً** — فإن وُزّع الخادمُ على أكثر من عملية
تضاعفت كلُّها بعددها ولا شيءَ يُنبّه، وإنما ترتفع الفاتورة:

| الحارس | الموضع |
|---|---|
| سقفُ الجلسات المفتوحة (`GEMINI_MAX_LIVE_SESSIONS`) | `geminiBridge.js` |
| «جلسةٌ واحدة لكلّ عضو» | `geminiBridge.js` |
| حدُّ الطَّرق على مصافحة WebSocket | `geminiBridge.js` |
| حدُّ مقابلة التلاوة (`RECITATION_RATE_LIMIT_MAX`) | `aiRoutes.js` |

وعلاجُها جميعاً واحد: نقلُ عدّاداتها إلى مخزنٍ مشترك (Redis أو ما يقوم
مقامه) قبل أوّل توسّعٍ أفقيّ.

### وباب الرصيد
لا يدخل الرصيدُ إلا من `POST /api/ai/grant` — لأرقام
`PLATFORM_ADMIN_PHONES` وحدها. فبلا مطوّرٍ مسجَّلٍ برقمه يبقى كلُّ حسابٍ
على صفره ولا تُجرَّب الميزةُ أصلاً.

### ولمَ نموذجان؟

لأنّ نماذجَ المحادثة **لا تُخرج نصّاً**: طلبُ `responseModalities: ['TEXT']`
منها يُردّ بـ`1007 … not supported by the model`. ووضعُ التسميع كلُّه
قائمٌ على النصّ — الصوتُ يُفرَّغ ثم يُقابَل بـ`recitationMatch` — فيلزمه
نموذجُ تفريغ. ووضعُ المحادثة يلزمه نموذجُ صوتٍ أصليّ.

ولمعرفة ما يتاح لمفتاحك فعلاً (والأسماءُ تتبدّل بتبدّل النماذج):

```bash
curl -H "x-goog-api-key: $GEMINI_API_KEY" \
  https://generativelanguage.googleapis.com/v1beta/models
```

وما كان في `supportedGenerationMethods` منه `bidiGenerateContent` هو ما
يصلح للجسر. فإن اختفى أحدُ النموذجين يوماً، فالعَرَضُ الذي تراه هو
«تعذّر الاتصال بالمساعد» في التطبيق و`1008 is not found` في السجلّ.
