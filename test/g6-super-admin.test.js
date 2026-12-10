'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
let tool;
try { tool = require('../scripts/g6-super-admin.cjs'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
const uri = 'mongodb://127.0.0.1:27019/vietnam-travel-smartcard-demo?directConnection=true';
test('Super Admin dry run is default; rejects remote, alternate DB/port, ambient and unconfirmed apply', () => {
  assert.ok(tool, 'Super Admin local tool must exist');
  assert.equal(tool.parseArgs(['--uri', uri]).apply, false);
  for (const argv of [[], ['--uri', uri.replace('127.0.0.1', 'example.com')], ['--uri', uri.replace('27019', '27017')], ['--uri', uri.replace('-demo?', '-test?')], ['--uri', uri + '&dbName=other'], ['--uri', uri, '--apply']]) assert.throws(() => tool.parseArgs(argv));
  assert.equal(tool.parseArgs(['--uri', uri, '--apply', '--confirm-demo-db', 'vietnam-travel-smartcard-demo']).apply, true);
});
test('Super Admin binding needs explicit id and email; accepts canonical account lookup only', () => {
  assert.ok(tool, 'Super Admin local tool must exist');
  assert.throws(() => tool.parseArgs(['--uri', uri, '--account-id', '1'.repeat(24)]));
  assert.throws(() => tool.parseArgs(['--uri', uri, '--account-id', '1'.repeat(24), '--account-email', 'invalid']));
  const options = tool.parseArgs(['--uri', uri, '--account-id', '1'.repeat(24), '--account-email', 'New@EXAMPLE.COM']);
  assert.equal(options.accountEmail, 'new@example.com');
});
test('Super Admin role takes every registry permission, and rejects name collision without marker', () => {
  assert.ok(tool, 'Super Admin local tool must exist');
  const values = require('../config/permission').permissionList.map(row => row.value);
  const plan = tool.planRole([]);
  assert.deepEqual([...plan.permissions].sort(), [...new Set(values)].sort());
  assert.equal(plan.name, 'Super Admin'); assert.equal(plan.create, true);
  assert.throws(() => tool.planRole([{ _id: '1'.repeat(24), name: 'Super Admin', deleted: false, permissions: [] }]));
  assert.throws(() => tool.planRole([{ _id: '1'.repeat(24), name: 'Smartcard Full', localBootstrap: tool.MARKER }]));
});
test('Super Admin binding rejects existing staff, powerful roles, deleted, inactive, mismatched identities and weak legacy hashes', () => {
  assert.ok(tool, 'Super Admin local tool must exist');
  const account = { _id: '1'.repeat(24), email: 'new@example.com', fullName: 'New Admin', role: '2'.repeat(24), deleted: false, status: 'active', cardRequired: false, password: '$2b$10$' + 'a'.repeat(53) };
  const options = { accountId: account._id, accountEmail: account.email };
  assert.doesNotThrow(() => tool.assertBindable(account, { permissions: [], deleted: false }, [], options));
  for (const change of [{ deleted: true }, { status: 'inactive' }, { email: 'other@example.com' }, { cardRequired: true }, { password: 'plain' }]) assert.throws(() => tool.assertBindable({ ...account, ...change }, { permissions: [], deleted: false }, [], options));
  assert.throws(() => tool.assertBindable(account, { permissions: ['role-edit'], deleted: false }, [], options));
  assert.throws(() => tool.assertBindable(account, { permissions: [], deleted: true }, [], options));
  assert.throws(() => tool.assertBindable(account, { permissions: [], deleted: false }, [{ status: 'revoked' }], options));
});
test('Super Admin verifies client target, replica set primary and all seed markers without requesting writes', async () => {
  let primary = true, setName = 'rsdemo', marker = true;
  const reads = [];
  const db = { databaseName: 'vietnam-travel-smartcard-demo', admin: () => ({ command: async () => ({ setName, isWritablePrimary: primary }) }), collection: name => ({ countDocuments: async filter => { reads.push({ name, filter }); return marker ? 1 : 0; } }) };
  const client = { options: { dbName: db.databaseName, directConnection: true, hosts: [{ host: '127.0.0.1', port: 27019 }] }, db: () => db };
  assert.equal(await tool.assertDemo(client), db); assert.equal(reads.length, 6);
  assert.ok(reads.every(row => row.filter.demoSeed === 'VT_SMARTCARD_DEMO_2026_V1'));
  primary = false; await assert.rejects(tool.assertDemo(client)); primary = true;
  setName = 'other'; await assert.rejects(tool.assertDemo(client)); setName = 'rsdemo';
  marker = false; await assert.rejects(tool.assertDemo(client)); marker = true;
  client.options.hosts[0].port = 27017; await assert.rejects(tool.assertDemo(client));
});
test('Super Admin refuses adopting orphan destination members and refuses unrelated members during explicit binding', async () => {
  const db = { collection(name) { return { find() { return { toArray: async () => name === 'roles' ? [] : [{ _id: 'a'.repeat(24) }] }; } }; } };
  await assert.rejects(tool.readPlan(db, {}), /unrelated/);
  await assert.rejects(tool.readPlan(db, { accountId: 'b'.repeat(24) }), /unrelated/);
});
test('existing marked Super Admin refresh accepts staff-bound members and updates all registry rights without Account/Card writes', async t => {
  const registry = require('../config/permission').permissionList;
  const futureRight = { label: 'Future fixture right', value: 'g6-future-fixture-right' };
  registry.push(futureRight);
  t.after(() => registry.splice(registry.indexOf(futureRight), 1));
  const role = { _id: tool.ROLE_ID, name: 'Super Admin', localBootstrap: tool.MARKER, deleted: false, permissions: ['order-view'] };
  const member = { _id: 'a'.repeat(24), role: tool.ROLE_ID, status: 'active', cardRequired: true, sessionVersion: 4, password: 'preserved' };
  const beforeMember = structuredClone(member), writes = [];
  const db = {
    databaseName: 'vietnam-travel-smartcard-demo',
    admin: () => ({ command: async () => ({ setName: 'rsdemo', isWritablePrimary: true }) }),
    collection(name) {
      return {
        countDocuments: async () => 1,
        find: () => ({ toArray: async () => name === 'roles' ? [role] : name === 'accounts-admin' ? [member] : [{ ownerId: member._id, cardType: 'staff', status: 'active', isCurrent: true }] }),
        updateOne: async (filter, update) => { writes.push({ name, filter, update }); return { matchedCount: 1 }; }
      };
    }
  };
  const dryRun = await tool.readPlan(db, {});
  assert.equal(dryRun.create, false); assert.equal(dryRun.account, undefined);
  assert.ok(dryRun.permissions.includes(futureRight.value)); assert.equal(writes.length, 0);
  assert.equal(typeof tool.applyPlan, 'function');
  const client = {
    options: { dbName: db.databaseName, directConnection: true, hosts: [{ host: '127.0.0.1', port: 27019 }] }, db: () => db,
    startSession: () => ({ withTransaction: async work => work(), endSession: async () => {} })
  };
  const report = await tool.applyPlan(client, { apply: true });
  assert.equal(report.mode, 'applied'); assert.equal(report.accountId, null);
  assert.ok(writes.length > 0); assert.ok(writes.every(row => row.name === 'roles'));
  const permissionWrite = writes.find(row => row.update.$set?.permissions);
  assert.ok(permissionWrite); assert.deepEqual(permissionWrite.update.$set.permissions, registry.map(row => row.value));
  assert.deepEqual(member, beforeMember);
  await assert.rejects(tool.readPlan(db, { accountId: 'b'.repeat(24) }), /unrelated/);
});
