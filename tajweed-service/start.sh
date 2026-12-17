#!/bin/bash
# المحرّكُ والتطبيقُ معاً في حاوية واحدة.
#
# ومنفذاهما يُفصَلان صراحةً: كلاهما يقرأ `PORT` من البيئة، فلو تُرك
# لأخذا المنفذَ نفسَه وفشل الثاني في صمت.
set -e

PORT="${PORT:-8001}"

HOST=0.0.0.0 PORT=8000 quran-muaalem-engine &
ENGINE_PID=$!

# يموت التطبيقُ إن مات المحرّك، فلا تبقى حاويةٌ تردُّ وهي لا تُحلّل
trap 'kill -TERM "$ENGINE_PID" 2>/dev/null || true' TERM INT

ENGINE_URL="http://127.0.0.1:8000/predict" HOST=0.0.0.0 PORT="$PORT" \
    quran-muaalem-app &
APP_PID=$!

wait -n "$ENGINE_PID" "$APP_PID"
exit $?
