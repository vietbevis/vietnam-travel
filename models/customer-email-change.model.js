const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  intentId: { type: mongoose.Schema.Types.ObjectId, required: true },
  binding: { type: String, required: true },
  newEmail: { type: String, required: true },
  oldHash: String,
  newHash: String,
  salt: String,
  attempts: { type: Number, required: true },
  nextSendAt: { type: Date, required: true },
  consumedAt: Date,
  expireAt: { type: Date, required: true, expires: 0 }
}, { timestamps: true });

module.exports = mongoose.model('CustomerEmailChange', schema, 'customer-email-changes');
