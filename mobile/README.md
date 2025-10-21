# Flutter Mobile App - تطبيق شيخي

## نظرة عامة

تطبيق Flutter لإدارة دور القرآن الكريم يعمل على Android و iOS.

## التشغيل السريع

```bash
# تثبيت المكتبات
flutter pub get

# تشغيل التطبيق
flutter run

# بناء للإنتاج
flutter build apk    # Android
flutter build ios    # iOS
```

## المميزات المنفذة

### المرحلة الأولى ✅
- تسجيل الدخول بواسطة OTP
- عرض لوحة التحكم
- إدارة التسميعات
- عرض الإشعارات
- الملف الشخصي

## البنية

```
lib/
├── models/           # نماذج البيانات
├── providers/        # State Management (Provider)
├── screens/          # شاشات التطبيق
├── services/         # خدمات API
├── utils/            # أدوات مساعدة (Theme, Constants)
└── main.dart         # نقطة دخول التطبيق
```

## State Management

التطبيق يستخدم Provider لإدارة الحالة:

- **AuthProvider**: إدارة المصادقة والمستخدم
- **RecitationProvider**: إدارة التسميعات
- **NotificationProvider**: إدارة الإشعارات

## الشاشات

### Splash Screen
شاشة البداية التي تتحقق من حالة المستخدم

### Login Screen
- إدخال رقم الهاتف
- إدخال OTP
- التسجيل للمستخدمين الجدد

### Home Screen
- Dashboard (الرئيسية)
- Recitations (التسميعات)
- Schedule (الجدول)
- Statistics (الإحصائيات)

## API Service

```dart
final apiService = ApiService();

// GET Request
await apiService.get('/recitations', requiresAuth: true);

// POST Request
await apiService.post('/auth/login', data, requiresAuth: false);

// PUT Request
await apiService.put('/recitations/123', data, requiresAuth: true);
```

## الثيم والألوان

التطبيق يدعم:
- Light Theme
- Dark Theme
- RTL (للغة العربية)
- خطوط Cairo للنصوص العربية

### الألوان الرئيسية
- Primary: أخضر (#2E7D32)
- Secondary: ذهبي (#FFB300)
- Accent: أزرق (#1976D2)

## التطوير المستقبلي

### المرحلة الثانية 🚧
- شاشات تفصيلية للتسميعات
- جدول زمني تفاعلي
- نظام الإشعارات المتقدم
- التقارير والرسوم البيانية

### المرحلة الثالثة 📝
- المكتبة القرآنية
- نظام المكافآت
- Offline Mode
- مزامنة البيانات

## المتطلبات

- Flutter SDK >= 3.0.0
- Dart SDK >= 3.0.0
- Android SDK (للأندرويد)
- Xcode (للآيفون)

## الاختبار

```bash
flutter test
```

## البناء للإنتاج

### Android
```bash
flutter build apk --release
flutter build appbundle --release
```

### iOS
```bash
flutter build ios --release
```

## الإصدار

الإصدار الحالي: 1.0.0+1
