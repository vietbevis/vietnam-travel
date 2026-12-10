const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');

function setup({ card = null, deleted = false, customer = {}, rolePermissions } = {}) {
  const writes = [];
  const guest = { _id: 'a'.repeat(24), __v: 0, customerKind: 'guest', fullName: 'Alice', deleted, ...customer };
  const query = value => ({ select() { return this; }, session() { return this; }, lean: async () => value });
  const Customer = { findOne: () => query(guest), create: async rows => { writes.push(rows[0]); return [{ _id: guest._id }]; },
    updateOne: async (...args) => { writes.push(args); return { modifiedCount: 1 }; } };
  const Card = { exists: () => query(card), find: () => query(card ? [card] : []) };
  const file = path.resolve('controllers/admin/user.controller.js');
  const realRequire = createRequire(file);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { module, exports: module.exports, require(name) {
    if (name.endsWith('/customer.model')) return Customer;
    if (name.endsWith('/card.model')) return Card;
    if (name.endsWith('/card-transaction.model')) return { exists: () => query(null) };
    if (name.endsWith('/mongo-transaction.helper')) return fn => fn({});
    if (name.endsWith('/admin-write-lock.helper')) return { lockAccount: async () => ({ id: 'b'.repeat(24), role: 'c'.repeat(24), status: 'active', deleted: false, sessionVersion: 0 }),
      lockRole: async () => ({ deleted: false, permissions: rolePermissions || ['customer-create', 'customer-edit', 'customer-delete', 'customer-trash', 'customer-restore', 'customer-enroll'] }) };
    if (name.endsWith('/admin-token.helper')) return { context: () => ({ decoded: { sv: 0 } }), isCurrent: () => true };
    return realRequire(name);
  }, Date, console, process });
  const req = { body: {}, params: { id: guest._id }, account: { id: 'b'.repeat(24) }, permissions: [], flash() {},
    get() { return undefined; }, protocol: 'http' };
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  return { controller: module.exports, writes, req, res };
}

test('admin create writes guest only and refuses injected membership fields', async () => {
  const { controller, req, res, writes } = setup();
  assert.equal(typeof controller.createPost, 'function');
  req.body = { fullName: 'Alice', totalSpent: 999 };
  await controller.createPost(req, res);
  assert.equal(res.statusCode, 400);
  assert.equal(writes.length, 0);
  req.body = { fullName: 'Alice', email: 'guest@example.com' };
  await controller.createPost(req, res);
  assert.equal(res.body.code, 'success');
  assert.equal(writes[0].customerKind, 'guest');
  assert.equal(writes[0].source, 'admin');
});

test('delete refuses a current card and preserves the customer', async () => {
  const { controller, req, res, writes } = setup({ card: { cardId: 'AA'.repeat(16), isCurrent: true } });
  assert.equal(typeof controller.deletePatch, 'function');
  await controller.deletePatch(req, res);
  assert.equal(res.statusCode, 409);
  assert.equal(writes.length, 0);
});

test('restore retains identity and only clears the soft delete marker', async () => {
  const { controller, req, res, writes } = setup({ deleted: true });
  assert.equal(typeof controller.restorePatch, 'function');
  await controller.restorePatch(req, res);
  assert.equal(res.body.code, 'success');
  assert.equal(writes[0][1].$set.deleted, false);
  assert.equal(writes[0][1].$set.customerKind, undefined);
  assert.equal(writes[0][1].$set.totalSpent, undefined);
});

test('bulk restore rejects malformed, repeated and oversized selections before customer writes', async () => {
  const id = 'a'.repeat(24);
  const invalid = [undefined, {}, { option: 'delete', ids: [id] }, { option: 'undo', ids: [] },
    { option: 'undo', ids: id }, { option: 'undo', ids: ['bad-id'] }, { option: 'undo', ids: [null] },
    { option: 'undo', ids: [id, id.toUpperCase()] }, { option: 'undo', ids: [id], deleted: false },
    { option: 'undo', ids: Array.from({ length: 101 }, (_, i) => i.toString(16).padStart(24, '0')) }];
  for (const body of invalid) {
    const { controller, req, res, writes } = setup();
    assert.equal(typeof controller.changeMultiPatch, 'function');
    req.body = body;
    await controller.changeMultiPatch(req, res);
    assert.equal(res.statusCode, 400, JSON.stringify(body));
    assert.equal(writes.length, 0);
  }
});

test('bulk restore rechecks both live permissions even with a stale authorized request', async () => {
  for (const rolePermissions of [['customer-restore'], ['customer-trash'], []]) {
    const { controller, req, res, writes } = setup({ rolePermissions });
    assert.equal(typeof controller.changeMultiPatch, 'function');
    req.permissions = ['customer-trash', 'customer-restore'];
    req.body = { option: 'undo', ids: ['a'.repeat(24)] };
    await controller.changeMultiPatch(req, res);
    assert.equal(res.statusCode, 403);
    assert.equal(writes.length, 0);
  }
});

test('member with card can save an address with unchanged readonly DOB while changing DOB remains blocked', async () => {
  const { controller, req, res, writes } = setup({ card: { cardId: 'AA'.repeat(16) }, customer: { customerKind: 'member', email: 'member@example.com', dob: new Date('1990-01-02') } });
  req.body = { fullName: 'Alice', email: 'member@example.com', dob: '1990-01-02', address: 'Hà Nội' };
  await controller.editPatch(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.code, 'success');
  assert.equal(writes[0][1].$set.address, 'Hà Nội');
  req.body.dob = '1991-01-02';
  await controller.editPatch(req, res);
  assert.equal(res.statusCode, 409);
  assert.equal(writes.length, 1);
});
