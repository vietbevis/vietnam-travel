'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const guard = () => require('../helpers/demo-reset-callback.helper');
const targetId = '1234567890abcdef12345678';
test('hashes known references and legacy target aliases without retaining financial data', () => {
  const { replayKeys } = guard();
  const direct = replayKeys({ gateway: 'zalopay', reference: '261204_old', purpose: 'order', targetId });
  const legacy = replayKeys({ gateway: 'zalopay', reference: '261204_other', appUser: '0901234567-' + targetId });
  const vnp = replayKeys({ gateway: 'vnpay', reference: targetId + '-1796340000000' });
  assert.ok(direct.every(key => /^[a-f0-9]{64}$/.test(key)));
  assert.ok(direct.some(key => legacy.includes(key))); assert.ok(direct.some(key => vnp.includes(key)));
  assert.deepEqual(replayKeys({ gateway: 'untrusted', reference: 'old' }), []);
});
test('production and remote demo connections bypass this demo-only replay hook without reading collections', async () => {
  const { isDemoConnection, isBlocked } = guard();
  for (const [name, host, port] of [['production', '127.0.0.1', 27019], ['vietnam-travel-smartcard-demo', 'remote', 27019],
    ['vietnam-travel-smartcard-demo', '127.0.0.1', 27017]]) {
    const connection = { name, readyState: 1, host, port, db: { databaseName: name, collection: () => { throw new Error('Unexpected collection read'); } },
      getClient: () => ({ options: { dbName: name, directConnection: true, hosts: [{ host, port }] } }) };
    assert.equal(isDemoConnection(connection), false); assert.equal(await isBlocked(connection, { gateway: 'vnpay', reference: 'old' }), false);
  }
});
