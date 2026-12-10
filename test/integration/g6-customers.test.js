const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookies = require('cookie-parser');
const jwt = require('jsonwebtoken');
const path = require('node:path');
const db = require('../helpers/db');
const Customer = require('../../models/customer.model');
const Order = require('../../models/order.model');
const Card = require('../../models/card.model');
const Enrollment = require('../../models/customer-enrollment.model');
const Forgot = require('../../models/forgot-password.model');
const Account = require('../../models/account-admin.model');
const Role = require('../../models/role.model');
const management = require('../../helpers/customer-management.helper');
const transaction = require('../../helpers/mongo-transaction.helper');
const access = require('../../helpers/checkout-access.helper');
const mail = require('../../helpers/mail.helper');
const auth = require('../../middlewares/admin/auth.middleware');
const it = (name, fn) => test(name, { skip: !db.enabled }, fn);
const originalMail = mail.sendMail;
let server, base, token, admin, messages;
before(async () => {
  if (!db.enabled) return;
  process.env.JWT_SECRET = 'g6-customer-isolated-fixture-secret';
  process.env.CARD_SERVER_KEY_PATH = path.resolve('smartcard/test-vectors/server-test-key.pem');
  process.env.CARD_ESCROW_MASTER = '11'.repeat(32);
  await db.connect();
  await Promise.all([Customer, Order, Card, Enrollment, Forgot, Account, Role].map(model => model.init()));
  mail.sendMail = async (email, subject, html) => { messages.push({ email, subject, html }); return { sent: true }; };
  global.pathAdmin = 'admin';
  const app = express();
  app.set('views', path.resolve('views')); app.set('view engine', 'pug'); app.locals.pathAdmin = 'admin'; app.locals.messages = {};
  app.use(express.json(), cookies());
  app.use((req, res, next) => { req.flash = () => {}; next(); });
  app.get('/scope', (req, res) => res.json({ scope: access.openCheckout(req, res) }));
  app.use('/account/guest-enrollment', require('../../routes/client/customer-enrollment.route'));
  app.use('/admin/user', auth.verifyToken, require('../../routes/admin/user.route'));
  app.use('/admin/card', require('../../routes/admin/card.route'));
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => {
  if (!db.enabled) return;
  await db.reset(); messages = [];
  const role = await Role.create({ name: 'G6 fixture', permissions: ['customer-view', 'customer-create', 'customer-edit', 'customer-delete', 'customer-trash', 'customer-restore', 'customer-enroll', 'card-view', 'card-issue', 'order-view'] });
  admin = await Account.create({ fullName: 'Admin G6', email: 'admin@g6.invalid', role: role.id, status: 'active' });
  token = 'token=' + jwt.sign({ id: admin.id, email: admin.email, sv: 0 }, process.env.JWT_SECRET);
});
after(async () => { mail.sendMail = originalMail; if (server) await new Promise(resolve => server.close(resolve)); if (db.enabled) await db.close(); });
async function call(route, body = {}, cookie = token, method = 'POST') {
  const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', Origin: base, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : {};
  return { status: response.status, data };
}
async function guest() {
  const response = await fetch(base + '/scope');
  const { scope } = await response.json();
  const cookie = response.headers.get('set-cookie').split(';')[0];
  const customer = await transaction(session => management.ensureGuestCustomer({ scope, profile: { fullName: 'Guest G6', phone: '0901234567' }, session }));
  return { customer, scope, cookie };
}
function otp() { const result = /<b>(\d{6})<\/b>/.exec(messages.at(-1)?.html || ''); assert.ok(result, 'fixture OTP must have been sent'); return result[1]; }
async function verifyGuest(fixture, email = 'verified@g6.invalid') {
  const requested = await call('/account/guest-enrollment/request', { email }, fixture.cookie);
  assert.equal(requested.status, 200, JSON.stringify(requested));
  const confirmed = await call('/account/guest-enrollment/confirm', { challengeId: requested.data.challengeId, otp: otp() }, fixture.cookie);
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed));
  return confirmed.data.proof;
}

