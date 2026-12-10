'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Account = require('../models/account-admin.model');
const Role = require('../models/role.model');
const controller = require('../controllers/admin/setting.controller');
const id = n => String(n).padStart(24, '0');
const all = ['account-admin-trash', 'account-admin-restore', 'role-trash', 'role-restore', 'role-edit', 'account-admin-edit', 'order-view'];
function response() { return { json(value) { this.value = value; return this; } }; }
function req(ids, permissions = all) { return { body: { option: 'undo', ids }, params: {}, account: { id: id(9) }, permissions, flash() {} }; }
// Model transport is mocked here: no MongoDB connection or persistent writes.
async function fixture(t, accounts = [], roles = []) {
  const writes = [];
  const chain = value => ({ session() { return this; }, lean: async () => value, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
  t.mock.method(mongoose, 'startSession', async () => ({ inTransaction: () => true, withTransaction: async work => work(), endSession: async () => {} }));
  t.mock.method(Account, 'findOneAndUpdate', filter => Promise.resolve(accounts.find(row => row._id === filter._id) || null));
  t.mock.method(Role, 'findOneAndUpdate', filter => Promise.resolve(roles.find(row => row._id === filter._id) || null));
  t.mock.method(Role, 'findById', key => chain(roles.find(row => row._id === key) || null));
  t.mock.method(Account, 'exists', () => chain(null));
  t.mock.method(Account, 'updateOne', async (filter, update) => { writes.push({ kind: 'account', filter, update }); return { matchedCount: 1 }; });
  t.mock.method(Role, 'updateOne', async (filter, update) => { writes.push({ kind: 'role', filter, update }); return { matchedCount: 1 }; });
  return writes;
}
test('account restore always returns inactive, revokes sessions, preserves card/password and clears deletion metadata', async t => {
  assert.equal(typeof controller.accountAdminRestore, 'function');
  const writes = await fixture(t, [{ _id: id(1), deleted: true, status: 'active', role: id(2), cardRequired: true, password: 'keep' }], [{ _id: id(2), permissions: ['order-view'], deleted: false }]);
  const res = response(); await controller.accountAdminRestore({ ...req(), params: { id: id(1) } }, res);
  assert.equal(res.value.code, 'success'); assert.equal(writes.length, 1);
  assert.equal(writes[0].update.$set.status, 'inactive'); assert.equal(writes[0].update.$set.deleted, false);
  assert.equal(writes[0].update.$inc.sessionVersion, 1);
  assert.equal(writes[0].update.$set.cardRequired, undefined); assert.equal(writes[0].update.$set.password, undefined);
  assert.ok(writes[0].update.$unset.deletedAt !== undefined);
});
test('bulk restore denies all changes when any account belongs to a stronger deleted role', async t => {
  assert.equal(typeof controller.accountAdminRestoreMulti, 'function');
  const writes = await fixture(t, [{ _id: id(1), deleted: true }, { _id: id(2), deleted: true, role: id(3) }], [{ _id: id(3), deleted: true, permissions: ['card-issue'] }]);
  const res = response(); await controller.accountAdminRestoreMulti(req([id(1), id(2)]), res);
  assert.equal(res.value.code, 'error'); assert.equal(writes.length, 0);
});
test('trash and restore permissions are both necessary and bulk ids must be valid, distinct and bounded', async t => {
  assert.equal(typeof controller.accountAdminRestoreMulti, 'function');
  const writes = await fixture(t, [{ _id: id(1), deleted: true }]);
  for (const permissions of [['account-admin-trash'], ['account-admin-restore'], []]) {
    const res = response(); await controller.accountAdminRestoreMulti(req([id(1)], permissions), res); assert.equal(res.value.code, 'error');
  }
  for (const ids of [[], [id(1), id(1)], [{ $ne: null }], Array.from({ length: 101 }, (_, n) => id(n))]) {
    const res = response(); await controller.accountAdminRestoreMulti(req(ids), res); assert.equal(res.value.code, 'error');
  }
  assert.equal(writes.length, 0);
});
test('role restore rejects a batch containing missing, live, own or excessive roles before any writes', async t => {
  assert.equal(typeof controller.roleRestoreMulti, 'function');
  const writes = await fixture(t, [], [{ _id: id(1), deleted: true, permissions: [] }, { _id: id(2), deleted: false, permissions: [] }, { _id: id(3), deleted: true, permissions: ['card-issue'] }]);
  for (const ids of [[id(1), id(2)], [id(1), id(3)], [id(1), id(4)]]) {
    const res = response(); await controller.roleRestoreMulti(req(ids), res); assert.equal(res.value.code, 'error');
  }
  assert.equal(writes.length, 0);
});
test('role restore restores an authorized role but blocks legacy active membership to prevent implicit activation', async t => {
  assert.equal(typeof controller.roleRestore, 'function');
  const writes = await fixture(t, [], [{ _id: id(1), deleted: true, permissions: ['order-view'] }]);
  const res = response(); await controller.roleRestore({ ...req(), params: { id: id(1) } }, res);
  assert.equal(res.value.code, 'success'); assert.equal(writes.length, 1); assert.equal(writes[0].update.$set.deleted, false);
  t.mock.method(Account, 'exists', () => ({ session: async () => ({ _id: id(5) }) }));
  const blocked = response(); await controller.roleRestore({ ...req(), params: { id: id(1) } }, blocked);
  assert.equal(blocked.value.code, 'error'); assert.equal(writes.length, 1);
});
test('restore rechecks current actor role and rejects a revoked/stale actor session', async t => {
  const writes = await fixture(t, [
    { _id: id(9), deleted: false, status: 'active', role: id(8), email: 'actor@example.com', sessionVersion: 2 },
    { _id: id(1), deleted: true }
  ], [{ _id: id(8), deleted: false, permissions: all }]);
  const request = req([id(1)]);
  request.account = { id: id(9), role: id(8), email: 'actor@example.com', sessionVersion: 1 };
  const stale = response(); await controller.accountAdminRestoreMulti(request, stale);
  assert.equal(stale.value.code, 'error'); assert.equal(writes.length, 0);
  request.account.sessionVersion = 2;
  const accepted = response(); await controller.accountAdminRestoreMulti(request, accepted);
  assert.equal(accepted.value.code, 'success'); assert.equal(writes.length, 1);
});
test('trash routes require explicit trash rights and restore routes require both rights before calling a controller', () => {
  const router = require('../routes/admin/setting.route');
  for (const [prefix, right] of [['account-admin', 'account-admin'], ['role', 'role']]) {
    for (const path of [`/${prefix}/trash`, `/${prefix}/restore/:id`, `/${prefix}/trash/change-multi`]) {
      const route = router.stack.find(layer => layer.route?.path === path).route;
      const choices = path.endsWith('/trash') ? [[], [`${right}-restore`]] : [[], [`${right}-trash`], [`${right}-restore`]];
      for (const permissions of choices) {
        let status, index = 0;
        const res = { status(code) { status = code; return this; }, json() {}, render() {} };
        const request = { permissions, method: path.endsWith('/trash') ? 'GET' : 'PATCH', accepts: () => 'json' };
        const next = () => route.stack[index++].handle(request, res, next);
        next(); assert.equal(status, 403);
      }
    }
  }
});
test('account trash search escapes regex, fixes deleted scope and excludes hashes from render', async t => {
  let filter, projection;
  const query = { select(value) { projection = value; return this; }, sort() { return this; }, skip() { return this; }, limit: async () => [] };
  t.mock.method(Account, 'countDocuments', async value => { filter = value; return 0; });
  t.mock.method(Account, 'find', () => query);
  t.mock.method(Role, 'find', () => ({ select() { return this; }, lean: async () => [] }));
  let rendered;
  await controller.accountAdminTrash({ query: { keyword: 'a.*', page: { $gt: 0 } }, permissions: all, account: { id: id(9) } }, { render(view, locals) { rendered = { view, locals }; } });
  assert.equal(filter.deleted, true); assert.equal(filter.$or[0].fullName.test('abc'), false);
  assert.equal(filter.$or[0].fullName.test('A.*'), true); assert.equal(projection, '-password');
  assert.equal(rendered.locals.pagination.page, 1); assert.equal(rendered.view, 'admin/pages/setting-account-admin-trash');
});
