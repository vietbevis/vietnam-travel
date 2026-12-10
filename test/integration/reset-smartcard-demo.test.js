'use strict';
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const mongoose = require('mongoose'), jwt = require('jsonwebtoken'), express = require('express'), cookies = require('cookie-parser');
const fixtureDb = require('../helpers/db');
const reset = require('../../scripts/reset-smartcard-demo.cjs');
const replay = require('../../helpers/demo-reset-callback.helper');
const Card = require('../../models/card.model'), Customer = require('../../models/customer.model');
const Account = require('../../models/account-admin.model'), Role = require('../../models/role.model');
const Tx = require('../../models/card-transaction.model'), Order = require('../../models/order.model');
const Tour = require('../../models/tour.model'), Op = require('../../models/card-operation.model');
const Nonce = require('../../models/card-nonce.model'), Request = require('../../models/card-issuance-request.model');
const Attempt = require('../../models/payment-attempt.model'), Event = require('../../models/admin-event.model');
const engine = require('../../helpers/card-op.helper'), adminToken = require('../../helpers/admin-token.helper');
const customerAuth = require('../../middlewares/client/customer-auth.middleware');
const cloud = require('../../helpers/cloudinary.helper'), mail = require('../../helpers/mail.helper');
const it = (name, fn) => test(name, { skip: !fixtureDb.enabled }, fn);
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
const modulus = Buffer.from(key.publicKey.export({ format: 'jwk' }).n, 'base64url').toString('hex').toUpperCase();
const oldCardId = 'A1'.repeat(16), staffCardId = 'B1'.repeat(16);
const photoBase64 = fs.readFileSync(path.resolve('public/admin/assets/images/avatar.jpg')).toString('base64');
let account, customer, role, walletOrder, unrelatedOrder, seedOrder, tour, topup, nativeDb, client, server, base, backupRoot;
let oldAdmin, oldCustomer, originalUpload, originalMail;
before(async () => {
  if (!fixtureDb.enabled) return;
  process.env.JWT_SECRET = 'reset-v3-test-secret'; process.env.CARD_ESCROW_MASTER = '11'.repeat(32);
  process.env.CARD_SERVER_KEY_PATH = path.resolve('smartcard/test-vectors/server-test-key.pem');
  Object.assign(process.env, { VNPAY_CODE: 'FIXTURE', VNPAY_SECRET: 'fixture-vnp', ZALOPAY_APPID: '2554',
    ZALOPAY_KEY2: 'fixture-current', ZALOPAY_PREVIOUS_APPID: '554', ZALOPAY_PREVIOUS_KEY2: 'fixture-previous' });
  await fixtureDb.connect(); nativeDb = mongoose.connection.db; client = mongoose.connection.getClient(); await testGuard(client);
  originalUpload = cloud.uploadPhoto; originalMail = mail.sendMail;
  cloud.uploadPhoto = async () => ({ secure_url: 'https://res.cloudinary.com/fixture/new.jpg' }); mail.sendMail = async () => ({ sent: true });
  global.pathAdmin = 'admin'; const app = express(); app.locals.pathAdmin = 'admin'; app.use(express.json({ limit: '1mb' })); app.use(cookies());
  app.use('/admin', require('../../routes/admin/index.route'));
  const callbacks = require('../../controllers/client/payment.controller');
  app.post('/sandbox/order-callback', callbacks.zalo('order')); app.post('/sandbox/topup-callback', callbacks.zalo('topup')); app.get('/sandbox/vnp-ipn', callbacks.vnpIpn);
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  for (const name of [replay.COLLECTION, 'smartcard-demo-resets']) {
    try { await nativeDb.createCollection(name); } catch (error) { if (error.code !== 48) throw error; }
  }
  await nativeDb.createCollection('typed-backup-fixture', { validator: { $jsonSchema: { bsonType: 'object', required: ['smallLong', 'integralDouble', 'int32'],
    properties: { smallLong: { bsonType: 'long' }, integralDouble: { bsonType: 'double' }, int32: { bsonType: 'int' } } } }, validationLevel: 'strict' });
  await nativeDb.collection('typed-backup-fixture').createIndex({ ownerId: 1, cardType: 1 }, { name: 'typed_owner_card' });
  backupRoot = fs.mkdtempSync(path.resolve('.superpowers/reset-v3-integration-'));
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); base = 'http://127.0.0.1:' + server.address().port;
});
async function testGuard(connection) {
  assert.equal(connection, mongoose.connection.getClient()); assert.equal(connection.options.dbName, 'vietnam-travel-smartcard-test');
  assert.equal(connection.options.hosts.length, 1); assert.equal(connection.options.hosts[0].host, '127.0.0.1'); assert.notEqual(connection.options.hosts[0].port, 27019);
  assert.ok((await nativeDb.admin().command({ hello: 1 })).setName); return nativeDb;
}
function item(extra = {}) { return { tourId: tour.id, quantityAdult: 2, quantityChildren: 1, quantityBaby: 0, ticketStatus: 'none', departureDate: '2099-01-01', ...extra }; }
beforeEach(async () => {
  if (!fixtureDb.enabled) return;
  await fixtureDb.reset();
  const { Long, Double, Int32 } = mongoose.mongo.BSON;
  await nativeDb.collection('typed-backup-fixture').insertOne({ ownerId: 'fixture', cardType: 'customer', smallLong: Long.fromNumber(42),
    integralDouble: new Double(1), int32: new Int32(7), at: new Date('2026-12-04') });
  role = await Role.create({ name: 'Super Admin', permissions: ['card-view', 'card-issue', 'card-edit', 'card-revoke', 'card-topup', 'order-view'] });
  account = await Account.create({ fullName: 'Demo Staff', email: 'staff@example.invalid', password: 'unchanged-fixture-password', role: role.id, status: 'active', cardRequired: true, sessionVersion: 4 });
  customer = await Customer.create({ fullName: 'Preserved Customer', email: 'customer@example.invalid', totalSpent: 900000, authEpoch: 3 });
  await Card.create([{ cardId: oldCardId, cardType: 'customer', ownerId: customer.id, status: 'active', balance: 700000, publicKeyModulus: modulus },
    { cardId: staffCardId, cardType: 'staff', ownerId: account.id, status: 'active', publicKeyModulus: modulus }]);
  tour = await Tour.create({ name: 'Kept Tour', slug: 'kept-tour', status: 'active', stockAdult: 10, stockChildren: 5, stockBaby: 2 });
  walletOrder = await Order.create({ customerId: customer.id, orderCode: 'WALLET000001', paymentMethod: 'card', paymentStatus: 'paid', total: 300000, status: 'done',
    items: [item({ ticketStatus: 'used', checkedInAt: new Date('2026-12-04'), checkedInBy: account.id })] });
  await Tx.create({ cardId: oldCardId, txRef: 'C1'.repeat(8), type: 'debit', source: 'order', orderId: walletOrder.id, status: 'sent', amount: 300000 });
  topup = await Tx.create({ cardId: oldCardId, txRef: 'C2'.repeat(8), type: 'credit', source: 'zalopay', status: 'awaiting-payment', amount: 100000 });
  await Attempt.create({ gateway: 'zalopay', purpose: 'topup', targetId: topup.id, reference: '261204_old_topup', merchantAppId: '2554',
    amount: topup.amount, appUser: 'topup-' + topup.id, state: 'pending', reviewRequired: true });
  unrelatedOrder = await Order.create({ orderCode: 'GUEST0000001', paymentMethod: 'zalopay', paymentStatus: 'unpaid', total: 90000, status: 'initial', items: [item()] });
  await Attempt.create({ gateway: 'zalopay', purpose: 'order', targetId: unrelatedOrder.id, reference: '261204_independent', merchantAppId: '2554', amount: 90000,
    appUser: '0901234567-' + unrelatedOrder.id, state: 'pending', reviewRequired: true });
  const inserted = await nativeDb.collection('orders').insertOne({ customerId: customer.id, orderCode: 'BASELINE0001', paymentMethod: 'money', paymentStatus: 'paid',
    demoSeed: 'VT_SMARTCARD_DEMO_2026_V1', items: [item()], status: 'initial', deleted: false });
  seedOrder = inserted.insertedId;
  await Nonce.create({ nonce: 'E1'.repeat(16), purpose: 'login-staff', accountId: account.id });
  await Request.create({ requestId: 'F1'.repeat(16), actorId: account.id, ownerId: customer.id, ownerType: 'customer', state: 'cancelled' });
  await nativeDb.collection('card-logs').insertOne({ action: 'issue', cardId: oldCardId });
  await nativeDb.collection('admin-events').insertMany([{ _id: 'old-event', resourceType: 'card', resourceId: oldCardId },
    { _id: 'keep-event', resourceType: 'order', resourceId: unrelatedOrder.id }]);
  await nativeDb.collection('admin-notifications').insertMany([{ eventId: 'old-event', recipientId: account.id }, { eventId: 'keep-event', recipientId: account.id }]);
  await nativeDb.collection('forgot-password').insertMany([{ purpose: 'customer-card-lock', cardId: oldCardId }, { purpose: 'admin-reset', email: account.email }]);
  await nativeDb.collection('checkout-attempts').insertOne({ _id: 'preserved-idempotency-fence', state: 'booked' });
  await nativeDb.collection('setting-website-info').insertOne({ websiteName: 'Kept settings' });
  oldAdmin = jwt.sign({ id: account.id, email: account.email, sv: 4, cardId: staffCardId }, process.env.JWT_SECRET);
  oldCustomer = jwt.sign({ customerId: customer.id, authEpoch: 3, cardId: oldCardId }, process.env.JWT_SECRET, { expiresIn: '1h' });
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (fixtureDb.enabled) { cloud.uploadPhoto = originalUpload; mail.sendMail = originalMail; await fixtureDb.close(); }
});
async function plan() { return reset.buildPlan(await reset.readSnapshot(nativeDb)); }
async function apply(expectedFingerprint, offline = async () => {}, root = backupRoot) {
  return reset.applyReset(client, { expectedFingerprint, backupRoot: root }, testGuard, offline);
}
async function dump() {
  const result = {};
  for (const { name } of (await nativeDb.listCollections({}, { nameOnly: true }).toArray()).sort((a, b) => a.name.localeCompare(b.name))) {
    result[name] = await nativeDb.collection(name).find().sort({ _id: 1 }).toArray();
  }
  return result;
}
it('dry-run writes nothing; verified backup precedes full cleanup while accounts, profiles, baseline and unrelated payments remain', async () => {
  const before = await dump(), p = await plan(), backupCount = fs.readdirSync(backupRoot).length;
  assert.deepEqual(p.blockers, []); assert.deepEqual(await dump(), before); assert.equal(fs.readdirSync(backupRoot).length, backupCount);
  const result = await apply(p.fingerprint); assert.equal(result.mode, 'applied');
  const backup = await reset.verifyBackup(result.backupDirectory);
  assert.equal(backup.snapshot.collections.cards.length, 2); assert.equal(backup.snapshot.collections['card-transactions'].length, 2);
  for (const name of ['cards', 'card-transactions', 'card-operations', 'card-issuance-requests', 'card-nonces', 'card-logs']) assert.equal(await nativeDb.collection(name).countDocuments(), 0, name);
  assert.equal(await Order.exists({ _id: walletOrder._id }), null); assert.ok(await Order.exists({ _id: seedOrder })); assert.ok(await Order.exists({ _id: unrelatedOrder._id }));
  assert.equal(await Attempt.countDocuments(), 1); assert.equal((await Attempt.findOne()).reference, '261204_independent');
  assert.equal((await Attempt.findOne()).reviewRequired, true); assert.equal((await Attempt.findOne()).state, 'pending');
  const savedAccount = await Account.findById(account.id).lean(); assert.equal(savedAccount.password, account.password); assert.equal(savedAccount.role, account.role);
  assert.equal(savedAccount.cardRequired, false); assert.equal(savedAccount.sessionVersion, 5);
  const profile = await Customer.findById(customer.id).lean(); assert.equal(profile.email, customer.email); assert.equal(profile.totalSpent, 0); assert.equal(profile.authEpoch, 4);
  assert.equal(await adminToken.resolve(adminToken.decode(oldAdmin)), null); assert.equal(await customerAuth.resolve(oldCustomer), null);
  assert.equal((await Tour.findById(tour.id)).stockAdult, 12); assert.equal((await Tour.findById(tour.id)).stockChildren, 6);
  const after = await dump();
  for (const name of ['roles', 'setting-website-info', 'checkout-attempts']) assert.deepEqual(after[name], before[name], name);
  assert.equal(after['admin-notifications'].length, 1); assert.equal(after['admin-notifications'][0].eventId, 'keep-event');
  assert.ok(after[replay.COLLECTION].length > 0); assert.equal(after['smartcard-demo-resets'].length, 1);
});
it('backup data round-trips the full original isolated database, preserving BSON values and compound key order', async () => {
  const before = await dump(), result = await apply((await plan()).fingerprint), verified = await reset.verifyBackup(result.backupDirectory);
  await testGuard(client);
  // Rebuild only the isolated test namespace from backup, including validators and indexes.
  for (const { name } of await nativeDb.listCollections({}, { nameOnly: true }).toArray()) await nativeDb.dropCollection(name);
  for (const name of Object.keys(verified.snapshot.collections)) {
    await nativeDb.createCollection(name, verified.snapshot.options[name]);
    const indexes = verified.snapshot.indexes[name].filter(index => index.name !== '_id_').map(index => {
      const spec = { ...index }; delete spec.ns; return spec;
    });
    if (indexes.length) await nativeDb.command({ createIndexes: name, indexes });
  }
  for (const [name, documents] of Object.entries(verified.snapshot.collections)) if (documents.length) await nativeDb.collection(name).insertMany(documents);
  assert.deepEqual(await dump(), before);
  const cardIndex = verified.snapshot.indexes.cards.find(index => index.name === 'ownerId_1_cardType_1');
  assert.deepEqual(Object.keys(cardIndex.key), ['ownerId', 'cardType']);
  const typed = await nativeDb.collection('typed-backup-fixture').findOne({}, { promoteValues: false, promoteLongs: false });
  assert.equal(typed.smallLong._bsontype, 'Long'); assert.equal(typed.integralDouble._bsontype, 'Double'); assert.equal(typed.int32._bsontype, 'Int32');
  const restoredOptions = (await nativeDb.listCollections({ name: 'typed-backup-fixture' }).toArray())[0].options;
  assert.equal(restoredOptions.validationLevel, 'strict'); assert.equal(restoredOptions.validator.$jsonSchema.properties.smallLong.bsonType, 'long');
  assert.deepEqual(Object.keys((await nativeDb.collection('typed-backup-fixture').listIndexes().toArray()).find(i => i.name === 'typed_owner_card').key), ['ownerId', 'cardType']);
});
it('backup failure or stale preview causes zero database changes', async () => {
  const p = await plan(), before = await dump(), notDirectory = path.join(backupRoot, 'not-a-directory'); fs.writeFileSync(notDirectory, 'fixture');
  await assert.rejects(() => apply(p.fingerprint, async () => {}, notDirectory)); assert.deepEqual(await dump(), before);
  await Customer.updateOne({ _id: customer._id }, { $set: { phone: '0901111111' } }); const changed = await dump();
  await assert.rejects(() => apply(p.fingerprint)); assert.deepEqual(await dump(), changed);
});
it('offline failure after deletes rolls back stock, all deletes, session versions and replay tombstones', async () => {
  const p = await plan(), before = await dump(); let calls = 0;
  await assert.rejects(() => apply(p.fingerprint, async () => { if (++calls === 3) throw new Error('fixture offline check failed'); }));
  assert.deepEqual(await dump(), before);
});
it('repeating cleanup does not restore stock twice and keeps old replay barriers', async () => {
  await apply((await plan()).fingerprint); const first = await Tour.findById(tour.id).lean(), keys = await nativeDb.collection(replay.COLLECTION).countDocuments();
  await apply((await plan()).fingerprint);
  assert.equal((await Tour.findById(tour.id)).stockAdult, first.stockAdult); assert.equal(await nativeDb.collection(replay.COLLECTION).countDocuments(), keys);
});
async function postCard(url, body, token) {
  const response = await fetch(base + '/admin/card/' + url, { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'token=' + token }, body: JSON.stringify(body) });
  return { status: response.status, ...await response.json() };
}
async function complete(prepared, token) {
  assert.equal(prepared.code, 'success', JSON.stringify(prepared));
  assert.equal((await postCard('issue/init-confirm', { cardId: prepared.cardId, response: modulus, sw: '9000' }, token)).code, 'success');
  for (const opId of [prepared.profileOpId, prepared.photoOpId]) {
    await engine.signOp({ opId, challengeHex: 'AB'.repeat(16), actorType: 'admin', actorId: account.id });
    assert.equal((await postCard('op/confirm', { opId, response: '', sw: '9000' }, token)).ok, true);
  }
  assert.equal((await postCard('issue/finish', { cardId: prepared.cardId }, token)).code, 'success');
}
it('fresh staff and customer issuance uses normal API with no source, balance, spending or old tickets', async () => {
  await apply((await plan()).fingerprint); let admin = await Account.findById(account.id);
  let token = jwt.sign({ id: account.id, email: account.email, sv: admin.sessionVersion }, process.env.JWT_SECRET);
  const staff = await postCard('issue/prepare', { ownerType: 'staff', accountId: account.id, photoBase64 }, token); await complete(staff, token);
  admin = await Account.findById(account.id); assert.equal(admin.cardRequired, true);
  token = jwt.sign({ id: account.id, email: account.email, sv: admin.sessionVersion, cardId: staff.cardId, stepUpAt: Date.now() }, process.env.JWT_SECRET);
  const issued = await postCard('issue/prepare', { ownerType: 'customer', customerId: customer.id, photoBase64 }, token); await complete(issued, token);
  const card = await Card.findOne({ cardId: issued.cardId }).lean(); assert.equal(card.balance, 0); assert.equal(card.replaceOf, undefined);
  assert.equal(await Tx.countDocuments(), 0); assert.equal((await Customer.findById(customer.id)).totalSpent, 0);
});
async function makeOldOrder(gateway, withAttempt = true) {
  const order = await Order.create({ customerId: customer.id, phone: '0901234567', orderCode: 'OLD000000001', paymentMethod: gateway,
    paymentStatus: 'unpaid', status: 'initial', total: 90000, checkout: { scope: 'customer:' + customer.id, intent: 'old-intent', fingerprint: 'fixture', issuedAt: new Date() }, items: [item()] });
  const a = { gateway, purpose: 'order', targetId: order.id, amount: 90000, merchantAppId: '2554', appUser: '0901234567-' + order.id,
    reference: gateway === 'vnpay' ? order.id + '-1796340000000' : '261204_old_card_order' };
  if (withAttempt) await Attempt.create(a); return { order, a };
}
async function callback(a, invalid = false) {
  if (a.gateway === 'vnpay') {
    const params = { vnp_TmnCode: 'FIXTURE', vnp_TxnRef: a.reference, vnp_Amount: String(a.amount * 100), vnp_ResponseCode: '00', vnp_TransactionStatus: '00' };
    const raw = Object.keys(params).sort().map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]).replace(/%20/g, '+')).join('&');
    params.vnp_SecureHash = invalid ? '0'.repeat(128) : crypto.createHmac('sha512', 'fixture-vnp').update(raw).digest('hex');
    return (await fetch(base + '/sandbox/vnp-ipn?' + new URLSearchParams(params))).json();
  }
  const data = JSON.stringify({ app_id: 2554, app_trans_id: a.reference, amount: a.amount, app_user: a.appUser });
  const mac = invalid ? '0'.repeat(64) : crypto.createHmac('sha256', 'fixture-current').update(data).digest('hex');
  return (await fetch(base + '/sandbox/' + (a.purpose === 'topup' ? 'topup' : 'order') + '-callback', { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data, mac, type: 1 }) })).json();
}
for (const gateway of ['vnpay', 'zalopay']) for (const withAttempt of [true, false]) {
  it(gateway + ' old signed callback cannot revive ' + (withAttempt ? 'deleted attempt/order' : 'legacy-only target') + ' even if an old target ID is reused', async () => {
    const old = await makeOldOrder(gateway, withAttempt); await apply((await plan()).fingerprint);
    const count = await Attempt.countDocuments(); await callback(old.a); await callback(old.a);
    assert.equal(await Attempt.countDocuments(), count); assert.equal(await Order.exists({ _id: old.order._id }), null);
    // Deliberately recreate the same identity in the disposable fixture to exercise the legacy fallback barrier.
    await Order.create({ _id: old.order._id, phone: old.order.phone, paymentMethod: gateway, paymentStatus: 'unpaid', total: old.a.amount, status: 'initial', items: [item()] });
    const before = await dump(); await callback(old.a); assert.deepEqual(await dump(), before);
    const invalid = await callback(old.a, true); assert.equal(gateway === 'vnpay' ? invalid.RspCode : invalid.return_code, gateway === 'vnpay' ? '97' : -1);
  });
}
it('late old topup cannot pay a new transaction that reuses a removed target identity', async () => {
  const a = await Attempt.findOne({ purpose: 'topup' }).lean(); await apply((await plan()).fingerprint);
  await Card.create({ cardId: 'D1'.repeat(16), cardType: 'customer', ownerId: customer.id, status: 'active', publicKeyModulus: modulus });
  await Tx.create({ _id: topup._id, cardId: 'D1'.repeat(16), txRef: 'D2'.repeat(8), type: 'credit', source: 'zalopay', amount: a.amount, status: 'awaiting-payment' });
  const before = await dump(); await callback(a); assert.deepEqual(await dump(), before);
});
it('new references and unrelated retained callbacks still settle through the unchanged financial flow once', async () => {
  await apply((await plan()).fingerprint);
  const outside = await Attempt.findOne({ reference: '261204_independent' }).lean();
  assert.equal((await callback(outside)).return_code, 1); assert.equal((await callback(outside)).return_code, 1);
  assert.equal((await Order.findById(unrelatedOrder.id)).paymentStatus, 'paid');
  const next = await Order.create({ phone: '0901234567', paymentMethod: 'vnpay', paymentStatus: 'unpaid', total: 90000, status: 'initial', items: [item()] });
  const a = await Attempt.create({ gateway: 'vnpay', purpose: 'order', targetId: next.id, amount: 90000, reference: next.id + '-1796340000001' });
  assert.equal((await callback(a)).RspCode, '00'); assert.equal((await callback(a)).RspCode, '02');
  assert.equal((await Order.findById(next.id)).paidAmount, 90000); assert.equal(await Event.countDocuments({ type: 'order-paid', resourceId: next.id }), 1);
  assert.equal(await Card.countDocuments(), 0); assert.equal(await Tx.countDocuments(), 0);
});
