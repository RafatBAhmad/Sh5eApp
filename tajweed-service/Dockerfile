# خدمةُ تصحيح التجويد — «معلّم القرآن» على المعالج بلا بطاقة رسوميات.
#
# قِيسَ قبل كتابة هذا الملفّ، لا خُمِّن: مقطعُ ٥٫٤ ثوانٍ يردُّ في ٢٫٤
# ثانيةٍ من طلب إلى ردّ، والذاكرةُ المستعمَلةُ نحو ٢ غ.ب. فالرسومياتُ
# ليست لازمةً لهذا الحجم من الاستعمال.
FROM python:3.12-slim

# ffmpeg لقراءة ما لم يكن WAV، و libsndfile لـ soundfile
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

# **التورشُ نسخةُ المعالج عمداً**: نسخةُ الرسوميات تزيد الصورةَ نحو
# ٢٫٥ غ.ب من مكتبات CUDA لا تُستعمل هنا أصلاً
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch

# **وتُسرَد الاعتماداتُ ولا تُترَك للحزمة**: حزمةُ `quran-muaalem` تشترط
# `nemo-toolkit[asr]` وهو لنموذج FastConformer وحدَه، ولا يُستورَد أصلاً
# في مسار Wav2Vec2-BERT الذي نستعمله — تُحُقّق من ذلك قبل حذفه. وتركُه
# يضيف غيغاباتٍ إلى الصورة بلا فائدة.
RUN pip install --no-cache-dir \
    diff-match-patch quran-transcript rich transformers \
    fastapi httpx librosa litserve pydantic-settings \
    python-multipart soundfile uvicorn \
    && pip install --no-cache-dir --no-deps quran-muaalem==0.4.6

# **وتُحمَّل الأوزانُ في بناء الصورة لا عند الإقلاع**: ٢٫٣ غ.ب تُسحَب
# من Hugging Face في كلّ إعادة تشغيلٍ تعني دقائقَ صمتٍ بعد كلّ نشرة
ENV HF_HOME=/models
RUN python -c "from huggingface_hub import snapshot_download; \
    snapshot_download('obadx/muaalem-model-v3_2')"

COPY start.sh /start.sh
RUN chmod +x /start.sh

# المحرّكُ يحمل النموذج، والتطبيقُ يطابق المصحفَ ويشرح الخطأ
ENV ACCELERATOR=cpu \
    DTYPE=bfloat16 \
    MAX_BATCH_SIZE=2 \
    BATCH_TIMEOUT=0.2 \
    MAX_AUDIO_SECONDS=20 \
    PORT=8001

CMD ["/start.sh"]
