const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Joi = require('joi');
const Customer = require('../../models/customer.model');
const Card = require('../../models/card.model');
const EmailChange = require('../../models/customer-email-change.model');
const Forgot = require('../../models/forgot-password.model');
const CardOperation = require('../../models/card-operation.model');
const cardAuth = require('../../helpers/card-auth.helper');
const log = require('../../helpers/card-log.helper');
const auth = require('../../middlewares/client/customer-auth.middleware');
const emailAddress = require('../../helpers/customer-email.helper');
const { purpose, otpTtl, digest, generateOtp, transaction, allowed, reserveMailPair } = require('../../helpers/customer-email-change.helper');

const email = Joi.string().email({ allowUnicode: false, tlds: { allow: false } }).max(254).required();
const legacyEmail = Joi.string().email({ tlds: { allow: false } }).max(254).required();
const hex = size => Joi.string().hex().length(size).required();
const otp = Joi.string().pattern(/^\d{6}$/).required();
const input = {
  challenge: Joi.object({ email }).required().unknown(false),
  verify: Joi.object({ email, cardId: hex(32), nonce: hex(32), signature: hex(256),
    counter: Joi.number().integer().min(0).max(0xffffffff).required() }).required().unknown(false),
  confirm: Joi.object({ intentId: hex(24), oldOtp: otp, newOtp: otp }).required().unknown(false)
};

const unavailable = 'Chưa thể đổi email. Kiểm tra thông tin xác minh hoặc thử lại sau.';
const reject = (res, status = 400, message = unavailable) => res.status(status).json({
  code: 'error', errorCode: status === 401 ? 'AUTH_REQUIRED' : 'EMAIL_CHANGE_UNAVAILABLE', message
});

function endpoint(kind, execute) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.customerSession?.id) return reject(res, 401, 'Vui lòng đăng nhập lại bằng thẻ để đổi email.');
    if (!req.is('application/json') || req.get('origin') !== req.protocol + '://' + req.get('host')) return reject(res, 403);
    const { customer, card, customerSession } = req;
    if (typeof customer.email !== 'string') return reject(res);
    const context = {
      req, customerId: String(customer._id), cardId: card.cardId, epoch: customerSession.epoch,
      sessionId: customerSession.id, ip: req.ip || '', oldEmail: emailAddress.normalize(customer.email),
      storedEmail: customer.email
    };
    if (legacyEmail.validate(context.oldEmail).error) return reject(res);
    const body = req.body;
    const values = typeof body?.email === 'string' ? { ...body, email: body.email.trim() } : body;
    const { error, value } = input[kind].validate(values, { convert: false });
    try {
      if (!error && value.email) value.email = emailAddress.normalize(value.email);
      if (!error && value.email !== context.oldEmail && await execute(context, value, res)) return;
    } catch {
      // Errors may contain submitted data or database state. Record only the outcome.
    }
    await audit(context, kind, 'fail');
    return reject(res);
  };
}

const bindingFor = (ctx, destination) => digest('binding', ctx.customerId, ctx.cardId, ctx.sessionId,
  ctx.epoch, ctx.oldEmail, destination);
const activeCustomer = ctx => ({ _id: ctx.customerId, deleted: false, status: 'active',
  authEpoch: auth.epochFilter(ctx.epoch), email: ctx.storedEmail });

function audit(context, step, result, session) {
  return log.write({ action: `${purpose}-${step}`, actorType: 'customer', actorId: context.customerId,
    cardId: context.cardId, req: context.req, result, detail: {} }, { session });
}

async function currentCard(ctx, session) {
  const card = await Card.findOneAndUpdate({ cardId: ctx.cardId, cardType: 'customer', ownerId: ctx.customerId,
    status: 'active', isCurrent: true }, { $inc: { __v: 1 } }, { session });
  return Boolean(card);
}

exports.challenge = endpoint('challenge', async (ctx, body, res) => {
  if (!await transaction(session => allowed('challenge', ctx, new Date(), session))) return false;
  const nonce = await cardAuth.issueNonce({ purpose, accountId: ctx.customerId, binding: bindingFor(ctx, body.email) });
  res.json({ code: 'success', nonce });
  return true;
});

