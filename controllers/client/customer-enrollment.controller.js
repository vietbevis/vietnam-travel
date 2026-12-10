const crypto = require('node:crypto');
const Joi = require('joi');
const Customer = require('../../models/customer.model');
const Enrollment = require('../../models/customer-enrollment.model');
const access = require('../../helpers/checkout-access.helper');
const transaction = require('../../helpers/mongo-transaction.helper');
const mail = require('../../helpers/mail.helper');
const E = require('../../helpers/customer-management-enrollment.helper');
const email = Joi.string().trim().lowercase().email({ tlds: { allow: false }, allowUnicode: false }).max(254).required();
const schemas = {
  request: Joi.object({ email }).unknown(false).required(),
  confirm: Joi.object({ challengeId: Joi.string().hex().length(32).required(), otp: Joi.string().pattern(/^\d{6}$/).required() }).unknown(false).required(),
  invitation: Joi.object({ invitation: Joi.string().pattern(/^[a-f0-9]{64}$/).required(), otp: Joi.string().pattern(/^\d{6}$/).required() }).unknown(false).required()
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function endpoint(kind, fn) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const origin = req.get('origin');
      if (origin && origin !== `${req.protocol}://${req.get('host')}`) throw fail('Yêu cầu không hợp lệ.', 403);
      const { value, error } = schemas[kind].validate(req.body);
      if (error) throw fail('Thông tin xác minh không hợp lệ.');
      const scope = access.checkoutScope(req);
      if (kind !== 'invitation' && (!scope || !/^guest:[a-f0-9]{64}$/.test(scope))) throw fail('Hãy mở xác minh trên trình duyệt đã đặt đơn vãng lai.', 403);
      await fn(req, res, scope, value);
    } catch (error) { res.status(error.status || 500).json({ code: 'error', message: error.status ? error.message : 'Chưa thể xác minh. Vui lòng thử lại.' }); }
  };
}
exports.page = (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.render('client/pages/customer-enrollment', { pageTitle: 'Xác minh hồ sơ khách hàng' });
};
exports.request = endpoint('request', async (req, res, scope, { email }) => {
  const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const challengeId = crypto.randomBytes(16).toString('hex');
  const now = new Date();
  await transaction(async session => {
    if (!await E.allowRequest(scope, req.ip, email, now, session)) throw fail('Bạn đã yêu cầu quá nhiều mã. Hãy thử lại sau.', 429);
    const customer = await Customer.findOne({ guestScopeHash: scope.slice(6), customerKind: 'guest', deleted: false }).select('+guestScopeHash').session(session).lean();
    if (!E.ownsGuest(scope, customer)) throw fail('Không có hồ sơ vãng lai phù hợp.', 404);
    await Enrollment.updateMany({ customerId: String(customer._id), consumedAt: { $exists: false } }, { $set: { consumedAt: now }, $unset: { proofHash: 1, otpHash: 1 } }, { session });
    await Enrollment.create([{ challengeId, customerId: String(customer._id), scopeHash: scope.slice(6), email,
      revision: E.revision(customer), otpHash: E.digest('otp', scope, email, challengeId, otp), expireAt: new Date(+now + E.ttl) }], { session });
  });
  try {
    const sent = await mail.sendMail(email, 'Xác minh đăng ký thành viên', `Mã xác minh của bạn: <b>${otp}</b>. Mã có hiệu lực 5 phút. Không chia sẻ mã OTP.`);
    if (sent?.sent === false) throw new Error('mail unavailable');
  } catch {
    await Enrollment.updateOne({ challengeId }, { $set: { consumedAt: new Date() }, $unset: { otpHash: 1 } });
    throw fail('Chưa gửi được email. Hãy thử lại sau.', 502);
  }
  res.json({ code: 'success', challengeId, message: 'Đã gửi mã xác minh, có hiệu lực 5 phút.' });
});
const confirm = kind => endpoint(kind, async (req, res, scope, { challengeId, invitation, otp }) => {
  const outcome = await transaction(async session => {
    const now = new Date();
    const row = await Enrollment.findOne({ ...(kind === 'invitation' ? { invitationHash: E.digest('invitation', invitation) } : { challengeId, scopeHash: scope.slice(6) }),
      consumedAt: { $exists: false }, verifiedAt: { $exists: false }, expireAt: { $gt: now } }).session(session).lean();
    if (!row || row.attempts >= 5) return { error: 'Mã đã hết hạn hoặc vượt số lần thử.' };
    const customer = await Customer.findOne({ _id: row.customerId }).select('+guestScopeHash').session(session).lean();
    const owns = kind === 'invitation' ? await E.eligibleInvitation(customer, session) && row.scopeHash === 'admin:' + customer._id : E.ownsGuest(scope, customer);
    if (!owns || row.revision !== E.revision(customer)) return { error: 'Hồ sơ đã thay đổi. Hãy xác minh lại.' };
    const correct = E.equalHash(row.otpHash, E.digest('otp', kind === 'invitation' ? row.scopeHash : scope, row.email, row.challengeId, otp));
    const proof = correct ? crypto.randomBytes(32).toString('hex') : null;
    const result = await Enrollment.updateOne({ _id: row._id, attempts: row.attempts, verifiedAt: { $exists: false }, consumedAt: { $exists: false } },
      { $inc: { attempts: 1 }, ...(correct ? { $set: { verifiedAt: now, proofHash: E.digest('proof', proof), expireAt: new Date(+now + E.ttl) }, $unset: { otpHash: 1, invitationHash: 1 } } : {}) }, { session });
    if (result.modifiedCount !== 1) return { error: 'Yêu cầu đã thay đổi. Hãy xác minh lại.' };
    return correct ? { proof } : { error: 'Mã xác minh không đúng.' };
  });
  if (outcome.error) throw fail(outcome.error);
  res.json({ code: 'success', proof: outcome.proof, message: 'Gửi mã xác nhận này cho nhân viên trong vòng 5 phút để đăng ký thành viên và phát hành thẻ.' });
});
exports.confirm = confirm('confirm');
exports.invitationConfirm = confirm('invitation');
