const mongoose = require('mongoose');
module.exports = mongoose.model('AdminNotificationWatch', new mongoose.Schema({
  _id: String, type: String, cardId: String, orderId: String, itemIndex: Number, txRef: String,
  deadline: { type: Date, required: true }, state: { type: String, enum: ['pending', 'resolved', 'notified'], default: 'pending' }
}, { timestamps: true }), 'admin-notification-watches');
