const mongoose = require('mongoose');
const logger = require('./logger');

let transactionsSupported = null;

/**
 * Run a function inside a MongoDB transaction when the deployment supports it
 * (replica set / Atlas). On standalone MongoDB (typical local development)
 * transactions are unavailable, so the function runs without a session —
 * behaviour is unchanged, just without atomicity.
 *
 * The callback receives `session` (or null) and must pass it to every query
 * that should be part of the transaction.
 */
module.exports = async function withTransaction(fn) {
  if (transactionsSupported === false) {
    return fn(null);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    transactionsSupported = true;
    return result;
  } catch (error) {
    // Error code 20 / IllegalOperation => standalone server without transactions
    const message = String(error.message || '');
    if (transactionsSupported === null &&
        (message.includes('Transaction numbers are only allowed') ||
         message.includes('replica set') ||
         error.code === 20)) {
      transactionsSupported = false;
      logger.warn('MongoDB transactions not supported on this deployment; running without transaction.');
      return fn(null);
    }
    throw error;
  } finally {
    session.endSession();
  }
};
