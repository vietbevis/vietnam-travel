const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookies = require('cookie-parser');
const jwt = require('jsonwebtoken');
const db = require('../helpers/db');
const Order = require('../../models/order.model');
const Tour = require('../../models/tour.model');
const City = require('../../models/city.model');
const Customer = require('../../models/customer.model');
const Card = require('../../models/card.model');
const it = (title, run) => test(title, { skip: !db.enabled }, run);
let server, base, city, tour;
before(async () => {
  if (!db.enabled) return;
  process.env.JWT_SECRET = 'g6-isolated-client-only';
  await db.connect();
  await Promise.all([Order, Tour, City, Customer, Card].map(model => model.init()));
  const app = express();
  app.set('view engine', 'pug');
  Object.assign(app.locals, { messages: {}, categoryList: [], settingWebsiteInfo: {} });
  app.use(cookies(), express.json());
  app.use((req, res, next) => { res.locals.categoryList = []; next(); });
  app.use(require('../../middlewares/client/customer-auth.middleware').optional);
  app.use('/cart', require('../../routes/client/cart.route'));
  app.use('/order', require('../../routes/client/order.route'));
  app.use(require('../../middlewares/http-route.middleware').errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => {
  if (!db.enabled) return;
  await db.reset();
  city = await City.create({ name: 'Điểm đi G6' });
  tour = await Tour.create({ name: 'Chuyến đi G6', status: 'active', locations: [city.id], departureDate: new Date('2035-01-01'),
    priceNewAdult: 100000, priceNewChildren: 50000, priceNewBaby: 0, stockAdult: 5, stockChildren: 3, stockBaby: 1 });
});
after(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await db.close();
});
const item = () => ({ tourId: tour.id, locationFrom: city.id, quantityAdult: 1, quantityChildren: 0, quantityBaby: 0, checked: true });
async function request(path, body, cookie) {
  return fetch(base + path, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: {
    ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {})
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
}
async function intent(cookie) {
  const response = await request('/order/checkout-session', undefined, cookie);
  return { cookie: cookie || response.headers.get('set-cookie').split(';')[0], intentId: (await response.json()).intentId };
}
async function place(session, items = [item()]) {
  const response = await request('/order/create', { fullName: 'Khách G6', phone: '0901234567', paymentMethod: 'money', items, intentId: session.intentId }, session.cookie);
  return response.json();
}
it('cart retains closed/expired/deleted and reduced-stock entries without mutating source selections', async () => {
  const selected = { ...item(), quantityAdult: 7, priceNewAdult: 90000, stockAdult: 8 };
  let response = await request('/cart/detail', [selected]);
  let row = (await response.json()).cart[0];
  assert.equal(row.available, false);
  assert.equal(row.quantityAdult, 7);
  assert.equal(row.priceNewAdult, 100000);
  assert.match(row.notices.join(' '), /giá.*chỗ/is);
  await Tour.updateOne({ _id: tour.id }, { status: 'inactive', deleted: true });
  row = (await (await request('/cart/detail', [selected])).json()).cart[0];
  assert.equal(row.tourId, selected.tourId);
  assert.equal(row.quantityAdult, 7);
  assert.match(row.notices.join(' '), /ngừng hoạt động/);
  await Tour.deleteOne({ _id: tour.id });
  const missing = await (await request('/cart/detail', [selected])).json();
  assert.equal(missing.cart.length, 1);
  assert.equal(missing.cart[0].available, false);
});
it('expired departure and stale quoted prices roll back stock, order and guest profile', async () => {
  const session = await intent();
  await Tour.updateOne({ _id: tour.id }, { departureDate: new Date('2000-01-01') });
  assert.equal((await place(session)).code, 'error');
  assert.equal(await Order.countDocuments(), 0);
  assert.equal((await Tour.findById(tour.id)).stockAdult, 5);
  await Tour.updateOne({ _id: tour.id }, { departureDate: new Date('2035-01-01') });
  const conflict = await place(session, [{ ...item(), expectedPrices: [90000, 50000, 0] }]);
  assert.equal(conflict.errorCode, 'PRICE_CHANGED');
  assert.equal(await Customer.countDocuments(), 0);
  assert.equal(await Order.countDocuments(), 0);
  assert.equal((await Tour.findById(tour.id)).stockAdult, 5);
});
it('successful guest checkout creates one scoped profile and replay never duplicates it or claims a member', async () => {
  const member = await Customer.create({ fullName: 'Member same phone', email: 'member@g6.invalid', phone: '0901234567' });
  const session = await intent();
  const result = await place(session);
  assert.equal(result.code, 'success');
  const stored = await Order.findById(result.orderId).lean();
  assert.equal(stored.customerId, undefined);
  assert.ok(stored.guestCustomerId);
  assert.notEqual(stored.guestCustomerId, member.id);
  const guest = await Customer.findById(stored.guestCustomerId).lean();
  assert.equal(guest.customerKind, 'guest');
  assert.equal(guest.totalSpent, 0);
  assert.equal((await place(session)).orderId, result.orderId);
  assert.equal(await Customer.countDocuments({ customerKind: 'guest' }), 1);
  const anotherSession = await intent();
  const another = await place(anotherSession);
  assert.equal(another.code, 'success');
  assert.equal(await Customer.countDocuments({ customerKind: 'guest' }), 2);
});
it('My Orders uses live card session and owned snapshots across filters and blocks guessed detail IDs', async () => {
  const owner = await Customer.create({ fullName: 'Owner G6', email: 'owner@g6.invalid' });
  const stranger = await Customer.create({ fullName: 'Stranger G6', email: 'other@g6.invalid' });
  const card = await Card.create({ cardId: 'AC'.repeat(16), ownerId: owner.id, cardType: 'customer', status: 'active' });
  const cookie = 'customerToken=' + jwt.sign({ customerId: owner.id, cardId: card.cardId }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const own = await Order.create({ orderCode: 'G6-OWN', customerId: owner.id, items: [{ name: 'Tour snapshot G6', tourId: tour.id,
    locationFrom: city.id, quantityAdult: 2, quantityChildren: 1, quantityBaby: 0, priceNewAdult: 100000, priceNewChildren: 50000, priceNewBaby: 0, ticketStatus: 'written', departureDate: new Date('2035-01-01') }],
    subTotal: 250000, discount: 10000, total: 240000, paymentMethod: 'card', paymentStatus: 'paid', status: 'done' });
  const other = await Order.create({ orderCode: 'G6-FOREIGN', customerId: stranger.id, status: 'done' });
  const response = await request('/order/mine?q=snapshot&status=done&pageSize=5&customerId=' + stranger.id, undefined, cookie);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /G6-OWN/);
  assert.doesNotMatch(html, /G6-FOREIGN/);
  const detail = await request('/order/mine/' + own.id, undefined, cookie);
  assert.equal(detail.status, 200);
  assert.match(await detail.text(), /Đã ghi thẻ/);
  assert.equal((await request('/order/mine/' + other.id, undefined, cookie)).status, 404);
  await Card.updateOne({ _id: card._id }, { status: 'locked' });
  assert.equal((await request('/order/mine', undefined, cookie)).headers.get('location'), '/account/login');
});
