# إعداد الإشعارات الفورية (Push Notifications)

يشرح هذا الملف لماذا قد تصل الإشعارات **داخل التطبيق فقط** ولا تظهر في
**شريط إشعارات الهاتف** عندما يكون التطبيق مغلقاً أو في الخلفية، وكيفية
إصلاح ذلك نهائياً.

## كيف يعمل النظام

1. التطبيق يسجّل `fcmToken` للجهاز في الخادم بعد تسجيل الدخول.
2. الخادم (Railway) يرسل الإشعار عبر Firebase Cloud Messaging (FCM) مع
   حقل `notification` (title/body) — وهذا ما يجعل نظام Android/iOS يعرض
   الإشعار في الدرج **تلقائياً** حتى والتطبيق مغلق.
3. عند الضغط على الإشعار يفتح التطبيق ويوجّه المستخدم للشاشة المناسبة عبر
   `data.click_action = FLUTTER_NOTIFICATION_CLICK` والبيانات المرفقة.

## السبب الأكثر شيوعاً: الخادم لا يملك مفاتيح Firebase

إذا لم تُضبط مفاتيح Firebase على الخادم فإن `push.js` يعمل بصمت كـ no-op،
فلا يخرج أي إشعار من الخادم — وما يظهر «داخل التطبيق» هو إشعار محلي فقط.

### الحل على Railway

أضف متغيّر البيئة التالي في إعدادات مشروع Railway:

```
FIREBASE_SERVICE_ACCOUNT_JSON = { ... محتوى ملف service account JSON كاملاً ... }
```

للحصول على الملف:
Firebase Console → Project Settings → Service accounts → Generate new
private key → انسخ محتوى الـ JSON كسطر واحد والصقه كقيمة للمتغيّر.

بعد الحفظ أعد نشر الخدمة. في السجلّات يجب أن تظهر:
`Firebase Cloud Messaging initialized`.

## iOS: مطلوب مفتاح APNs

على iOS لا يكفي FCM وحده — يجب ربط Apple Push Notification service:

1. Apple Developer → Keys → أنشئ مفتاح APNs (`.p8`) وفعّل Apple Push
   Notifications service.
2. Firebase Console → Project Settings → Cloud Messaging → Apple app
   configuration → ارفع مفتاح `.p8` مع Key ID و Team ID.
3. في Xcode فعّل **Push Notifications** و **Background Modes → Remote
   notifications** في Signing & Capabilities.
4. تأكد أن `GoogleService-Info.plist` مضاف للمشروع.

بدون هذه الخطوات لن تصل الإشعارات على أجهزة iOS إطلاقاً في الخلفية.

## Android: نقاط التحقق (مضبوطة في المشروع)

- `POST_NOTIFICATIONS` في AndroidManifest (Android 13+) — ✅
- قناة افتراضية `sh5e_default` عبر
  `com.google.firebase.messaging.default_notification_channel_id` — ✅
- `google-services.json` مضاف في `mobile/android/app/` — تحقق منه.

## اختبار سريع

1. سجّل الدخول على جهاز حقيقي (المحاكي قد لا يستقبل FCM).
2. أغلق التطبيق تماماً.
3. أرسل إشعاراً من لوحة المدير أو من Firebase Console → Cloud Messaging →
   Send test message مع الـ token.
4. يجب أن يظهر الإشعار في درج الهاتف، والضغط عليه يفتح الشاشة المطلوبة.
