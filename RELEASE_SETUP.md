# دليل النشر التلقائي عبر GitHub Actions — المتاجر

<div dir="rtl">

هذا الدليل يشرح كيفية تجهيز الأسرار (Secrets) في GitHub لتفعيل النشر التلقائي للتطبيق على **Google Play** و**App Store** عبر الـ workflows الجاهزة:

- `.github/workflows/release-android.yml` → يبني ويرفع على Google Play
- `.github/workflows/release-ios.yml` → يبني ويرفع على TestFlight

> **وإن تعذّر Actions** — نفدت الدقائقُ المجّانية، أو بُلغ حدُّ
> الإنفاق فصار كلُّ شوطٍ `startup_failure` — فالطريقُ اليدويُّ في
> [`MANUAL_RELEASE.md`](MANUAL_RELEASE.md): تبني على جهازك وترفع من Play
> Console، بلا دقيقةٍ تُحسَب. وفيه أيضاً كيف يرجع الفحصُ الآليُّ بلا دفع.

## كيف يُطلق النشر؟

**بوسم إصدار** (الطريقة الموصى بها للتجربة والـ TestFlight):
```bash
git tag v1.0.0          # يجب أن يكون بصيغة vX.Y.Z أرقاماً فقط
git push origin v1.0.0
```
أو **يدوياً** من تبويب **Actions** في GitHub → اختر الـ workflow → **Run workflow** (يتيح اختيار مسار Play).

> ⚠️ **مهم:** دفع وسم يرفع دائماً على مسار **`internal`** في Google Play (الأكثر أماناً). **للنشر على production** استخدم التشغيل اليدوي (**Run workflow**) واختر `track = production` — عندها يُرفع تدريجياً بالنسبة المحددة. هذا مقصود لمنع وصول رفعة للمستخدمين النهائيين بمجرد وسم.
>
> صيغة الوسم يجب أن تكون `vX.Y.Z` أرقاماً فقط (مثل `v1.2.0`) — الوسوم مثل `v1.2-rc1` تُرفض تلقائياً لأن المتجرين لا يقبلان قيم إصدار غير رقمية.

> رقم البناء (versionCode / build number) يتزايد تلقائياً مع كل تشغيل عبر `github.run_number`، واسم الإصدار (versionName) يُشتق من الوسم (`v1.2.0` → `1.2.0`)، فلا حاجة لتعديل يدوي.

**أمان الإصدار المُدمج في الـ workflows:**
- تُشغَّل `flutter analyze` و`flutter test` قبل أي بناء أو رفع — لا يصل للمتجر إصدار يفشل الفحوص.
- مسار **production** يُرفع **تدريجياً** (staged rollout) بنسبة افتراضية 20% من المستخدمين (قابلة للضبط عبر مدخل `user_fraction` عند التشغيل اليدوي)، بينما المسارات التجريبية (internal/alpha/beta) تُرفع كاملة فوراً.
- تحقق مبكر من وجود كل الأسرار المطلوبة برسالة خطأ واضحة، ومجموعة `concurrency` تمنع تداخل رفعتين.

---

## أين تُضاف الأسرار؟

GitHub → المستودع → **Settings → Secrets and variables → Actions → New repository secret**

---

## 1️⃣ أسرار Android (Google Play)

### أ. مفتاح التوقيع (Upload Keystore)

أنشئه مرة واحدة على جهازك (احفظه في مكان آمن جداً — فقدانه يمنع التحديثات لاحقاً):
```bash
keytool -genkey -v -keystore sh5e-upload-key.jks \
  -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```
ثم حوّله إلى base64 لوضعه في السر:
```bash
base64 -w0 sh5e-upload-key.jks   # على Linux
base64 sh5e-upload-key.jks | tr -d '\n'   # على macOS
```

| السر | القيمة |
|------|--------|
| `ANDROID_KEYSTORE_BASE64` | ناتج الأمر أعلاه (base64 للـ .jks) |
| `ANDROID_KEYSTORE_PASSWORD` | كلمة سر المخزن |
| `ANDROID_KEY_PASSWORD` | كلمة سر المفتاح |
| `ANDROID_KEY_ALIAS` | `upload` |

### ب. حساب خدمة Google Play (للرفع الآلي)

