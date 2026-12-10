'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const reset = require('../scripts/reset-smartcard-demo.cjs');
const staff = '111111111111111111111111', customer = '222222222222222222222222';
const tour = '333333333333333333333333', order = '444444444444444444444444';
const cardId = 'AB'.repeat(16);
function fixture() {
  return { databaseName: reset.DB_NAME, collections: {
    'accounts-admin': [{ _id: staff, role: 'super-admin', password: 'preserved-password', cardRequired: true, sessionVersion: 3 }],
    roles: [{ _id: 'super-admin', name: 'Super Admin', permissions: ['all'], localBootstrap: 'preserved' }],
    customers: [{ _id: customer, fullName: 'Kept profile', totalSpent: 900000, authEpoch: 2, avatar: 'preserved.jpg' }],
    cards: [{ _id: 'card-row', cardId, cardType: 'customer', ownerId: customer, balance: 700000, status: 'active' }],
    'card-transactions': [{ _id: 'tx', cardId, txRef: 'CD'.repeat(8), type: 'debit', source: 'order', orderId: order, status: 'sent' }],
    'card-operations': [{ _id: 'op', cardId, type: 'debit', status: 'prepared', params: { orderId: order } }],
    'card-issuance-requests': [{ _id: 'request', ownerType: 'customer', ownerId: customer, state: 'finished' }],
    'card-nonces': [{ _id: 'nonce' }], 'card-logs': [{ _id: 'log', cardId }],
    tours: [{ _id: tour, name: 'Kept tour', stockAdult: 10, stockChildren: 5, stockBaby: 2 }],
    orders: [
      { _id: order, customerId: customer, paymentMethod: 'card', paymentStatus: 'unpaid', status: 'initial',
        items: [{ tourId: tour, quantityAdult: 2, quantityChildren: 1, quantityBaby: 0, ticketStatus: 'written' }] },
      { _id: 'seed-order', demoSeed: 'VT_SMARTCARD_DEMO_2026_V1', customerId: customer, paymentMethod: 'money', paymentStatus: 'paid',
        items: [{ tourId: tour, quantityAdult: 1, quantityChildren: 0, quantityBaby: 0, ticketStatus: 'none' }] },
      { _id: 'independent', paymentMethod: 'zalopay', paymentStatus: 'unpaid', items: [{ ticketStatus: 'none' }] }
    ],
    'payment-attempts': [
      { _id: 'payment', gateway: 'zalopay', purpose: 'order', targetId: order, reference: '261204_demo_order', state: 'pending', reviewRequired: true },
      { _id: 'outside-payment', gateway: 'zalopay', purpose: 'order', targetId: 'independent', reference: '261204_outside', state: 'pending', reviewRequired: true }
    ],
    'admin-events': [{ _id: 'event', resourceType: 'order', resourceId: order }, { _id: 'outside-event', resourceType: 'order', resourceId: 'independent' }],
    'admin-notifications': [{ _id: 'notice', eventId: 'event' }, { _id: 'outside-notice', eventId: 'outside-event' }],
    'admin-notification-watches': [{ _id: 'op', cardId, orderId: order }],
    'forgot-password': [{ _id: 'card-otp', purpose: 'customer-card-lock' }, { _id: 'admin-otp', purpose: 'admin-reset' }],
    'customer-email-changes': [{ _id: 'email-proof' }],
    'customer-enrollments': [{ _id: 'registration-proof' }],
    'checkout-attempts': [{ _id: 'keep-fence', state: 'booked' }],
    categories: [{ _id: 'category' }], cities: [{ _id: 'city' }], 'setting-website-info': [{ _id: 'setting' }]
  }, indexes: {}, options: {} };
}
const removed = (plan, name) => plan.deletions.find(item => item.collection === name)?.ids || [];
test('one fixed local command, dry-run by default; old operator/force flags rejected', () => {
  assert.deepEqual(reset.parseArgs([]), { uri: reset.URI, apply: false });
  assert.equal(reset.parseArgs(['--apply']).apply, true);
  assert.equal(reset.parseArgs(['--dry-run']).apply, false);
  for (const args of [['--operator-id', staff], ['--force'], ['--yes'], ['--apply', '--dry-run'],
    ['--uri', reset.URI.replace('127.0.0.1', 'remote')], ['--uri', reset.URI + '&dbName=prod']]) assert.throws(() => reset.parseArgs(args));
});
test('new policy discards all demo card business records even with unconfirmed wallet money', () => {
  const snapshot = fixture(), before = structuredClone(snapshot), plan = reset.buildPlan(snapshot);
  assert.deepEqual(plan.blockers, []); assert.deepEqual(snapshot, before);
  for (const name of ['cards', 'card-transactions', 'card-operations', 'card-issuance-requests', 'card-nonces', 'card-logs']) {
    assert.equal(removed(plan, name).length, snapshot.collections[name].length);
  }
  assert.deepEqual(removed(plan, 'orders'), [order]);
  assert.deepEqual(removed(plan, 'payment-attempts'), ['payment']);
  assert.deepEqual(removed(plan, 'admin-events'), ['event']);
  assert.deepEqual(removed(plan, 'admin-notifications'), ['notice']);
});
test('keeps identities/roles/seed/unrelated data while clearing card requirement, sessions and tier spending', () => {
  const plan = reset.buildPlan(fixture());
  for (const name of ['accounts-admin', 'customers', 'roles', 'categories', 'cities', 'tours', 'setting-website-info', 'checkout-attempts', 'customer-enrollments']) {
    assert.deepEqual(removed(plan, name), []);
  }
  const admin = plan.updates.find(u => u.collection === 'accounts-admin');
  assert.deepEqual(admin.update.$set, { cardRequired: false, sessionVersion: 4 });
  const profile = plan.updates.find(u => u.collection === 'customers');
  assert.deepEqual(profile.update.$set, { totalSpent: 0, authEpoch: 3 });
  assert.deepEqual(removed(plan, 'forgot-password'), ['card-otp']);
  assert.deepEqual(removed(plan, 'customer-email-changes'), ['email-proof']);
});
test('stock restores aggregate quantities once and skips orders with explicit restoration markers', () => {
  const data = fixture();
  data.collections.orders.push({ _id: 'used-order', paymentMethod: 'card', status: 'done', items: [
    { tourId: tour, quantityAdult: 1, quantityChildren: 0, quantityBaby: 1, ticketStatus: 'used' }] });
  data.collections.orders.push({ _id: 'already-restored', paymentMethod: 'card', status: 'cancel', stockRestoredAt: new Date(), items: [
    { tourId: tour, quantityAdult: 8, quantityChildren: 0, quantityBaby: 0 }] });
  const plan = reset.buildPlan(data); assert.deepEqual(plan.blockers, []);
  const stock = plan.updates.find(u => u.collection === 'tours');
  assert.deepEqual(stock.update.$inc, { stockAdult: 3, stockChildren: 1, stockBaby: 1 });
});
test('cannot guess malformed quantities, missing tours, overflow or legacy cancellation stock', () => {
  for (const change of [
    data => { delete data.collections.orders[0].items[0].quantityAdult; },
    data => { data.collections.tours = []; },
    data => { data.collections.tours[0].stockAdult = Number.MAX_SAFE_INTEGER; },
    data => { data.collections.orders[0].status = 'cancel'; }
  ]) {
    const data = fixture(); change(data); assert.ok(reset.buildPlan(data).blockers.length > 0);
  }
});
test('selects authenticated card checkout and chip markers without deleting unlinked guest or seed sales', () => {
  const data = fixture(); const item = { tourId: tour, quantityAdult: 1, quantityChildren: 0, quantityBaby: 0, ticketStatus: 'none' };
  data.collections.orders.push({ _id: 'member-checkout', customerId: customer, paymentMethod: 'zalopay', checkout: { scope: 'customer:' + customer, intent: 'a' }, items: [item] },
    { _id: 'legacy-card-member', customerId: customer, paymentMethod: 'money', items: [item] });
  const selected = removed(reset.buildPlan(data), 'orders');
  assert.ok(selected.includes('member-checkout')); assert.ok(!selected.includes('legacy-card-member'));
  assert.ok(!selected.includes('seed-order')); assert.ok(!selected.includes('independent'));
});
test('enrollment-linked old guest orders remain unrelated without positive card provenance', () => {
  const data = fixture();
  data.collections.orders.push({ _id: 'old-guest-history', customerId: customer, guestCustomerId: customer, paymentMethod: 'zalopay',
    paymentStatus: 'unpaid', checkout: { scope: 'guest:' + 'a'.repeat(64) },
    items: [{ tourId: tour, quantityAdult: 1, quantityChildren: 0, quantityBaby: 0, ticketStatus: 'none' }] });
  assert.ok(!removed(reset.buildPlan(data), 'orders').includes('old-guest-history'));
});
test('invalid restoration markers cannot silently skip stock restoration', () => {
  for (const field of ['stockRestoredAt', 'walletHoldReleasedAt']) for (const value of ['not-a-date', true, null]) {
    const data = fixture(); data.collections.orders[0][field] = value;
    assert.ok(reset.buildPlan(data).blockers.some(b => b.code === 'INVALID_STOCK_MARKER'));
  }
});
test('all topup attempts are deleted even if their transaction was already lost; independent payments survive', () => {
  const data = fixture(); data.collections['payment-attempts'].push({ _id: 'orphan-topup', gateway: 'vnpay', purpose: 'topup', targetId: 'lost-tx', reference: 'EE'.repeat(8) });
  assert.deepEqual(removed(reset.buildPlan(data), 'payment-attempts').sort(), ['orphan-topup', 'payment']);
});
test('minimal nonexpiring replay keys contain no money, profile, raw card or payment history', () => {
  const plan = reset.buildPlan(fixture());
  assert.ok(plan.replayKeys.length >= 3);
  assert.ok(plan.replayKeys.every(key => /^[a-f0-9]{64}$/.test(key)));
  for (const value of ['700000', cardId, 'preserved-password', '261204_demo_order']) assert.ok(!JSON.stringify(plan.replayKeys).includes(value));
  const report = JSON.stringify(reset.publicReport(plan));
  assert.ok(!report.includes('preserved-password')); assert.ok(!report.includes('Kept profile'));
});
test('unknown related collections fail closed and snapshot fingerprint covers unrelated preserved data too', () => {
  const data = fixture(), first = reset.buildPlan(data).fingerprint;
  data.collections.roles[0].name = 'Changed role'; assert.notEqual(reset.buildPlan(data).fingerprint, first);
  data.collections['wallet-unknown'] = [{ _id: 'unknown' }];
  assert.ok(reset.buildPlan(data).blockers.some(b => b.code === 'UNKNOWN_RELATION'));
});
test('full gzip EJSON backup verifies and detects tampering before any database delete', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-card-backup-test-'));
  try {
    const snapshot = fixture(); const { ObjectId, Long } = require('mongoose').mongo;
    snapshot.indexes.cards = [{ name: 'owner_current', key: { ownerId: 1, cardType: 1 }, unique: true }];
    snapshot.collections['kept-bson'] = [{ _id: new ObjectId(), at: new Date('2026-12-04T00:00:00Z'), exact: Long.fromString('9223372036854775806') }];
    const backup = await reset.createBackup(snapshot, temp);
    const checked = await reset.verifyBackup(backup.directory);
    assert.equal(checked.manifest.fingerprint, reset.buildPlan(snapshot).fingerprint);
    assert.equal(checked.snapshot.collections['kept-bson'][0].exact.toString(), '9223372036854775806');
    assert.equal(checked.snapshot.collections['accounts-admin'][0].password, 'preserved-password');
    assert.deepEqual(Object.keys(checked.snapshot.indexes.cards[0].key), ['ownerId', 'cardType']);
    fs.appendFileSync(path.join(backup.directory, 'snapshot.ejson.gz'), Buffer.from('tamper'));
    await assert.rejects(() => reset.verifyBackup(backup.directory));
  } finally {
    const absolute = path.resolve(temp);
    assert.equal(path.dirname(absolute), path.resolve(os.tmpdir()));
    assert.ok(path.basename(absolute).startsWith('vt-card-backup-test-'));
    fs.rmSync(absolute, { recursive: true });
  }
});
test('readSnapshot preserves small BSON Long, integral Double and Int32 types before backup encoding', async () => {
  const { BSON } = require('mongoose').mongo;
  const raw = BSON.serialize({ _id: 'typed', smallLong: BSON.Long.fromNumber(42), integralDouble: new BSON.Double(1), int32: new BSON.Int32(7) });
  const db = { databaseName: reset.DB_NAME, listCollections: () => ({ toArray: async () => [{ name: 'typed', type: 'collection', options: {} }] }),
    collection: () => ({ find: (_filter, options) => ({ sort: () => ({ toArray: async () => [BSON.deserialize(raw, options)] }) }),
      listIndexes: () => ({ toArray: async () => [] }) }) };
  const snapshot = await reset.readSnapshot(db);
  assert.equal(snapshot.collections.typed[0].smallLong._bsontype, 'Long');
  assert.equal(snapshot.collections.typed[0].integralDouble._bsontype, 'Double');
  assert.equal(snapshot.collections.typed[0].int32._bsontype, 'Int32');
});
test('help documents destructive demo cleanup and automatic backup, no operator required', () => {
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '../scripts/reset-smartcard-demo.cjs'), '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0); assert.match(result.stdout, /backup/i); assert.doesNotMatch(result.stdout, /--operator-id/);
});
test('strict demo identity still requires exact client options, rsdemo and synthetic seed markers', async () => {
  const client = { options: { dbName: reset.DB_NAME, directConnection: true, hosts: [{ host: '127.0.0.1', port: 27019 }] },
    db: () => ({ databaseName: reset.DB_NAME, admin: () => ({ command: async () => ({ setName: 'rsdemo', isWritablePrimary: true }) }),
      collection: () => ({ countDocuments: async () => 1 }) }) };
  await reset.assertDemo(client); client.options.hosts[0].host = 'remote'; await assert.rejects(() => reset.assertDemo(client));
});
