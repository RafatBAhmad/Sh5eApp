# تطبيق شيخي (Sh5eApp)

<div dir="rtl">

## نظام إدارة دور القرآن الكريم

تطبيق شامل لإدارة دور القرآن الكريم: التسجيل برقم الهاتف ورمز تحقق SMS، إدارة الحلقات والطلاب، حجز التسميعات وتسجيل النتائج، الحضور، الشهادات مع توليد PDF، والإشعارات الفورية.

[![CI](https://github.com/RafatBAhmad/Sh5eApp/actions/workflows/ci.yml/badge.svg)](https://github.com/RafatBAhmad/Sh5eApp/actions/workflows/ci.yml)

---

## ✨ المميزات (v2.0)

- ✅ **دخول آمن برقم الهاتف + OTP** — الرموز مجزأة في قاعدة البيانات، بلا كلمات مرور
- ✅ **Onboarding كامل**: سجّل ثم أنشئ داراً جديدة أو انضم برمز دعوة
- ✅ **أدوار متعددة**: مدير الدار، مشرف، شيخ، طالب، ولي أمر — عزل كامل بين الدور
- ✅ **حجز التسميع**: اختيار الطالب والشيخ والأجزاء (1-30) والموعد، مع منع تعارض المواعيد على مستوى قاعدة البيانات
- ✅ **النتائج والتقديرات** مع إنشاء الشهادة تلقائياً عند النجاح (ضمن transaction)
- ✅ **تدفق المطبعة**: طلب ← قيد الطباعة ← مطبوعة ← مسلّمة، مع **توليد شهادة PDF عربية** من التطبيق
- ✅ **الحلقات والحضور**: إدارة الحلقات، إسناد الطلاب، كشف حضور يومي
- ✅ **الإشعارات**: داخل التطبيق + إشعارات فورية عبر FCM (اختياري)
- ✅ **التقارير**: تقدم الطالب (الأجزاء المتقنة، متوسط الدرجات، الحضور) وإحصائيات الدار

## 🛠 البنية التقنية

| الطبقة | التقنية |
|--------|---------|
| Backend | Node.js + Express + MongoDB (Mongoose) |
| الأمان | JWT + Refresh Token Rotation، OTP مجزأ، Helmet، Rate Limiting، عزل الدور |
| التطبيق | Flutter (Provider + go_router)، عربي RTL بخط Cairo |
| الإشعارات | Firebase Cloud Messaging (اختياري) |
| المراقبة | Sentry (اختياري) + `/health` endpoint |
| CI | GitHub Actions: اختبارات Backend + تحليل وبناء Flutter |

## 📦 التشغيل السريع

### Backend

```bash
cd backend
npm install
cp .env.example .env   # عدّل MONGODB_URI و JWT_SECRET
npm run dev            # أو: docker compose up --build (من جذر المشروع)
npm test               # الاختبارات (mongodb-memory-server)
```

### التطبيق (Flutter)

```bash
cd mobile
flutter pub get
flutter run            # يتصل تلقائياً بـ localhost:5000 على المحاكي
# للإنتاج: عدّل API_URL في mobile/.env ثم flutter build appbundle --release
```

> **iOS**: يولَّد مجلد ios على macOS بأمر `flutter create --org com.shi5i --project-name sh5eapp --platforms ios .` — التفاصيل في [STORE_LAUNCH.md](STORE_LAUNCH.md)

## 🔌 نظرة عامة على الـ API

Base URL: `http://localhost:5000/api`

| المجموعة | أهم المسارات |
|----------|--------------|
| Auth | `POST /auth/request-otp` • `POST /auth/verify-otp` • `POST /auth/refresh-token` • `GET /auth/me` • `POST /auth/logout` • `POST /auth/fcm-token` |
| Institutes | `POST /institutes` (إنشاء دار) • `POST /institutes/join` (انضمام برمز) • `GET/PUT /institutes/me` • `GET /institutes/me/stats` • `GET /institutes/invite/:code` |
| Users | `GET/POST /users` • `PUT /users/:id` • `PUT /users/:id/role` • `DELETE /users/:id` |
| Groups | `GET/POST /groups` • `GET/PUT/DELETE /groups/:id` • `POST /groups/:id/students` |
| Recitations | `GET/POST /recitations` • `GET/PUT/DELETE /recitations/:id` • `PUT /recitations/:id/result` |
| Certificates | `GET /certificates` • `GET /certificates/:id` • `PUT /certificates/:id/status` |
| Attendance | `POST /attendance` (تسجيل جماعي) • `GET /attendance` • `GET /attendance/sheet` |
| Reports | `GET /reports/students/:id` • `GET /reports/overview` |
| Notifications | `GET /notifications` • `GET /notifications/unread-count` • `PUT /notifications/:id/read` • `PUT /notifications/read-all` |

ملاحظات مهمة للعقد (Contract):
- `parts` مصفوفة كائنات: `[{"partNumber": 30}]` — `partName` يُملأ تلقائياً بأسماء الأجزاء.
- التقديرات بالإنجليزية في الـ API: `excellent | very_good | good | acceptable | fail` — التطبيق يعرضها بالعربية.
- `scheduledTime` بصيغة `HH:MM` و`scheduledDate` تاريخ ISO.
- كل الموارد معزولة بدار المستخدم تلقائياً — لا وصول عبر الدور.

## 📁 هيكل المشروع

```
Sh5eApp/
├── backend/                 # Node.js API (اختبارات في tests/)
│   ├── src/{config,controllers,middlewares,models,routes,utils}
│   └── Dockerfile
├── mobile/                  # تطبيق Flutter
│   ├── lib/{models,providers,screens,services,utils,widgets}
│   ├── android/             # جاهز للبناء (release signing عبر key.properties)
│   └── assets/fonts/        # خط Cairo مضمّن
├── docker-compose.yml       # تشغيل محلي كامل (API + Mongo replica set)
├── DEPLOYMENT.md            # دليل النشر (Atlas, Render, Firebase, Twilio)
├── STORE_LAUNCH.md          # دليل Google Play وApp Store خطوة بخطوة
├── PRIVACY_POLICY.md        # سياسة الخصوصية (مطلوبة للمتاجر)
└── DEVELOPMENT_PLAN.md      # خطة التطوير والمراجعة الشاملة
```

## 🔐 الأمان

- OTP مجزأ بـ SHA-256 مع salt ومقارنة constant-time، بحد 5 محاولات
- الأدوار لا تُقبل من العميل أبداً — تُسند من إدارة الدار فقط
- Refresh Token Rotation مع تتبع IP وإبطال فوري
- فهارس فريدة جزئية تمنع تعارض الحجوزات حتى مع الطلبات المتزامنة
- Helmet + Rate Limiting + تعقيم NoSQL Injection + CORS whitelist
- الخادم يرفض الإقلاع بـ JWT_SECRET افتراضي أو ضعيف

## 👨‍💻 المطور

**RafatBAhmad**

---

**بارك الله فيكم ووفقكم لحفظ كتابه الكريم** 🌙

</div>
