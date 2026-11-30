const { createHash } = require('node:crypto');
const Joi = require('joi');
const EmailLock = require('../models/admin-email-lock.model');
const { escapeRegex } = require('./admin-list.helper');

const schema = Joi.string().trim().email({ tlds: { allow: false }, allowUnicode: false }).max(254).required();
function emailKey(value) {
  if (typeof value !== 'string') return null;
  const result = schema.validate(value);
  if (result.error || /[^\x00-\x7f]/.test(result.value)) return null;
  return result.value.toLowerCase();
}
function emailMatch(value) {
  const email = emailKey(value);
  if (!email) throw new Error('INVALID_ADMIN_EMAIL');
  return new RegExp('^\\s*' + escapeRegex(email) + '\\s*$', 'i');
}
async function lockEmail(value, session) {
  const email = emailKey(value);
  if (!email || !session?.inTransaction()) throw new Error('ADMIN_EMAIL_TRANSACTION_REQUIRED');
  const key = createHash('sha256').update(email).digest('hex');
  await EmailLock.updateOne({ _id: key }, { $inc: { revision: 1 } }, { upsert: true, session });
}
module.exports = { emailKey, emailMatch, lockEmail };
