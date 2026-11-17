# البناءُ والرفعُ بيدك — بلا GitHub Actions

<div dir="rtl">

هذا الطريقُ لا يمرُّ بـActions أصلاً: تبني على جهازك وترفع من Play
Console. لا دقائقَ تُحسَب ولا فاتورةَ تُدفَع.

**ومقصودُه نسخةُ `1.13.0 (48)`**، والمتجرُ على `47 (1.12.0)`. ورقمُ
البناءِ يُقرأ من `mobile/pubspec.yaml` وحدَه — لا يُكتَب في موضعٍ آخر،
فلا يُعدَّل في مكانين.

---

## ٠) المفتاح — قبل كلِّ شيء

**لا تبدأ قبل أن تتأكّد أنّ ملفَّ المفتاح عندك.** فالنسخةُ الجديدةُ
يجب أن تُوقَّع بـ**نفس** المفتاحِ الذي وُقِّعت به ٤٦، وإلّا ردَّها Play
ولم يُفِد تكرارُ الرفع.

والمفتاحُ عندك في موضعين: ملفُّ `.jks` على جهازك (أو نسختُه
الاحتياطية)، وسِرٌّ في GitHub باسم `ANDROID_KEYSTORE_BASE64`.
**وأسرارُ GitHub لا تُقرأ بعد كتابتها** — تُكتَب ولا تُستخرَج. فإن لم
يكن الملفُّ عندك فالسِّرُّ لا يُنجيك.

ابحث عنه:

```bash
# في جهازك كلِّه — اسمُه في التوثيق sh5e-upload-key.jks
find ~ -name '*.jks' 2>/dev/null
```

**وإن لم تجده فالبابُ ليس مسدوداً**: مع «توقيع تطبيقات Play» (وهو
الافتراضيُّ لما نُشر بعد ٢٠٢١) يملك Google مفتاحَ التوقيعِ النهائيَّ،
ومفتاحُك هذا مفتاحُ **رفعٍ** لا غير — فيُستبدَل:

> Play Console ← تطبيقُك ← **Test and release** ← **App integrity** ←
> **App signing** ← «Request upload key reset»

ويأخذ يوماً أو يومين. وبعدها تُنشئ مفتاحاً جديداً وترفعه إليهم. **وما
دمتَ لم تُستبدِله فلا تُنشئ مفتاحاً جديداً وتبنِ به** — سيُرفَض.

وإذا وجدتَ الملفَّ: **خُذ له نسخةً احتياطيةً الآن** في موضعٍ لا يضيع
(مدير كلمات سرٍّ، أو قرصٌ خارجيّ). فضياعُه مرّةً أخرى يعيدك إلى
الانتظار.

---

## ١) الأدوات

| الأداة | الشرط | الفحص |
|---|---|---|
| Flutter | **٣٫٤٧٫٨ بعينها** — لا `stable` العائمة (انظر تحت) | `flutter --version` |
| Java | **١٧** (`sourceCompatibility`/`jvmTarget` مثبَّتان عليها؛ والأحدثُ قد يردّه مكوّنُ أندرويد) | `java -version` |
| Android SDK | المنصّةُ **٣٦** (`compileSdk = 36`) | `flutter doctor -v` |
| Python | لحارسِ نصِّ المتجر | `python3 --version` |

```bash
flutter doctor -v     # ويُصلَح ما يُشكى منه قبل البناء
```

> **ولمَ يُثبَّت الإصدار؟** لأنّ `stable` تتقدّم من نفسها فيتبدّل
> المترجِمُ بلا تبديلٍ في الشيفرة. وقد وقع: بُني ٤٧ بـ3.47.8، ثمّ صارت
> القناةُ 3.50.0 فسقط بناءُ ٤٨ بـ«Gradle 8.14.3 أدنى من ٩٫٣٫١» — ولم
> يُمَسّ سطرٌ من المشروع. والقوالبُ مثبَّتةٌ عليها، فليكن جهازُك مثلَها:
>
> ```bash
> flutter --version            # ينبغي: 3.47.8
> # وإن خالف:
> cd "$(dirname "$(which flutter)")/.." && git checkout 3.47.8 && flutter --version
> ```
>
> ورفعُ الأرضية (Gradle 9 وAGP 9 وKotlin 2.4) نقلةٌ كبرى تُجرَّب في
> طلبٍ مستقلٍّ، لا في ليلة إصدار.

وإن نقصت المنصّةُ ٣٦: `sdkmanager "platforms;android-36"` ثمّ
`flutter doctor --android-licenses`.

---

## ٢) الشيفرةُ من `main`

```bash
cd /path/to/Sh5eApp
git checkout main
git pull origin main
grep '^version:' mobile/pubspec.yaml     # ينبغي: version: 1.13.0+48
```

**فإن لم يُرجِع `1.13.0+48` فتوقّف** — فأنت على شيفرةٍ غيرِ التي هُيِّئت.

---

## ٣) التوقيع — ملفّان لا يُودَعان في git

