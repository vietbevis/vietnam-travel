'use strict';
// Local demo maintenance only. A tombstone is a replay barrier, never payment evidence.
const { createHash } = require('node:crypto');
const COLLECTION = 'smartcard-demo-callback-tombstones';
const KIND = 'LOCAL_SMARTCARD_DEMO_RESET_V3';
const objectId = value => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
const hash = (...parts) => createHash('sha256').update(JSON.stringify([KIND, ...parts])).digest('hex');
function replayKeys({ gateway, reference, purpose, targetId, appUser } = {}) {
  if (!['vnpay', 'zalopay'].includes(gateway)) return [];
  const keys = [];
  if (typeof reference === 'string' && reference.length && reference.length <= 100) {
    const normalized = gateway === 'vnpay' && /^[a-f0-9]{16}$/i.test(reference) ? reference.toUpperCase() : reference;
    keys.push(hash('reference', gateway, normalized));
    const legacyOrder = gateway === 'vnpay' && /^([a-f0-9]{24})-\d{13}$/i.exec(reference);
    if (legacyOrder) keys.push(hash('target', 'order', legacyOrder[1].toLowerCase()));
  }
  if (['order', 'topup'].includes(purpose) && objectId(targetId)) keys.push(hash('target', purpose, targetId.toLowerCase()));
  const legacyZalo = gateway === 'zalopay' && /^(topup|\+?\d{8,15})-([a-f0-9]{24})$/i.exec(appUser || '');
  if (legacyZalo) keys.push(hash('target', legacyZalo[1] === 'topup' ? 'topup' : 'order', legacyZalo[2].toLowerCase()));
  return [...new Set(keys)];
}
function isDemoConnection(connection) {
  if (connection?.readyState !== 1 || !connection.db || connection.db.databaseName !== connection.name) return false;
  const cfg = connection.getClient().options;
  if (cfg.dbName !== connection.name || cfg.hosts?.length !== 1 || cfg.hosts[0].host !== '127.0.0.1') return false;
  if (connection.name === 'vietnam-travel-smartcard-demo') return cfg.directConnection === true && cfg.hosts[0].port === 27019;
  // Existing isolated test namespace; this branch only adds rejection, never an authorization grant.
  return connection.name === 'vietnam-travel-smartcard-test' && cfg.hosts[0].port !== 27019;
}
async function isBlocked(connection, identity) {
  if (!isDemoConnection(connection)) return false;
  const keys = replayKeys(identity);
  if (!keys.length) return false;
  return !!await connection.db.collection(COLLECTION).findOne({ _id: { $in: keys }, kind: KIND }, { projection: { _id: 1 } });
}
module.exports = { COLLECTION, KIND, replayKeys, isDemoConnection, isBlocked };