1. في [Google Play Console](https://play.google.com/console) → **Setup → API access**.
2. أنشئ/اربط مشروع Google Cloud، ثم أنشئ **Service Account** ومنحه دور **Release Manager**.
3. نزّل مفتاح JSON للحساب.

| السر | القيمة |
|------|--------|
| `PLAY_SERVICE_ACCOUNT_JSON` | محتوى ملف JSON كاملاً |

> ⚠️ **أول رفعة لتطبيق جديد يجب أن تتم يدوياً مرة واحدة** من Play Console (لإنشاء القائمة وتسجيل معرف الحزمة `com.shi5i.app`). بعدها تعمل كل الرفعات تلقائياً عبر الـ workflow.

---

## 2️⃣ أسرار iOS (App Store / TestFlight)

> يتطلب عضوية **Apple Developer Program** ($99/سنة) ومجلد `mobile/ios` مولّداً ومُلتزماً (يُنشأ على Mac — انظر أسفل).

### أ. شهادة التوزيع (Distribution Certificate)

من Xcode أو حساب Apple Developer أنشئ **Apple Distribution certificate**، صدّرها كـ `.p12`، ثم:
```bash
base64 -i dist-cert.p12 | tr -d '\n'
```

| السر | القيمة |
|------|--------|
| `IOS_DIST_CERT_P12` | base64 لملف .p12 |
| `IOS_DIST_CERT_PASSWORD` | كلمة سر تصدير الـ .p12 |

### ب. ملف التزويد (Provisioning Profile)

أنشئ **App Store provisioning profile** لمعرف `com.shi5i.app`، نزّله (`.mobileprovision`)، ثم:
```bash
base64 -i sh5e.mobileprovision | tr -d '\n'
```

| السر | القيمة |
|------|--------|
| `IOS_PROVISIONING_PROFILE` | base64 للملف |
| `IOS_PROVISIONING_PROFILE_NAME` | **اسم** ملف التزويد كما يظهر في حساب Apple Developer (للتوقيع اليدوي) |
| `IOS_EXPORT_TEAM_ID` | معرف الفريق (Team ID) من حساب Apple Developer |

### ج. مفتاح App Store Connect API (للرفع)

في [App Store Connect](https://appstoreconnect.apple.com) → **Users and Access → Integrations → App Store Connect API** → أنشئ مفتاحاً بدور **App Manager**، نزّل ملف `.p8`.

| السر | القيمة |
|------|--------|
| `APPSTORE_ISSUER_ID` | Issuer ID (أعلى الصفحة) |
| `APPSTORE_KEY_ID` | Key ID للمفتاح |
| `APPSTORE_PRIVATE_KEY` | محتوى ملف `.p8` كاملاً |

### د. ملف فايربيس — **مطلوب، لا اختياريّ**

| السر | القيمة |
|------|--------|
| `GOOGLE_SERVICE_INFO_PLIST` | محتوى `GoogleService-Info.plist` كاملاً — **نصّاً كما هو، لا base64** |

تنزّله من [Firebase Console](https://console.firebase.google.com) ← إعدادات المشروع ← تطبيق iOS ذو المعرّف `com.shi5i.app`.

**ولِمَ كان مطلوباً ههنا واختيارياً في أندرويد؟** لأنّ `GoogleService-Info.plist` **مُسجَّلٌ في مشروع Xcode** ضمن مرحلة الموارد (`project.pbxproj`)، ومُستثنىً من المستودع في `mobile/.gitignore`. فغيابُه ليس «بلا إشعارات» بل **سقوطُ البناء**:

```
error: Build input file cannot be found: 'GoogleService-Info.plist'
```

وهو خطأٌ يقع في آخر البناء، بعد ربع ساعةٍ على آلة macOS مدفوعة، ولا يدلّ على سرٍّ ناقص. فيُتحقَّق منه في الدقيقة الأولى، ويُتحقَّق كذلك من أنّه plist صالحٌ وأنّ `BUNDLE_ID` فيه `com.shi5i.app` — فملفُّ مشروعٍ آخر يمرّ على البناء ولا يُعرَف فسادُه إلّا على الجهاز.

### مجلد iOS

**مُلتزَمٌ في المستودع منذ الآن** (`mobile/ios`) — فلا حاجةَ إلى توليده. وإنّما يُولَّد مرّةً على Mac بـ:

```bash
cd mobile && flutter create --org com.shi5i --project-name sh5eapp --platforms ios .
```

---

## 2️⃣-ب تحضير أسرار iOS **بلا جهاز Mac**

المعروفُ أنّ الشهادةَ تُصدَّر من Keychain Access، وهو على Mac وحدَه. **وليس بلازم**: الذي يفعله Keychain هو توليدُ مفتاحٍ خاصٍّ وطلبِ توقيع (CSR)، و`openssl` يفعله على أيّ نظام. وما بعده صفحاتُ وِبٍّ عند آبل.

### ١) مفتاحٌ خاصٌّ وطلبُ توقيع

```bash
openssl genrsa -out ios_dist.key 2048
openssl req -new -key ios_dist.key -out ios_dist.csr \
  -subj "/emailAddress=بريدك@مثال.com/CN=Sh5e Distribution/C=PS"
```

**واحتفظ بـ`ios_dist.key`**: بدونه الشهادةُ المُصدَّرةُ ورقٌ لا يُوقِّع، ولا سبيلَ إلى استخراجه من الشهادة.

### ٢) الشهادة من موقع آبل

[developer.apple.com/account/resources/certificates](https://developer.apple.com/account/resources/certificates) ← `+` ← **Apple Distribution** ← ارفع `ios_dist.csr` ← نزّل `distribution.cer`.

### ٣) جمعُهما في `.p12`

```bash
openssl x509 -in distribution.cer -inform DER -out ios_dist.pem -outform PEM
openssl pkcs12 -export -legacy -inkey ios_dist.key -in ios_dist.pem \
  -out ios_dist.p12 -name "Apple Distribution" -passout pass:كلمة-سرّ-تختارها
base64 -w0 ios_dist.p12 > ios_dist.p12.b64   # على macOS: base64 -i ios_dist.p12 | tr -d '\n'
```

و`-legacy` مقصودٌ: OpenSSL 3 يُعمّي الملفَّ بخوارزميةٍ قد لا يقبلها `security import` على آلة البناء، فيسقط الاستيرادُ بـ`MAC verification failed` وكلمةُ السرّ صحيحة.

### ٤) معرّف التطبيق وملفُّ التزويد

- **Identifiers** ← `com.shi5i.app` ← **فعّل Push Notifications**.
- **Profiles** ← `+` ← **App Store Connect** ← اختر المعرّفَ والشهادةَ ← سمِّه ← نزّل `.mobileprovision`.

```bash
base64 -w0 sh5e.mobileprovision
```

> **والترتيبُ ملزِم**: ملفُّ التزويد **لقطةٌ** تُؤخَذ يومَ يُولَّد. فإن فعّلتَ الإشعاراتِ بعده لم تدخل فيه، وبقي يُوقِّع ويُبنى ويُنشَر بلا شكوى — ثمّ لا يصل إشعارٌ أبداً. ولهذا يقف سيرُ العمل عند ملفٍّ لا يحمل `aps-environment=production`.

واسمُ الملفِّ الذي سمّيتَه هو `IOS_PROVISIONING_PROFILE_NAME`، و`Team ID` في أعلى يمين صفحة الحساب.

### ٥) مفتاح App Store Connect

[appstoreconnect.apple.com](https://appstoreconnect.apple.com) ← **Users and Access** ← **Integrations** ← **App Store Connect API** ← `+` ← دور **App Manager** ← نزّل `.p8`.

**ويُنزَّل مرّةً واحدةً لا تتكرّر.** ومنه `Key ID` و`Issuer ID`.

### ٦) والتطبيقُ يُنشَأ في App Store Connect أوّلاً

قبل أوّل رفعةٍ إلى TestFlight لا بدّ من وجود التطبيق بالمعرّف `com.shi5i.app` في **My Apps** — وإلّا رُدّت الرفعةُ ولو صحّ كلُّ سرّ.

---

## 3️⃣ أسرار مشتركة (اختيارية)

| السر | الغرض |
|------|-------|
| `PROD_API_URL` | عنوان الـ API للإنتاج (يُكتب في `.env` أثناء البناء). مثال: `https://xxx.up.railway.app/api` |
| `GOOGLE_SERVICES_JSON` | محتوى `google-services.json` لتفعيل إشعارات FCM على Android |

> يُفعَّل Google Services plugin تلقائياً بمجرد وجود `google-services.json` في `mobile/android/app/` (سواء أضفته محلياً أو ولّده الـ workflow من سرّ `GOOGLE_SERVICES_JSON`) — لا حاجة لأي تعديل يدوي في ملفّات gradle.

---

## ملخص التحقق قبل أول إصدار

- [ ] كل أسرار Android الأربعة + `PLAY_SERVICE_ACCOUNT_JSON` مضبوطة
- [ ] تم رفع أول AAB يدوياً على Play Console مرة واحدة
- [ ] (لـ iOS) أسرار iOS الثمانية + `GOOGLE_SERVICE_INFO_PLIST` مضبوطة (مجلد `mobile/ios` مُلتزمٌ أصلاً)
- [ ] (لـ iOS) التطبيق مُنشأٌ في App Store Connect بالمعرّف `com.shi5i.app`
- [ ] `PROD_API_URL` يشير لخادم Railway العامل
- [ ] دفع وسم `v1.0.0` أو تشغيل الـ workflow يدوياً

بعدها كل `git tag vX.Y.Z && git push origin vX.Y.Z` يبني وينشر تلقائياً على مسار internal / TestFlight. 🚀

---

## في كل إصدار

### قبل الوسم

- [ ] رفع `version:` في `mobile/pubspec.yaml` — **الاسم ورقم البناء معاً**.
      منه يُؤخذ `versionCode` في أندرويد ورقمُ بناء آبل، واسمُ النسخة
      يُشتقّ من الوسم نفسه (`v1.12.0` ← `1.12.0`).
- [ ] تحديث `distribution/whatsnew/whatsnew-ar` — وهو أوّل ما يقرؤه صاحبُ
      النسخة القديمة. وحدُّه خمسمئة محرف، يحرسه `scripts/check_whatsnew.py`
      في كل طلب وقبل بناء الـ AAB.
- [ ] باب جديد في `CHANGELOG.md` بالنسخة ورقم بنائها.

### بعد ظهور النسخة في المتجر

- [ ] **رفع رقم البناء المنشور في إعدادات المنصّة** من شاشة الإدارة:
      `appRelease.androidBuild` و`iosBuild`.

      وهذه خطوةٌ يدويّةٌ لا يفحصها شيء، وأثرُ نسيانها صامت: التطبيق لا
      يعرف أن نسخةً أحدث نُشرت، فيبقى الناس على القديمة شهوراً —
      يشتكون من عطبٍ أُصلح، ويُسمّعون على واجهةٍ تغيّرت.

      **ورقم البناء هو الحَكَم لا اسم النسخة**: هو الذي يتزايد أبداً ولا
      يُعاد.
- [ ] «ما الجديد» في App Store Connect يُكتب باليد — ملفّ `whatsnew-ar`
      لأندرويد وحده.

---

## تحصين إضافي موصى به (اختياري): تثبيت الإجراءات على SHA

الإجراءات الخارجية التي تتعامل مع أسرار التوقيع الحساسة (`r0adkll/upload-google-play`، `apple-actions/import-codesign-certs`، `apple-actions/upload-testflight-build`) مثبّتة حالياً على وسوم الإصدار الرئيسية (`@v1`, `@v3`). للحماية القصوى من احتمال تحريك الوسم upstream، يمكنك تثبيتها على **commit SHA** كامل بعد التحقق منه على GitHub:
```yaml
# بدل:
uses: r0adkll/upload-google-play@v1
# استخدم (استبدل الـ SHA بأحدث نسخة موثّقة من صفحة الإصدارات):
uses: r0adkll/upload-google-play@<full-commit-sha>  # v1.x.x
```
راجع صفحة الإصدارات لكل إجراء، انسخ SHA الوسم الذي تثق به، وثبّته. **يُنصح بشدة بتنفيذ هذا قبل أول إصدار production حقيقي** — فهذه الإجراءات الثلاثة تحديداً تصل إلى keystore التوقيع وشهادات iOS ومفتاح App Store Connect، وهي تكلفة لمرة واحدة لكل إجراء.

</div>
