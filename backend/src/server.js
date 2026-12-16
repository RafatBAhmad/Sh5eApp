const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const helmet = require('helmet');
const compression = require('compression');
const connectDB = require('./config/database');
const errorHandler = require('./middlewares/errorHandler');
const logger = require('./utils/logger');
const {
  validateJWTSecret,
  validateJWTRefreshSecret,
  validateRequiredEnvVars
} = require('./utils/validateEnv');

// Load environment variables
dotenv.config();

const isTest = process.env.NODE_ENV === 'test';

if (!isTest) {
  // Validate required environment variables
  validateRequiredEnvVars(['MONGODB_URI', 'JWT_SECRET', 'JWT_EXPIRE']);
  validateJWTSecret();
  validateJWTRefreshSecret();

  const smsConfigured = process.env.TWEETSMS_API_KEY ||
    process.env.SMS_HTTP_URL || process.env.TWILIO_ACCOUNT_SID;
  if (!smsConfigured) {
    logger.warn('No SMS provider configured (TweetSMS, SMS_HTTP_URL, or Twilio). OTP delivery will fail in production.');
  }

  // Connect to database (tests manage their own in-memory connection)
  connectDB();
}

// Optional Sentry error monitoring (enabled when SENTRY_DSN is set)
let Sentry = null;
if (process.env.SENTRY_DSN) {
  try {
    Sentry = require('@sentry/node');
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.NODE_ENV || 'development',
      tracesSampleRate: parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE) || 0.1
    });
    logger.info('Sentry error monitoring initialized');
  } catch (error) {
    logger.warn('SENTRY_DSN set but @sentry/node failed to initialize:', { error: error.message });
  }
}

const app = express();

// Trust proxy (needed behind Render/Railway/nginx for correct req.ip & rate limits)
if (process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

// Security Middleware
app.use(helmet());

// CORS Configuration with whitelist
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, curl)
    if (!origin) return callback(null, true);

    const whitelist = process.env.FRONTEND_URL
      ? process.env.FRONTEND_URL.split(',').map(url => url.trim())
      : ['http://localhost:3000', 'http://localhost:5173'];

    if (whitelist.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true
};

app.use(cors(corsOptions));

