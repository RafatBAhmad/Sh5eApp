const mongoose = require('mongoose');
const logger = require('../utils/logger');

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      // Connection pooling settings
      maxPoolSize: parseInt(process.env.DB_MAX_POOL_SIZE) || 10,
      minPoolSize: parseInt(process.env.DB_MIN_POOL_SIZE) || 2,
      socketTimeoutMS: parseInt(process.env.DB_SOCKET_TIMEOUT) || 45000,
      serverSelectionTimeoutMS: 5000,
      family: 4 // Use IPv4, skip trying IPv6
    });

    logger.info(`MongoDB Connected: ${conn.connection.host}`);
    logger.info(`Database: ${conn.connection.name}`);

    // ترحيل: اجعل فهرس رقم الهاتف متفرّقاً (sparse) لأن الملفات الفرعية
    // (تحت حساب واحد) لا تملك رقم هاتف خاصاً بها.
    try {
      const coll = conn.connection.db.collection('users');
      const indexes = await coll.indexes();
      const phoneIdx = indexes.find((i) => i.name === 'phoneNumber_1');
      if (phoneIdx && !phoneIdx.sparse) {
        await coll.dropIndex('phoneNumber_1');
        logger.info('Dropped non-sparse phoneNumber index (recreating as sparse)');
      }
      await coll.createIndex(
        { phoneNumber: 1 },
        { unique: true, sparse: true, name: 'phoneNumber_1' }
      );
    } catch (e) {
      logger.warn(`phoneNumber index migration skipped: ${e.message}`);
    }

    // ترحيل: فهرس الدرع الفريد صار يشمل الدار. القديم بلا دار يمنع درع
    // الدار الثانية لعضوٍ في دارين، فنُسقطه ليُبنى الجديد مكانه.
    try {
      const certs = conn.connection.db.collection('certificates');
      const names = (await certs.indexes()).map((i) => i.name);
      if (names.includes('student_1_kind_1_awardParts_1')) {
        await certs.dropIndex('student_1_kind_1_awardParts_1');
        logger.info('Dropped institute-less shield index (recreating with institute)');
      }
      // ترحيلٌ ثانٍ: صار لكل كتلةٍ خماسية درعُها بمداها، فالدروع كلُّها
      // «٥ أجزاء». والفهرس على العدد يمنع الكتلة الثانية درعَها بخطأ
      // تكرار — فيُسقط ليُبنى الجديد على المدى.
      if (names.includes('student_1_institute_1_kind_1_awardParts_1')) {
        await certs.dropIndex('student_1_institute_1_kind_1_awardParts_1');
        logger.info('Dropped count-based shield index (recreating on range)');
      }
    } catch (e) {
      logger.warn(`shield index migration skipped: ${e.message}`);
    }

    // Connection event handlers
    mongoose.connection.on('error', (err) => {
      logger.error('MongoDB connection error:', err);
    });

    mongoose.connection.on('disconnected', () => {
      logger.warn('MongoDB disconnected');
    });

    mongoose.connection.on('reconnected', () => {
      logger.info('MongoDB reconnected');
    });

  } catch (error) {
    logger.error(`MongoDB Connection Error: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
