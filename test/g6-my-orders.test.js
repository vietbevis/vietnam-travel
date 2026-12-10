const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Order = require('../models/order.model');
const { list } = require('../controllers/client/my-orders.controller');
const ownerId = '1'.repeat(24);

test('My Orders derives owner from session, keeps filters/page and projects only public order fields', async t => {
  let match, projection, offset;
  t.mock.method(Order, 'countDocuments', async filter => { match = filter; return 23; });
  t.mock.method(Order, 'find', filter => {
    assert.deepEqual(filter, match);
    return { select(fields) { projection = fields; return this; }, sort() { return this; },
      skip(value) { offset = value; return this; }, limit() { return this; }, lean: async () => [] };
  });
  const req = { customer: { _id: ownerId }, query: { customerId: '2'.repeat(24), q: 'Ha Noi', status: 'done', page: '2', pageSize: '10' } };
  const res = { set() {}, status(code) { this.code = code; return this; }, render(view, data) { this.view = view; this.data = data; } };
  await list(req, res);
  assert.equal(match.customerId, ownerId);
  assert.equal(match.status, 'done');
  assert.equal(offset, 10);
  assert.ok(!projection.includes('checkout'));
  assert.match(res.data.pagination.href(3), /q=Ha\+Noi/);
  assert.doesNotMatch(res.data.pagination.href(3), /customerId/);
});

test('My Orders invalid filters return 400 without querying database', async t => {
  const read = t.mock.method(Order, 'countDocuments', async () => assert.fail('must not query'));
  const res = { set() {}, status(code) { this.code = code; return this; }, render() {} };
  await list({ customer: { _id: ownerId }, query: { status: { $ne: '' } } }, res);
  assert.equal(res.code, 400);
  assert.equal(read.mock.callCount(), 0);
});

test('My Orders requires card auth at route boundary and never opens another account order', async t => {
  const auth = require('../middlewares/client/customer-auth.middleware');
  const router = require('../routes/client/order.route');
  const app = express();
  app.use((req, res, next) => { if (req.headers['x-fixture-owner']) { req.customer = { _id: ownerId }; req.card = {}; } next(); });
  app.use('/order', router);
  app.set('view engine', 'pug');
  Object.assign(app.locals, { messages: {}, categoryList: [], settingWebsiteInfo: {} });
  const read = t.mock.method(Order, 'findOne', filter => {
    assert.equal(filter.customerId, ownerId);
    assert.equal(filter._id, '2'.repeat(24));
    return { select() { return this; }, lean: async () => null };
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const anonymous = await fetch(base + '/order/mine', { redirect: 'manual' });
  assert.equal(anonymous.status, 302);
  assert.equal(anonymous.headers.get('location'), '/account/login');
  const other = await fetch(base + '/order/mine/' + '2'.repeat(24), { headers: { 'x-fixture-owner': '1' } });
  assert.equal(other.status, 404);
  assert.equal(read.mock.callCount(), 1);
});