it('deduplicates only signed scope in checkout transaction and rolls back a failed booking', async () => {
  const first = await guest();
  const again = await transaction(session => management.ensureGuestCustomer({ scope: first.scope, profile: { fullName: 'Changed contact', email: 'member@g6.invalid' }, session }));
  assert.equal(again.id, first.customer.id);
  const second = await guest(); assert.notEqual(second.customer.id, first.customer.id);
  assert.equal(await Customer.countDocuments(), 2);
  await assert.rejects(transaction(async session => {
    await management.ensureGuestCustomer({ scope: 'guest:' + 'f'.repeat(64), profile: { fullName: 'Rollback' }, session });
    throw new Error('booking failed');
  }), /booking failed/);
  assert.equal(await Customer.countDocuments(), 2);
  assert.equal((await Customer.findById(first.customer.id)).email, undefined);
});

it('scope plus OTP proof links past guest orders exactly once and keeps member scoring untouched', async () => {
  const fixture = await guest(); const other = await guest();
  await Order.create([{ guestCustomerId: fixture.customer.id, total: 400000, paymentStatus: 'paid', paidAmount: 400000, paidAt: new Date() }, { guestCustomerId: other.customer.id, total: 500000 }]);
  const requested = await call('/account/guest-enrollment/request', { email: 'verified@g6.invalid' }, fixture.cookie);
  const correctOtp = otp();
  assert.equal((await call('/account/guest-enrollment/confirm', { challengeId: requested.data.challengeId, otp: correctOtp }, other.cookie)).status, 400);
  assert.equal((await call('/account/guest-enrollment/confirm', { challengeId: requested.data.challengeId, otp: 'not-an-otp' }, fixture.cookie)).status, 400);
  const confirmed = await call('/account/guest-enrollment/confirm', { challengeId: requested.data.challengeId, otp: correctOtp }, fixture.cookie);
  assert.equal(confirmed.status, 200);
  const proof = confirmed.data.proof;
  const enrolled = await call('/admin/user/enroll/' + fixture.customer.id, { proof });
  assert.equal(enrolled.status, 200, JSON.stringify(enrolled));
  const saved = await Customer.findById(fixture.customer.id);
  assert.equal(saved.customerKind, 'member'); assert.equal(saved.email, 'verified@g6.invalid'); assert.equal(saved.totalSpent, 0); assert.ok(saved.membershipVerifiedAt);
  assert.equal(await Order.countDocuments({ customerId: fixture.customer.id, guestCustomerId: fixture.customer.id }), 1);
  assert.equal(await Order.countDocuments({ customerId: other.customer.id }), 0);
  assert.equal((await call('/admin/user/enroll/' + fixture.customer.id, { proof })).status, 409);
  await assert.rejects(transaction(session => management.ensureGuestCustomer({ scope: fixture.scope, profile: {}, session })), /thành viên/);
});

it('profile changes, duplicate member email and used proof fail without partial history linkage', async () => {
  const fixture = await guest();
  await Order.create({ guestCustomerId: fixture.customer.id, total: 50 });
  const proof = await verifyGuest(fixture);
  await Customer.create({ email: 'VERIFIED@g6.invalid', fullName: 'Existing member' });
  assert.equal((await call('/admin/user/enroll/' + fixture.customer.id, { proof })).status, 409);
  assert.equal((await Customer.findById(fixture.customer.id)).customerKind, 'guest');
  assert.equal(await Order.countDocuments({ customerId: fixture.customer.id }), 0);
  assert.ok(await Enrollment.exists({ customerId: fixture.customer.id, consumedAt: { $exists: false }, proofHash: { $exists: true } }));
  await Customer.updateOne({ _id: fixture.customer.id }, { $set: { fullName: 'Updated' }, $inc: { __v: 1 } });
  assert.equal((await call('/admin/user/enroll/' + fixture.customer.id, { proof })).status, 409);
});

it('admin-created prospects verify by email invitation without linking any history', async () => {
  const created = await call('/admin/user/create', { fullName: 'Prospect', email: 'prospect@g6.invalid' });
  assert.equal(created.status, 200); const id = created.data.id;
  const invited = await call('/admin/user/enroll-invitation/' + id, { email: 'prospect@g6.invalid' });
  assert.equal(invited.status, 200, JSON.stringify(invited));
  const invitation = /<b>([a-f0-9]{64})<\/b>/.exec(messages.at(-1).html)[1];
  const confirmed = await call('/account/guest-enrollment/invitation-confirm', { invitation, otp: otp() }, null);
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed));
  assert.equal((await call('/admin/user/enroll/' + id, { proof: confirmed.data.proof })).status, 200);
  assert.equal((await Customer.findById(id)).customerKind, 'member');
  assert.equal(await Order.countDocuments({ customerId: id }), 0);
});

