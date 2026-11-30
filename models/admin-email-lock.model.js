const mongoose = require('mongoose');

// Durable unique key: registration/create/edit all contend on this same row.
const schema = new mongoose.Schema({ _id: String, revision: { type: Number, default: 0 } }, { versionKey: false });
module.exports = mongoose.model('AdminEmailLock', schema, 'admin-email-locks');
