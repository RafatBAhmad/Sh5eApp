#!/usr/bin/env bash
# تحديث المستودع المحلي من main بأمان.
#
#   bash scripts/update.sh
#
# سببُ وجوده: البناء المحلي يعدّل ملفات مولَّدة متتبَّعة في git
# (project.pbxproj و xcconfig وأيقونات iOS و pubspec.lock)، فيفشل
# `git pull` بـ "local changes would be overwritten" ويبقى المستودع
# على نسخة قديمة — وتُبنى نسخة قديمة دون أن ينتبه أحد.
#
# هذا السكربت يُسقط تلك التعديلات المولَّدة (يُعاد توليدها بـ pod install
# و flutter pub get) ثم يدمج، ثم يطبع الإصدار للتحقق.

set -uo pipefail
cd "$(dirname "$0")/.."

# الملفات التي يُعاد توليدها محلياً — إسقاط تعديلاتها آمن.
# لا نُدرج mobile/ios كاملاً: فيه ملفات تُحرَّر يدوياً (Podfile مثلاً)
# وكان إسقاطها يمحو تعديلات حقيقية بلا إشعار.
GENERATED=(
  mobile/ios/Runner.xcodeproj/project.pbxproj
  mobile/ios/Flutter
  mobile/ios/Podfile.lock
  mobile/ios/Runner/Assets.xcassets
  mobile/pubspec.lock
  mobile/pubspec.yaml
  mobile/android/app/src/main/res
  mobile/android/local.properties
)

echo "🔄 جلب آخر نسخة من main…"
git fetch origin main || { echo "❌ تعذّر الجلب — تحقق من الشبكة"; exit 1; }

DIRTY=$(git status --porcelain -- "${GENERATED[@]}")
if [ -n "$DIRTY" ]; then
  echo
  echo "🧹 إسقاط تعديلات محلية على ملفات مولَّدة:"
  echo "$DIRTY" | sed 's/^/   /'
  git checkout -- "${GENERATED[@]}" 2>/dev/null
fi

# أي تعديل آخر خارج الملفات المولَّدة يوقف العملية — قد يكون عملاً حقيقياً
REMAINING=$(git status --porcelain --untracked-files=no)
if [ -n "$REMAINING" ]; then
  echo
  echo "⚠️  توجد تعديلات محلية خارج الملفات المولَّدة:"
  echo "$REMAINING" | sed 's/^/   /'
  echo "   احفظها (git stash) أو أودعها (git commit) ثم أعد التشغيل."
  exit 1
fi

git checkout main --quiet 2>/dev/null
if ! git merge --ff-only origin/main; then
  echo "❌ تعذّر الدمج السريع — تفرّع محلي. راجعني قبل المتابعة."
  exit 1
fi

echo
echo "✅ المستودع محدَّث:"
echo "   $(git log --oneline -1)"
echo "   $(grep '^version:' mobile/pubspec.yaml)"
# أيقونات التطبيق مُودَعة في المستودع (iOS وأندرويد) بشعار الدار،
# فلا حاجة لتوليدها قبل البناء — نطبع آخر تعديل عليها للاطمئنان.
ICON=mobile/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-1024x1024@1x.png
if [ -f "$ICON" ]; then
  echo "   الأيقونة: $(git log --oneline -1 -- "$ICON")"
fi

echo
echo "لبناء iOS:"
echo "   cd mobile && rm -rf ios/Pods ios/Podfile.lock"
echo "   flutter clean && flutter pub get"
echo "   cd ios && pod install --repo-update && cd .. && xattr -cr ."
echo "   flutter build ipa --release"