// Body parser middleware.
//
// رفع وسائط المحادثة يُستثنى من الحدّ العام: المحتوى يُرسَل بترميز
// base64 (وهو يزيد الحجم ثلثاً)، فملاحظةٌ صوتية قصيرة تتجاوز الميغابايت
// وتُردّ قبل أن تبلغ مسارها. له محلّله الخاص بحدٍّ أوسع في مساره.
const jsonParser = express.json({ limit: '1mb' });
// وتحليلُ التجويد مثلُها: تسجيلُ التلاوة يُرسَل base64 كذلك
const WIDE_BODY_PATHS = new Set(['/api/chat/media', '/api/ai/tajweed']);
app.use((req, res, next) => {
  if (WIDE_BODY_PATHS.has(req.path)) return next();
  return jsonParser(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Data sanitization against NoSQL injection
app.use(mongoSanitize());

// Compression middleware
app.use(compression());

// General API rate limiter (OTP endpoints have stricter limits in authRoutes)
const apiLimiter = rateLimit({
  windowMs: parseInt(process.env.API_RATE_LIMIT_WINDOW) || 15 * 60 * 1000,
  max: parseInt(process.env.API_RATE_LIMIT_MAX) || 300,
  message: {
    success: false,
    message: 'تم تجاوز عدد الطلبات المسموحة، يرجى المحاولة لاحقاً'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTest
});

app.use('/api/', apiLimiter);

// Routes
// نسخة التطبيق المنشورة — مفتوحٌ بلا توثيق (يُسأل قبل الدخول أيضاً)
app.use('/api/app', require('./routes/appRoutes'));
// الأذكار — مفتوحةٌ للناس كافّة: لا توثيق ولا انتساب لدار
app.use('/api/public/dhikr', require('./routes/dhikrRoutes'));
// القرّاء وروابطُ تلاواتهم — مفتوحةٌ كذلك: الصوت يُبثّ من شبكةٍ عامّة
// لا من خادمنا، فلا كلفةَ تُحتسَب ولا بابَ يُغلَق
app.use('/api/public/quran', require('./routes/quranRoutes'));
// شيخي AI — مدفوعٌ ويخصّ الشخص لا الدار: توثيقٌ بلا انتساب
app.use('/api/ai', require('./routes/aiRoutes'));
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/institutes', require('./routes/instituteRoutes'));
// رسوم الطلاب — من دفع ومن تأخّر وكم بقي
app.use('/api/fees', require('./routes/feeRoutes'));
app.use('/api/recitations', require('./routes/recitationRoutes'));
app.use('/api/users', require('./routes/userRoutes'));
app.use('/api/groups', require('./routes/groupRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/certificates', require('./routes/certificateRoutes'));
app.use('/api/attendance', require('./routes/attendanceRoutes'));
app.use('/api/reports', require('./routes/reportRoutes'));
app.use('/api/behaviors', require('./routes/behaviorRoutes'));
// خدمة وسيطة المحادثة: بلا جلسة عمداً — يطلبها عارض الصور ومشغّل الصوت
// بلا ترويسة تفويض، والحراسة في مفتاحها الحامل. تُسجَّل قبل مسارات
// المحادثة كي لا يبتلعها protect المفروض عليها كلها.
app.get(
  '/api/chat/media/:id',
  require('./controllers/chatMediaController').getChatMedia
);
app.use('/api/chat', require('./routes/chatRoutes'));
app.use('/api/study-plans', require('./routes/studyPlanRoutes'));
app.use('/api/plan-progress', require('./routes/planProgressRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/press', require('./routes/pressRoutes'));
app.use('/api/support', require('./routes/supportRoutes'));
app.use('/api/competitions', require('./routes/competitionRoutes'));

// لوحة تحكم المطوّر (ويب) — صفحة ثابتة تستخدم /api/admin بنفس الأصل.
// الوصول الفعلي محمي بالدخول: تعمل فقط لأرقام PLATFORM_ADMIN_PHONES.
const path = require('path');
app.use('/admin', express.static(path.join(__dirname, 'public/admin')));

// Health check route
app.get('/health', async (req, res) => {
  const mongoose = require('mongoose');

  const health = {
    success: true,
    message: 'Server is running',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development',
    database: {
      status: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      name: mongoose.connection.name
    }
  };

  const statusCode = health.database.status === 'connected' ? 200 : 503;
  res.status(statusCode).json(health);
});

// Root route
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Welcome to Sh5eApp API',
    version: '2.0.0'
  });
});

// Sentry error capture (before our error handler)
if (Sentry) {
  app.use((err, req, res, next) => {
    Sentry.captureException(err);
    next(err);
  });
}

// Error handler middleware (should be last)
app.use(errorHandler);

// Start the HTTP server only when run directly (not when imported by tests)
if (require.main === module) {
  const PORT = process.env.PORT || 5000;

  const server = app.listen(PORT, () => {
    logger.info(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
  });

  // جسرُ الصوت الحيّ — يُركَّب على الخادم نفسه لا على منفذٍ ثانٍ.
  // ويُعطَّل من تلقائه إن لم يُضبَط `GEMINI_API_KEY`.
  require('./services/geminiBridge').attachGeminiBridge(server);

  // مهمة الاشتراكات الدورية: تنبيه قرب الانتهاء، مهلة السماح، التجميد
  // التلقائي، وحذف الدور المجدولة بعد انقضاء مهلتها.
  require('./jobs/subscriptionJob').startSubscriptionJob();
  // تذكير طلاب الحلقات قبل مواعيدها (نصف ساعة، ثم عشر دقائق)
  require('./jobs/sessionReminderJob').startSessionReminderJob();
  // منبّه الصلاة بالاتصال — كلَّ دقيقة: هذا منبّهُ فجر، ودقيقةٌ فيه
  // ليست كدقيقةٍ في تذكير حلقة
  require('./jobs/wakeCallJob').startWakeCallJob();

  // زرعُ الأذكار: التطبيق يحمل نصوصَها مرفقةً فيه، وهذه لتحديثها من
  // الخادم. تُزرع مرّةً لكل نسخةٍ من البذرة، وتعثّرُها لا يُفشل الإقلاع.
  // و`catch` هنا تأمينٌ لا زينة: البذرة تبتلع أخطاءها اليوم، ولو رُفع
  // خطأٌ منها غداً لأسقط `unhandledRejection` أدناه الخادمَ كلَّه
  require('./services/dhikrSeeder')
    .seedDhikr()
    .catch((error) =>
      logger.error('Dhikr seed failed', { error: error.message })
    );

  // استدراك دروع السرد: الجلسات التي سُجّلت نتائجها قبل هذه الميزة لم
  // يُصدر لها درع وأصحابها يستحقّونه. مرّةٌ واحدة في عمر المنصّة (تُعلَّم
  // في إعدادات المنصّة)، وما بعدها يلتقطه تسجيل النتيجة أو زرّ المدير.
  const backfillTimer = setTimeout(() => {
    require('./services/shieldAward')
      .runShieldBackfillOnce()
      .catch((error) =>
        logger.error('Shield backfill failed', { error: error.message })
      );
  }, 30000);
  backfillTimer.unref?.();

  // Handle unhandled promise rejections
  process.on('unhandledRejection', (err) => {
    logger.error(`Unhandled Promise Rejection: ${err.message}`, { stack: err.stack });
    server.close(() => process.exit(1));
  });

  // Handle uncaught exceptions
  process.on('uncaughtException', (err) => {
    logger.error(`Uncaught Exception: ${err.message}`, { stack: err.stack });
    process.exit(1);
  });

  const gracefulShutdown = (signal) => {
    logger.info(`${signal} received. Closing HTTP server gracefully...`);
    server.close(async () => {
      logger.info('HTTP server closed.');
      const mongoose = require('mongoose');
      try {
        await mongoose.connection.close();
        logger.info('MongoDB connection closed.');
        process.exit(0);
      } catch (err) {
        logger.error('Error closing MongoDB connection:', err);
        process.exit(1);
      }
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

module.exports = app;
