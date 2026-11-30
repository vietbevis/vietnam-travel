#!/usr/bin/env node
'use strict';

const Joi = require('joi');
const contactEmail = Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254).required();
// Keep analysis free of application model registration: even importing a model
// can trigger auto-initialization if a caller already has a Mongoose connection.
const adminEmail = Joi.string().trim().email({ tlds: { allow: false }, allowUnicode: false }).max(254).required();
function emailKey(value) {
  if (typeof value !== 'string') return null;
  const result = adminEmail.validate(value);
  return result.error || /[^\x00-\x7f]/.test(result.value) ? null : result.value.toLowerCase();
}
const help = 'G5 read-only data audit. No .env or ambient DATABASE is loaded. No writes/index changes.\n' +
  'Usage: node scripts/g5-data-audit.js --uri <mongodb URI with explicit database> [--out <new JSON file>]\n' +
  'Emails are always masked. URI, credentials and password hashes are never printed.\n' +
  'Exit: 0 = clear dry-run, 3 = review/rollout blockers, 2 = input or connection/read error.\n';

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--uri' || arg === '--out') {
      const key = arg.slice(2);
      if (options[key] !== undefined || !argv[index + 1] || argv[index + 1].startsWith('--')) throw new Error('Invalid argument value.');
      options[key] = argv[++index];
    } else throw new Error('Unknown argument.');
  }
  if (options.help) return options;
  if (!options.uri) throw new Error('An explicit --uri is required; ambient DATABASE is ignored.');
  let target;
  try { target = new URL(options.uri); } catch { throw new Error('Invalid MongoDB URI.'); }
  if (!['mongodb:', 'mongodb+srv:'].includes(target.protocol) || !target.hostname || target.pathname.length < 2 || target.hash) throw new Error('MongoDB URI must name an explicit database.');
  return options;
}
const idOf = row => String(row._id);
function contactKey(value) {
  if (typeof value !== 'string') return null;
  const result = contactEmail.validate(value);
  return result.error ? null : result.value;
}
function summarize(rows, canonical) {
  const groups = new Map(), invalid = [], legacyFormatIds = [];
  for (const row of rows) {
    const key = canonical(row.email);
    if (!key) { invalid.push({ id: idOf(row), reason: 'INVALID_EMAIL' }); continue; }
    if (key !== row.email) legacyFormatIds.push(idOf(row));
    const group = groups.get(key) || [];
    group.push(idOf(row)); groups.set(key, group);
  }
  return { total: rows.length, invalid, legacyFormatIds, duplicates: [...groups.values()].filter(ids => ids.length > 1).map(ids => ({ maskedEmail: '***@***', ids })) };
}
function analyzeRows({ contacts = [], accounts = [], indexes = {}, roleIds } = {}) {
  const contact = summarize(contacts, contactKey), admin = summarize(accounts, emailKey);
  contact.missingKeyIds = contacts.filter(row => typeof row.emailKey !== 'string').map(idOf);
  contact.inconsistentKeyIds = contacts.filter(row => typeof row.emailKey === 'string' && row.emailKey !== contactKey(row.email)).map(idOf);
  const activeRoles = roleIds ? new Set(roleIds.map(value => String(value).toLowerCase())) : null;
  admin.missingFields = [];
  admin.incompleteActive = [];
  for (const row of accounts) {
    if (row.deleted === true) continue;
    const fields = [];
    if (typeof row.fullName !== 'string' || !row.fullName.trim()) fields.push('fullName');
    if (!emailKey(row.email)) fields.push('email');
    if (!['initial', 'active', 'inactive'].includes(row.status)) fields.push('status');
    if (row.hasPassword !== true) fields.push('password');
    if (row.status === 'active' && (typeof row.role !== 'string' || !/^[a-f0-9]{24}$/i.test(row.role) || activeRoles && !activeRoles.has(row.role.toLowerCase()))) fields.push('role');
    if (fields.length) admin.missingFields.push({ id: idOf(row), fields });
    if (row.status === 'active' && fields.length) admin.incompleteActive.push({ id: idOf(row), fields });
  }
  const hasId = list => (list || []).some(index => index.key?._id === 1);
  const hasContactKey = (indexes.contacts || []).some(index => index.unique === true && index.key?.emailKey === 1 && Object.keys(index.key).length === 1 && index.partialFilterExpression?.emailKey?.$type === 'string');
  const missing = [];
  if (!hasContactKey) missing.push('contacts.emailKey.uniquePartial');
  if (!hasId(indexes.adminEmailLocks)) missing.push('admin-email-locks._id');
  if (!hasId(indexes.contactEmailLocks)) missing.push('contact-email-locks._id');
  const blockers = [];
  for (const [code, count] of [
    ['CONTACT_INVALID_EMAIL', contact.invalid.length], ['CONTACT_CANONICAL_DUPLICATE', contact.duplicates.length],
    ['CONTACT_KEY_BACKFILL_REQUIRED', contact.missingKeyIds.length], ['CONTACT_KEY_MISMATCH', contact.inconsistentKeyIds.length],
    ['ADMIN_INVALID_EMAIL', admin.invalid.length], ['ADMIN_CANONICAL_DUPLICATE', admin.duplicates.length],
    ['ADMIN_ACTIVE_INCOMPLETE', admin.incompleteActive.length], ['REQUIRED_INDEX_MISSING', missing.length]
  ]) if (count) blockers.push({ code, count });
  return { mode: 'read-only', readyForRollout: blockers.length === 0, contacts: contact, accounts: admin, indexes: { missing }, blockers };
}
async function readAudit(client) {
  const database = client.db();
  async function indexesOf(name) {
    try { return await database.collection(name).listIndexes().toArray(); }
    catch (error) { if (error.code === 26) return []; throw error; }
  }
  const [contacts, accounts, roles, contactIndexes, adminEmailLocks, contactEmailLocks] = await Promise.all([
    database.collection('contacts').find({}, { projection: { _id: 1, email: 1, emailKey: 1, deleted: 1 } }).toArray(),
    database.collection('accounts-admin').aggregate([{ $project: {
      _id: 1, email: 1, fullName: 1, role: 1, status: 1, deleted: 1,
      hasPassword: { $cond: [{ $eq: [{ $type: '$password' }, 'string'] }, { $gt: [{ $strLenBytes: '$password' }, 0] }, false] }
    } }]).toArray(),
    database.collection('roles').find({ deleted: { $ne: true } }, { projection: { _id: 1 } }).toArray(),
    indexesOf('contacts'), indexesOf('admin-email-locks'), indexesOf('contact-email-locks')
  ]);
  return { generatedAt: new Date().toISOString(), ...analyzeRows({ contacts, accounts, roleIds: roles.map(row => row._id), indexes: { contacts: contactIndexes, adminEmailLocks, contactEmailLocks } }) };
}
async function main(argv = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(argv); }
  catch (error) { process.stderr.write(error.message + '\n'); return 2; }
  if (options.help) { process.stdout.write(help); return 0; }
  let client;
  try {
    // Native client only: no mongoose connection, model init, autoIndex or syncIndexes.
    const { MongoClient } = require('mongoose').mongo;
    client = new MongoClient(options.uri, { serverSelectionTimeoutMS: 5000, maxPoolSize: 1, retryWrites: false });
    await client.connect();
    const report = await readAudit(client);
    const output = JSON.stringify(report, null, 2) + '\n';
    if (options.out) await require('node:fs/promises').writeFile(options.out, output, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    process.stdout.write(output);
    return report.readyForRollout ? 0 : 3;
  } catch {
    // Driver errors may include the URI or authentication details: never echo them.
    process.stderr.write('Read-only audit failed while connecting, reading or writing the requested report file. No database changes were requested.\n');
    return 2;
  } finally { if (client) await client.close().catch(() => {}); }
}
if (require.main === module) main().then(code => { process.exitCode = code; });
module.exports = { parseArgs, analyzeRows, readAudit };
