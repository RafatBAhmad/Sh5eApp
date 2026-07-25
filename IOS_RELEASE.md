# دليل رفع تطبيق شيخي على App Store (iOS)

مرجع دائم لخطوات بناء ورفع نسخة iOS. يفترض أن لديك جهاز **Mac** مع **Xcode** و**CocoaPods**،
وعضوية **Apple Developer Program** مفعّلة.

---

## ملخّص سريع (بعد الإعداد الأول)
```bash
cd mobile
git pull origin main
flutter build ipa --release
# ثم ارفع من Xcode Organizer أو Transporter، أو ادفع وسم v1.0.2 للرفع التلقائي
```

---

## ١. توليد مجلد iOS (مرة واحدة)
```bash
cd mobile
flutter create --org com.shi5i --project-name sh5eapp --platforms ios .
# اضبط معرّف الحزمة إلى com.shi5i.app
sed -i '' 's/com\.shi5i\.sh5eapp/com.shi5i.app/g' ios/Runner.xcodeproj/project.pbxproj
```

## ٢. أذونات الكاميرا والصور (إلزامي — التطبيق يستخدم image_picker)
```bash
/usr/libexec/PlistBuddy -c "Add :NSPhotoLibraryUsageDescription string 'يُستخدم للسماح باختيار صورة الملف الشخصي وشعار الدار'" ios/Runner/Info.plist
/usr/libexec/PlistBuddy -c "Add :NSCameraUsageDescription string 'يُستخدم لالتقاط صورة للملف الشخصي أو شعار الدار'" ios/Runner/Info.plist
```
> إن كان المفتاح موجوداً استبدل `Add` بـ `Set`.

## ٣. أيقونات iOS
في `pubspec.yaml` غيّر `ios: false` إلى `ios: true` تحت `flutter_launcher_icons`، ثم:
```bash
dart run flutter_launcher_icons
```

## ٤. تسجيل معرّف الحزمة في Apple
[developer.apple.com](https://developer.apple.com) → Certificates, Identifiers & Profiles →
Identifiers → **+** → App IDs → App → Bundle ID = `com.shi5i.app` (Explicit) →
فعّل **Push Notifications** → Register.

## ٥. إنشاء سجلّ التطبيق
[appstoreconnect.apple.com](https://appstoreconnect.apple.com) → Apps → **+** → New App:
- Platform: iOS
- Name: شيخي
- Primary Language: Arabic
- Bundle ID: `com.shi5i.app`
- SKU: `sh5eapp` (أي معرّف فريد)

---

## ٦. إشعارات Firebase على iOS (FCM)
1. **Firebase Console** → مشروعك → Add app → **iOS** → Bundle ID = `com.shi5i.app` →
   نزّل **`GoogleService-Info.plist`**.
2. في Xcode: اسحب `GoogleService-Info.plist` إلى مجلد `Runner` (فعّل "Copy items if needed"
   واختر target = Runner).
3. في Xcode → Runner target → **Signing & Capabilities** → **+ Capability** → أضِف:
   - **Push Notifications**
   - **Background Modes** ← فعّل **Remote notifications**.
4. **مفتاح APNs**: [developer.apple.com](https://developer.apple.com) → Keys → **+** →
   فعّل **Apple Push Notifications service (APNs)** → نزّل الملف `.p8` (لن يُنزَّل مرة أخرى).
5. **Firebase Console** → Project Settings → Cloud Messaging → قسم **Apple app configuration** →
   ارفع مفتاح `.p8` مع **Key ID** و**Team ID**. هذا يربط FCM بـ APNs.
6. الكود جاهز في التطبيق (`firebase_messaging`) — يطلب إذن الإشعارات تلقائياً على iOS.

> ملاحظة: إشعارات iOS تعمل فقط على **جهاز حقيقي** (لا المحاكي)، وبعد قبول المستخدم للإذن.

---

## ٧. البناء والرفع اليدوي (الأسهل مع جهاز Mac)
```bash
cd mobile
flutter build ipa --release
```
ثم افتح Xcode:
```bash
open ios/Runner.xcworkspace
```
- اختر **Team** في Signing & Capabilities.
- **Product ▸ Archive** → **Distribute App ▸ App Store Connect ▸ Upload**.
- أو استخدم تطبيق **Transporter** لرفع `build/ios/ipa/*.ipa`.

---

## ٨. الرفع التلقائي عبر GitHub Actions (اختياري)
بعد التزام مجلد `ios/` في `main`، يبني الـ workflow `release-ios.yml` حزمة IPA موقّعة
ويرفعها إلى **TestFlight** تلقائياً عند دفع وسم إصدار:
```bash
git tag v1.0.2       # صيغة vX.Y.Z أرقاماً فقط
git push origin v1.0.2
```

### الأسرار المطلوبة (Settings → Secrets and variables → Actions)
| السر | من أين |
|------|--------|
| `IOS_DIST_CERT_P12` | شهادة Apple Distribution مُصدّرة `.p12` ثم `base64 -i cert.p12 \| tr -d '\n'` |
| `IOS_DIST_CERT_PASSWORD` | كلمة سر تصدير الـ `.p12` |
| `IOS_PROVISIONING_PROFILE` | ملف تزويد App Store لـ `com.shi5i.app` ثم `base64 -i x.mobileprovision \| tr -d '\n'` |
| `IOS_PROVISIONING_PROFILE_NAME` | اسم ملف التزويد كما في بورتال آبل |
| `IOS_EXPORT_TEAM_ID` | Team ID (10 خانات) من حساب Apple Developer |
| `APPSTORE_ISSUER_ID` | App Store Connect → Users and Access → Integrations → App Store Connect API |
| `APPSTORE_KEY_ID` | معرّف مفتاح App Store Connect API |
| `APPSTORE_PRIVATE_KEY` | محتوى ملف `AuthKey_XXXX.p8` (النص كاملاً) |

> الوسم `v1.0.2` يضبط اسم الإصدار تلقائياً، ورقم البناء يُشتق من رقم تشغيل الـ workflow.

---

## ملاحظات
- **رقم الإصدار** الحالي في `pubspec.yaml`: `1.0.2+3`.
- App Store يتطلب أيقونة بلا شفافية (مضبوطة عبر `remove_alpha_ios: true`).
- أول رفعة قد تتطلب ملء بيانات التطبيق (لقطات، وصف، سياسة خصوصية) في App Store Connect قبل الإرسال للمراجعة.
