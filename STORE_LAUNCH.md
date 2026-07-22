# دليل النشر على المتاجر — Google Play وApp Store

<div dir="rtl">

## أولاً: Google Play (الإطلاق الأول)

### 1. تجهيز البناء

```bash
cd mobile
flutter pub get
flutter build appbundle --release   # الملف الناتج: build/app/outputs/bundle/release/app-release.aab
```

### 2. توقيع الإصدار (مرة واحدة)

```bash
# توليد مفتاح التوقيع — احفظه في مكان آمن جداً، فقدانه = عدم القدرة على التحديث!
keytool -genkey -v -keystore ~/sh5e-upload-key.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

أنشئ ملف `mobile/android/key.properties` (مُتجاهَل في git تلقائياً):
```properties
storePassword=كلمة سر المخزن
keyPassword=كلمة سر المفتاح
keyAlias=upload
storeFile=/المسار/الكامل/إلى/sh5e-upload-key.jks
```
`app/build.gradle` جاهز ويقرأ هذا الملف تلقائياً.

### 3. حساب المطور والمتجر

1. أنشئ [حساب مطور Google Play](https://play.google.com/console) (رسوم 25$ مرة واحدة).
2. أنشئ تطبيقاً جديداً: الاسم **شيخي**، اللغة العربية، تطبيق مجاني.
3. أكمل **App content**: سياسة الخصوصية (انظر أدناه)، تصريح جمع البيانات (أرقام هواتف وأسماء)، الفئة العمرية، فئة "التعليم".
4. ارفع `app-release.aab` في مسار **Internal testing** أولاً.

### 4. المواد المطلوبة للمتجر

| المادة | المواصفات |
|--------|-----------|
| أيقونة المتجر | 512×512 PNG (استبدل الأيقونة المؤقتة الحالية بتصميم احترافي) |
| Feature graphic | 1024×500 |
| لقطات شاشة | 4-8 لقطات هاتف (اعرض: الدخول، اللوحة، حجز التسميع، الشهادة) |
| الوصف القصير | ≤ 80 حرفاً — مثال: "نظام متكامل لإدارة دور تحفيظ القرآن الكريم" |
| الوصف الكامل | ≤ 4000 حرف بالعربية |
| رابط سياسة الخصوصية | انشر `PRIVACY_POLICY.md` على صفحة عامة (GitHub Pages يكفي) |

> 💡 لاستبدال أيقونة التطبيق: ضع تصميمك في `assets/icons/` واستخدم حزمة `flutter_launcher_icons` لتوليد كل المقاسات.

### 5. خطة الطرح المقترحة

1. **Internal testing** (فوري): أنت وفريقك.
2. **Closed testing** (أسبوعان): دار حقيقية واحدة 10-30 مستخدماً — Google تشترط فترة اختبار مغلق للحسابات الشخصية الجديدة (14 يوماً و12 مختبِراً) قبل الإنتاج.
3. **Production**: بعد استقرار النسخة التجريبية.

---

## ثانياً: App Store (iOS)

> iOS يتطلب جهاز macOS مع Xcode — لا يمكن بناؤه من Windows/Linux.

### 1. توليد مشروع iOS (مرة واحدة على Mac)

```bash
cd mobile
flutter create --org com.shi5i --project-name sh5eapp --platforms ios .
flutter pub get
```

ثم في Xcode (`open ios/Runner.xcworkspace`):
- **Bundle Identifier**: `com.shi5i.app`
- **Display Name**: شيخي
- من **General → Deployment Info**: فعّل **iPhone وiPad** معاً في Supported Destinations، ودعم كل الاتجاهات (Portrait + Landscape) — التطبيق متجاوب ويعمل على مختلف المقاسات.
- من Signing & Capabilities: فعّل **Push Notifications** و**Background Modes → Remote notifications** (للإشعارات).
- أضف `GoogleService-Info.plist` (من Firebase) إلى Runner.

**دعم iPad ومختلف الأجهزة:** التطبيق يستخدم تخطيطاً متجاوباً (`ResponsiveCenter`) يحدّ عرض النماذج ويوسّطها على الشاشات الكبيرة، فيظهر لائقاً على iPad والأجهزة اللوحية دون تمدد. لا حاجة لعمل إضافي — فقط فعّل iPad في Xcode كما أعلاه.

**متطلب Apple (وضع الضيف):** ✅ مُنفّذ — التطبيق يفتح على **شاشة ترحيب تعرض المميزات العامة** (استعراض بصور وشرح) قبل أي تسجيل، ثم يختار المستخدم «تسجيل الدخول» أو «إنشاء حساب». هذا يلبّي إرشادات App Store Review بعدم إجبار المستخدم على التسجيل فور الفتح.

**نصوص الخصوصية في Info.plist** (أضِفها إن طلبها Xcode/المراجعة — التطبيق لا يستخدم الكاميرا/الموقع/جهات الاتصال، لكن للإشعارات):
```xml
<!-- التطبيق يتيح اختيار صورة شخصية/شعار للدار من المعرض (image_picker) -->
<!-- لذا يلزم على iOS نص استخدام مكتبة الصور: -->
<key>NSPhotoLibraryUsageDescription</key>
<string>لاختيار صورة شخصية أو شعار للدار</string>
<!-- إن أضفت مشاركة/حفظ PDF لاحقاً قد تحتاج أيضاً: -->
<!-- <key>NSPhotoLibraryAddUsageDescription</key><string>لحفظ شهادات PDF</string> -->
```

### 2. حساب المطور

- اشترك في [Apple Developer Program](https://developer.apple.com/programs/) (99$/سنة).
- في Firebase: ارفع مفتاح APNs (من Certificates → Keys في حساب Apple) ليعمل FCM على iOS.

### 3. البناء والرفع

```bash
flutter build ipa --release
# ثم ارفع عبر Xcode Organizer أو:
xcrun altool --upload-app -f build/ios/ipa/sh5eapp.ipa --apiKey KEY_ID --apiIssuer ISSUER_ID
```

### 4. App Store Connect

1. أنشئ التطبيق في [App Store Connect](https://appstoreconnect.apple.com) بنفس الـ Bundle ID.
2. المواد: لقطات شاشة (6.7" و6.5" و5.5")، الوصف، الكلمات المفتاحية، رابط سياسة الخصوصية، وتعبئة **App Privacy** (جمع: رقم الهاتف، الاسم — مرتبطة بالهوية، غير مستخدمة للتتبع).
3. **TestFlight** أولاً ثم أرسل للمراجعة.
4. **ملاحظة للمراجعة (App Review Notes):** المراجع يفتح التطبيق فيرى شاشة المميزات دون تسجيل. لتجربة بقية المميزات وفّر له:
   - **حساب تجريبي جاهز** (أنشئه من لوحة المطوّر): رقم هاتف + كلمة سر ثابتة، واذكرهما في ملاحظات المراجعة.
   - أو فعّل **رقم مراجعة خاصاً** يستقبل رمز التحقق. الأول أسهل لأن الدخول أصبح بكلمة سر.

---

## النشر التلقائي عبر GitHub Actions ⚙️

بدل البناء والرفع اليدوي، يحتوي المشروع على workflows جاهزة للنشر الآلي:
- `.github/workflows/release-android.yml` → يبني AAB موقّعاً ويرفعه إلى Google Play
- `.github/workflows/release-ios.yml` → يبني IPA ويرفعه إلى TestFlight

**التفعيل:** اضبط الأسرار في إعدادات المستودع (الدليل الكامل في **[RELEASE_SETUP.md](RELEASE_SETUP.md)**)، ثم:
```bash
git tag v1.0.0 && git push origin v1.0.0
```
أو شغّل الـ workflow يدوياً من تبويب **Actions**. رقم البناء يتزايد تلقائياً مع كل تشغيل.

> تبقى الخطوات التالية يدوية لمرة واحدة: إنشاء قائمة التطبيق في المتجر وأول رفعة على Play، وتوليد مجلد `ios/` على Mac.

---

## ثالثاً: ملاحظات مشتركة

- **رقم الإصدار**: حدّث `version: 1.0.0+1` في `pubspec.yaml` مع كل رفعة (`+N` هو versionCode).
- **الاختبار قبل كل رفعة**: `flutter analyze && flutter test && flutter build appbundle --release`.
- **حساب مراجعة للمتجرين**: أنشئ داراً تجريبية بالبيانات، وأضف رقم هاتف اختباري يمكن للمراجع استخدامه.
- الأيقونة الحالية **مؤقتة** (مولّدة تلقائياً) — استبدلها بتصميم احترافي قبل الإطلاق العام.

</div>
