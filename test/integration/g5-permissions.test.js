const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const cookies = require('cookie-parser');
const jwt = require('jsonwebtoken');
const { spawnSync } = require('node:child_process');
const parse5 = require('parse5');
const db = require('../helpers/db');
const Account = require('../../models/account-admin.model');
const Role = require('../../models/role.model');
const Contact = require('../../models/contact.model');
const Website = require('../../models/setting-website-info.model');
const Notice = require('../../models/admin-notification.model');
const all = require('../../config/permission').permissionList.map(row => row.value);
const it = (name, work) => test(name, { skip: !db.enabled }, work);
const previousGate = process.env.ADMIN_LEGACY_PERMISSION_FALLBACK;
let server, base, actor, role, target, targetRole, contact;
before(async () => {
  if (!db.enabled) return;
  process.env.JWT_SECRET = 'g5-permission-isolated-secret'; global.pathAdmin = 'admin';
  await db.connect(); await Promise.all([Contact, Notice].map(model => model.init()));
  const app = express(); app.set('view engine', 'pug'); app.set('views', path.resolve('views'));
  Object.assign(app.locals, { pathAdmin: 'admin', messages: {}, settingWebsiteInfo: {}, cardAgentUrl: 'http://127.0.0.1:32058' });
  app.use(express.json(), cookies(), (req, res, next) => { req.flash = () => {}; next(); });
  app.use('/admin', require('../../routes/admin/index.route'));
  app.use(require('../../middlewares/http-route.middleware').errorHandler);
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => {
  if (!db.enabled) return;
  await db.reset(); process.env.ADMIN_LEGACY_PERMISSION_FALLBACK = '0';
  role = await Role.create({ name: 'G5 actor', permissions: [] });
  targetRole = await Role.create({ name: 'G5 target role', permissions: [] });
  [actor, target] = await Account.create([
    { fullName: 'G5 Actor', email: 'actor@example.com', status: 'active', password: 'fixture-only', role: role.id },
    { fullName: 'G5 Target', email: 'target@example.com', status: 'active', password: 'fixture-only', role: targetRole.id }
  ]);
  contact = await Contact.create({ email: 'subscriber@example.com', emailKey: 'subscriber@example.com' });
  await Website.create({ websiteName: 'Fixture original' });
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (db.enabled) await db.close();
  if (previousGate === undefined) delete process.env.ADMIN_LEGACY_PERMISSION_FALLBACK;
  else process.env.ADMIN_LEGACY_PERMISSION_FALLBACK = previousGate;
});
const token = extra => jwt.sign({ id: actor.id, email: actor.email, sv: 0, ...extra }, process.env.JWT_SECRET, { expiresIn: '5m' });
async function call(route, method = 'GET', body, options = {}) {
  const response = await fetch(base + '/admin' + route, { method, redirect: 'manual', headers: {
    accept: options.json ? 'application/json' : 'text/html', 'content-type': 'application/json',
    ...(options.anonymous ? {} : { cookie: 'token=' + (options.token || token()) })
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const html = await response.text(); let data; try { data = JSON.parse(html); } catch {}
  return { status: response.status, html, data, location: response.headers.get('location') };
}
const grant = permissions => Role.updateOne({ _id: role.id }, { $set: { permissions } });
function nodes(html) {
  const found = [];
  const walk = node => { if (node.tagName) found.push({ tag: node.tagName, attrs: Object.fromEntries((node.attrs || []).map(attr => [attr.name, attr.value])) }); for (const child of node.childNodes || []) walk(child); };
  walk(parse5.parse(html)); return found;
}
const hrefs = html => nodes(html).filter(node => node.tag === 'a').map(node => node.attrs.href);
const pageRoutes = ['/dashboard', '/category/list', '/tour/list', '/order/list', '/user/list', '/contact/list', '/setting/list', '/setting/website-info', '/setting/account-admin/list', '/setting/role/list', '/card/list', '/card/log', '/card/checkin', '/notification/list'];
it('G5 anonymous sessions cannot open Admin pages or write through direct module endpoints', async () => {
  for (const route of pageRoutes) {
    const response = await call(route, 'GET', undefined, { anonymous: true });
    assert.equal(response.status, 302, route); assert.match(response.location, /account\/login/);
  }
  for (const [route, method] of [['/contact/delete/' + contact.id, 'PATCH'], ['/setting/account-admin/delete/' + target.id, 'PATCH'], ['/setting/role/delete/' + targetRole.id, 'PATCH'], ['/upload/image', 'POST'], ['/notification/read-all', 'PATCH']]) assert.equal((await call(route, method, {}, { anonymous: true, json: true })).status, 401, route);
  assert.equal((await Contact.findById(contact.id)).deleted, false);
});
it('G5 valid zero-permission session retains own profile without module menu, bell or direct access', async () => {
  const page = await call('/profile/edit'); assert.equal(page.status, 200);
  const links = hrefs(page.html);
  for (const route of ['/dashboard', '/category/list', '/tour/list', '/order/list', '/user/list', '/contact/list', '/setting/list', '/card/list', '/card/issue', '/card/checkin', '/card/log', '/notification/list']) assert.ok(!links.includes('/admin' + route), route);
  assert.ok(!nodes(page.html).some(node => Object.hasOwn(node.attrs, 'data-admin-notifications')));
  for (const route of pageRoutes) assert.equal((await call(route)).status, 403, route);
  for (const extra of [{ stage: 'card' }, { stage: 'reset-password' }]) assert.equal((await call('/notification/count', 'GET', undefined, { json: true, token: token(extra) })).status, 401);
});
it('G5 readonly Contact, Staff and Role pages omit row, bulk, create and edit controls', async () => {
  await grant(['contact-view', 'account-admin-view', 'role-view', 'website-view']);
  for (const route of ['/contact/list', '/setting/account-admin/list', '/setting/role/list']) {
    const response = await call(route); assert.equal(response.status, 200, route);
    assert.ok(!nodes(response.html).some(node => Object.hasOwn(node.attrs, 'data-list-action')), route + ' row actions');
    assert.ok(!nodes(response.html).some(node => Object.hasOwn(node.attrs, 'data-list-bulk')), route + ' bulk');
    assert.ok(!hrefs(response.html).some(href => /^\/admin\/setting\/(account-admin|role)\/(create|edit)\b/.test(href || '')), route + ' write links');
  }
  const website = await call('/setting/website-info'); assert.equal(website.status, 200);
  assert.ok(nodes(website.html).some(node => node.attrs.id === 'websiteName' && Object.hasOwn(node.attrs, 'readonly')));
  assert.ok(nodes(website.html).filter(node => ['logo', 'favicon'].includes(node.attrs.name)).every(node => Object.hasOwn(node.attrs, 'disabled')));
});
it('G5 readonly forged writes and upload fail before changing persisted resources', async () => {
  await grant(['contact-view', 'account-admin-view', 'role-view', 'website-view']);
  const requests = [
    ['/contact/delete/' + contact.id, 'PATCH', {}], ['/contact/change-multi', 'PATCH', { ids: [contact.id], status: 'delete' }],
    ['/setting/account-admin/status/' + target.id, 'PATCH', { status: 'inactive' }], ['/setting/account-admin/delete/' + target.id, 'PATCH', {}],
    ['/setting/account-admin/edit/' + target.id, 'PATCH', { status: 'inactive' }], ['/setting/role/delete/' + targetRole.id, 'PATCH', {}],
    ['/setting/role/edit/' + targetRole.id, 'PATCH', { name: 'forged', permissions: [] }], ['/setting/website-info', 'PATCH', { websiteName: 'forged' }], ['/upload/image', 'POST', {}]
  ];
  for (const [route, method, body] of requests) assert.equal((await call(route, method, body, { json: true })).status, 403, route);
  assert.equal((await Contact.findById(contact.id)).deleted, false);
  const account = await Account.findById(target.id); assert.equal(account.status, 'active'); assert.equal(account.deleted, false); assert.equal(account.sessionVersion, 0);
  assert.equal((await Role.findById(targetRole.id)).name, 'G5 target role'); assert.equal((await Website.findOne()).websiteName, 'Fixture original');
});
it('G5 delete-only capability does not grant list/menu but authorizes its exact direct action', async () => {
  await grant(['contact-delete']);
  assert.equal((await call('/contact/list')).status, 403);
  assert.ok(!hrefs((await call('/profile/edit')).html).includes('/admin/contact/list'));
  assert.equal((await call('/contact/delete/' + contact.id, 'PATCH', {}, { json: true })).data.code, 'success');
  assert.equal((await Contact.findById(contact.id)).deleted, true);
  assert.equal((await call('/setting/account-admin/delete/' + target.id, 'PATCH', {}, { json: true })).status, 403);
});
it('G5 limited account and Role writers cannot delegate to or edit higher-permission targets', async () => {
  await grant(['account-admin-create', 'account-admin-edit', 'role-create', 'role-edit']);
  await Role.updateOne({ _id: targetRole.id }, { $set: { permissions: all } });
  for (const [route, method, body] of [
    ['/setting/account-admin/create', 'POST', { fullName: 'Forged account', email: 'forged@example.com', password: 'Password1!', role: targetRole.id, status: 'active' }],
    ['/setting/account-admin/edit/' + target.id, 'PATCH', { status: 'inactive' }],
    ['/setting/role/edit/' + targetRole.id, 'PATCH', { name: 'forged', permissions: [] }],
    ['/setting/role/create', 'POST', { name: 'forged-high', permissions: ['contact-delete'] }]
  ]) assert.equal((await call(route, method, body, { json: true })).data.code, 'error', route);
  assert.equal(await Account.countDocuments({ email: 'forged@example.com' }), 0);
  assert.equal((await Account.findById(target.id)).status, 'active'); assert.equal((await Role.findById(targetRole.id)).name, 'G5 target role');
  assert.equal(await Role.countDocuments({ name: 'forged-high' }), 0);
});
it('G5 legacy fallback grants only original delegated capabilities and never the three new deletes', async () => {
  const legacy = ['card-view', 'card-issue', 'card-edit', 'card-lock', 'card-revoke', 'card-reset-pin', 'card-topup', 'card-checkin', 'card-log-view', 'dashboard-view', 'category-view', 'category-create', 'category-edit', 'category-delete', 'category-trash', 'tour-view', 'tour-create', 'tour-edit', 'tour-delete', 'tour-trash', 'order-view', 'order-edit', 'order-delete', 'order-trash'];
  await grant(legacy); process.env.ADMIN_LEGACY_PERMISSION_FALLBACK = '1';
  assert.equal((await call('/contact/list')).status, 200);
  assert.ok(!nodes((await call('/contact/list')).html).some(node => Object.hasOwn(node.attrs, 'data-list-action')));
  for (const route of ['/contact/delete/' + contact.id, '/setting/account-admin/delete/' + target.id, '/setting/role/delete/' + targetRole.id]) assert.equal((await call(route, 'PATCH', {}, { json: true })).status, 403, route);
  process.env.ADMIN_LEGACY_PERMISSION_FALLBACK = '0'; assert.equal((await call('/contact/list')).status, 403);
  await grant([...legacy, 'contact-view']); assert.equal((await call('/contact/list')).status, 200);
});
it('G5 notifications require source rights, recipient identity and current permissions for every HTTP action', async () => {
  await grant(['order-view']);
  const [own, hidden, foreign] = await Notice.create([
    { eventId: 'own', recipientId: actor.id, permissions: ['order-view'], message: 'Visible order', resourceType: 'order', resourceId: target.id },
    { eventId: 'hidden', recipientId: actor.id, permissions: ['card-view', 'card-log-view'], message: 'Hidden reconciliation', resourceType: 'card', resourceId: 'A'.repeat(32) },
    { eventId: 'foreign', recipientId: target.id, permissions: ['order-view'], message: 'Foreign recipient', resourceType: 'order', resourceId: target.id }
  ]);
  const profile = await call('/profile/edit'); assert.ok(nodes(profile.html).some(node => Object.hasOwn(node.attrs, 'data-admin-notifications')));
  const list = await call('/notification/list', 'GET', undefined, { json: true }); assert.equal(list.status, 200);
  assert.deepEqual(list.data.items.map(item => item.id), [own.id]); assert.equal(list.data.unread, 1);
  for (const row of [hidden, foreign]) assert.equal((await call('/notification/read/' + row.id, 'PATCH', {}, { json: true })).status, 404);
  assert.equal((await Notice.findById(foreign.id)).readAt, null);
  await grant([]);
  for (const [route, method, body] of [['/notification/list', 'GET'], ['/notification/count', 'GET'], ['/notification/read/' + own.id, 'PATCH', {}], ['/notification/read-all', 'PATCH', { before: new Date().toISOString() }]]) assert.equal((await call(route, method, body, { json: true })).status, 403, route);
  assert.equal((await Notice.findById(own.id)).readAt, null);
  assert.ok(!nodes((await call('/profile/edit')).html).some(node => Object.hasOwn(node.attrs, 'data-admin-notifications')));
});
it('G5 read-only data audit detects fixture collisions without changing documents or indexes', async () => {
  await Contact.create([{ email: ' Duplicate.Private@EXAMPLE.COM ' }, { email: 'duplicate.private@example.com', deleted: true }, { email: 'bad' }]);
  await Account.create({ email: ' ACTOR@EXAMPLE.COM ', deleted: true, status: 'inactive' });
  const mongoose = require('mongoose');
  async function snapshot() {
    const collections = await mongoose.connection.db.listCollections().toArray();
    return JSON.stringify(await Promise.all(collections.sort((a, b) => a.name.localeCompare(b.name)).map(async collection => ({ name: collection.name,
      rows: await mongoose.connection.db.collection(collection.name).find().sort({ _id: 1 }).toArray(),
      indexes: await mongoose.connection.db.collection(collection.name).listIndexes().toArray()
    }))));
  }
  const original = await snapshot();
  const result = spawnSync(process.execPath, [path.resolve('scripts/g5-data-audit.js'), '--uri', process.env.TEST_DATABASE], { encoding: 'utf8', timeout: 15000 });
  assert.equal(result.status, 3, result.stderr);
  const report = JSON.parse(result.stdout); assert.equal(report.mode, 'read-only'); assert.equal(report.readyForRollout, false);
  assert.equal(report.contacts.duplicates.length, 1); assert.equal(report.accounts.duplicates.length, 1); assert.equal(report.contacts.invalid.length, 1);
  assert.doesNotMatch(result.stdout + result.stderr, /duplicate\.private|actor@example|fixture-only|mongodb:\/\//i);
  assert.equal(await snapshot(), original);
});
