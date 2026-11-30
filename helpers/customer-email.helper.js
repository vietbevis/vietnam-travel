const { createHash } = require('node:crypto');
const mongoose = require('mongoose');
const { escapeRegex } = require('./admin-list.helper');

const fence = mongoose.model('CustomerEmailFence', new mongoose.Schema(
  { _id: String, revision: Number }, { versionKey: false }
), 'customer-email-fences');

function normalize(value) {
  return value.trim().toLowerCase();
}

function match(email) {
  return new RegExp('^\\s*' + escapeRegex(email) + '\\s*$', 'i');
}

// All code paths assigning a Customer email write this same row inside the
// transaction before checking ownership. Legacy records keep their stored value.
async function lock(email, session) {
  const key = createHash('sha256').update(email).digest('hex');
  await fence.updateOne({ _id: key }, { $inc: { revision: 1 } }, { session, upsert: true });
}

module.exports = { normalize, match, lock };
