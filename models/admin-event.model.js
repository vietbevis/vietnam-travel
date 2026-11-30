const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  _id: String, key: { type: String, required: true }, type: { type: String, required: true },
  resourceType: { type: String, enum: ['order', 'card'], required: true }, resourceId: { type: String, required: true },
  permissions: [String], message: { type: String, required: true, maxlength: 300 }, recipients: [String],
  state: { type: String, enum: ['pending', 'delivered'], default: 'pending' },
  availableAt: { type: Date, default: Date.now }, leaseUntil: Date, leaseId: String,
  attempts: { type: Number, default: 0 }, deliveredAt: Date
}, { timestamps: true });
schema.index({ state: 1, availableAt: 1, leaseUntil: 1 });
module.exports = mongoose.model('AdminEvent', schema, 'admin-events');
