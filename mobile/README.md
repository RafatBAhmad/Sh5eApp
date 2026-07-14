# تطبيق شيخي — Flutter

<div dir="rtl">

تطبيق إدارة دور القرآن الكريم (Android + iOS). عربي RTL بالكامل بخط Cairo المضمّن.

## التشغيل

```bash
flutter pub get
flutter run          # يتصل تلقائياً بـ http://10.0.2.2:5000 (محاكي Android)
```

لتغيير عنوان الخادم عدّل `API_URL` في ملف `.env`.

## البنية

```
lib/
├── main.dart            # الإقلاع: dotenv, Firebase (اختياري), providers, router
├── router.dart          # go_router مع حراسة الدخول والـ onboarding
├── models/              # user, recitation, group, notification, certificate
├── providers/           # auth, recitation, notification, member, group, certificate, report
├── services/            # api (JWT + auto refresh), secure storage, push, PDF شهادات
├── screens/             # login, onboarding, home (تبويبات حسب الدور), recitations,
│                        # groups + attendance, members, certificates, reports, profile
├── utils/               # theme, constants (تقديرات/أدوار/أجزاء), exceptions
└── widgets/             # مكونات مشتركة
```

## البناء للإنتاج

```bash
flutter build appbundle --release    # Android (يتطلب key.properties — انظر ../STORE_LAUNCH.md)
flutter build ipa --release          # iOS (على macOS بعد flutter create --platforms ios .)
```

## الإشعارات الفورية (اختياري)

يعمل التطبيق بدون Firebase. لتفعيل الإشعارات: أضف `google-services.json` في `android/app/`
وأزل التعليق عن سطري google-services في ملفات gradle — التفاصيل في `../DEPLOYMENT.md`.

## الاختبارات

```bash
flutter analyze && flutter test
```

</div>
