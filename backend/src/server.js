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

// Validate required environment variables
const requiredEnvVars = [
  'MONGODB_URI',
  'JWT_SECRET',
  'JWT_EXPIRE'
];

validateRequiredEnvVars(requiredEnvVars);

// Validate JWT secrets for security
validateJWTSecret();
validateJWTRefreshSecret();

// Warn about optional environment variables
if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) {
  logger.warn('Twilio credentials not configured. SMS functionality will be disabled in production.');
}

if (!process.env.FRONTEND_URL) {
  logger.warn('FRONTEND_URL not set. Using default: http://localhost:3000');
}

// Connect to database
connectDB();

const app = express();

// Security Middleware
app.use(helmet()); // Set security HTTP headers

// CORS Configuration with whitelist
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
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

// Body parser middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Data sanitization against NoSQL injection
app.use(mongoSanitize());

// Compression middleware
app.use(compression());

// Rate limiting for OTP requests (configurable via env vars)
const otpLimiter = rateLimit({
  windowMs: parseInt(process.env.OTP_RATE_LIMIT_WINDOW) || 15 * 60 * 1000, // Default: 15 minutes
  max: parseInt(process.env.OTP_RATE_LIMIT_MAX) || 5, // Default: 5 requests
  message: {
    success: false,
    message: 'تم تجاوز عدد المحاولات المسموحة، يرجى المحاولة لاحقاً'
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// General API rate limiter (configurable via env vars)
const apiLimiter = rateLimit({
  windowMs: parseInt(process.env.API_RATE_LIMIT_WINDOW) || 15 * 60 * 1000, // Default: 15 minutes
  max: parseInt(process.env.API_RATE_LIMIT_MAX) || 100, // Default: 100 requests
  message: {
    success: false,
    message: 'تم تجاوز عدد الطلبات المسموحة، يرجى المحاولة لاحقاً'
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Apply rate limiting to all API routes
app.use('/api/', apiLimiter);

// Routes
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/institutes', require('./routes/instituteRoutes'));
app.use('/api/recitations', require('./routes/recitationRoutes'));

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
    version: '1.0.0',
    documentation: '/api/docs'
  });
});

// Error handler middleware (should be last)
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  logger.info(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (err, promise) => {
  logger.error(`Unhandled Promise Rejection: ${err.message}`, { stack: err.stack });
  server.close(() => process.exit(1));
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  logger.error(`Uncaught Exception: ${err.message}`, { stack: err.stack });
  process.exit(1);
});

// Graceful shutdown on SIGTERM (e.g., Docker, Kubernetes)
process.on('SIGTERM', () => {
  logger.info('SIGTERM received. Closing HTTP server gracefully...');
  server.close(async () => {
    logger.info('HTTP server closed.');
    // Close database connection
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
});

// Graceful shutdown on SIGINT (Ctrl+C)
process.on('SIGINT', () => {
  logger.info('SIGINT received. Closing HTTP server gracefully...');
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
});

module.exports = app;
