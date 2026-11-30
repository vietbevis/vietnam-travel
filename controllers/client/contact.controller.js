const Contact = require("../../models/contact.model");
const EmailLock = require('../../models/contact-email-lock.model');
const crypto = require('node:crypto');
const Joi = require('joi');
const transaction = require('../../helpers/mongo-transaction.helper');
const { escapeRegex } = require('../../helpers/admin-list.helper');
const input = Joi.object({ email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254).required() }).required().unknown(false);

module.exports.createPost = async (req, res) => {
  const { value, error } = input.validate(req.body);
  if (error) return res.status(400).json({ code: 'error', message: 'Email đăng ký nhận tin không hợp lệ.' });
  const email = value.email;
  const key = crypto.createHash('sha256').update(email).digest('hex');
  let outcome;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      outcome = await transaction(async session => {
        await EmailLock.updateOne({ _id: key }, { $inc: { revision: 1 } }, { session, upsert: true });
        const existing = await Contact.find({ email: new RegExp('^\\s*' + escapeRegex(email) + '\\s*$', 'i') }).limit(2).session(session);
        if (existing.length > 1) return 'ambiguous';
        if (existing[0] && existing[0].deleted !== true) return 'duplicate';
        if (existing[0]) await Contact.updateOne({ _id: existing[0]._id, deleted: true }, {
          $set: { email, emailKey: email, deleted: false }, $unset: { deletedAt: 1, deletedBy: 1 }
        }, { session });
        else await Contact.create([{ email, emailKey: email }], { session });
        return 'success';
      });
      break;
    } catch (error) { if (error.code !== 11000 || attempt === 2) throw error; }
  }
  if (outcome !== 'success') return res.status(409).json({ code: 'error', message: outcome === 'ambiguous'
    ? 'Email này có dữ liệu đăng ký chưa thống nhất. Vui lòng liên hệ nhân viên.' : 'Email của bạn đã được đăng ký!' });

  req.flash("success", "Cảm ơn bạn đã đăng ký nhận tin tức!");

  res.json({
    code: "success"
  });
}
