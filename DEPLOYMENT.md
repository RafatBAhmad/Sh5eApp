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

### الخيار أ: Render / Railway (الأسهل)

1. اربط مستودع GitHub بالمنصة.
2. حدد مجلد `backend` كجذر الخدمة.
3. أمر البناء: `npm install` — أمر التشغيل: `npm start` (أو استخدم الـ Dockerfile الجاهز).
4. أضف متغيرات البيئة (انظر الجدول أدناه).
5. المنصتان توفران HTTPS ودومين تلقائياً — هذا هو الرابط الذي ستضعه في تطبيق Flutter.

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
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_PHONE_NUMBER` | ✅ | لإرسال رسائل OTP |
| `TRUST_PROXY` | ✅ | `true` (خلف Render/nginx) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | — | لتفعيل الإشعارات الفورية (JSON بسطر واحد) |
| `SENTRY_DSN` | — | لمراقبة الأخطاء |
| `FRONTEND_URL` | — | origins مسموحة للـ CORS (للوحة ويب مستقبلاً) |

> ⚠️ **مهم:** في `production` لن يُطبع OTP في الـ logs أبداً — يُرسل SMS فقط. بدون Twilio صالح لن يستطيع أحد الدخول.

## 3. خدمة الرسائل (SMS OTP)

- **Twilio**: أنشئ حساباً مدفوعاً، اشترِ رقماً، وضع بيانات الاعتماد في env vars.
- **بديل إقليمي أوفر للسعودية/الخليج**: Unifonic أو Msegat — لاستخدام أحدها عدّل `backend/src/utils/sms.js` فقط (دالة واحدة).
- كلفة تقديرية: كل تسجيل دخول = رسالة واحدة. راقب الاستهلاك وفعّل حدود الإنفاق في مزود الخدمة.

## 4. الإشعارات الفورية (Firebase)

1. أنشئ مشروعاً على [Firebase Console](https://console.firebase.google.com).
2. **للخادم:** من Project Settings → Service accounts → Generate new private key، ثم ضع محتوى الملف في `FIREBASE_SERVICE_ACCOUNT_JSON`.
3. **لتطبيق Android:** أضف تطبيق Android بمعرف `com.sh5e.app`، نزّل `google-services.json` إلى `mobile/android/app/`، ثم أزل التعليق عن سطر `com.google.gms.google-services` في `settings.gradle` و`app/build.gradle`.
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
