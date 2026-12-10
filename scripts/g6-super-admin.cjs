#!/usr/bin/env node
'use strict';
// Explicit local operator maintenance. Never loads .env or ambient DATABASE.
const Joi = require('joi');
const DB_NAME = 'vietnam-travel-smartcard-demo';
const URI = `mongodb://127.0.0.1:27019/${DB_NAME}?directConnection=true`;
const MARKER = 'G6_LOCAL_SUPER_ADMIN_V1';
const ROLE_ID = '6a6000000000000000000001';
const SEED = 'VT_SMARTCARD_DEMO_2026_V1';
const fail = message => { throw new Error(message); };
const id = value => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
const email = value => {
  if (typeof value !== 'string') return null;
  const result = Joi.string().trim().lowercase().email({ tlds: { allow: false }, allowUnicode: false }).max(254).validate(value);
  return result.error || /[^\x00-\x7f]/.test(value) ? null : result.value;
};
function parseArgs(argv) {
  const options = { apply: false };
  for (let n = 0; n < argv.length; n++) {
    const arg = argv[n];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--apply' && !options.apply) options.apply = true;
    else if (['--uri', '--confirm-demo-db', '--account-id', '--account-email'].includes(arg)) {
      const key = { '--uri': 'uri', '--confirm-demo-db': 'confirmDb', '--account-id': 'accountId', '--account-email': 'accountEmail' }[arg];
      if (options[key] !== undefined || !argv[n + 1] || argv[n + 1].startsWith('--')) fail('Invalid or repeated option.');
      options[key] = argv[++n];
    } else fail('Unknown option.');
  }
  if (options.help) return options;
  if (options.uri !== URI) fail('Explicit exact local demo --uri is required. Ambient DATABASE is ignored.');
  if (options.apply && options.confirmDb !== DB_NAME) fail('--apply requires --confirm-demo-db vietnam-travel-smartcard-demo.');
  if (options.accountId !== undefined || options.accountEmail !== undefined) {
    if (!id(options.accountId) || !email(options.accountEmail)) fail('Binding requires exact --account-id and valid --account-email.');
    options.accountId = options.accountId.toLowerCase(); options.accountEmail = email(options.accountEmail);
  }
  return options;
}
function planRole(rows) {
  if (rows.length > 1) fail('Multiple destination roles collide; operator review required.');
  const existing = rows[0];
  if (existing && (String(existing._id) !== ROLE_ID || existing.name !== 'Super Admin' || existing.localBootstrap !== MARKER || existing.deleted !== false)) {
    fail('Destination must be the separate marked Super Admin role. Existing groups are never adopted.');
  }
  const permissions = [...new Set(require('../config/permission').permissionList.map(row => row.value))];
  if (!permissions.length || permissions.some(value => typeof value !== 'string')) fail('Permission registry is invalid.');
  return { create: !existing, name: 'Super Admin', permissions, roleId: ROLE_ID };
}
function assertBindable(account, role, cards, options) {
  if (!account || String(account._id) !== options.accountId || account.email !== options.accountEmail ||
      account.deleted !== false || account.status !== 'active' || account.cardRequired !== false ||
      typeof account.fullName !== 'string' || !account.fullName.trim() ||
      !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(account.password || '')) fail('Target must be the exact active UI-created account with valid credentials and no staff-card requirement.');
  if (cards.length) fail('Target has staff-card history. Create a separate account through the existing UI.');
  if (!role || role.deleted !== false || !Array.isArray(role.permissions) ||
      (role.permissions.length && !(String(role._id) === ROLE_ID && role.name === 'Super Admin' && role.localBootstrap === MARKER))) {
    fail('Source role must be an empty separate group or this marked Super Admin group.');
  }
}
async function assertDemo(client) {
  const cfg = client.options;
  if (cfg.dbName !== DB_NAME || !cfg.directConnection || cfg.hosts?.length !== 1 || cfg.hosts[0].host !== '127.0.0.1' || cfg.hosts[0].port !== 27019) fail('Connected client is outside the local demo target.');
  const db = client.db(DB_NAME);
  if (db.databaseName !== DB_NAME) fail('Unexpected database.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rsdemo' || hello.isWritablePrimary !== true) fail('Expected rsdemo PRIMARY.');
  for (const name of ['categories', 'cities', 'tours', 'customers', 'orders', 'contacts']) {
    if (!await db.collection(name).countDocuments({ demoSeed: SEED }, { limit: 1 })) fail('Local demo seed identity is missing.');
  }
  return db;
}
async function readPlan(db, options, session) {
  const { ObjectId } = require('mongoose').mongo;
  const queryOptions = session ? { session } : {};
  const roles = db.collection('roles'), accounts = db.collection('accounts-admin');
  const rows = await roles.find({ $or: [{ _id: new ObjectId(ROLE_ID) }, { name: /^Super Admin$/i }, { localBootstrap: MARKER }] }, queryOptions).toArray();
  const plan = planRole(rows);
  const members = await accounts.find({ role: new RegExp('^' + ROLE_ID + '$', 'i') }, { ...queryOptions, projection: { _id: 1 } }).toArray();
  // Group-only maintenance refreshes the already-owned role, including when its
  // existing members use staff cards. It never binds or changes any account.
  // Creating/adopting orphan members or explicit binding has a narrower scope.
  if ((plan.create || options.accountId) && members.some(row => String(row._id) !== options.accountId)) {
    fail('Destination group has unrelated accounts. No binding or adoption allowed.');
  }
  if (options.accountId) {
    const account = await accounts.findOne({ _id: new ObjectId(options.accountId) }, queryOptions);
    const source = account && id(account.role) ? await roles.findOne({ _id: new ObjectId(account.role) }, queryOptions) : null;
    const cards = await db.collection('cards').find({ cardType: 'staff', ownerId: new RegExp('^' + options.accountId + '$', 'i') }, { ...queryOptions, projection: { _id: 1 } }).toArray();
    assertBindable(account, source, cards, options);
    const duplicates = await accounts.countDocuments({ email: new RegExp('^\\s*' + options.accountEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'i'), _id: { $ne: account._id } }, queryOptions);
    if (duplicates) fail('Target email is ambiguous.');
    plan.account = account;
  }
  return plan;
}
async function applyPlan(client, options) {
  const { ObjectId } = require('mongoose').mongo;
  const session = client.startSession();
  try {
    return await session.withTransaction(async () => {
      const db = await assertDemo(client);
      const roles = db.collection('roles'), accounts = db.collection('accounts-admin');
      // G5 serialization points: lock exact existing documents before checks.
      await roles.updateOne({ _id: new ObjectId(ROLE_ID), localBootstrap: MARKER }, { $inc: { __v: 1 } }, { session });
      if (options.accountId) {
        await accounts.updateOne({ _id: new ObjectId(options.accountId) }, { $inc: { __v: 1 } }, { session });
        const target = await accounts.findOne({ _id: new ObjectId(options.accountId) }, { session });
        if (target && id(target.role)) await roles.updateOne({ _id: new ObjectId(target.role) }, { $inc: { __v: 1 } }, { session });
      }
      const plan = await readPlan(db, options, session);
      const now = new Date();
      if (plan.create) await roles.insertOne({ _id: new ObjectId(ROLE_ID), name: plan.name, description: 'Local operator managed full permission group', permissions: plan.permissions, localBootstrap: MARKER, deleted: false, createdBy: MARKER, updatedBy: MARKER, createdAt: now, updatedAt: now }, { session });
      else await roles.updateOne({ _id: new ObjectId(ROLE_ID), localBootstrap: MARKER, deleted: false }, { $set: { permissions: plan.permissions, updatedAt: now, updatedBy: MARKER } }, { session });
      // Explicit binding invalidates the target session on an idempotent rebind.
      if (plan.account) {
        const result = await accounts.updateOne({ _id: plan.account._id, email: options.accountEmail, role: plan.account.role, deleted: false, status: 'active', cardRequired: false, sessionVersion: plan.account.sessionVersion ?? { $exists: false } }, {
          $set: { role: ROLE_ID, updatedAt: now, updatedBy: MARKER }, $inc: { sessionVersion: 1 }
        }, { session });
        if (result.matchedCount !== 1) fail('Target account changed.');
      }
      return { mode: 'applied', roleId: ROLE_ID, roleName: plan.name, permissionCount: plan.permissions.length, accountId: options.accountId || null };
    });
  } finally { await session.endSession(); }
}
async function main(argv = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(argv); } catch (error) { process.stderr.write(error.message + '\n'); return 2; }
  if (options.help) {
    process.stdout.write('Local Super Admin maintenance, dry-run by default. No .env or passwords loaded/set.\nnode scripts/g6-super-admin.cjs --uri "' + URI + '" [--account-id <id> --account-email <email>] [--apply --confirm-demo-db ' + DB_NAME + ']\n'); return 0;
  }
  let client;
  try {
    const { MongoClient } = require('mongoose').mongo;
    client = new MongoClient(options.uri, { serverSelectionTimeoutMS: 5000, maxPoolSize: 1 });
    await client.connect();
    const db = await assertDemo(client);
    const plan = await readPlan(db, options);
    const report = options.apply ? await applyPlan(client, options) : { mode: 'dry-run', createRole: plan.create, roleId: ROLE_ID, roleName: plan.name, permissions: plan.permissions, accountId: options.accountId || null };
    process.stdout.write(JSON.stringify(report, null, 2) + '\n'); return 0;
  } catch {
    // Driver errors can contain sensitive credentials and documents.
    process.stderr.write('Super Admin operation refused or failed. Check exact demo identity, separate marked group and account eligibility. No credentials are printed.\n'); return 2;
  } finally { if (client) await client.close().catch(() => {}); }
}
if (require.main === module) main().then(code => { process.exitCode = code; });
module.exports = { parseArgs, planRole, assertBindable, assertDemo, readPlan, applyPlan, MARKER, ROLE_ID };
