#!/usr/bin/env bash
# فحص سريع لخادم الإنتاج بعد كل نشر: هل المسارات الجديدة موجودة وتعمل؟
#
#   bash scripts/verify-deploy.sh
#   bash scripts/verify-deploy.sh https://my-other-server.example.com
#
# المتوقّع: 401 على المسارات المحمية = المسار موجود ويطلب توثيقاً (سليم).
#           404 = الخادم لم ينشر النسخة الجديدة بعد.

set -u

BASE="${1:-https://sh5eapp-production.up.railway.app}"
FAIL=0

echo "🔎 فحص: $BASE"
echo

check() {
  local path="$1" expected="$2" label="$3"
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 "$BASE$path")
  if [ "$code" = "$expected" ]; then
    printf '  ✅ %-46s %s\n' "$label" "$code"
  else
    printf '  ❌ %-46s %s (المتوقّع %s)\n' "$label" "$code" "$expected"
    FAIL=1
  fi
}

echo "الخادم يعمل:"
check /health 200 "الحالة العامة"

echo
echo "المسارات الجديدة (401 = موجودة وتطلب توثيقاً):"
check /api/chat/directory              401 "دليل المراسلة"
check /api/auth/delete-account/preview 401 "معاينة حذف الحساب"

echo
echo "التوثيق يعمل (401 بلا رمز):"
check /api/groups 401 "الحلقات"
check /api/users  401 "الأعضاء"

echo
if [ "$FAIL" -eq 0 ]; then
  echo "✅ الخادم محدَّث وكل المسارات تستجيب كما هو متوقّع."
else
  echo "⚠️  ظهر 404 على مسار جديد → النشر لم يكتمل."
  echo "    افتح Railway ← Deployments وتأكد أن آخر نشر من main نجح."
fi
exit "$FAIL"