it('invitations never bypass signed scope for customers with order history', async () => {
  const customer = await Customer.create({ fullName: 'Prospect', email: 'prospect@g6.invalid', customerKind: 'guest', source: 'admin' });
  await Order.create({ guestCustomerId: customer.id, total: 50 });
  assert.equal((await call('/admin/user/enroll-invitation/' + customer.id, { email: 'prospect@g6.invalid' })).status, 409);
  assert.equal(messages.length, 0);
});

it('customer CRUD retains points, rejects escalation and preserves card owners during deletion', async () => {
  assert.equal((await call('/admin/user/create', { fullName: 'Fake member', customerKind: 'member', totalSpent: 100 })).status, 400);
  const created = await call('/admin/user/create', { fullName: 'Prospect' }); const id = created.data.id;
  assert.equal(created.status, 200);
  assert.equal((await call('/admin/user/edit/' + id, { fullName: 'Edited', address: 'Hà Nội' }, token, 'PATCH')).status, 200);
  assert.equal((await call('/admin/user/delete/' + id, {}, token, 'PATCH')).status, 200);
  assert.equal((await Customer.findById(id)).deleted, true);
  assert.equal((await call('/admin/user/restore/' + id, {}, token, 'PATCH')).status, 200);
  const saved = await Customer.findById(id); assert.equal(saved.deleted, false); assert.equal(saved.totalSpent, 0);
  await Card.create({ cardId: 'D1'.repeat(16), cardType: 'customer', ownerId: id, status: 'active', isCurrent: true });
  assert.equal((await call('/admin/user/delete/' + id, {}, token, 'PATCH')).status, 409);
  assert.equal((await Customer.findById(id)).deleted, false);
});

async function archivedCustomer(fields = {}) {
  return Customer.create({ fullName: 'Archived bulk fixture', customerKind: 'guest', source: 'admin',
    deleted: true, deletedAt: new Date(), deletedBy: admin.id, authEpoch: 3, totalSpent: 1234, ...fields });
}
async function restoreMany(ids) {
  return call('/admin/user/trash/change-multi', { option: 'undo', ids }, token, 'PATCH');
}

it('bulk customer restore commits every selected profile while preserving identity, points, cards and orders', async () => {
  const first = await archivedCustomer();
  const second = await archivedCustomer({ customerKind: 'member', email: 'bulk-member@g6.invalid' });
  const untouched = await archivedCustomer();
  const card = await Card.create({ cardId: 'B1'.repeat(16), cardType: 'customer', ownerId: second.id, status: 'revoked', isCurrent: false });
  const order = await Order.create({ customerId: second.id, total: 100, paymentStatus: 'unpaid' });
  const result = await restoreMany([first.id.toUpperCase(), second.id]);
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal(result.data.count, 2);
  for (const original of [first, second]) {
    const saved = await Customer.findById(original.id).lean();
    assert.equal(saved.deleted, false); assert.equal(saved.deletedAt, undefined); assert.equal(saved.deletedBy, undefined);
    assert.equal(saved.authEpoch, 4); assert.equal(saved.__v, 1); assert.equal(saved.updatedBy, admin.id);
    assert.equal(saved.customerKind, original.customerKind); assert.equal(saved.totalSpent, 1234);
    assert.equal(saved.email, original.email); assert.equal(saved.fullName, original.fullName);
  }
  assert.equal((await Customer.findById(untouched.id)).deleted, true);
  assert.deepEqual(await Card.findById(card.id).lean(), card.toObject());
  assert.deepEqual(await Order.findById(order.id).lean(), order.toObject());
});

it('bulk customer restore rejects missing or active selections without restoring eligible customers', async () => {
  const eligible = await archivedCustomer();
  const active = await Customer.create({ fullName: 'Active', customerKind: 'guest' });
  for (const invalid of [active.id, 'f'.repeat(24)]) {
    const result = await restoreMany([eligible.id, invalid]);
    assert.equal(result.status, 404, JSON.stringify(result));
    assert.equal(result.data.code, 'error');
    const saved = await Customer.findById(eligible.id);
    assert.equal(saved.deleted, true); assert.equal(saved.authEpoch, 3); assert.equal(saved.__v, 0);
  }
});

