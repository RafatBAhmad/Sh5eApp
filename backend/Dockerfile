FROM node:22-alpine AS base

WORKDIR /app

# تثبيت التبعيات أولاً للاستفادة من طبقات الكاش
COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src

# **وأدواتُ التشغيل تُنسَخ معها.**
#
# كانت الصورةُ تحمل `src` وحدَها، فسكربتاتُ الترحيل والتشخيص مكتوبةٌ في
# المستودع **وغيرُ موجودةٍ في الخادم**. فمن أراد تشغيلَ ترحيلٍ على
# الإنتاج لم يجد الملفَّ أصلاً — `Cannot find module` — ولا يدلّ نصُّه
# على أنّ الملفّ لم يُنسَخ يومَ البناء.
COPY scripts ./scripts

# مستخدم غير جذري للأمان
RUN addgroup -S app && adduser -S app -G app
USER app

ENV NODE_ENV=production
EXPOSE 5000

# فحص صحة الحاوية عبر /health
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-5000}/health || exit 1

CMD ["node", "src/server.js"]
