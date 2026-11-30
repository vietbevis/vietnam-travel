const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const db = require('../helpers/db');
const Setting = require('../../models/setting-website-info.model');
const Tour = require('../../models/tour.model');
const City = require('../../models/city.model');
const Order = require('../../models/order.model');
const cloud = require('../../helpers/cloudinary.helper');
const it = (name, work) => test(name, { skip: !db.enabled }, work);
const data = {
  facebookUrl: 'https://facebook.com/fixture', youtubeUrl: 'https://youtube.com/@fixture',
  zaloUrl: 'https://zalo.me/0901234567', tiktokUrl: 'https://www.tiktok.com/@fixture', instagramUrl: 'https://instagram.com/fixture',
  bankAccountName: 'NGUYEN VAN A', bankAccountNumber: '00123456789', bankName: 'Ngân hàng fixture'
};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH9kAAAAASUVORK5CYII=', 'base64');
let server, base;
before(async () => {
  if (!db.enabled) return;
  global.pathAdmin = 'admin'; process.env.JWT_SECRET = 'g5-bank-fixture-only';
  await db.connect(); await Promise.all([Setting, Order, Tour, City].map(model => model.init()));
  const app = express(); app.set('view engine', 'pug');
  Object.assign(app.locals, { pathAdmin: 'admin', messages: {}, categoryList: [], account: {} });
  app.use(cookieParser(), express.json());
  app.use((req, res, next) => {
    // Isolated fixture authentication context; production auth is covered by G5 auth/RBAC suites.
    req.permissions = req.get('x-fixture-role') === 'viewer' ? ['website-view'] : ['website-view', 'website-edit'];
    res.locals.permissions = req.permissions;
    req.flash = () => {}; next();
  });
  app.use(require('../../middlewares/website-info.middleware').websiteInfo);
  app.use('/admin/setting', require('../../routes/admin/setting.route'));
  app.use('/order', require('../../routes/client/order.route'));
  app.get('/', (req, res) => res.render('client/layouts/default', { pageTitle: 'Fixture' }));
  app.use((error, req, res, next) => res.status(400).json({ code: 'error', message: error.message }));
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => { if (db.enabled) await db.reset(); });
after(async () => { if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await db.close(); } });
function patch(body, headers = {}) {
  return fetch(base + '/admin/setting/website-info', { method: 'PATCH', headers: { ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body instanceof FormData ? body : JSON.stringify(body) });
}
function imageForm(before = '', clear = false, file = true) {
  const form = new FormData(); form.append('imageChanges', JSON.stringify({ bankQr: { before, clear } }));
  if (file) form.append('bankQr', new Blob([png], { type: 'image/png' }), 'bank.png'); return form;
}
async function bankOrder(method = 'bank') {
  const city = await City.create({ name: 'Fixture city' });
  const tour = await Tour.create({ name: 'Fixture tour', status: 'active', locations: [city.id], departureDate: new Date('2030-12-01'), priceNewAdult: 50000, priceNewChildren: 0, priceNewBaby: 0, stockAdult: 3, stockChildren: 3, stockBaby: 3 });
  const session = await fetch(base + '/order/checkout-session');
  const cookie = session.headers.get('set-cookie').split(';')[0], { intentId } = await session.json();
  const response = await fetch(base + '/order/create', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName: 'Khách hàng fixture', phone: '0901234567', paymentMethod: method, intentId, items: [{ tourId: tour.id, locationFrom: city.id, quantityAdult: 1, quantityChildren: 0, quantityBaby: 0 }] }) });
  return { response, body: await response.json(), cookie, tour };
}
it('social and bank settings persist and immediately render on Client; readonly role cannot mutate', async t => {
  let uploads = 0; t.mock.method(cloud, 'uploadFormImage', async () => { uploads++; throw new Error('must not upload'); });
  const denied = await patch(imageForm(), { 'x-fixture-role': 'viewer' }); assert.equal(denied.status, 403); assert.equal(uploads, 0);
  const saved = await patch(data); assert.equal((await saved.json()).code, 'success');
  const row = await Setting.findOne().lean(); for (const [key, value] of Object.entries(data)) assert.equal(row[key], value);
  const html = await (await fetch(base)).text();
  for (const key of Object.keys(data).filter(key => key.endsWith('Url'))) assert.ok(html.includes(data[key]));
  const view = await (await fetch(base + '/admin/setting/website-info', { headers: { 'x-fixture-role': 'viewer' } })).text();
  const form = view.match(/<form id="setting-website-info-form"[\s\S]*?<\/form>/)?.[0];
  assert.ok(form); assert.match(form, /name="bankAccountNumber"[^>]*readonly/); assert.doesNotMatch(form, /<button[^>]*type="submit"/);
});
it('QR uses existing upload, preserve, replace, stale-conflict and explicit-clear semantics', async t => {
  let index = 0; const removed = [];
  t.mock.method(cloud, 'uploadFormImage', async () => ({ url: `https://fixture.invalid/qr-${++index}.png`, publicId: 'fixture-' + index }));
  t.mock.method(cloud, 'removeNewFormImage', async id => removed.push(id));
  assert.equal((await (await patch(imageForm())).json()).code, 'success');
  assert.equal((await Setting.findOne()).bankQr, 'https://fixture.invalid/qr-1.png');
  await patch(data); assert.equal((await Setting.findOne()).bankQr, 'https://fixture.invalid/qr-1.png');
  assert.equal((await patch(imageForm('wrong-before'))).status, 409); assert.deepEqual(removed, ['fixture-2']);
  assert.equal((await (await patch(imageForm('https://fixture.invalid/qr-1.png'))).json()).code, 'success');
  assert.equal((await Setting.findOne()).bankQr, 'https://fixture.invalid/qr-3.png');
  assert.equal((await (await patch(imageForm('https://fixture.invalid/qr-3.png', true, false))).json()).code, 'success');
  assert.equal((await Setting.findOne()).bankQr, '');
});
it('invalid social URL cleans newly uploaded QR and does not partially overwrite bank details', async t => {
  await Setting.create(data); const removed = [];
  t.mock.method(cloud, 'uploadFormImage', async () => ({ url: 'https://fixture.invalid/reject.png', publicId: 'rejected-upload' }));
  t.mock.method(cloud, 'removeNewFormImage', async id => removed.push(id));
  const form = imageForm(); form.append('instagramUrl', 'javascript:alert(1)'); form.append('bankAccountNumber', '999');
  assert.equal((await (await patch(form)).json()).code, 'error'); assert.deepEqual(removed, ['rejected-upload']);
  assert.equal((await Setting.findOne()).bankAccountNumber, data.bankAccountNumber); assert.equal((await Setting.findOne()).bankQr, undefined);
});
it('bank checkout stays unpaid and its owner sees exact code/amount/payee; another guest cannot read the order', async () => {
  await Setting.create({ ...data, bankQr: 'https://fixture.invalid/bank.png' });
  const placed = await bankOrder(); assert.equal(placed.body.code, 'success');
  const order = await Order.findById(placed.body.orderId); assert.equal(order.paymentStatus, 'unpaid'); assert.equal(order.total, 50000);
  const owned = await fetch(base + '/order/success?orderId=' + order.id, { headers: { Cookie: placed.cookie }, redirect: 'manual' });
  assert.equal(owned.status, 200); const html = await owned.text(); assert.ok(html.includes(data.bankAccountNumber)); assert.ok(html.includes(order.orderCode)); assert.match(html, /50\.000/); assert.match(html, /data-bank-transfer/);
  const other = await fetch(base + '/order/success?orderId=' + order.id, { redirect: 'manual' }); assert.equal(other.status, 302); assert.ok(!(await other.text()).includes(order.orderCode));
  assert.equal((await Order.findById(order.id)).paymentStatus, 'unpaid');
  for (const changes of [{ paymentStatus: 'paid' }, { paymentStatus: 'unpaid', status: 'cancel' }]) {
    await Order.updateOne({ _id: order.id }, changes);
    const hidden = await (await fetch(base + '/order/success?orderId=' + order.id, { headers: { Cookie: placed.cookie } })).text(); assert.doesNotMatch(hidden, /data-bank-transfer/);
  }
});
it('new MoMo checkout is rejected without order or stock writes; historical MoMo is readable', async () => {
  const rejected = await bankOrder('momo'); assert.equal(rejected.body.code, 'error'); assert.equal(await Order.countDocuments(), 0); assert.equal((await Tour.findById(rejected.tour.id)).stockAdult, 3);
  const placed = await bankOrder(); await Order.updateOne({ _id: placed.body.orderId }, { paymentMethod: 'momo' });
  const old = await (await fetch(base + '/order/success?orderId=' + placed.body.orderId, { headers: { Cookie: placed.cookie } })).text();
  assert.match(old, /MoMo \(ngừng hỗ trợ\)/); assert.doesNotMatch(old, /data-bank-transfer|payment-momo/);
});
