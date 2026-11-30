const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const pug = require('pug');
let audit;
try { audit = require('../scripts/g5-data-audit'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
const indexes = { contacts: [{ key: { emailKey: 1 }, unique: true, partialFilterExpression: { emailKey: { $type: 'string' } } }], adminEmailLocks: [{ key: { _id: 1 } }], contactEmailLocks: [{ key: { _id: 1 } }] };
test('G5 audit groups canonical contact collisions across deleted rows and reports blockers without email disclosure', () => {
  assert.ok(audit, 'read-only audit must exist');
  const report = audit.analyzeRows({ contacts: [
    { _id: 'one', email: ' Private.Contact@EXAMPLE.com ' },
    { _id: 'two', email: 'private.contact@example.com', deleted: true },
    { _id: 'bad', email: { $ne: null } }
  ], accounts: [], indexes });
  assert.equal(report.contacts.total, 3); assert.equal(report.contacts.invalid.length, 1);
  assert.deepEqual(report.contacts.duplicates[0].ids, ['one', 'two']);
  assert.equal(report.readyForRollout, false);
  const serialized = JSON.stringify(report);
  assert.ok(!serialized.toLowerCase().includes('private.contact')); assert.ok(!serialized.includes('[object Object]'));
});
test('G5 audit includes deleted Admin identities in duplicate detection and lists incomplete active accounts', () => {
  assert.ok(audit, 'read-only audit must exist');
  const report = audit.analyzeRows({ contacts: [], accounts: [
    { _id: 'active', email: 'Private.Admin@example.com', status: 'active', hasPassword: false },
    { _id: 'deleted', email: ' PRIVATE.ADMIN@EXAMPLE.COM ', deleted: true, status: 'inactive', hasPassword: true }
  ], indexes });
  assert.deepEqual(report.accounts.duplicates[0].ids, ['active', 'deleted']);
  assert.ok(report.accounts.incompleteActive[0].fields.includes('password'));
  assert.ok(report.accounts.incompleteActive[0].fields.includes('role'));
  assert.ok(!JSON.stringify(report).toLowerCase().includes('private.admin'));
});
test('G5 audit distinguishes absent canonical keys and missing protection indexes from a rollout-ready fixture', () => {
  assert.ok(audit, 'read-only audit must exist');
  const safe = { contacts: [{ _id: 'contact', email: 'member@example.com', emailKey: 'member@example.com' }], accounts: [{ _id: 'admin', email: 'admin@example.com', fullName: 'Valid Admin', role: '0123456789abcdef01234567', status: 'active', hasPassword: true }], indexes };
  assert.equal(audit.analyzeRows(safe).readyForRollout, true);
  const missing = audit.analyzeRows({ ...safe, contacts: [{ _id: 'contact', email: 'member@example.com' }], indexes: {} });
  assert.deepEqual(missing.contacts.missingKeyIds, ['contact']);
  assert.ok(missing.indexes.missing.includes('contacts.emailKey.uniquePartial'));
  assert.ok(missing.indexes.missing.includes('admin-email-locks._id'));
  assert.equal(missing.readyForRollout, false);
});
test('G5 audit CLI help never connects through ambient DATABASE and errors never echo credentials', () => {
  const script = path.resolve('scripts/g5-data-audit.js');
  const env = { ...process.env, DATABASE: 'mongodb://private-user:private-password@remote.invalid/live' };
  const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8', env });
  assert.equal(help.status, 0); assert.match(help.stdout, /read-only/);
  const absent = spawnSync(process.execPath, [script], { encoding: 'utf8', env });
  assert.equal(absent.status, 2); assert.match(absent.stderr, /--uri/);
  const bad = spawnSync(process.execPath, [script, '--uri', 'postgres://private-user:private-password@remote.invalid/live'], { encoding: 'utf8', env });
  assert.equal(bad.status, 2);
  for (const result of [help, absent, bad]) assert.doesNotMatch(result.stdout + result.stderr, /private-user|private-password|remote\.invalid/);
});
test('G5 audit CLI rejects every mutation flag before opening a database', () => {
  assert.ok(audit, 'read-only audit must exist');
  for (const flag of ['--write', '--apply', '--backfill', '--drop-index']) assert.throws(() => audit.parseArgs(['--uri', 'mongodb://localhost/fixture', flag]), /Unknown argument/);
});
test('G5 audit analysis does not register application models that could auto-initialize on a connected process', () => {
  const child = spawnSync(process.execPath, ['-e', "const mongoose=require('mongoose');const before=mongoose.modelNames();require('./scripts/g5-data-audit');if(JSON.stringify(mongoose.modelNames())!==JSON.stringify(before))process.exit(1);"], { encoding: 'utf8' });
  assert.equal(child.status, 0);
});
test('G5 login HTML permits bounded existing credentials while register keeps new-password constraints', () => {
  const locals = { pathAdmin: 'admin', pageTitle: 'Auth', settingWebsiteInfo: {}, cardAgentUrl: 'http://127.0.0.1:3210' };
  const login = pug.renderFile(path.resolve('views/admin/pages/login.pug'), locals);
  const register = pug.renderFile(path.resolve('views/admin/pages/register.pug'), locals);
  const parse5 = require('parse5');
  const find = root => root?.attrs?.some(item => item.name === 'name' && item.value === 'password') ? root : root?.childNodes?.map(find).find(Boolean);
  const attrs = html => Object.fromEntries(find(parse5.parse(html)).attrs.map(item => [item.name, item.value]));
  assert.equal(attrs(login).minlength, '1'); assert.equal(attrs(login).maxlength, '256');
  assert.equal(attrs(register).minlength, '8'); assert.equal(attrs(register).maxlength, '72');
});
