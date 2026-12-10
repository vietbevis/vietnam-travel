const { test } = require('node:test');
const assert = require('node:assert/strict');
const Customer = require('../models/customer.model');
const management = require('../helpers/customer-management.helper');

test('guest profiles need no account email and cannot contain passwords', () => {
  const customer = new Customer({ customerKind: 'guest', source: 'checkout', fullName: 'Khách', password: 'secret' });
  assert.equal(customer.validateSync(), undefined);
  assert.equal(customer.password, undefined);
  assert.equal(customer.customerKind, 'guest');
});

test('guest dedup uses signed scope hash and session only, never submitted contact', async () => {
  const session = {};
  let captured;
  const previous = Customer.findOneAndUpdate;
  Customer.findOneAndUpdate = async (...args) => { captured = args; return { _id: 'a'.repeat(24) }; };
  try {
    await management.ensureGuestCustomer({ scope: 'guest:' + 'b'.repeat(64), profile: { fullName: 'Alice', phone: '123', email: 'member@example.com', totalSpent: 999 }, session });
    assert.deepEqual(captured[0], { guestScopeHash: 'b'.repeat(64) });
    assert.equal(captured[2].session, session);
    assert.equal(captured[2].upsert, true);
    assert.equal(captured[1].$setOnInsert.customerKind, 'guest');
    assert.equal(captured[1].$setOnInsert.email, undefined);
    assert.equal(captured[1].$setOnInsert.totalSpent, undefined);
    await assert.rejects(management.ensureGuestCustomer({ scope: 'customer:' + 'a'.repeat(24), profile: {}, session }), /scope/i);
    await assert.rejects(management.ensureGuestCustomer({ scope: 'guest:' + 'b'.repeat(64), profile: {} }), /session/i);
  } finally { Customer.findOneAndUpdate = previous; }
});

test('history ownership separates guest references and verified member linkage', () => {
  const id = 'a'.repeat(24);
  assert.deepEqual(management.customerOrderScope({ _id: id, customerKind: 'guest' }), { guestCustomerId: id, customerId: { $exists: false } });
  assert.deepEqual(management.customerOrderScope({ _id: id }), { customerId: id });
  assert.deepEqual(management.customerOrderScope({ _id: id, customerKind: 'member', membershipVerifiedAt: new Date() }), { customerId: id });
});

test('admin input cannot mint membership, points or credentials', () => {
  assert.throws(() => management.normalizeProfile({ fullName: 'A', customerKind: 'member' }), /không hợp lệ/);
  assert.throws(() => management.normalizeProfile({ fullName: 'A', totalSpent: 50 }), /không hợp lệ/);
  assert.throws(() => management.normalizeProfile({ fullName: 'A', password: '123456' }), /không hợp lệ/);
  assert.throws(() => management.normalizeProfile({ fullName: { $gt: '' } }), /không hợp lệ/);
  assert.throws(() => management.normalizeProfile({ fullName: '   ' }), /không hợp lệ/);
  assert.equal(management.normalizeProfile({ fullName: ' A ', email: 'A@EXAMPLE.COM' }).email, 'a@example.com');
});

test('blank optional profile fields from the real form produce a valid guest document', () => {
  const fields = management.normalizeProfile({ fullName: 'Prospect', gender: '', dob: '', email: '', phone: '' });
  const customer = new Customer({ ...fields, customerKind: 'guest', source: 'admin' });
  assert.equal(customer.validateSync(), undefined);
});

test('email required validation allows blank only for an explicitly guest-scoped update query', async () => {
  const validate = query => new Promise(resolve => Customer.schema.path('email').doValidate('', resolve, query));
  const guest = Customer.updateOne({ _id: 'a'.repeat(24), customerKind: 'guest' }, { $set: { email: '' } });
  assert.equal(await validate(guest), null);
  const member = Customer.updateOne({ _id: 'a'.repeat(24), customerKind: { $ne: 'guest' } }, { $set: { email: '' } });
  assert.equal((await validate(member)).kind, 'required');
  const unknownOwner = Customer.updateOne({ _id: 'a'.repeat(24) }, { $set: { customerKind: 'guest', email: '' } });
  assert.equal((await validate(unknownOwner)).kind, 'required');
  assert.ok(new Customer({ fullName: 'Legacy member', email: '' }).validateSync()?.errors.email);
});

test('an enrolled or deleted scope cannot create unchecked new member history', async () => {
  const previous = Customer.findOneAndUpdate;
  try {
    Customer.findOneAndUpdate = async () => ({ customerKind: 'member', deleted: false });
    await assert.rejects(management.ensureGuestCustomer({ scope: 'guest:' + 'b'.repeat(64), profile: {}, session: {} }), /thành viên/);
    Customer.findOneAndUpdate = async () => ({ customerKind: 'guest', deleted: true });
    await assert.rejects(management.ensureGuestCustomer({ scope: 'guest:' + 'b'.repeat(64), profile: {}, session: {} }), /lưu trữ/);
  } finally { Customer.findOneAndUpdate = previous; }
});
