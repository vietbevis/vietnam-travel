const Joi = require('joi');
const Customer = require('../models/customer.model');
const Order = require('../models/order.model');
const validAmount = field => ({ $cond: [{ $isNumber: field }, { $and: [
  { $gte: [field, 0] }, { $lte: [field, Number.MAX_SAFE_INTEGER] }, { $eq: [field, { $trunc: field }] }
] }, false] });

const text = max => Joi.string().trim().normalize('NFC').max(max).allow('');
const profileSchema = Joi.object({
  fullName: Joi.string().trim().normalize('NFC').min(1).max(60).required(), email: Joi.string().trim().lowercase().email({ tlds: { allow: false }, allowUnicode: false }).max(254).allow(''),
  phone: text(15), address: text(300), dob: Joi.string().isoDate().allow(''),
  gender: Joi.string().valid('male', 'female', 'other').allow(''), idNumber: text(20),
  emergencyName: text(60), emergencyPhone: text(15), bloodType: text(3), allergies: text(120)
}).unknown(false);

function normalizeProfile(input) {
  const { error, value } = profileSchema.validate(input);
  if (error) throw Object.assign(new Error('Thông tin khách hàng không hợp lệ.'), { status: 400 });
  if (value.gender === '') value.gender = null;
  return value;
}

async function ensureGuestCustomer({ scope, profile, session }) {
  if (typeof scope !== 'string' || !/^guest:[a-f0-9]{64}$/.test(scope)) throw new Error('Invalid signed guest scope.');
  if (!session) throw new Error('Guest creation requires checkout transaction session.');
  // Only the signed server scope is an identity key. Contact is a snapshot, never an ownership grant.
  const customer = await Customer.findOneAndUpdate({ guestScopeHash: scope.slice(6) }, { $inc: { __v: 1 }, $setOnInsert: {
    guestScopeHash: scope.slice(6), customerKind: 'guest', source: 'checkout',
    fullName: typeof profile?.fullName === 'string' ? profile.fullName.trim().slice(0, 60) : '',
    phone: typeof profile?.phone === 'string' ? profile.phone.trim().slice(0, 15) : ''
  } }, { session, upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true });
  if (customer.customerKind === 'member') throw Object.assign(new Error('Hồ sơ đã trở thành thành viên. Hãy đăng nhập bằng thẻ để đặt đơn mới.'), { status: 409 });
  if (customer.deleted === true) throw Object.assign(new Error('Hồ sơ khách đã được lưu trữ. Vui lòng liên hệ nhân viên.'), { status: 409 });
  return customer;
}

function customerOrderScope(customer) {
  const id = String(customer._id);
  const guest = { guestCustomerId: id, customerId: { $exists: false } };
  if (customer.customerKind === 'guest') return guest;
  return { customerId: id };
}

async function orderSummary(customer, extra = {}) {
  const [summary] = await Order.aggregate([
    { $match: { $and: [customerOrderScope(customer), extra] } },
    { $group: { _id: null, orderCount: { $sum: 1 }, bookedTotal: { $sum: { $cond: [
      validAmount('$total'), '$total', 0
    ] } }, statisticalSpend: { $sum: { $cond: [{ $and: [
      { $eq: ['$paymentStatus', 'paid'] }, { $ne: ['$status', 'cancel'] },
      { $eq: [{ $type: '$paidAt' }, 'date'] }, validAmount('$paidAmount')
    ] }, '$paidAmount', 0] } }, unverifiedPaidCount: { $sum: { $cond: [{ $and: [
      { $eq: ['$paymentStatus', 'paid'] }, { $ne: ['$status', 'cancel'] }, { $or: [
        { $ne: [{ $type: '$paidAt' }, 'date'] }, { $not: [validAmount('$paidAmount')] }
      ] }
    ] }, 1, 0] } } } }
  ]);
  return { orderCount: 0, bookedTotal: 0, statisticalSpend: 0, unverifiedPaidCount: 0, ...summary };
}

module.exports = { ensureGuestCustomer, customerOrderScope, normalizeProfile, orderSummary };
