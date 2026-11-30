const { test, before, beforeEach, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookies = require('cookie-parser');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const db = require('../helpers/db');
const Account = require('../../models/account-admin.model');
const Role = require('../../models/role.model');
const inTransaction = require('../../helpers/mongo-transaction.helper');
const it = (name, work) => test(name, { skip: !db.enabled, timeout: 15000 }, work);
const connectedSockets = new Set();
afterEach(() => { for (const socket of connectedSockets) socket.disconnect(); connectedSockets.clear(); });
let server, base, role, accounts;
function notifications() {
  assert.ok(require('node:fs').existsSync(require('node:path').resolve('helpers/admin-notification.helper.js')), 'durable notification service must exist');
  return require('../../helpers/admin-notification.helper');
}
function event(key = 'order-1') { return { key, type: 'order-new', resourceType: 'order', resourceId: '1'.repeat(24), permissions: ['order-view'], message: 'Có đơn hàng mới.' }; }
before(async () => {
  if (db.enabled) await db.connect();
  process.env.JWT_SECRET = 'g5-notifications-fixture'; global.pathAdmin = 'admin';
  const app = express(); app.set('view engine', 'pug'); app.set('views', require('node:path').resolve('views'));
  app.locals.pathAdmin = 'admin'; app.locals.messages = {}; app.locals.settingWebsiteInfo = {};
  app.use(express.json()); app.use(cookies()); app.use((req, res, next) => { req.flash = () => {}; next(); });
  app.use('/admin', require('../../routes/admin/index.route'));
  app.use(require('../../middlewares/http-route.middleware').errorHandler);
  server = require('node:http').createServer(app);
  if (require('node:fs').existsSync(require('node:path').resolve('helpers/admin-notification-socket.helper.js'))) await require('../../helpers/admin-notification-socket.helper').attach(server);
  server.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  if (require('node:fs').existsSync(require('node:path').resolve('helpers/admin-notification.helper.js')) && db.enabled) await notifications().initialize();
});
beforeEach(async () => {
  if (!db.enabled) return;
  await db.reset(); role = await Role.create({ name: 'Order staff', permissions: ['order-view'] });
  accounts = await Account.create([0, 1].map(i => ({ email: `notice${i}@example.invalid`, status: 'active', role: role.id })));
});
after(async () => {
  if (require('node:fs').existsSync(require('node:path').resolve('helpers/admin-notification-socket.helper.js'))) await require('../../helpers/admin-notification-socket.helper').close();
  if (server?.listening) await new Promise(resolve => server.close(resolve)); if (db.enabled) await db.close();
});
function token(index = 0, extra = {}) { const a = accounts[index]; return jwt.sign({ id: a.id, email: a.email, sv: a.sessionVersion || 0, ...extra }, process.env.JWT_SECRET, extra.exp === undefined ? { expiresIn: '1h' } : {}); }
async function call(path, method = 'GET', body, index = 0, extra) {
  const response = await fetch(base + path, { method, redirect: 'manual', headers: { accept: 'application/json', 'content-type': 'application/json', cookie: 'token=' + token(index, extra) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function publish(key = 'order-1') { const service = notifications(); await inTransaction(session => service.record(event(key), session)); await service.drain(); }
it('G5 notification APIs reject unprivileged and staged sessions', async () => {
  const staged = await call('/admin/notification/count', 'GET', undefined, 0, { stage: 'reset-password' });
  assert.equal(staged.status, 401);
  await Role.updateOne({ _id: role.id }, { $set: { permissions: [] } });
  assert.equal((await call('/admin/notification/list')).status, 403);
});
it('G5 persisted offline notifications fan out once and read state belongs to each account', async () => {
  await publish(); await publish();
  const a = await call('/admin/notification/list'), b = await call('/admin/notification/list', 'GET', undefined, 1);
  assert.equal(a.status, 200); assert.equal(a.data.unread, 1); assert.equal(b.data.unread, 1); assert.equal(a.data.items.length, 1);
  assert.equal(a.data.items[0].url, '/admin/order/edit/' + '1'.repeat(24));
  assert.equal((await call('/admin/notification/read/' + a.data.items[0].id, 'PATCH', {})).data.code, 'success');
  assert.equal((await call('/admin/notification/count')).data.unread, 0);
  assert.equal((await call('/admin/notification/count', 'GET', undefined, 1)).data.unread, 1);
  assert.equal((await call('/admin/notification/read/' + b.data.items[0].id, 'PATCH', {})).status, 404);
});
it('G5 rollback has no event and recipient snapshot excludes later-granted staff', async () => {
  const service = notifications();
  await assert.rejects(inTransaction(async session => { await service.record(event('rolled-back'), session); throw new Error('fixture rollback'); }));
  await service.drain(); assert.equal((await call('/admin/notification/count')).data.unread, 0);
  const viewer = await Role.create({ name: 'No orders', permissions: [] });
  await Account.updateOne({ _id: accounts[1]._id }, { $set: { role: viewer.id } });
  await inTransaction(session => service.record(event(), session));
  await Account.updateOne({ _id: accounts[1]._id }, { $set: { role: role.id } });
  await service.drain(); assert.equal((await call('/admin/notification/count', 'GET', undefined, 1)).data.unread, 0);
});
it('G5 permission revocation hides old notifications and exact read-all watermark preserves new ones', async () => {
  await publish('first');
  const snapshot = (await call('/admin/notification/list')).data;
  await new Promise(resolve => setTimeout(resolve, 5)); await publish('second');
  assert.equal((await call('/admin/notification/read-all', 'PATCH', { before: snapshot.before })).data.code, 'success');
  assert.equal((await call('/admin/notification/count')).data.unread, 1);
  await Role.updateOne({ _id: role.id }, { $set: { permissions: ['card-view'] } });
  assert.equal((await call('/admin/notification/count')).data.unread, 0);
  assert.deepEqual((await call('/admin/notification/list')).data.items, []);
});
it('G5 worker crash replay does not create duplicate recipient rows', async () => {
  const service = notifications(); await publish();
  const Event = require('../../models/admin-event.model');
  await Event.updateMany({}, { $set: { state: 'pending', availableAt: new Date(0), leaseUntil: new Date(0) } });
  await service.drain(); assert.equal((await call('/admin/notification/list')).data.items.length, 1);
});
it('G5 socket authenticates HttpOnly cookie, blocks foreign origins and revalidates before delivery', async () => {
  const service = notifications(); const { io } = require('socket.io-client');
  const socket = io(base + '/admin-notifications', { transports: ['websocket'], extraHeaders: { Origin: base, Cookie: 'token=' + token() }, reconnection: false });
  try {
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
    const changed = new Promise(resolve => socket.once('notifications:changed', resolve));
    await publish('socket'); assert.ok(await changed);
    await Account.updateOne({ _id: accounts[0]._id }, { $inc: { sessionVersion: 1 } });
    const disconnected = new Promise(resolve => socket.once('disconnect', resolve));
    await service.invalidate(accounts[0].id); await disconnected;
  } finally { socket.disconnect(); }
  for (const headers of [{ Origin: 'https://foreign.invalid', Cookie: 'token=' + token() }, { Origin: base, Cookie: 'token=' + token(1, { stage: 'card' }) }]) {
    const denied = io(base + '/admin-notifications', { transports: ['websocket'], extraHeaders: headers, reconnection: false, timeout: 1000 });
    try { await new Promise((resolve, reject) => { denied.once('connect_error', resolve); denied.once('connect', () => reject(new Error('unauthorized socket connected'))); }); }
    finally { denied.disconnect(); }
  }
});
it('G5 reconciliation watch waits for persisted deadline and survives operation TTL deletion', async () => {
  const service = notifications(); const Op = require('../../models/card-operation.model');
  const Order = require('../../models/order.model');
  const order = await Order.create({ orderCode: 'G5WATCH', paymentStatus: 'paid', customerId: '2'.repeat(24), items: [{ tourId: '3'.repeat(24), ticketStatus: 'written', checkinOpId: '4'.repeat(24) }] });
  const watch = { opId: '4'.repeat(24), type: 'use-ticket', cardId: 'A'.repeat(32), orderId: order.id, itemIndex: 0, deadline: new Date(Date.now() + 60000) };
  await inTransaction(session => service.watch(watch, session)); await service.drain();
  assert.equal((await call('/admin/notification/count')).data.unread, 0);
  await Op.deleteMany({});
  await require('../../models/admin-notification-watch.model').updateMany({}, { $set: { deadline: new Date(0) } });
  await service.drain(); assert.equal((await call('/admin/notification/count')).data.unread, 1);
  await service.drain(); assert.equal((await call('/admin/notification/count')).data.unread, 1);
});

async function socketConnect(raw, options = {}) {
  const socket = require('socket.io-client').io(base + '/admin-notifications', {
    transports: ['websocket'], extraHeaders: { Origin: base, ...(raw ? { Cookie: 'token=' + raw } : {}) },
    reconnection: false, timeout: 1500, ...options
  });
  const result = await new Promise(resolve => {
    socket.once('connect', () => resolve(true)); socket.once('connect_error', () => resolve(false));
  });
  if (result) connectedSockets.add(socket);
  return { socket, connected: result };
}
async function disconnectAfter(socket, label, work) {
  let timeout;
  const ended = new Promise((resolve, reject) => {
    timeout = setTimeout(() => reject(new Error(label + ' did not disconnect the authenticated socket')), 2000);
    socket.once('disconnect', () => { clearTimeout(timeout); resolve(); });
  });
  try { await work(); await ended; }
  finally { clearTimeout(timeout); socket.disconnect(); }
}
it('G5 socket covers polling origin and inactive/deleted/roleless/staged/expired credentials', async () => {
  const positive = await socketConnect(token(), { transports: ['polling'] });
  assert.equal(positive.connected, true); positive.socket.disconnect();
  const rawNoExpiry = jwt.sign({ id: accounts[0].id, email: accounts[0].email }, process.env.JWT_SECRET);
  for (const raw of [null, rawNoExpiry, token(0, { stage: 'reset-password' }), token(0, { exp: 1 }), token(0, { sv: 999 })]) {
    const result = await socketConnect(raw); result.socket.disconnect(); assert.equal(result.connected, false);
  }
  for (const change of [{ status: 'inactive' }, { status: 'initial' }, { deleted: true }, { role: 'F'.repeat(24) }]) {
    await Account.updateOne({ _id: accounts[0]._id }, { $set: change });
    const result = await socketConnect(token()); result.socket.disconnect(); assert.equal(result.connected, false);
    await Account.updateOne({ _id: accounts[0]._id }, { $set: { status: 'active', deleted: false, role: role.id } });
  }
  await Role.updateOne({ _id: role.id }, { $set: { deleted: true } });
  const missingRole = await socketConnect(token()); missingRole.socket.disconnect(); assert.equal(missingRole.connected, false);
  await Role.updateOne({ _id: role.id }, { $set: { deleted: false } });
  const foreign = await socketConnect(token(), { transports: ['polling'], extraHeaders: { Origin: 'https://foreign.invalid', Cookie: 'token=' + token() } });
  foreign.socket.disconnect(); assert.equal(foreign.connected, false);
});
it('G5 live sockets expire, logout and stop after bound staff card lock/revoke or card-required change', async () => {
  const notices = notifications();
  const short = await socketConnect(token(0, { exp: Math.floor(Date.now() / 1000) + 2 }));
  assert.equal(short.connected, true);
  await new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(new Error('socket did not expire')), 4000); short.socket.once('disconnect', () => { clearTimeout(timeout); resolve(); }); });
  short.socket.disconnect();
  for (const path of ['/admin/account/logout', '/admin/account/logout/', '/admin/ACCOUNT/LOGOUT']) {
    const raw = token(); const logout = await socketConnect(raw); assert.equal(logout.connected, true);
    await disconnectAfter(logout.socket, path, async () => {
      const response = await fetch(base + path, { method: 'POST', headers: { cookie: 'token=' + raw, accept: 'application/json' } });
      assert.equal(response.status, 200);
    });
  }
  const passwordOnly = await socketConnect(token()); assert.equal(passwordOnly.connected, true);
  await Account.updateOne({ _id: accounts[0]._id }, { $set: { cardRequired: true } });
  await disconnectAfter(passwordOnly.socket, 'cardRequired change', () => notices.invalidate(accounts[0].id));
  const Card = require('../../models/card.model');
  const card = await Card.create({ cardId: 'C'.repeat(32), cardType: 'staff', ownerId: accounts[0].id, status: 'active' });
  for (const status of ['locked', 'revoked']) {
    await Card.updateOne({ _id: card._id }, { $set: { status: 'active', isCurrent: true } });
    const result = await socketConnect(token(0, { cardId: card.cardId })); assert.equal(result.connected, true);
    await Card.updateOne({ _id: card._id }, { $set: { status, isCurrent: status !== 'revoked' } });
    await disconnectAfter(result.socket, 'bound card ' + status, () => notices.invalidate(accounts[0].id));
  }
});
