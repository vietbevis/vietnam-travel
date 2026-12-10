const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  challengeId: { type: String, unique: true, required: true },
  customerId: { type: String, required: true }, scopeHash: { type: String, required: true },
  email: { type: String, required: true }, revision: { type: String, required: true },
  otpHash: String, attempts: { type: Number, default: 0 }, proofHash: String, invitationHash: String,
  verifiedAt: Date, consumedAt: Date, consumedBy: String,
  expireAt: { type: Date, required: true, expires: 0 }
}, { timestamps: true });
schema.index({ proofHash: 1 }, { unique: true, sparse: true });
schema.index({ invitationHash: 1 }, { unique: true, sparse: true });
module.exports = mongoose.model('CustomerEnrollment', schema, 'customer-enrollments');
