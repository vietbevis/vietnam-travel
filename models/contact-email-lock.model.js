const mongoose = require('mongoose');
module.exports = mongoose.model('ContactEmailLock', new mongoose.Schema({
  _id: String, revision: { type: Number, default: 0 }
}), 'contact-email-locks');
