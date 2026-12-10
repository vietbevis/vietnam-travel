'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const db = require('../helpers/db');
const Account = require('../../models/account-admin.model');
const Role = require('../../models/role.model');
const controller = require('../../controllers/admin/setting.controller');
const it = (name, fn) => test(name, { skip: !db.enabled }, fn);
before(async () => { global.pathAdmin = 'admin'; if (db.enabled) await db.connect(); });
beforeEach(async () => { if (db.enabled) await db.reset(); });
after(async () => { if (db.enabled) await db.close(); });
const permissions = require('../../config/permission').permissionList.map(row => row.value);
const request = (extra = {}) => ({ account: { id: '0123456789abcdef01234567' }, permissions, body: {}, params: {}, flash() {}, ...extra });
const response = () => ({ json(value) { this.value = value; return this; } });
it('account restoration persists inactive state, preserves credentials/card and invalidates sessions', async () => {
  const role = await Role.create({ name: 'Fixture role', permissions: ['order-view'] });
  const target = await Account.create({ fullName: 'Fixture', email: 'restore@example.com', password: 'existing-hash', role: role.id.toUpperCase(), deleted: true, status: 'active', cardRequired: true, sessionVersion: 4, deletedAt: new Date(), deletedBy: 'old' });
  const res = response(); await controller.accountAdminRestore(request({ params: { id: target.id } }), res);
  assert.equal(res.value.code, 'success');
  const stored = await Account.findById(target.id).lean();
  assert.equal(stored.deleted, false); assert.equal(stored.status, 'inactive'); assert.equal(stored.sessionVersion, 5);
  assert.equal(stored.cardRequired, true); assert.equal(stored.password, target.password); assert.equal(stored.role, target.role);
  assert.equal(stored.deletedAt, undefined); assert.equal(stored.deletedBy, undefined);
});
it('account bulk restores all valid items and keeps an entire unauthorized mixed batch deleted', async () => {
  const role = await Role.create({ name: 'Powerful deleted', deleted: true, permissions: ['card-issue'] });
  const [a, b] = await Account.create([{ deleted: true, status: 'active' }, { deleted: true, role: role.id }]);
  const denied = response(); await controller.accountAdminRestoreMulti(request({ permissions: ['account-admin-trash', 'account-admin-restore'], body: { option: 'undo', ids: [a.id, b.id] } }), denied);
  assert.equal(denied.value.code, 'error'); assert.equal(await Account.countDocuments({ deleted: true }), 2);
  const accepted = response(); await controller.accountAdminRestoreMulti(request({ body: { option: 'undo', ids: [a.id, b.id] } }), accepted);
  assert.equal(accepted.value.code, 'success'); assert.equal(await Account.countDocuments({ deleted: false, status: 'inactive', sessionVersion: 1 }), 2);
});
it('restored account cannot activate with a deleted or missing role', async () => {
  const role = await Role.create({ name: 'Deleted fixture', deleted: true, permissions: [] });
  const account = await Account.create({ email: 'inactive@example.com', password: 'hash', deleted: true, status: 'active', role: role.id });
  await controller.accountAdminRestore(request({ params: { id: account.id } }), response());
  const activation = response(); await controller.accountAdminStatusPatch(request({ params: { id: account.id }, body: { status: 'active' } }), activation);
  assert.equal(activation.value.code, 'error'); assert.equal((await Account.findById(account.id)).status, 'inactive');
});
it('role bulk restore preserves permissions, rejects active legacy membership and rolls back mixed invalid batches', async () => {
  const [a, b] = await Role.create([{ name: 'A', deleted: true, permissions: ['order-view'] }, { name: 'B', deleted: true, permissions: [] }]);
  await Account.create({ role: b.id.toUpperCase(), deleted: false, status: 'active' });
  const denied = response(); await controller.roleRestoreMulti(request({ body: { option: 'undo', ids: [a.id, b.id] } }), denied);
  assert.equal(denied.value.code, 'error'); assert.equal(await Role.countDocuments({ deleted: true }), 2);
  await Account.updateMany({}, { $set: { status: 'inactive' } });
  const restored = response(); await controller.roleRestoreMulti(request({ body: { option: 'undo', ids: [a.id, b.id] } }), restored);
  assert.equal(restored.value.code, 'success'); assert.equal(await Role.countDocuments({ deleted: false }), 2);
  assert.deepEqual((await Role.findById(a.id)).permissions, ['order-view']);
});
