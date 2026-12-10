#!/usr/bin/env node
'use strict';
// Explicit destructive demo maintenance. Never choose the reset target from .env/ambient DATABASE.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const replay = require('../helpers/demo-reset-callback.helper');
const { assertOffline } = require('./lib/smartcard-demo-offline.cjs');
const DB_NAME = 'vietnam-travel-smartcard-demo';
const URI = `mongodb://127.0.0.1:27019/${DB_NAME}?directConnection=true`;
const SEED = 'VT_SMARTCARD_DEMO_2026_V1';
const VERSION = 'SMARTCARD_DEMO_RESET_V3';
const BACKUP_ROOT = path.resolve(__dirname, '../.superpowers/smartcard-demo-backups');
const CARD_COLLECTIONS = ['cards', 'card-transactions', 'card-operations', 'card-issuance-requests', 'card-nonces', 'card-logs', 'customer-email-changes'];
const KNOWN_RELATED = new Set([...CARD_COLLECTIONS, 'payment-attempts', replay.COLLECTION, 'smartcard-demo-resets']);
const fail = message => { throw new Error(message); };
const str = value => String(value ?? '');
const id = value => /^[a-f0-9]{24}$/i.test(str(value));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const valid = value => Number.isSafeInteger(value) && value >= 0;
const cancelled = order => ['cancel', 'cancelled'].includes(order.status);
function parseArgs(argv) {
  const options = { uri: URI, apply: false };
  const seen = new Set();
  for (let n = 0; n < argv.length; n++) {
    const arg = argv[n];
    if (seen.has(arg)) fail('Repeated option.');
    seen.add(arg);
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--apply') options.apply = true;
    else if (arg === '--dry-run') { /* default */ }
    else if (['--uri', '--verify-backup'].includes(arg)) {
      if (!argv[n + 1] || argv[n + 1].startsWith('--')) fail('Missing option value.');
      options[arg === '--uri' ? 'uri' : 'verifyBackup'] = argv[++n];
    } else fail('Unknown option. No operator-id, force or yes option exists.');
  }
  if (options.help) return options;
  if (process.env.NODE_ENV === 'production') fail('Production environment refused.');
  if (options.uri !== URI) fail('Exact local demo URI required. DATABASE/.env are ignored.');
  if (options.apply && (seen.has('--dry-run') || options.verifyBackup)) fail('Conflicting modes.');
  return options;
}
async function assertDemo(client) {
  const cfg = client.options;
  if (cfg.dbName !== DB_NAME || cfg.directConnection !== true || cfg.hosts?.length !== 1 ||
      cfg.hosts[0].host !== '127.0.0.1' || cfg.hosts[0].port !== 27019) fail('Connection outside exact local demo.');
  const db = client.db(DB_NAME), hello = await db.admin().command({ hello: 1 });
  if (db.databaseName !== DB_NAME || hello.setName !== 'rsdemo' || hello.isWritablePrimary !== true) fail('Expected local demo rsdemo PRIMARY.');
  for (const name of ['categories', 'cities', 'tours', 'customers', 'orders', 'contacts']) {
    if (!await db.collection(name).countDocuments({ demoSeed: SEED }, { limit: 1 })) fail('Missing synthetic demo identity.');
  }
  return db;
}
function encode(snapshot) {
  const { EJSON } = require('mongoose').mongo.BSON;
  // Preserve BSON field order, especially compound index keys; do not alphabetize documents.
  return JSON.stringify(EJSON.serialize(snapshot, { relaxed: false }));
}
const fingerprint = snapshot => sha(VERSION + encode(snapshot));
async function readSnapshot(db, session) {
  const snapshot = { databaseName: db.databaseName, collections: {}, indexes: {}, options: {} };
  const bsonOptions = { promoteValues: false, promoteLongs: false, promoteBuffers: false };
  const inventory = await db.listCollections({}, { nameOnly: false, ...bsonOptions }).toArray();
  for (const info of inventory.sort((a, b) => a.name.localeCompare(b.name))) {
    if (info.name.startsWith('system.')) continue;
    if (info.type !== 'collection') fail('Unsupported view/time-series in demo backup; review schema first.');
    snapshot.options[info.name] = info.options || {};
    snapshot.collections[info.name] = await db.collection(info.name).find({}, { session, ...bsonOptions }).sort({ _id: 1 }).toArray();
    snapshot.indexes[info.name] = await db.collection(info.name).listIndexes(bsonOptions).toArray();
  }
  return snapshot;
}
async function consistentSnapshot(client, db) {
  const session = client.startSession();
  try {
    session.startTransaction({ readConcern: { level: 'snapshot' }, readPreference: 'primary' });
    return await readSnapshot(db, session);
  } finally { if (session.inTransaction()) await session.abortTransaction(); await session.endSession(); }
}
function buildPlan(snapshot) {
  // Keep exact BSON in snapshot/backup; the planner gets a separate numeric view.
  const { EJSON } = require('mongoose').mongo.BSON;
  const view = EJSON.deserialize(EJSON.serialize(snapshot, { relaxed: false }), { relaxed: true });
  const collections = view.collections || {}, rows = name => collections[name] || [];
  const plan = { fingerprint: fingerprint(snapshot), blockers: [], deletions: [], updates: [], orders: [], replayKeys: [], counts: {} };
  const block = (code, collection, key) => plan.blockers.push({ code, collection, id: str(key) });
  const remove = (collection, selected) => { if (selected.length) plan.deletions.push({ collection, ids: selected.map(row => row._id) }); };
  const update = (collection, row, change) => plan.updates.push({ collection, id: row._id, update: change });
  for (const [name, records] of Object.entries(collections)) {
    plan.counts[name] = records.length;
    if (/card|wallet|ticket|payment/i.test(name) && !KNOWN_RELATED.has(name)) block('UNKNOWN_RELATION', name, '');
  }
  const orderIds = new Set(), reasons = new Map(), cardIds = new Set();
  const choose = (value, reason) => {
    if (!value) return;
    const key = str(value); orderIds.add(key);
    if (!reasons.has(key)) reasons.set(key, new Set());
    reasons.get(key).add(reason);
  };
  for (const card of rows('cards')) cardIds.add(card.cardId);
  for (const tx of rows('card-transactions')) choose(tx.orderId, 'card-transaction');
  for (const op of rows('card-operations')) choose(op.params?.orderId, 'card-operation');
  for (const watch of rows('admin-notification-watches')) choose(watch.orderId, 'card-watch');
  const chipKeys = ['checkedInAt', 'checkedInBy', 'checkinOpId', 'writeOpId', 'deleteOpId', 'writeSignedAt'];
  for (const order of rows('orders')) {
    if (order.paymentMethod === 'card' || ['cardTxRef', 'refundTxRef', 'walletHoldExpiresAt', 'walletHoldReleasedAt'].some(key => Object.hasOwn(order, key))) choose(order._id, 'wallet');
    if ((order.items || []).some(item => item.ticketStatus !== undefined && item.ticketStatus !== 'none' ||
      item.used === true || item.status === 'used' || chipKeys.some(key => Object.hasOwn(item, key)))) choose(order._id, 'chip-ticket');
    if (/^customer:[a-f0-9]{24}$/i.test(order.checkout?.scope || '')) choose(order._id, 'card-authenticated-checkout');
  }
  const selectedOrders = rows('orders').filter(order => orderIds.has(str(order._id)));
  for (const order of selectedOrders) plan.orders.push({ id: str(order._id), orderCode: order.orderCode, reasons: [...reasons.get(str(order._id))] });
  const stock = new Map(), tours = new Map(rows('tours').map(tour => [str(tour._id).toLowerCase(), tour]));
  for (const order of selectedOrders) {
    const markers = ['stockRestoredAt', 'walletHoldReleasedAt'].filter(key => Object.hasOwn(order, key));
    if (markers.some(key => !(order[key] instanceof Date) || !Number.isFinite(order[key].getTime()))) {
      block('INVALID_STOCK_MARKER', 'orders', order._id); continue;
    }
    if (markers.length) continue;
    if (cancelled(order) && order.demoSeed !== SEED) { block('STOCK_PROVENANCE', 'orders', order._id); continue; }
    if (!Array.isArray(order.items) || !order.items.length) { block('INVALID_ORDER_STOCK', 'orders', order._id); continue; }
    let passengers = 0;
    for (const item of order.items) {
      const tourId = str(item.tourId).toLowerCase(), quantities = ['Adult', 'Children', 'Baby'].map(kind => item['quantity' + kind]);
      if (!id(tourId) || !tours.has(tourId) || !quantities.every(valid)) { block('INVALID_ORDER_STOCK', 'orders', order._id); continue; }
      passengers += quantities.reduce((a, b) => a + b, 0);
      const total = stock.get(tourId) || [0, 0, 0];
      stock.set(tourId, total.map((value, index) => value + quantities[index]));
    }
    if (!Number.isSafeInteger(passengers) || passengers < 1) block('INVALID_ORDER_STOCK', 'orders', order._id);
  }
  for (const [tourId, quantities] of stock) {
    const tour = tours.get(tourId), fields = ['stockAdult', 'stockChildren', 'stockBaby'];
    if (!quantities.every(valid) || !fields.every((key, i) => valid(tour[key]) && valid(tour[key] + quantities[i]))) block('INVALID_TOUR_STOCK', 'tours', tour._id);
    else update('tours', tour, { $inc: Object.fromEntries(fields.map((key, i) => [key, quantities[i]])) });
  }
  for (const name of CARD_COLLECTIONS) remove(name, rows(name));
  remove('orders', selectedOrders);
  const payments = rows('payment-attempts').filter(a => a.purpose === 'topup' || orderIds.has(str(a.targetId)));
  remove('payment-attempts', payments);
  const events = rows('admin-events').filter(event => event.resourceType === 'card' || event.resourceType === 'order' && orderIds.has(str(event.resourceId)));
  const eventIds = new Set(events.map(event => str(event._id)));
  remove('admin-events', events);
  remove('admin-notifications', rows('admin-notifications').filter(notice => eventIds.has(str(notice.eventId)) ||
    notice.resourceType === 'card' || notice.resourceType === 'order' && orderIds.has(str(notice.resourceId))));
  remove('admin-notification-watches', rows('admin-notification-watches'));
  for (const order of rows('orders')) if (!orderIds.has(str(order._id)) && order.adminNotificationEvent &&
    (order.adminNotificationEvent.resourceType === 'card' || orderIds.has(str(order.adminNotificationEvent.resourceId)))) {
    update('orders', order, { $unset: { adminNotificationEvent: 1 } });
  }
  remove('forgot-password', rows('forgot-password').filter(row => /^(customer-card-lock|customer-email-change)(-limit)?$/.test(row.purpose || '') || cardIds.has(row.cardId)));
  remove('smartcard-demo-resets', rows('smartcard-demo-resets'));
  for (const account of rows('accounts-admin')) {
    const version = account.sessionVersion ?? 0;
    if (!valid(version) || version >= Number.MAX_SAFE_INTEGER) block('AUTH_VERSION', 'accounts-admin', account._id);
    else update('accounts-admin', account, { $set: { cardRequired: false, sessionVersion: version + 1 } });
  }
  for (const customer of rows('customers')) {
    const epoch = customer.authEpoch ?? 0;
    if (!valid(epoch) || epoch >= Number.MAX_SAFE_INTEGER) block('AUTH_VERSION', 'customers', customer._id);
    else update('customers', customer, { $set: { totalSpent: 0, authEpoch: epoch + 1 } });
  }
  const keys = new Set();
  const remember = identity => replay.replayKeys(identity).forEach(key => keys.add(key));
  for (const payment of payments) remember(payment);
  for (const value of orderIds) remember({ gateway: 'vnpay', purpose: 'order', targetId: value });
  for (const tx of rows('card-transactions')) {
    remember({ gateway: 'vnpay', reference: tx.txRef });
    remember({ gateway: 'zalopay', purpose: 'topup', targetId: str(tx._id) });
  }
  plan.replayKeys = [...keys].sort();
  return plan;
}
function publicReport(plan) {
  const updates = {};
  for (const row of plan.updates) updates[row.collection] = (updates[row.collection] || 0) + 1;
  return { mode: 'dry-run', policy: VERSION, database: DB_NAME, fingerprint: plan.fingerprint,
    blocked: !!plan.blockers.length, blockers: plan.blockers, deletes: Object.fromEntries(plan.deletions.map(row => [row.collection, row.ids.length])),
    updates, selectedOrders: plan.orders, stockRestoration: plan.updates.filter(row => row.collection === 'tours').map(row => ({ tourId: str(row.id), ...row.update.$inc })),
    callbackReplayKeys: plan.replayKeys.length, preservedOrders: (plan.counts.orders || 0) - (plan.deletions.find(row => row.collection === 'orders')?.ids.length || 0),
    backupRequired: true, discardsDemoMoneyAndTickets: true };
}
async function createBackup(snapshot, parent = BACKUP_ROOT) {
  const directory = path.join(parent, new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomUUID());
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const compressed = zlib.gzipSync(Buffer.from(encode(snapshot)), { level: 9 });
  const manifest = { format: VERSION, databaseName: snapshot.databaseName, createdAt: new Date().toISOString(), fingerprint: fingerprint(snapshot),
    snapshotFile: 'snapshot.ejson.gz', sha256: sha(compressed), bytes: compressed.length,
    counts: Object.fromEntries(Object.entries(snapshot.collections).map(([name, rows]) => [name, rows.length])) };
  fs.writeFileSync(path.join(directory, manifest.snapshotFile), compressed, { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  await verifyBackup(directory);
  return { directory, fingerprint: manifest.fingerprint, sha256: manifest.sha256 };
}
async function verifyBackup(directory) {
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  if (manifest.format !== VERSION || ![DB_NAME, 'vietnam-travel-smartcard-test'].includes(manifest.databaseName) || manifest.snapshotFile !== 'snapshot.ejson.gz') fail('Backup format/namespace invalid.');
  const compressed = fs.readFileSync(path.join(directory, manifest.snapshotFile));
  if (compressed.length !== manifest.bytes || sha(compressed) !== manifest.sha256) fail('Backup checksum mismatch.');
  const snapshot = require('mongoose').mongo.BSON.EJSON.parse(zlib.gunzipSync(compressed).toString('utf8'), { relaxed: false });
  if (snapshot.databaseName !== manifest.databaseName || fingerprint(snapshot) !== manifest.fingerprint ||
      Object.entries(manifest.counts).some(([name, count]) => snapshot.collections[name]?.length !== count)) fail('Backup content mismatch.');
  return { directory, manifest, snapshot };
}
async function writePlan(db, plan, session, backup) {
  if (!session?.inTransaction()) fail('Reset requires an active transaction.');
  const verified = await verifyBackup(backup.directory);
  if (plan.blockers.length || verified.manifest.fingerprint !== plan.fingerprint || verified.manifest.databaseName !== db.databaseName) fail('Plan blocked or backup does not match.');
  for (const change of plan.updates) {
    const result = await db.collection(change.collection).updateOne({ _id: change.id }, change.update, { session });
    if (result.matchedCount !== 1) fail('Reset target disappeared.');
  }
  const now = new Date();
  for (const key of plan.replayKeys) await db.collection(replay.COLLECTION).updateOne({ _id: key }, {
    $setOnInsert: { kind: replay.KIND, resetAt: now }
  }, { session, upsert: true });
  for (const selection of plan.deletions) {
    const result = await db.collection(selection.collection).deleteMany({ _id: { $in: selection.ids } }, { session });
    if (result.deletedCount !== selection.ids.length) fail('Reset delete count changed.');
  }
  await db.collection('smartcard-demo-resets').insertOne({ _id: 'latest', version: VERSION, completedAt: now, fingerprint: plan.fingerprint,
    backupSha256: verified.manifest.sha256, deletedCounts: Object.fromEntries(plan.deletions.map(row => [row.collection, row.ids.length])) }, { session });
  return { ...publicReport(plan), mode: 'applied', backupDirectory: backup.directory };
}
async function applyReset(client, options, guard = assertDemo, offline = assertOffline) {
  await offline();
  const db = await guard(client), snapshot = await consistentSnapshot(client, db), preview = buildPlan(snapshot);
  if (preview.blockers.length || preview.fingerprint !== options.expectedFingerprint) fail('Plan changed or blocked; repeat preview.');
  const backup = await createBackup(snapshot, options.backupRoot || BACKUP_ROOT);
  await offline();
  const session = client.startSession();
  try {
    return await session.withTransaction(async () => {
      const plan = buildPlan(await readSnapshot(db, session));
      if (plan.blockers.length || plan.fingerprint !== options.expectedFingerprint) fail('Plan changed or blocked after backup.');
      const result = await writePlan(db, plan, session, backup);
      await offline();
      return result;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
  } finally { await session.endSession(); }
}
async function main(argv = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(argv); } catch (error) { process.stderr.write(error.message + '\n'); return 2; }
  if (options.help) {
    process.stdout.write('Smart Card local demo cleanup; dry-run by default.\nnode scripts/reset-smartcard-demo.cjs [--dry-run]\n' +
      'node scripts/reset-smartcard-demo.cjs --apply\nStop Website and Card Agent first. Apply requires typed confirmation and an automatic verified backup before deletion.\n' +
      'node scripts/reset-smartcard-demo.cjs --verify-backup <backup-directory>\nSee docs/SMARTCARD_DEMO_RESET.md. Fixed demo database target; no automatic startup reset.\n'); return 0;
  }
  let client, lock;
  const lockPath = path.join(require('node:os').tmpdir(), 'vietnam-travel-smartcard-demo-reset.lock');
  try {
    if (options.verifyBackup) {
      const backup = await verifyBackup(options.verifyBackup);
      process.stdout.write(JSON.stringify({ mode: 'backup-verified', database: backup.manifest.databaseName, counts: backup.manifest.counts }) + '\n'); return 0;
    }
    if (options.apply) {
      if (!process.stdin.isTTY || !process.stdout.isTTY) fail('Apply requires an interactive terminal. Piped confirmation refused.');
      await assertOffline(); lock = fs.openSync(lockPath, 'wx'); fs.writeFileSync(lock, str(process.pid));
    }
    const { MongoClient } = require('mongoose').mongo;
    client = new MongoClient(options.uri, { serverSelectionTimeoutMS: 5000, maxPoolSize: 1 }); await client.connect();
    const db = await assertDemo(client), plan = buildPlan(await consistentSnapshot(client, db));
    process.stdout.write(JSON.stringify(publicReport(plan), null, 2) + '\n');
    if (plan.blockers.length) return 2;
    if (!options.apply) return 0;
    const phrase = 'RESET ' + DB_NAME;
    const prompt = require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout });
    let answer;
    try { answer = await prompt.question('Discard demo card money, tickets and history. Website/Agent must remain stopped.\nType exactly: ' + phrase + '\n> '); }
    finally { prompt.close(); }
    if (answer !== phrase) fail('Confirmation cancelled; no backup or writes.');
    const report = await applyReset(client, { expectedFingerprint: plan.fingerprint });
    process.stdout.write(JSON.stringify(report, null, 2) + '\n'); return 0;
  } catch (error) {
    const safe = /^(Plan |Reset |Backup |Confirmation |Apply |Website\/Agent |Cannot verify |Connection outside |Expected local |Missing synthetic |Unsupported view)/.test(error.message || '');
    process.stderr.write((safe ? error.message : 'Demo cleanup refused or failed. No sensitive payload printed. Check backup and latest reset receipt if commit outcome is unknown.') + '\n'); return 2;
  } finally {
    if (client) await client.close().catch(() => {});
    if (lock !== undefined) { fs.closeSync(lock); fs.unlinkSync(lockPath); }
  }
}
if (require.main === module) main().then(code => { process.exitCode = code; });
module.exports = { DB_NAME, URI, VERSION, parseArgs, assertDemo, readSnapshot, buildPlan, publicReport, createBackup, verifyBackup, writePlan, applyReset, assertOffline };
