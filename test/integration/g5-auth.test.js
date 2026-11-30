const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookies = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../helpers/db');
const Account = require('../../models/account-admin.model');
const Role = require('../../models/role.model');
const Forgot = require('../../models/forgot-password.model');
const otp = require('../../helpers/admin-otp.helper');
const it = (name, fn) => test(name, { skip: !db.enabled }, fn);
let server, base, account;
before(async () => {
  if (!db.enabled) return;
  process.env.JWT_SECRET = 'g5-isolated-auth-secret';
  await db.connect();
  await Promise.all([Account, Role, Forgot].map(model => model.init()));
  const app = express(); app.use(express.json(), cookies());
  app.use('/admin/account', require('../../routes/admin/account.route'));
  app.use((error, req, res, next) => res.status(500).json({ code: 'error' }));
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => {
  if (!db.enabled) return;
  await db.reset();
  const role = await Role.create({ name: 'G5 staff', permissions: [] });
  account = await Account.create({ fullName: 'Legacy Staff', email: ' Staff.User+tag@EXAMPLE.COM ', password: await bcrypt.hash('Password1!', 4), status: 'active', role: role.id });
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (db.enabled) await db.close();
});
async function post(path, body, cookie = '') {
  const response = await fetch(base + '/admin/account/' + path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body), redirect: 'manual' });
  return { status: response.status, data: await response.json(), cookies: response.headers.getSetCookie() };
}
it('G5 login resolves canonical email to the sole legacy account while retaining token stored identity', async () => {
  const response = await post('login', { email: '  STAFF.USER+TAG@example.com  ', password: 'Password1!' });
  assert.equal(response.data.code, 'success');
  const token = response.cookies.find(value => value.startsWith('token=')).split(';')[0].slice(6);
  assert.equal(jwt.verify(token, process.env.JWT_SECRET).email, account.email);
  assert.equal((await Account.findById(account.id)).email, ' Staff.User+tag@EXAMPLE.COM ');
});
it('G5 canonical ambiguity refuses login even when exactly one duplicate is active and password matches', async () => {
  await Account.updateOne({ _id: account.id }, { $set: { email: 'staff.user+tag@example.com' } });
  account = await Account.findById(account.id);
  await Account.create({ email: 'STAFF.USER+TAG@EXAMPLE.COM', status: 'inactive', password: await bcrypt.hash('Different1!', 4) });
  const response = await post('login', { email: account.email, password: 'Password1!' });
  assert.equal(response.data.code, 'error');
  assert.ok(!response.cookies.some(value => value.startsWith('token=') && !value.startsWith('token=;')));
});
it('G5 register stores canonical email and a hash with initial-only state', async () => {
  const response = await post('register', { fullName: 'New Admin User', email: ' NEW.ADMIN@EXAMPLE.COM ', password: 'Password1!' });
  assert.equal(response.data.code, 'success');
  const row = await Account.findOne({ email: 'new.admin@example.com' });
  assert.ok(row); assert.equal(row.status, 'initial'); assert.equal(row.role, undefined); assert.equal(row.cardRequired, false);
  assert.notEqual(row.password, 'Password1!'); assert.equal(await bcrypt.compare('Password1!', row.password), true);
  assert.equal((await post('login', { email: row.email, password: 'Password1!' })).data.code, 'error');
});
it('G5 concurrent canonical registrations create one account and return one success', async () => {
  const results = await Promise.all(['same@example.com', ' SAME@EXAMPLE.COM '].map(email => post('register', { fullName: 'Concurrent Admin', email, password: 'Password1!' })));
  assert.equal(results.filter(result => result.data.code === 'success').length, 1);
  assert.equal(await Account.countDocuments({ email: /^\s*same@example\.com\s*$/i }), 1);
  assert.ok(results.every(result => result.status === 200));
});
it('G5 registration refuses legacy canonical duplicate including deleted historical accounts', async () => {
  await Account.updateOne({ _id: account.id }, { $set: { deleted: true } });
  assert.equal((await post('register', { fullName: 'Duplicate Admin', email: 'staff.user+tag@example.com', password: 'Password1!' })).data.code, 'error');
  assert.equal(await Account.countDocuments(), 1);
});
it('G5 register rejects privilege fields operator payload and oversized password before persistence', async () => {
  for (const extra of [{ status: 'active' }, { role: account.role }, { cardRequired: false }, { email: { $ne: null } }, { password: 'Password1!' + 'x'.repeat(63) }]) {
    assert.equal((await post('register', { fullName: 'Unsafe Admin', email: 'unsafe@example.com', password: 'Password1!', ...extra })).data.code, 'error');
  }
  assert.equal(await Account.countDocuments(), 1);
});
it('G5 OTP resolves canonical legacy email and reset invalidates old grants without removing card requirement', async () => {
  await Account.updateOne({ _id: account.id }, { $set: { cardRequired: true } });
  account = await Account.findById(account.id);
  const code = await otp.createCode('staff.user+tag@example.com', account, new Date());
  const response = await post('otp-password', { email: ' STAFF.USER+TAG@EXAMPLE.COM ', otp: code });
  assert.equal(response.data.code, 'success');
  const cookie = response.cookies.find(value => value.startsWith('resetToken=')).split(';')[0];
  assert.equal((await post('reset-password', { password: 'Changed2!' }, cookie)).data.requiresLogin, true);
  const current = await Account.findById(account.id);
  assert.equal(current.sessionVersion, 1); assert.equal(current.cardRequired, true);
  assert.equal((await post('otp-password', { email: 'staff.user+tag@example.com', otp: code })).data.code, 'error');
});
it('G5 OTP fails closed across active and inactive canonical duplicates', async () => {
  await Account.updateOne({ _id: account.id }, { $set: { email: 'staff@example.com' } });
  account = await Account.findById(account.id);
  const code = await otp.createCode('staff@example.com', account, new Date());
  await Account.create({ email: 'STAFF@EXAMPLE.COM', status: 'inactive' });
  const response = await post('otp-password', { email: 'staff@example.com', otp: code });
  assert.equal(response.data.code, 'error');
  assert.ok(!response.cookies.some(value => value.startsWith('resetToken=')));
});