it('bulk customer restore accepts the 100-profile boundary and refuses replay of restored rows', async () => {
  const rows = await Customer.create(Array.from({ length: 100 }, () => ({
    fullName: 'Bulk boundary fixture', customerKind: 'guest', deleted: true
  })));
  const ids = rows.map(row => row.id);
  const restored = await restoreMany(ids);
  assert.equal(restored.status, 200, JSON.stringify(restored)); assert.equal(restored.data.count, 100);
  assert.equal(await Customer.countDocuments({ deleted: false, authEpoch: 1, __v: 1 }), 100);
  const replay = await restoreMany(ids);
  assert.equal(replay.status, 404); assert.equal(replay.data.code, 'error');
  assert.equal(await Customer.countDocuments({ deleted: false, authEpoch: 1, __v: 1 }), 100);
});

it('single customer restore retains email ownership safeguards for legacy whitespace values', async () => {
  const archived = await archivedCustomer({ customerKind: 'member', email: ' Legacy-owner@g6.invalid ' });
  await Customer.create({ fullName: 'Owner', email: 'legacy-owner@G6.invalid' });
  const result = await call('/admin/user/restore/' + archived.id, {}, token, 'PATCH');
  assert.equal(result.status, 409, JSON.stringify(result));
  assert.equal((await Customer.findById(archived.id)).deleted, true);
});

it('bulk customer restore checks every email conflict before the first customer update', async () => {
  const eligible = await archivedCustomer();
  const conflicting = await archivedCustomer({ customerKind: 'member', email: 'duplicate@g6.invalid' });
  await Customer.create({ fullName: 'Email owner', email: 'DUPLICATE@g6.invalid' });
  const originalUpdate = Customer.updateOne;
  const writes = [];
  Customer.updateOne = function (...args) { writes.push(args); return originalUpdate.apply(this, args); };
  try {
    const result = await restoreMany([eligible.id, conflicting.id]);
    assert.equal(result.status, 409, JSON.stringify(result));
    assert.equal(writes.length, 0, 'eligibility must be checked for the entire selection before customer updates');
  } finally { Customer.updateOne = originalUpdate; }
  assert.equal(await Customer.countDocuments({ _id: { $in: [eligible.id, conflicting.id] }, deleted: true }), 2);
});

it('bulk customer restore rejects duplicate member emails inside the selected deleted set', async () => {
  const first = await archivedCustomer({ customerKind: 'member', email: ' Selected@g6.invalid ' });
  const second = await archivedCustomer({ customerKind: 'member', email: 'selected@G6.invalid' });
  const result = await restoreMany([first.id, second.id]);
  assert.equal(result.status, 409, JSON.stringify(result));
  assert.equal(await Customer.countDocuments({ _id: { $in: [first.id, second.id] }, deleted: true, authEpoch: 3 }), 2);
});

it('bulk customer restore transaction rolls back the first update if a later database write fails', async () => {
  const first = await archivedCustomer(); const second = await archivedCustomer();
  const originalUpdate = Customer.updateOne;
  let customerWrites = 0;
  Customer.updateOne = function (...args) {
    customerWrites++;
    if (customerWrites === 2) throw new Error('injected isolated fixture write failure');
    return originalUpdate.apply(this, args);
  };
  try {
    const result = await restoreMany([first.id, second.id]);
    assert.equal(result.status, 500, JSON.stringify(result));
    assert.equal(customerWrites, 2, 'fixture must fail after the first real database write');
  } finally { Customer.updateOne = originalUpdate; }
  for (const original of [first, second]) {
    const saved = await Customer.findById(original.id).lean();
    assert.equal(saved.deleted, true); assert.equal(saved.authEpoch, 3); assert.equal(saved.__v, 0);
    assert.equal(saved.updatedBy, undefined); assert.equal(+saved.deletedAt, +original.deletedAt);
  }
});

it('bulk customer restore requires both route permissions without changing deleted profiles', async () => {
  const customer = await archivedCustomer();
  for (const permissions of [['customer-restore'], ['customer-trash'], []]) {
    await Role.updateOne({ _id: admin.role }, { $set: { permissions } });
    assert.equal((await restoreMany([customer.id])).status, 403);
    assert.equal((await Customer.findById(customer.id)).deleted, true);
  }
});

