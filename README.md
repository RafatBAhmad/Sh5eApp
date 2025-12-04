# تطبيق شيخي (Sh5eApp)

<div dir="rtl">

## نظام إدارة دور القرآن الكريم

تطبيق شامل لإدارة دور القرآن الكريم يتيح للمشرفين والمشايخ والطلاب إدارة الحلقات القرآنية والتسميعات والشهادات بكفاءة عالية.

---

## 📋 المحتويات

- [المميزات](#المميزات)
- [البنية التقنية](#البنية-التقنية)
- [التثبيت والإعداد](#التثبيت-والإعداد)
- [الاستخدام](#الاستخدام)
- [هيكل المشروع](#هيكل-المشروع)
- [API Documentation](#api-documentation)
- [المساهمة](#المساهمة)

---

## ✨ المميزات

### المرحلة الأولى (MVP) ✅
- ✅ **نظام المصادقة**: تسجيل الدخول عبر رقم الهاتف مع OTP
- ✅ **إدارة الدور**: إنشاء دور القرآن الكريم مع نظام الدعوات
- ✅ **إدارة الحلقات**: تنظيم الحلقات والمجموعات
- ✅ **إدارة الطلاب**: إضافة ومتابعة الطلاب
- ✅ **نظام حجز التسميع**: حجز مواعيد التسميع (جزء واحد أو أكثر)
  - اختيار الشيخ والموعد
  - إشعارات تلقائية للطالب
  - تحديد عدد الأجزاء المراد تسميعها
- ✅ **نظام النتائج**: تسجيل نتائج التسميع مع الدرجات
- ✅ **نظام الشهادات**:
  - طلب تلقائي للشهادة عند النجاح
  - إشعار قسم المطبعة
  - تتبع حالة طباعة الشهادات
- ✅ **لوحة التحكم**: عرض الإحصائيات والبيانات

### المرحلة الثانية 🚧
- 🚧 نظام الإشعارات المتقدم
- 🚧 التقارير والإحصائيات التفصيلية
- 🚧 التواصل مع أولياء الأمور
- 🚧 نظام الحضور والغياب

### المرحلة الثالثة 📝
- 📝 المكتبة القرآنية
- 📝 نظام المكافآت والتحفيز
- 📝 الميزات المتقدمة
- 📝 وضع عدم الاتصال (Offline Mode)

---

## 🛠 البنية التقنية

### Backend
- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: MongoDB + Mongoose
- **Authentication**: JWT + OTP (via Twilio)
- **Security**: bcryptjs, CORS, express-validator

### Frontend (Mobile)
- **Framework**: Flutter
- **State Management**: Provider
- **HTTP Client**: Dio & HTTP
- **Local Storage**: Shared Preferences + Hive
- **UI**: Material Design 3

### الصلاحيات (Roles)
1. **Super Admin** (مدير الدار): صاحب الدار ويملك كافة الصلاحيات
2. **Admin** (مشرف): إدارة الطلاب والحلقات
3. **Teacher** (شيخ): إجراء التسميعات وتسجيل النتائج
4. **Student** (طالب): عرض الجدول والنتائج
5. **Parent** (ولي أمر): متابعة تقدم الأبناء

---

## 📦 التثبيت والإعداد

### متطلبات النظام
- Node.js >= 16.x
- MongoDB >= 5.x
- Flutter >= 3.0
- Twilio Account (للرسائل النصية)

### Backend Setup

```bash
# الانتقال إلى مجلد Backend
cd backend

# تثبيت المكتبات
npm install

# نسخ ملف البيئة
cp .env.example .env

# تعديل ملف .env بالإعدادات الخاصة بك
# MONGODB_URI, JWT_SECRET, TWILIO credentials, etc.

# تشغيل السيرفر (Development)
npm run dev

# تشغيل السيرفر (Production)
npm start
```

### Frontend (Flutter) Setup

```bash
# الانتقال إلى مجلد Mobile
cd mobile

# تثبيت المكتبات
flutter pub get

# تشغيل التطبيق
flutter run

# بناء التطبيق
flutter build apk  # للأندرويد
flutter build ios  # للآيفون
```

### MongoDB Setup

```bash
# تشغيل MongoDB محلياً
mongod --dbpath /path/to/data/directory

# أو استخدام MongoDB Atlas (Cloud)
# قم بإنشاء حساب على https://www.mongodb.com/cloud/atlas
# وأضف URI الاتصال إلى ملف .env
```

---

## 🎯 الاستخدام

### إنشاء دار جديدة

1. قم بتسجيل الدخول عبر رقم الهاتف
2. اختر "إنشاء دار جديدة"
3. أدخل اسم الدار ووصفها
4. سيتم إنشاء رمز دعوة فريد للدار

### دعوة الطلاب

1. شارك رمز الدعوة مع الطلاب
2. يقوم الطالب بالتسجيل وإدخال رمز الدعوة
3. يتم إضافة الطالب تلقائياً للدار

### حجز موعد تسميع

1. المشرف أو المعلم ينتقل إلى صفحة التسميعات
2. يضغط على "حجز موعد جديد"
3. يختار:
   - الطالب
   - الشيخ المتاح
   - التاريخ والوقت
   - **الأجزاء المراد تسميعها** (جزء واحد أو أكثر)
4. يتم إرسال إشعار للطالب تلقائياً

### تسجيل نتيجة التسميع

1. الشيخ يفتح صفحة التسميع
2. يسجل النتيجة:
   - ناجح/راسب
   - الدرجة (ممتاز، جيد جداً، جيد، مقبول)
   - النقاط (0-100)
   - الأخطاء والملاحظات
3. **عند النجاح**:
   - يتم طلب شهادة تلقائياً
   - يُرسل إشعار لقسم المطبعة
   - يمكن لمسؤول المطبعة متابعة طلبات الطباعة

---

## 📁 هيكل المشروع

```
Sh5eApp/
├── backend/
│   ├── src/
│   │   ├── config/
│   │   │   └── database.js          # إعدادات MongoDB
│   │   ├── controllers/
│   │   │   ├── authController.js    # المصادقة والتسجيل
│   │   │   ├── instituteController.js  # إدارة الدور
│   │   │   └── recitationController.js # إدارة التسميعات ⭐
│   │   ├── middlewares/
│   │   │   ├── auth.js              # JWT & Authorization
│   │   │   └── errorHandler.js      # معالجة الأخطاء
│   │   ├── models/
│   │   │   ├── User.js              # نموذج المستخدم
│   │   │   ├── Institute.js         # نموذج الدار
│   │   │   ├── Group.js             # نموذج الحلقة
│   │   │   ├── Recitation.js        # نموذج التسميع ⭐
│   │   │   ├── Certificate.js       # نموذج الشهادة ⭐
│   │   │   ├── Attendance.js        # نموذج الحضور
│   │   │   ├── Notification.js      # نموذج الإشعارات
│   │   │   └── OTP.js               # نموذج OTP
│   │   ├── routes/
│   │   │   ├── authRoutes.js
│   │   │   ├── instituteRoutes.js
│   │   │   └── recitationRoutes.js  ⭐
│   │   ├── utils/
│   │   │   └── sms.js               # خدمة الرسائل النصية
│   │   └── server.js                # نقطة دخول التطبيق
│   ├── .env.example
│   ├── .gitignore
│   └── package.json
│
├── mobile/
│   ├── lib/
│   │   ├── models/
│   │   │   ├── user_model.dart
│   │   │   └── recitation_model.dart ⭐
│   │   ├── providers/
│   │   │   ├── auth_provider.dart
│   │   │   ├── recitation_provider.dart ⭐
│   │   │   └── notification_provider.dart
│   │   ├── screens/
│   │   │   ├── splash_screen.dart
│   │   │   ├── auth/
│   │   │   │   └── login_screen.dart
│   │   │   └── home/
│   │   │       └── home_screen.dart
│   │   ├── services/
│   │   │   └── api_service.dart
│   │   ├── utils/
│   │   │   └── theme.dart
│   │   └── main.dart
│   └── pubspec.yaml
│
└── README.md

⭐ = ميزات نظام حجز التسميع الأساسية
```

---

## 🔌 API Documentation

### Base URL
```
http://localhost:5000/api
```

### Authentication

#### Request OTP
```http
POST /auth/request-otp
Content-Type: application/json

{
  "phoneNumber": "+966501234567"
}
```

#### Verify OTP & Login
```http
POST /auth/verify-otp
Content-Type: application/json

{
  "phoneNumber": "+966501234567",
  "otp": "123456",
  "name": "محمد أحمد",  // للمستخدمين الجدد فقط
  "instituteInviteCode": "ABC123"  // اختياري
}
```

### Recitations (التسميعات) ⭐

#### Create Recitation Booking
```http
POST /recitations
Authorization: Bearer {token}
Content-Type: application/json

{
  "studentId": "60d5ec49f1b2c8b1f8c4e1a1",
  "teacherId": "60d5ec49f1b2c8b1f8c4e1a2",
  "parts": [
    {
      "partNumber": 30,
      "partName": "جزء عم"
    },
    {
      "partNumber": 29,
      "partName": "جزء تبارك"
    }
  ],
  "scheduledDate": "2025-11-01T00:00:00.000Z",
  "scheduledTime": "10:00 AM",
  "notes": "ملاحظات إضافية"
}
```

#### Get All Recitations
```http
GET /recitations?status=scheduled&studentId={id}
Authorization: Bearer {token}
```

#### Update Recitation Result
```http
PUT /recitations/{id}/result
Authorization: Bearer {token}
Content-Type: application/json

{
  "passed": true,
  "grade": "excellent",
  "score": 95,
  "notes": "أداء ممتاز، أحسنت",
  "mistakes": [
    {
      "type": "tajweed",
      "description": "خطأ بسيط في المد"
    }
  ]
}
```

### Institutes

#### Create Institute
```http
POST /institutes
Authorization: Bearer {token}
Content-Type: application/json

{
  "name": "دار النور لتحفيظ القرآن",
  "description": "دار متخصصة في تحفيظ القرآن الكريم"
}
```

#### Get Institute Stats
```http
GET /institutes/{id}/stats
Authorization: Bearer {token}
```

---

## 🔐 الأمان

- ✅ تشفير كلمات المرور باستخدام bcrypt
- ✅ JWT لإدارة الجلسات
- ✅ OTP للتحقق من رقم الهاتف
- ✅ صلاحيات متعددة المستويات (RBAC)
- ✅ التحقق من البيانات على Frontend و Backend
- ✅ CORS محمي
- ✅ HTTPS فقط (في الإنتاج)

---

## 📊 نموذج البيانات

### Recitation Model (نموذج التسميع) ⭐

```javascript
{
  student: ObjectId,           // معرف الطالب
  teacher: ObjectId,           // معرف الشيخ
  supervisor: ObjectId,        // من قام بالحجز
  institute: ObjectId,         // معرف الدار
  group: ObjectId,             // معرف الحلقة

  // الأجزاء المحجوزة (يمكن أن تكون متعددة) ⭐
  parts: [{
    partNumber: Number,        // رقم الجزء (1-30)
    partName: String          // اسم الجزء
  }],

  scheduledDate: Date,         // تاريخ التسميع
  scheduledTime: String,       // وقت التسميع
  status: String,              // scheduled, completed, failed, cancelled

  // النتيجة
  result: {
    passed: Boolean,           // ناجح/راسب
    grade: String,            // excellent, very_good, good, acceptable
    score: Number,            // 0-100
    notes: String,            // ملاحظات الشيخ
    mistakes: [{
      type: String,           // tajweed, memorization, pronunciation
      description: String
    }],
    completedAt: Date
  },

  // الشهادة ⭐
  certificateRequested: Boolean,
  certificateRequestedAt: Date,
  certificateStatus: String,  // requested, printing, printed, delivered

  notes: String
}
```

---

## 🤝 المساهمة

نرحب بالمساهمات! إذا كنت ترغب في المساهمة:

1. Fork المشروع
2. أنشئ فرع للميزة الجديدة (`git checkout -b feature/AmazingFeature`)
3. Commit التغييرات (`git commit -m 'Add some AmazingFeature'`)
4. Push للفرع (`git push origin feature/AmazingFeature`)
5. افتح Pull Request

---

## 📝 الترخيص

هذا المشروع مرخص تحت MIT License

---

## 👨‍💻 المطور

**RafatBAhmad**

---

## 🙏 شكر وتقدير

- Flutter Team
- Node.js Community
- MongoDB
- جميع المساهمين في المشروع

---

## 📞 الدعم

إذا كان لديك أي استفسار أو مشكلة:

- افتح Issue على GitHub
- راسلنا عبر البريد الإلكتروني

---

**بارك الله فيكم ووفقكم لحفظ كتابه الكريم** 🌙

</div>
