# Backend API - تطبيق شيخي

## نظرة عامة

Backend API مبني باستخدام Node.js و Express.js مع MongoDB كقاعدة بيانات.

## التشغيل السريع

```bash
# تثبيت المكتبات
npm install

# نسخ ملف البيئة
cp .env.example .env

# تعديل .env بالإعدادات الخاصة بك

# تشغيل السيرفر
npm run dev  # Development mode
npm start    # Production mode
```

## متغيرات البيئة (.env)

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://localhost:27017/sh5eapp
JWT_SECRET=your_secret_key_change_in_production
JWT_EXPIRE=7d
TWILIO_ACCOUNT_SID=your_twilio_sid
TWILIO_AUTH_TOKEN=your_twilio_token
TWILIO_PHONE_NUMBER=your_twilio_number
```

## API Endpoints

### Authentication
- `POST /api/auth/request-otp` - طلب OTP
- `POST /api/auth/verify-otp` - التحقق من OTP وتسجيل الدخول
- `GET /api/auth/me` - الحصول على بيانات المستخدم الحالي
- `POST /api/auth/logout` - تسجيل الخروج

### Institutes
- `POST /api/institutes` - إنشاء دار جديدة
- `GET /api/institutes/:id` - الحصول على بيانات دار
- `GET /api/institutes/invite/:code` - الحصول على دار بواسطة رمز الدعوة
- `PUT /api/institutes/:id` - تحديث بيانات دار
- `GET /api/institutes/:id/stats` - إحصائيات الدار

### Recitations ⭐
- `POST /api/recitations` - حجز موعد تسميع جديد
- `GET /api/recitations` - الحصول على جميع التسميعات
- `GET /api/recitations/:id` - الحصول على تسميع محدد
- `PUT /api/recitations/:id` - تحديث موعد التسميع
- `PUT /api/recitations/:id/result` - تحديث نتيجة التسميع
- `DELETE /api/recitations/:id` - حذف موعد تسميع

## نماذج البيانات (Models)

### User
- phoneNumber (unique)
- name
- role: super_admin | admin | teacher | student | parent
- institute
- group
- isActive

### Institute
- name
- description
- logo
- inviteCode (unique)
- owner
- settings

### Recitation ⭐
- student
- teacher
- supervisor
- institute
- group
- **parts[]** (الأجزاء المراد تسميعها)
  - partNumber
  - partName
- scheduledDate
- scheduledTime
- status
- result
  - passed
  - grade
  - score
  - notes
  - mistakes[]
- **certificateStatus** (حالة الشهادة)

### Certificate
- student
- institute
- recitation
- certificateNumber
- partsCompleted[]
- status: requested | in_printing | printed | delivered
- printedBy
- printedAt

## Middlewares

### auth.protect
يتحقق من وجود JWT صالح

### auth.authorize(...roles)
يتحقق من صلاحية المستخدم

### auth.checkInstitute
يتحقق من أن المستخدم ينتمي لنفس الدار

## الاختبار

```bash
npm test
```

## الأمان

- JWT للتوثيق
- bcryptjs لتشفير كلمات المرور
- express-validator للتحقق من البيانات
- CORS محمي
- Rate limiting (سيتم إضافته في المرحلة القادمة)
