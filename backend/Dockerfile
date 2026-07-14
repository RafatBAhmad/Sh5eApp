FROM node:22-alpine AS base

WORKDIR /app

# تثبيت التبعيات أولاً للاستفادة من طبقات الكاش
COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src

# مستخدم غير جذري للأمان
RUN addgroup -S app && adduser -S app -G app
USER app

ENV NODE_ENV=production
EXPOSE 5000

# فحص صحة الحاوية عبر /health
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-5000}/health || exit 1

CMD ["node", "src/server.js"]
