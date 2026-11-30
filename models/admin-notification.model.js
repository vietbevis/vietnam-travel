const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  eventId: { type: String, required: true }, recipientId: { type: String, required: true },
  type: String, resourceType: { type: String, enum: ['order', 'card'] }, resourceId: String,
  permissions: [String], message: String, readAt: { type: Date, default: null }
}, { timestamps: true });
schema.index({ eventId: 1, recipientId: 1 }, { unique: true });
schema.index({ recipientId: 1, readAt: 1, createdAt: -1, _id: -1 });
module.exports = mongoose.model('AdminNotification', schema, 'admin-notifications');