ضع المفتاحَ في موضعه بهذا الاسم بعينه:

```bash
cp /path/to/sh5e-upload-key.jks mobile/android/app/upload-keystore.jks
```

ثمّ اكتب `mobile/android/key.properties`:

```properties
storePassword=كلمةُ سرِّ المخزن
keyPassword=كلمةُ سرِّ المفتاح
keyAlias=اسمُ المفتاح
storeFile=upload-keystore.jks
```

> `storeFile` يُقرأ **نسبةً إلى `mobile/android/app/`** لا إلى جذر
> المستودع، فالاسمُ المجرَّدُ هو الصحيح.

**والملفّانِ مُهمَلانِ في `.gitignore`** (`*.jks` و`key.properties`) فلا
يُرفَعان سهواً. وتحقّق على كلّ حال:

```bash
git status --short      # ينبغي ألّا يَظهرا
```

> **وإن غاب `key.properties` وقعت الطامّة الصامتة**: Gradle يرجع إلى
> **توقيع debug** ولا يسقط البناء — فيخرج AAB يرفضه Play بلا بيانٍ
> مفهوم. ولذلك يُفحَص التوقيعُ في الخطوة ٦ قبل الرفع.

---

## ٤) الفحوصُ قبل البناء

وهي نفسُها التي كان يُجريها القالبُ. **لا تتجاوزها**: هي التي تكشف
العطبَ قبل أن يراه الناس.

```bash
cd mobile
flutter pub get
flutter analyze --no-fatal-infos
flutter test
dart run flutter_launcher_icons       # الأيقونةُ من assets/icons/app_icon.png
cd ..
python3 scripts/check_whatsnew.py     # ينبغي: 392 محرفاً من 500
```

---

## ٥) البناء

```bash
cd mobile
flutter build appbundle --release
```

ولا تُمرَّر `--build-name`: الاسمُ والرقمُ يُقرآن من `pubspec.yaml`
(`1.13.0+48`). ويأخذ البناءُ من خمسِ دقائقَ إلى عشرين على حسب جهازك.

والناتجان:

| الملفّ | الموضع |
|---|---|
| حزمةُ الرفع | `mobile/build/app/outputs/bundle/release/app-release.aab` |
| خريطةُ R8 | `mobile/build/app/outputs/mapping/release/mapping.txt` |

**والخريطةُ ليست زائدة**: بها تُقرأ تقاريرُ الأعطالِ بأسمائها الحقيقية.
وبلا رفعها تبقى كما رأيناها في Play Console — «BitmapFactory في الصفّ
`w.W.a`»: يُعرَف أنّ ثمّة عطباً ولا يُعرَف أين.

---

## ٦) تحقّقْ من الناتجِ قبل أن ترفعه

رفعةٌ مردودةٌ تكلّف وقتاً وتُربك. **والفحصُ الذي يُعتدُّ به واحد: بصمةُ
المُوقِّع.**

```bash
cd mobile/build/app/outputs/bundle/release
keytool -printcert -jarfile app-release.aab | grep -i 'SHA1\|SHA-1'
```

وقابِل بصمةَ SHA-1 بالتي في:

> Play Console ← **App integrity** ← **App signing** ← «Upload key
> certificate»

**فإن لم تتطابقا فلا ترفع**: إمّا المفتاحُ غيرُ الصحيح، وإمّا
`key.properties` لم يُقرأ فوُقِّع بـdebug. راجع الخطوة ٣.

أمّا رقمُ البناءِ فلا يحتاج فحصاً ههنا: Play Console يُظهره عند الرفع
ويرفض رقماً مرفوعاً من قبلُ — فإن قال «٤٧» فقد قُرئ `pubspec.yaml` على
وجهه. (ولمن أراد قراءتَه قبل ذلك فبـ`bundletool dump manifest
--bundle app-release.aab`.)

---

## ٧) الرفعُ من Play Console

> Play Console ← تطبيقُك ← **Test and release** ← **Releases**

**وابدأ بـ«Internal testing» لا بالإنتاج.** فهي رفعةٌ على جهازك أنت،
تُثبِّت النسخةَ وتُجرِّبها قبل أن تصل إلى دارٍ تعمل. وهذا ما كان يفعله
القالبُ: دفعُ الوسمِ كان يرفع إلى `internal` لا إلى الإنتاج.

١. **Create new release**.
٢. **Upload** حزمةَ `app-release.aab`.
٣. وإذا طلب «deobfuscation file» ارفع `mapping.txt`. (وإن لم يطلب:
   **App bundle explorer** ← النسخةُ ← **Downloads** ← ارفعها هناك.)
٤. **«ما الجديد»** — وهذا موضعُ سهوٍ: الرفعُ اليدويُّ **لا يقرأ** ملفَّ
   المستودع، فانسخ نصَّه بيدك إلى لغة **العربية (ar)**:

   ```bash
   cat distribution/whatsnew/whatsnew-ar
   ```

   وهو ٣٩٢ محرفاً من ٥٠٠ — فلا تَزِد عليه سطراً، يرفضه المتجر.