it('bulk customer restore rechecks revoked permissions and session versions within the transaction', async () => {
  const adminToken = require('../../helpers/admin-token.helper');
  const controller = require('../../controllers/admin/user.controller');
  const customer = await archivedCustomer();
  const context = await adminToken.resolve(adminToken.decode(token.slice('token='.length)));
  for (const changed of ['customer-trash', 'customer-restore', 'session']) {
    await Role.updateOne({ _id: admin.role }, { $set: { permissions: ['customer-trash', 'customer-restore'].filter(value => value !== changed) } });
    await Account.updateOne({ _id: admin.id }, { $set: { sessionVersion: changed === 'session' ? 1 : 0 } });
    const req = { body: { option: 'undo', ids: [customer.id] }, get() {} };
    adminToken.attach(req, context);
    const res = { statusCode: 200, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
    await controller.changeMultiPatch(req, res);
    assert.equal(res.statusCode, 403, changed);
    assert.equal((await Customer.findById(customer.id)).deleted, true);
  }
});

it('unverified guest card issuance fails before touching chip, upload or card state', async () => {
  const fixture = await guest();
  await Customer.updateOne({ _id: fixture.customer.id }, { $set: { email: 'unverified@g6.invalid' } });
  const photoBase64 = require('node:fs').readFileSync('public/admin/assets/images/avatar.jpg').toString('base64');
  const result = await call('/admin/card/issue/prepare', { ownerType: 'customer', customerId: fixture.customer.id, photoBase64 });
  assert.equal(result.status, 409, JSON.stringify(result)); assert.equal(result.data.errorCode, 'CUSTOMER_VERIFICATION_REQUIRED');
  assert.equal(await Card.countDocuments({ ownerId: fixture.customer.id }), 0);
});

it('statistical order spend excludes missing payment evidence and never derives tier points', async () => {
  const fixture = await guest();
  await Order.create([
    { guestCustomerId: fixture.customer.id, total: 100, paidAmount: 100, paidAt: new Date(), paymentStatus: 'paid' },
    { guestCustomerId: fixture.customer.id, total: 200, paymentStatus: 'paid' },
    { guestCustomerId: fixture.customer.id, total: 300, paidAmount: 300, paidAt: new Date(), paymentStatus: 'paid', status: 'cancel' }
  ]);
  const summary = await management.orderSummary(fixture.customer);
  assert.equal(summary.orderCount, 3); assert.equal(summary.statisticalSpend, 100); assert.equal(summary.unverifiedPaidCount, 1);
  assert.equal((await Customer.findById(fixture.customer.id)).totalSpent, 0);
});

it('verified guest enrollment queues only canonical paid future eligible tickets without replaying settlement', async () => {
  const fixture = await guest();
  const future = new Date(Date.now() + 7 * 86400000);
  const past = new Date(Date.now() - 7 * 86400000);
  const item = (extra = {}) => ({ tourId: 'b'.repeat(24), name: 'Snapshot tour', departureDate: future,
    quantityAdult: 1, quantityChildren: 0, quantityBaby: 0, ticketStatus: 'none', ...extra });
  const paid = { guestCustomerId: fixture.customer.id, orderCode: 'G6PAID000001', paymentMethod: 'bank', paymentStatus: 'paid',
    total: 100, paidAmount: 100, paidAt: new Date(), deleted: false, status: 'initial' };
  const canonical = await Order.create({ ...paid, items: [item(), item({ ticketStatus: 'used', used: true }), item({ ticketStatus: 'written' }),
    item({ ticketStatus: 'pending-delete' }), item({ ticketStatus: 'deleted' }), item({ cancelled: true }), item({ status: 'used' }),
    item({ departureDate: past }), item({ departureDate: 'invalid' }), item({ tourId: 'bad-id' }), item({ quantityAdult: 0 }), item({ writeSignedAt: new Date() })] });
  const legacyMissingStatus = await Order.create({ ...paid, orderCode: 'G6PAID000002', items: [item()] });
  await Order.updateOne({ _id: legacyMissingStatus.id }, { $unset: { 'items.0.ticketStatus': 1 } });
  const untouched = await Order.create([
    { ...paid, orderCode: 'G6PAID000003', paymentStatus: 'unpaid', items: [item()] },
    { ...paid, orderCode: 'G6PAID000004', status: 'cancel', items: [item()] },
    { ...paid, orderCode: 'G6PAID000005', paidAt: undefined, items: [item()] },
    { ...paid, orderCode: 'G6PAID000006', paidAmount: 99, items: [item()] },
    { ...paid, orderCode: 'G6PAID000007', deleted: true, items: [item()] }
  ]);
  const proof = await verifyGuest(fixture);
  assert.equal((await call('/admin/user/enroll/' + fixture.customer.id, { proof })).status, 200);
  const saved = await Order.findById(canonical.id).lean();
  assert.equal(saved.items[0].ticketStatus, 'pending', 'future paid guest ticket must enter the existing card sync queue');
  assert.deepEqual(saved.items.slice(1).map(row => row.ticketStatus), ['used', 'written', 'pending-delete', 'deleted', 'none', 'none', 'none', 'none', 'none', 'none', 'none']);
  assert.equal((await Order.findById(legacyMissingStatus.id)).items[0].ticketStatus, 'pending');
  for (const order of untouched) assert.equal((await Order.findById(order.id)).items[0].ticketStatus, 'none');
  assert.equal(saved.paidAmount, 100); assert.equal(+saved.paidAt, +canonical.paidAt);
  assert.equal((await Customer.findById(fixture.customer.id)).totalSpent, 0);
  const tickets = require('../../helpers/ticket.helper');
  const queued = await tickets.pendingItem({ ownerId: fixture.customer.id }, 'write-ticket');
  assert.ok(queued, 'canonical ticket helper must now see an eligible linked order');
  assert.equal(await Order.countDocuments({ guestCustomerId: fixture.customer.id, customerId: fixture.customer.id }), 7);
});

it('cardholder address edit accepts unchanged date form values and preserves readonly chip fields', async () => {
  const dob = new Date('1990-01-02T07:45:00.000Z');
  const email = '  LEGACY@g6.invalid  ';
  const customer = await Customer.create({ fullName: 'Legacy cardholder', email, dob, totalSpent: 123400 });
  await Card.create({ cardId: 'E7'.repeat(16), cardType: 'customer', ownerId: customer.id, status: 'active', isCurrent: true });
  const body = { fullName: customer.fullName, email: email.trim(), phone: '', address: 'Địa chỉ mới', dob: '1990-01-02',
    idNumber: '', emergencyName: '', emergencyPhone: '', bloodType: '', allergies: '' };
  const changed = await call('/admin/user/edit/' + customer.id, body, token, 'PATCH');
  assert.equal(changed.status, 200, JSON.stringify(changed));
  const saved = await Customer.findById(customer.id);
  assert.equal(saved.address, body.address); assert.equal(+saved.dob, +dob); assert.equal(saved.email, email); assert.equal(saved.totalSpent, 123400);
  assert.equal((await call('/admin/user/edit/' + customer.id, { ...body, dob: '1991-01-02' }, token, 'PATCH')).status, 409);
  assert.equal(+(await Customer.findById(customer.id)).dob, +dob);
});

it('full guest edit form with empty email persists while member and legacy email remain required', async () => {
  const form = { fullName: 'Guest full form', email: '', phone: '', address: '', idNumber: '', emergencyName: '', emergencyPhone: '',
    bloodType: '', allergies: '', dob: '', gender: '' };
  const created = await call('/admin/user/create', form);
  assert.equal(created.status, 200, JSON.stringify(created));
  const changed = await call('/admin/user/edit/' + created.data.id, { ...form, fullName: 'Guest full form edited', address: 'Hà Nội' }, token, 'PATCH');
  assert.equal(changed.status, 200, 'full form guest update must not require a member email: ' + JSON.stringify(changed));
  const saved = await Customer.findById(created.data.id);
  assert.equal(saved.customerKind, 'guest'); assert.equal(saved.email, ''); assert.equal(saved.address, 'Hà Nội');
  const member = await Customer.create({ fullName: 'Member', email: 'member-required@g6.invalid' });
  await assert.rejects(Customer.updateOne({ _id: member.id, customerKind: { $ne: 'guest' } }, { $set: { email: '' } }, { runValidators: true }), /email/);
  await Customer.collection.updateOne({ _id: member._id }, { $unset: { customerKind: 1 } });
  await assert.rejects(Customer.updateOne({ _id: member.id, customerKind: { $ne: 'guest' } }, { $set: { email: '' } }, { runValidators: true }), /email/);
  assert.equal((await Customer.findById(member.id)).email, 'member-required@g6.invalid');
});