exports.verify = endpoint('verify', async (ctx, { email: newEmail, ...proof }, res) => {
  if (proof.cardId.toUpperCase() !== ctx.cardId) return false;
  const binding = bindingFor(ctx, newEmail);
  const { card } = await cardAuth.verify({ ...proof, purpose, accountId: ctx.customerId, binding });
  if (!card) return false;
  const oldOtp = generateOtp();
  let newOtp;
  do { newOtp = generateOtp(); } while (newOtp === oldOtp);
  const salt = crypto.randomBytes(16).toString('hex');
  const intentId = new mongoose.Types.ObjectId();
  const outbound = reserveMailPair();
  if (!outbound) return false;
  let sent = false;
  try {
    sent = await transaction(async session => {
      const now = new Date();
      const previous = await EmailChange.findById(ctx.customerId).session(session).lean();
      if (!await allowed('send', ctx, now, session, newEmail) || previous?.nextSendAt > now ||
        !await currentCard(ctx, session) || !await Customer.exists(activeCustomer(ctx)).session(session)) return false;
      await EmailChange.updateOne({ _id: ctx.customerId }, { $set: {
        intentId, binding, newEmail, salt, oldHash: digest('otp', binding, intentId, 'old', salt, oldOtp),
        newHash: digest('otp', binding, intentId, 'new', salt, newOtp), attempts: 0,
        nextSendAt: new Date(+now + 60_000), expireAt: new Date(+now + otpTtl)
      }, $unset: { consumedAt: 1 } }, { upsert: true, session });
      await audit(ctx, 'send', 'success', session);
      return true;
    });
  } finally {
    if (!sent) outbound.release();
  }
  if (!sent) return false;
  outbound.send(ctx.oldEmail, oldOtp, newEmail, newOtp);
  res.json({ code: 'success', intentId: String(intentId), message: 'Kiểm tra cả email hiện tại và email mới để lấy hai mã xác minh.' });
  return true;
});

function matches(hash, computed) {
  return typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash) &&
    crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(computed, 'hex'));
}

exports.confirm = endpoint('confirm', async (ctx, { intentId, oldOtp, newOtp }, res) => {
  const changed = await transaction(async session => {
    const now = new Date();
    if (!await allowed('confirm', ctx, now, session)) return false;
    const row = await EmailChange.findOne({ _id: ctx.customerId, intentId, attempts: { $lt: 5 },
      consumedAt: { $exists: false }, expireAt: { $gt: now } }).session(session).lean();
    if (!row || row.binding !== bindingFor(ctx, row.newEmail)) return false;
    const eligible = { _id: row._id, intentId, attempts: row.attempts, consumedAt: { $exists: false }, expireAt: { $gt: now } };
    const oldOk = matches(row.oldHash, digest('otp', row.binding, row.intentId, 'old', row.salt, oldOtp));
    const newOk = matches(row.newHash, digest('otp', row.binding, row.intentId, 'new', row.salt, newOtp));
    if (!oldOk || !newOk) {
      await EmailChange.updateOne(eligible, { $inc: { attempts: 1 } }, { session });
      return false;
    }
    if (!await currentCard(ctx, session)) return false;
    // Chiếm cùng khóa ghi Card với /op/sign, rồi đợi lệnh hồ sơ đang chờ kết quả kết thúc.
    if (await CardOperation.exists({ cardId: ctx.cardId, type: 'commit-write', actorType: 'customer',
      actorId: ctx.customerId, status: 'prepared', expireAt: { $gt: new Date() } }).session(session)) return false;
    await emailAddress.lock(row.newEmail, session);
    const otherOwner = { _id: { $ne: ctx.customerId }, customerKind: { $ne: 'guest' }, deleted: { $ne: true } };
    const duplicate = await Customer.exists({ ...otherOwner, email: emailAddress.match(row.newEmail) }).session(session);
    const ambiguous = await Customer.exists({ ...otherOwner, email: emailAddress.match(ctx.oldEmail) }).session(session);
    if (duplicate || ambiguous) return false;
    const updated = await Customer.updateOne(activeCustomer(ctx), { $set: { email: row.newEmail, authEpoch: ctx.epoch + 1 } }, { session });
    if (updated.modifiedCount !== 1) return false;
    const consumedAt = new Date();
    const consumed = await EmailChange.updateOne({ ...eligible, expireAt: { $gt: consumedAt } },
      { $set: { consumedAt }, $unset: { oldHash: 1, newHash: 1, salt: 1 } }, { session });
    if (consumed.modifiedCount !== 1) throw new Error('EMAIL_CHANGE_CONSUME_CONFLICT');
    await Forgot.updateMany({ purpose: 'customer-card-lock', customerId: ctx.customerId, email: ctx.oldEmail,
      consumedAt: { $exists: false } }, { $set: { consumedAt }, $unset: { otpHash: 1, salt: 1 } }, { session });
    await audit(ctx, 'confirm', 'success', session);
    return true;
  });
  if (!changed) return false;
  auth.clear(res);
  res.json({ code: 'success', message: 'Đã đổi email. Vui lòng đăng nhập lại bằng thẻ.' });
  return true;
});
