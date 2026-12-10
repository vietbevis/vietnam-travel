const crypto = require('node:crypto');
const Customer = require('../models/customer.model');
const Enrollment = require('../models/customer-enrollment.model');
const Forgot = require('../models/forgot-password.model');
const Order = require('../models/order.model');
const Card = require('../models/card.model');
const customerEmail = require('./customer-email.helper');
const tickets = require('./ticket.helper');
const apdu = require('./card-apdu.helper');
const paymentMethods = new Set(require('../config/variable').paymentMethod.map(method => method.value).filter(method => method !== 'card'));

const ttl = 5 * 60 * 1000;
function digest(...values) {
  const secret = process.env.SESSION_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('Enrollment signing key unavailable.');
  return crypto.createHmac('sha256', secret).update(JSON.stringify(['customer-enrollment-v1', ...values])).digest('hex');
}
const revision = customer => crypto.createHash('sha256').update(JSON.stringify([
  String(customer._id), customer.__v || 0, customer.updatedAt, customer.fullName, customer.email, customer.phone,
  customer.dob, customer.gender, customer.idNumber, customer.deleted, customer.customerKind
])).digest('hex');
const ownsGuest = (scope, customer) => typeof scope === 'string' && /^guest:[a-f0-9]{64}$/.test(scope) &&
  customer?.customerKind === 'guest' && customer.deleted !== true && customer.guestScopeHash === scope.slice(6);
const equalHash = (left, right) => typeof left === 'string' && typeof right === 'string' &&
  /^[a-f0-9]{64}$/.test(left) && /^[a-f0-9]{64}$/.test(right) && crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));

async function allowRequest(scope, ip, email, now, session) {
  for (const [kind, keyValue, limit] of [['scope', scope, 5], ['ip', ip || '', 30], ['email', email, 5]]) {
    const key = digest('rate', kind, keyValue);
    const row = await Forgot.findOne({ key }).session(session).lean();
    const currentWindow = row && +now - +row.windowStart < 15 * 60 * 1000;
    if (currentWindow && (row.count >= limit || kind === 'scope' && +now - +row.updatedAt < 60_000)) return false;
    await Forgot.updateOne({ key }, { $set: { purpose: 'customer-enrollment-limit',
      windowStart: currentWindow ? row.windowStart : now, count: currentWindow ? row.count + 1 : 1,
      expireAt: new Date(+now + 24 * 3600000) } }, { session, upsert: true });
  }
  return true;
}

async function consumeProof({ customer, proof, actorId, session }) {
  if (typeof proof !== 'string' || !/^[a-f0-9]{64}$/.test(proof)) throw Object.assign(new Error('Mã xác minh không hợp lệ.'), { status: 400 });
  const now = new Date();
  const row = await Enrollment.findOne({ proofHash: digest('proof', proof), customerId: String(customer._id),
    verifiedAt: { $type: 'date' }, consumedAt: { $exists: false }, expireAt: { $gt: now } }).session(session).lean();
  if (!row || customer.customerKind !== 'guest' || customer.deleted === true || row.revision !== revision(customer) ||
      (row.scopeHash.startsWith('admin:') ? !await eligibleInvitation(customer, session) || row.scopeHash !== 'admin:' + customer._id :
        row.scopeHash !== customer.guestScopeHash)) throw Object.assign(new Error('Mã đã hết hạn, đã dùng hoặc hồ sơ đã thay đổi. Hãy xác minh lại.'), { status: 409 });
  await customerEmail.lock(row.email, session);
  if (await Customer.exists({ _id: { $ne: customer._id }, customerKind: { $ne: 'guest' }, email: customerEmail.match(row.email) }).session(session)) {
    throw Object.assign(new Error('Email đã thuộc hồ sơ thành viên khác. Không tự động gộp lịch sử.'), { status: 409 });
  }
  const used = await Enrollment.updateOne({ _id: row._id, consumedAt: { $exists: false }, expireAt: { $gt: now } },
    { $set: { consumedAt: now, consumedBy: actorId }, $unset: { proofHash: 1, otpHash: 1 } }, { session });
  if (used.modifiedCount !== 1) throw Object.assign(new Error('Mã xác minh đã được sử dụng.'), { status: 409 });
  const result = await Customer.updateOne({ _id: customer._id, __v: customer.__v, customerKind: 'guest', deleted: false }, {
    $set: { customerKind: 'member', email: row.email, membershipVerifiedAt: row.verifiedAt, membershipVerifiedBy: actorId, updatedBy: actorId },
    $inc: { __v: 1, authEpoch: 1 }
  }, { session, runValidators: true });
  if (result.modifiedCount !== 1) throw Object.assign(new Error('Hồ sơ đã thay đổi. Hãy xác minh lại.'), { status: 409 });
  if (!row.scopeHash.startsWith('admin:')) await linkGuestHistory(String(customer._id), session, now);
}

async function linkGuestHistory(customerId, session, now) {
  const scope = { guestCustomerId: customerId, customerId: { $exists: false } };
  const orders = await Order.find(scope).session(session).lean();
  const today = new Date(+now + 7 * 3600000).toISOString().slice(0, 10);
  for (const order of orders) {
    const changes = { customerId };
    // Existing settlement already recorded the payment. Enrollment only prepares eligible ticket snapshots.
    const paid = order.deleted === tickets.paidOrderFilter.deleted && order.paymentStatus === tickets.paidOrderFilter.paymentStatus &&
      !tickets.paidOrderFilter.status.$nin.includes(order.status) && paymentMethods.has(order.paymentMethod) &&
      order.paidAt instanceof Date && Number.isFinite(+order.paidAt) && order.paidAt <= now &&
      Number.isSafeInteger(order.paidAmount) && order.paidAmount > 0 && order.paidAmount === order.total;
    if (paid) for (let index = 0; index < (order.items?.length || 0); index++) {
      const item = order.items[index];
      if (!tickets.isActiveItem(item) || item.ticketStatus !== undefined && item.ticketStatus !== 'none' ||
        item.used === true || item.status === 'used' || item.checkedInAt || item.checkedInBy ||
        item.writeSignedAt || item.writeOpId || item.deleteOpId || item.checkinOpId) continue;
      try {
        const data = tickets.ticketData(order, index);
        const departure = new Date(data.departureDate);
        if (!Number.isFinite(+departure) || new Date(+departure + 7 * 3600000).toISOString().slice(0, 10) < today) continue;
        apdu.encodeTicket({ ...data, departureDate: departure });
        changes[`items.${index}.ticketStatus`] = 'pending';
      } catch { continue; }
    }
    const updated = await Order.updateOne({ _id: order._id, ...scope, __v: order.__v }, { $set: changes, $inc: { __v: 1 } }, { session });
    if (updated.modifiedCount !== 1) throw Object.assign(new Error('Lịch sử đơn đã thay đổi. Hãy xác minh lại.'), { status: 409 });
  }
}

async function eligibleInvitation(customer, session) {
  if (customer?.customerKind !== 'guest' || customer.deleted || customer.source !== 'admin' || customer.guestScopeHash) return false;
  const id = String(customer._id);
  return !await Order.exists({ $or: [{ customerId: id }, { guestCustomerId: id }] }).session(session) &&
    !await Card.exists({ ownerId: id, cardType: 'customer' }).session(session);
}

module.exports = { ttl, digest, revision, ownsGuest, equalHash, allowRequest, consumeProof, eligibleInvitation };