٥. **Review release** ← **Start rollout**.
٦. جرِّبها على جهازك من رابط المجرِّبين الداخليِّين.

**ثمّ الإنتاج** — بعد أن تطمئنّ:

> **Production** ← Create new release ← **Add from library** (تختار
> حزمةَ ٤٧ نفسَها، لا تبنيها ثانية) ← ونصُّ «ما الجديد» ينتقل معها.

وفي الطرح: **Staged rollout** بـ**٢٠٪** — وهو ما كان القالبُ يفعله
(`user_fraction: 0.2`). فإن ظهر عطبٌ أوقفتَه وقد رآه خُمسُ الناس لا
كلُّهم. ثمّ ترفع النسبةَ تدريجاً إلى ١٠٠٪.

والمراجعةُ تأخذ ساعاتٍ إلى يومين.

---

## ٨) وبعد أن تظهر في المتجرِ فعلاً — لا قبلَه

في لوحةِ المنصّة:

| الحقل | القيمة |
|---|---|
| `appRelease.versionName` | `1.13.0` |
| `appRelease.androidBuild` | **48** |
| `appRelease.notes` | انقله عن `whatsnew-ar` (حدُّه ٦٠٠) |

**ولا تَرفعها قبل الظهور**: هذه الأرقامُ هي التي تُنبِّه المستخدمين إلى
وجودِ تحديث — فلو سبقت النشرَ أُمِروا بتحديثٍ لا وجودَ له.

و`iosBuild` يبقى على حاله حتى تُنشَر نسخةُ iOS.

---

## ٩) iOS

**يحتاج جهاز macOS وXcode** — لا يُبنى على Linux ولا على Windows بحال.
فإن لم يكن عندك mac فلا طريقَ يدويّ هنا؛ تبقى نسخةُ iOS على ٤٦ حتى
يعود Actions أو يتوفّر جهاز.

وعلى mac:

```bash
cd mobile
flutter pub get
flutter analyze --no-fatal-infos && flutter test
flutter build ipa --release
```

ثمّ يُرفَع `build/ios/ipa/*.ipa` بتطبيق **Transporter** (من Mac App
Store) أو:

```bash
xcrun altool --upload-app -f build/ios/ipa/*.ipa -t ios \
  --apiKey "$KEY_ID" --apiIssuer "$ISSUER_ID"
```

ويحتاج شهادةَ التوزيع وملفَّ التهيئة (provisioning profile) ومفتاحَ App
Store Connect — وهي أصولُ الأسرارِ الستّةِ المذكورةِ في
[`RELEASE_SETUP.md`](RELEASE_SETUP.md).

**وقبل مراجعةِ آبل، أمرانِ يردّان النسخة:**

- **`NSFaceIDUsageDescription`** إذنٌ جديدٌ في هذه النسخة — ويُعلَّل في
  وصفِ المراجعةِ صريحاً، وإلّا سُئل عنه فتأخّرت.
- **زرُّ «شيخي AI» يفتح واتساب** — وعليه مأخذُ Guideline 3.1.1 (الشراءُ
  أو التواصلُ خارجَ التطبيق). فيُبيَّن في ملاحظاتِ المراجعةِ أنّه تواصلٌ
  مع إدارة الدار لا قناةُ شراء.

---

## ١٠) وإن أردتَ أن يرجع الفحصُ الآليُّ بلا دفع

وهذا الطريقُ اليدويُّ مَخرجٌ لا مُقام: يبني ما تبنيه بيدك، ويَفوت ما
تنسى.

**١) الدقائقُ المجّانيةُ ترجع من نفسها** مع أوّلِ شهرٍ فاتوريٍّ جديد.
وقد نزلت النَّفَقةُ في الطلب #137 نحوَ ٦٠–٧٠٪ (إلغاءُ الشوطِ المتجاوَز،
وبناءُ الـAPK عند الدمجِ وحدَه، وتخطّي خطواتِ التطبيقِ لتعديلِ الخادم)
— فالحصّةُ المجّانيةُ بعدها أوسعُ ممّا كانت تكفي.

> وانظر في: **Settings ← Billing and licensing ← Spending limits** —
> فإن كان الحدُّ صفراً فذلك سببُ `startup_failure` الذي يُسقط كلَّ شوطٍ
> الآن، ورفعُه لا يكلّف شيئاً ما بقيت تحت الحصّةِ المجّانية.

**٢) أو مُشغِّلٌ على جهازك** — وهو مجّانيٌّ بلا حدٍّ للمستودعاتِ الخاصّة:

> Settings ← Actions ← Runners ← **New self-hosted runner**

ثمّ يُبدَّل `runs-on: ubuntu-latest` بـ`runs-on: self-hosted` في
`ci.yml`. وشرطُه أن يكون جهازُك مُشغَّلاً وقتَ الفحص.

</div>
