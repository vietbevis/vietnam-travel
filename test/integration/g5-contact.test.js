const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookies = require('cookie-parser');
const jwt = require('jsonwebtoken');
const db = require('../helpers/db');
const Contact = require('../../models/contact.model');
const Account = require('../../models/account-admin.model');
const Role = require('../../models/role.model');
const it = (name, work) => test(name, { skip: !db.enabled }, work);
let server, base, actor, role;
before(async () => {
  if (db.enabled) { await db.connect(); await Contact.init(); }
  process.env.JWT_SECRET = 'g5-fixture-only'; global.pathAdmin = 'admin';
  const app = express(); app.set('view engine', 'pug'); app.set('views', require('node:path').resolve('views'));
  app.locals.pathAdmin = 'admin'; app.locals.messages = {}; app.locals.settingWebsiteInfo = {};
  app.use(express.json()); app.use(cookies()); app.use((req, res, next) => { req.flash = () => {}; next(); });
  app.use('/contact', require('../../routes/client/contact.route'));
  app.use('/admin', require('../../routes/admin/index.route'));
  app.use(require('../../middlewares/http-route.middleware').errorHandler);
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => {
  if (!db.enabled) return;
  await db.reset(); role = await Role.create({ name: 'Contacts', permissions: ['contact-view', 'contact-delete'] });
  actor = await Account.create({ email: 'contacts@example.invalid', status: 'active', role: role.id });
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); if (db.enabled) await db.close(); });
function token() { return jwt.sign({ id: actor.id, email: actor.email }, process.env.JWT_SECRET); }
async function call(url, method = 'GET', body, auth = true) {
  const response = await fetch(base + url, { method, redirect: 'manual', headers: {
    accept: method === 'GET' ? 'text/html' : 'application/json', 'content-type': 'application/json', ...(auth ? { cookie: 'token=' + token() } : {})
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text(); let data; try { data = JSON.parse(text); } catch {}
  return { status: response.status, text, data };
}
it('G5 newsletter rejects malformed and mass-assigned fields before writing', async () => {
  for (const email of ['', 'bad', { $ne: null }, ['a@example.com']]) {
    const result = await call('/contact/create', 'POST', { email }, false);
    assert.equal(result.data?.code, 'error');
  }
  const result = await call('/contact/create', 'POST', { email: 'good@example.com', deleted: true, deletedBy: actor.id }, false);
  assert.equal(result.data?.code, 'error'); assert.equal(await Contact.countDocuments(), 0);
});
it('G5 newsletter canonicalizes email and only one concurrent registration wins', async () => {
  const results = await Promise.all(Array.from({ length: 5 }, (_, i) => call('/contact/create', 'POST', {
    email: i % 2 ? '  NEWS@Example.com  ' : 'news@example.com'
  }, false)));
  assert.equal(results.filter(row => row.data?.code === 'success').length, 1);
  assert.equal(await Contact.countDocuments(), 1);
  assert.equal((await Contact.findOne()).email, 'news@example.com');
});
it('G5 legacy mixed-case email blocks duplicates and soft-deleted subscription restores same row', async () => {
  const row = await Contact.create({ email: 'LEGACY@Example.com' });
  assert.equal((await call('/contact/create', 'POST', { email: ' legacy@example.com ' }, false)).data?.code, 'error');
  await Contact.updateOne({ _id: row._id }, { $set: { deleted: true, deletedAt: new Date(), deletedBy: actor.id } });
  assert.equal((await call('/contact/create', 'POST', { email: 'legacy@example.com' }, false)).data?.code, 'success');
  assert.equal(await Contact.countDocuments(), 1); assert.equal((await Contact.findById(row.id)).deleted, false);
});
it('G5 contact search literal and Vietnam date filters share counts and clamp page', async () => {
  await Contact.create(Array.from({ length: 12 }, (_, i) => ({ email: `person${i}@example.com`, createdAt: new Date('2026-11-29T18:00:00Z') })));
  await Contact.create({ email: 'other@example.com', createdAt: new Date('2026-11-28T18:00:00Z') });
  const page = await call('/admin/contact/list?keyword=person&startDate=2026-11-30&endDate=2026-11-30&pageSize=5&page=99');
  assert.equal(page.status, 200); assert.match(page.text, /person/); assert.doesNotMatch(page.text, /other@example.com/);
  assert.match(page.text, /data-list-filter/); assert.match(page.text, /data-list-action="delete"/);
  assert.equal((await call('/admin/contact/list?keyword=%5B')).status, 200);
  assert.equal((await call('/admin/contact/list?startDate=2026-12-01&endDate=2026-11-01')).status, 400);
});
it('G5 contact single and bulk soft deletion require distinct permission and valid complete set', async () => {
  const rows = await Contact.create([{ email: 'one@example.com' }, { email: 'two@example.com' }]);
  await Role.updateOne({ _id: role.id }, { $set: { permissions: ['contact-view'] } });
  assert.equal((await call('/admin/contact/delete/' + rows[0].id, 'PATCH', {})).status, 403);
  assert.equal((await Contact.findById(rows[0].id)).deleted, false);
  assert.doesNotMatch((await call('/admin/contact/list')).text, /data-list-action="delete"/);
  await Role.updateOne({ _id: role.id }, { $set: { permissions: ['contact-view', 'contact-delete'] } });
  const stale = await call('/admin/contact/change-multi', 'PATCH', { status: 'delete', ids: [rows[0].id, '1'.repeat(24)] });
  assert.equal(stale.status, 409); assert.equal(await Contact.countDocuments({ deleted: false }), 2);
  assert.equal((await call('/admin/contact/delete/' + rows[0].id, 'PATCH', {})).data?.code, 'success');
  const saved = await Contact.findById(rows[0].id); assert.equal(saved.deletedBy, actor.id); assert.ok(saved.deletedAt);
  assert.equal((await call('/admin/contact/change-multi', 'PATCH', { status: 'delete', ids: [rows[1].id] })).data?.code, 'success');
  assert.equal(await Contact.countDocuments({ deleted: false }), 0);
});
it('G5 contact bulk rejects duplicate IDs and rolls back a database failure', async () => {
  const rows = await Contact.create([{ email: 'a@example.com' }, { email: 'b@example.com' }]);
  assert.equal((await call('/admin/contact/change-multi', 'PATCH', { status: 'delete', ids: [rows[0].id, rows[0].id] })).status, 400);
  const updateMany = Contact.updateMany;
  Contact.updateMany = async (...args) => { await updateMany.apply(Contact, args); throw new Error('fixture rollback'); };
  try { assert.equal((await call('/admin/contact/change-multi', 'PATCH', { status: 'delete', ids: rows.map(row => row.id) })).status, 500); }
  finally { Contact.updateMany = updateMany; }
  assert.equal(await Contact.countDocuments({ deleted: false }), 2);
});
