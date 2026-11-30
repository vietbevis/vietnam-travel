const mongoose = require("mongoose");

const schema = new mongoose.Schema(
  {
    email: String,
    emailKey: String,
    deleted: {
      type: Boolean,
      default: false
    },
    deletedBy: String,
    deletedAt: Date
  },
  {
    timestamps: true, // Tự động sinh ra trường createdAt và updatedAt
  }
);

schema.index({ emailKey: 1 }, { unique: true, partialFilterExpression: { emailKey: { $type: 'string' } } });
const Contact = mongoose.model('Contact', schema, "contacts");

module.exports = Contact;
