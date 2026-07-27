# إعداد نظام المحادثات (Firebase)

المحادثات تعمل على **Firestore + Storage** مباشرة من التطبيق (بلا حِمل على Railway).
التوثيق آمن عبر **Custom Token** يُصدره خادم Railway (`POST /api/chat/token`) باستخدام
مفتاح خدمة Firebase نفسه المستخدَم للإشعارات.

## المتطلبات (مرة واحدة على مشروع Firebase)

1. **Firestore**: Firebase Console → Build → **Firestore Database** → Create database
   (Production mode).
2. **Storage**: Build → **Storage** → Get started (للصور والملاحظات الصوتية).
3. **Authentication**: Build → Authentication → Get started
   (لا يلزم تفعيل أي مزوّد — نستخدم Custom Tokens فقط).
4. **قواعد الأمان**: انسخ محتوى `firestore.rules` إلى Firestore → Rules → Publish.
   (قواعد Storage: اترك الافتراضي "المستخدم الموثَّق فقط" أو اضبطها كي تسمح للموثَّقين
   بالقراءة/الكتابة تحت `chats/`.)

## متغيّر الخادم (Railway)

يكفي وجود `FIREBASE_SERVICE_ACCOUNT_JSON` (نفس المستخدَم للإشعارات) — منه تُصدَّر
الرموز المخصّصة. إن لم يكن مضبوطاً، يرد الخادم بأن خدمة المحادثات غير مُهيّأة.

## أذونات المنصّات (للملاحظات الصوتية)

- **iOS** — أضف إلى `mobile/ios/Runner/Info.plist`:
  ```
  /usr/libexec/PlistBuddy -c "Add :NSMicrophoneUsageDescription string 'يُستخدم لتسجيل الملاحظات الصوتية لتسميع الآيات'" ios/Runner/Info.plist
  ```
- **Android** — أضف إلى `mobile/android/app/src/main/AndroidManifest.xml` داخل `<manifest>`:
  ```xml
  <uses-permission android:name="android.permission.RECORD_AUDIO"/>
  ```

## أنواع المحادثات

- **خاصة**: ثنائية بين مستخدمَين (تُنشأ عند فتح محادثة مع عضو).
- **الدار العامة**: كل الأعضاء — ينشئها/يحدّثها المدير بزر «تحديث الغرف».
- **الحلقة**: الشيخ + طلاب حلقته — تُنشأ بزر «تحديث الغرف» (الشيخ أو المدير).
- **مخصّصة**: المدير/المشرف يختار الأعضاء ويسمّي المجموعة.

## الميزات

نص، صور، ملاحظات صوتية، تفاعلات Emoji (ضغط مطوّل)، إيصالات قراءة، بحث،
وضع «الإعلانات فقط» (Read-only)، وكتم أعضاء — كلها من واجهة المحادثة.

## بعد الإعداد

قد يطلب Firestore إنشاء **فهرس مركّب** لأول استعلام (members + lastMessageAt) —
سيظهر رابط في سجلّ التطبيق لإنشائه بضغطة.
