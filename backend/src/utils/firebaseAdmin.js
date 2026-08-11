const logger = require('./logger');

// تهيئة Firebase Admin (تشترك مع push.js في نفس التطبيق المفرد) وإصدار
// رموز مخصّصة (Custom Tokens) لتوثيق المستخدم في Firestore بأمان دون
// تسجيل دخول ثانٍ — الهوية والصلاحيات تنتقل عبر claims للقواعد الأمنية.
function getAdmin() {
  const admin = require('firebase-admin');
  if (!admin.apps.length) {
    const hasJson = !!process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (hasJson) {
      admin.initializeApp({
        credential: admin.credential.cert(
          JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)
        )
      });
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      admin.initializeApp({ credential: admin.credential.applicationDefault() });
    } else {
      return null; // غير مُهيّأ
    }
  }
  return admin;
}

// إصدار رمز مخصّص لمستخدم مع claims (institute/role) للقواعد الأمنية في Firestore
async function createChatToken(uid, claims = {}) {
  const admin = getAdmin();
  if (!admin) throw new Error('FIREBASE_NOT_CONFIGURED');
  try {
    return await admin.auth().createCustomToken(String(uid), claims);
  } catch (error) {
    logger.error('createChatToken failed:', { error: error.message });
    throw error;
  }
}

module.exports = { createChatToken, getAdmin };
