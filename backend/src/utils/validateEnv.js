const crypto = require('crypto');
const logger = require('./logger');

/**
 * قائمة بـ JWT Secrets الافتراضية الشائعة التي يجب منعها
 */
const FORBIDDEN_SECRETS = [
  'your_super_secret_jwt_key_change_this_in_production',
  'secret',
  'jwt_secret',
  'changeme',
  'password',
  '123456',
  'default'
];

/**
 * التحقق من قوة وأمان JWT_SECRET
 *
 * @throws {Error} إذا كان JWT_SECRET غير آمن في production
 */
function validateJWTSecret() {
  const secret = process.env.JWT_SECRET;
  const isProduction = process.env.NODE_ENV === 'production';

  // التحقق من وجود JWT_SECRET
  if (!secret) {
    logger.error('🔴 CRITICAL: JWT_SECRET is not defined!');
    process.exit(1);
  }

  // التحقق من عدم استخدام القيم الافتراضية
  if (FORBIDDEN_SECRETS.includes(secret.toLowerCase())) {
    logger.error('🔴 CRITICAL SECURITY ERROR: You are using a default JWT_SECRET!');
    logger.error('🔴 This is EXTREMELY DANGEROUS and will allow anyone to forge authentication tokens!');
    logger.error('🔴 Generate a strong secret using:');
    logger.error('   node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'hex\'))"');

    if (isProduction) {
      logger.error('🔴 Application cannot start in production with default JWT_SECRET!');
      process.exit(1);
    } else {
      logger.warn('⚠️  WARNING: Using default JWT_SECRET in development. Change it before going to production!');
    }
  }

  // التحقق من طول الـ Secret
  if (secret.length < 32) {
    const message = `⚠️  WARNING: JWT_SECRET is too short (${secret.length} characters). Recommended: at least 32 characters for security.`;

    if (isProduction) {
      logger.error('🔴 ' + message);
      logger.error('🔴 Application cannot start in production with weak JWT_SECRET!');
      process.exit(1);
    } else {
      logger.warn(message);
    }
  }

  // التحقق من التعقيد (يجب أن يحتوي على أحرف وأرقام متنوعة)
  const hasUpperCase = /[A-Z]/.test(secret);
  const hasLowerCase = /[a-z]/.test(secret);
  const hasNumbers = /[0-9]/.test(secret);
  const hasSpecialChars = /[^A-Za-z0-9]/.test(secret);

  const complexityScore = [hasUpperCase, hasLowerCase, hasNumbers, hasSpecialChars].filter(Boolean).length;

  if (complexityScore < 3 && secret.length < 64) {
    logger.warn('⚠️  WARNING: JWT_SECRET complexity is low. Consider using a more complex secret with mixed characters.');
  }

  logger.info('✅ JWT_SECRET validation passed');
}

/**
 * التحقق من قوة وأمان JWT_REFRESH_SECRET
 */
function validateJWTRefreshSecret() {
  const secret = process.env.JWT_REFRESH_SECRET;

  if (!secret) {
    logger.warn('⚠️  JWT_REFRESH_SECRET is not defined. Refresh token functionality will not work.');
    return;
  }

  // نفس التحققات كـ JWT_SECRET
  if (FORBIDDEN_SECRETS.includes(secret.toLowerCase())) {
    logger.error('🔴 CRITICAL: Using default JWT_REFRESH_SECRET!');
    if (process.env.NODE_ENV === 'production') {
      process.exit(1);
    }
  }

  if (secret.length < 32) {
    logger.warn('⚠️  WARNING: JWT_REFRESH_SECRET is too short.');
  }

  logger.info('✅ JWT_REFRESH_SECRET validation passed');
}

/**
 * إنشاء JWT secret عشوائي آمن
 *
 * @returns {string} JWT secret عشوائي بطول 64 byte
 */
function generateSecureSecret() {
  return crypto.randomBytes(64).toString('hex');
}

/**
 * التحقق من جميع متغيرات البيئة المطلوبة
 *
 * @param {string[]} requiredVars - قائمة المتغيرات المطلوبة
 * @throws {Error} إذا كانت هناك متغيرات مفقودة
 */
function validateRequiredEnvVars(requiredVars) {
  const missing = requiredVars.filter(varName => !process.env[varName]);

  if (missing.length > 0) {
    logger.error(`🔴 Missing required environment variables: ${missing.join(', ')}`);
    logger.error('🔴 Please check your .env file and ensure all required variables are set.');
    process.exit(1);
  }

  logger.info('✅ All required environment variables are present');
}

module.exports = {
  validateJWTSecret,
  validateJWTRefreshSecret,
  generateSecureSecret,
  validateRequiredEnvVars
};
