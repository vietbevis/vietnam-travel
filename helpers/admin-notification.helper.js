const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const mongoose = require('mongoose');
const Event = require('../models/admin-event.model');
const Notice = require('../models/admin-notification.model');
const Watch = require('../models/admin-notification-watch.model');
const Account = require('../models/account-admin.model');
const Role = require('../models/role.model');
const { effectivePermissions, hasPermission } = require('../config/permission');
const transaction = require('./mongo-transaction.helper');
const { objectId, listFilters, escapeRegex } = require('./admin-list.helper');
const { paginate } = require('./admin-pagination.helper');
const bus = new EventEmitter();
const types = ['order-new', 'order-paid', 'card-topup-paid', 'card-lost', 'refund-pending', 'refund-completed', 'reconciliation'];
let timer, busy = false;
const canReceiveNotifications = permissions => ['order-view', 'card-view'].some(key => hasPermission(permissions, key));
const visible = permissions => ({ permissions: { $not: { $elemMatch: { $nin: effectivePermissions(permissions) } } } });
function requireSession(session) { if (!session?.inTransaction()) throw new Error('Notification event requires source transaction.'); }
async function initialize() { await Promise.all([Event.init(), Notice.init(), Watch.init()]); }
async function eligible(accountId, permissions) {
  const account = await Account.findOne({ _id: accountId, status: 'active', deleted: false }).select('role').lean();
  if (!account || !objectId(account.role)) return false;
  const role = await Role.findOne({ _id: account.role, deleted: false }).select('permissions').lean();
  return !!role && permissions.every(key => hasPermission(role.permissions, key));
}
async function snapshot(input, session) {
  const { key, type, resourceType, resourceId, message, permissions } = input;
  if (typeof key !== 'string' || !key || key.length > 200 || !types.includes(type) ||
      !['order', 'card'].includes(resourceType) || !(resourceType === 'order' ? objectId(resourceId) : /^[A-Fa-f0-9]{32}$/.test(resourceId || '')) ||
      typeof message !== 'string' || !message || message.length > 300 || !Array.isArray(permissions) || !permissions.length ||
      permissions.some(key => !effectivePermissions([key]).includes(key))) throw new Error('Invalid notification event.');
  const id = crypto.createHash('sha256').update(key).digest('hex');
  const roles = await Role.find({ deleted: false }).select('permissions').session(session || null).lean();
  const allowed = roles.filter(role => permissions.every(key => hasPermission(role.permissions, key))).map(role => new RegExp('^' + role._id + '$', 'i'));
  const recipients = allowed.length ? await Account.find({ deleted: false, status: 'active', role: { $in: allowed } }).select('_id').session(session || null).lean() : [];
  const now = new Date();
  return { _id: id, key, type, resourceType, resourceId, message, permissions,
    recipients: recipients.map(row => String(row._id)), createdAt: now, availableAt: now, state: 'pending', attempts: 0 };
}
async function record(input, session) {
  requireSession(session);
  const id = crypto.createHash('sha256').update(input.key || '').digest('hex');
  const existing = await Event.findById(id).session(session).lean();
  if (existing) return existing;
  const data = await snapshot(input, session);
  const [created] = await Event.create([data], { session }); return created;
}
async function relayEmbedded() {
  const Order = require('../models/order.model');
  const rows = await Order.find({ adminNotificationEvent: { $exists: true } }).select('+adminNotificationEvent').limit(25).lean();
  for (const row of rows) {
    const event = row.adminNotificationEvent;
    if (!event || !/^[a-f0-9]{64}$/.test(event._id || '')) continue;
    await Event.updateOne({ _id: event._id }, { $setOnInsert: event }, { upsert: true });
    // The original event remains durable until the outbox collection acknowledges it.
    await Order.updateOne({ _id: row._id, 'adminNotificationEvent._id': event._id }, { $unset: { adminNotificationEvent: 1 } });
  }
}
async function watch(input, session) {
  requireSession(session);
  if (!objectId(input.opId) || !Number.isFinite(new Date(input.deadline).getTime())) throw new Error('Invalid notification watch.');
  await Watch.updateOne({ _id: input.opId }, { $setOnInsert: {
    type: input.type, cardId: input.cardId, orderId: input.orderId, itemIndex: input.itemIndex,
    txRef: input.txRef, deadline: input.deadline, state: 'pending'
  } }, { session, upsert: true });
}
async function resolveWatch(opId, session) {
  requireSession(session);
  await Watch.updateOne({ _id: String(opId), state: 'pending' }, { $set: { state: 'resolved' } }, { session });
}
async function processWatch(row) {
  await transaction(async session => {
    const current = await Watch.findOneAndUpdate({ _id: row._id, state: 'pending', deadline: { $lte: new Date() } }, { $inc: { __v: 1 } }, { session, new: true }).lean();
    if (!current) return;
    let unresolved = false;
    if (['credit', 'debit'].includes(current.type) && current.txRef) {
      const Tx = require('../models/card-transaction.model');
      unresolved = !!await Tx.exists({ txRef: current.txRef, signedOpId: current._id, status: { $nin: ['done'] }, failReason: { $nin: ['not-on-card', 'voided', 'moved', 'refunded'] } }).session(session);
    } else if (current.orderId && Number.isSafeInteger(current.itemIndex)) {
      const order = await require('../models/order.model').findById(current.orderId).session(session).lean();
      const item = order?.items?.[current.itemIndex];
      unresolved = current.type === 'use-ticket' ? !!item && item.checkinOpId === current._id && !item.checkedInAt :
        current.type === 'write-ticket' ? !!item && item.ticketStatus === 'pending' && item.writeOpId === current._id :
        current.type === 'delete-ticket' ? !!item && item.ticketStatus === 'pending-delete' && item.deleteOpId === current._id : false;
    }
    if (unresolved) await record({ key: 'reconciliation:op:' + current._id, type: 'reconciliation',
      resourceType: current.orderId ? 'order' : 'card', resourceId: current.orderId || current.cardId,
      permissions: current.orderId ? ['order-view'] : ['card-view', 'card-log-view'],
      message: 'Chưa nhận xác nhận giao dịch thẻ. Cần kiểm tra đối soát.' }, session);
    await Watch.updateOne({ _id: current._id, state: 'pending' }, { $set: { state: unresolved ? 'notified' : 'resolved' } }, { session });
  });
}
async function drain() {
  if (busy || mongoose.connection.readyState !== 1) return;
  busy = true;
  try {
    await relayEmbedded();
    const watches = await Watch.find({ state: 'pending', deadline: { $lte: new Date() } }).sort({ deadline: 1 }).limit(50).lean();
    for (const row of watches) {
      try { await processWatch(row); }
      catch { console.error('Chưa xử lý được một mục kiểm tra xác nhận thẻ; giữ lại để thử lại.'); }
    }
    for (let n = 0; n < 50; n++) {
      const now = new Date(), leaseId = crypto.randomUUID();
      const row = await Event.findOneAndUpdate({ state: 'pending', availableAt: { $lte: now }, $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }] }, {
        $set: { leaseId, leaseUntil: new Date(Date.now() + 30000) }, $inc: { attempts: 1 }
      }, { new: true, sort: { createdAt: 1, _id: 1 } }).lean();
      if (!row) break;
      try {
        for (const recipientId of row.recipients) {
          if (!await eligible(recipientId, row.permissions)) continue;
          await Notice.updateOne({ eventId: row._id, recipientId }, { $setOnInsert: {
            type: row.type, resourceType: row.resourceType, resourceId: row.resourceId, permissions: row.permissions,
            message: row.message, readAt: null
          } }, { upsert: true });
          await invalidate(recipientId);
        }
        await Event.updateOne({ _id: row._id, state: 'pending', leaseId }, { $set: { state: 'delivered', deliveredAt: new Date() }, $unset: { leaseId: 1, leaseUntil: 1 } });
      } catch {
        await Event.updateOne({ _id: row._id, leaseId }, { $set: { availableAt: new Date(Date.now() + Math.min(300000, 1000 * 2 ** Math.min(row.attempts, 8))) }, $unset: { leaseId: 1, leaseUntil: 1 } });
        console.error('Không thể phát thông báo Admin; sẽ thử lại từ dữ liệu đã lưu.');
      }
    }
  } finally { busy = false; }
}
function start() {
  if (timer) return;
  timer = setInterval(() => drain().catch(() => console.error('Không thể xử lý hàng đợi thông báo Admin.')), 1000); timer.unref();
}
function stop() { clearInterval(timer); timer = undefined; }
async function invalidate(accountId) {
  for (const listener of bus.listeners('change')) {
    try { await listener(accountId); } catch { /* Delivery does not change the committed business result. */ }
  }
}
function urlFor(row, prefix) {
  return row.resourceType === 'order' && objectId(row.resourceId) ? '/' + prefix + '/order/edit/' + row.resourceId :
    row.resourceType === 'card' && /^[A-Fa-f0-9]{32}$/.test(row.resourceId) ? '/' + prefix + '/card/detail/' + row.resourceId : null;
}
async function list(accountId, permissions, query, prefix) {
  const config = listFilters(query, { where: { recipientId: accountId, ...visible(permissions) },
    enums: { read: ['all', 'unread', 'read'] }, search: value => [{ message: new RegExp(escapeRegex(value), 'i') }] });
  const filters = config.filters;
  const before = new Date();
  const filter = config.filter;
  if (!config.error) {
    delete filter.read;
    if (filters.read === 'read') filter.readAt = { $ne: null };
    if (filters.read === 'unread') filter.readAt = null;
    filter.createdAt = { $lte: before };
  }
  const pagination = paginate(query, config.error ? 0 : await Notice.countDocuments(filter));
  const rows = config.error ? [] : await Notice.find(filter).sort({ createdAt: -1, _id: -1 }).skip(pagination.skip).limit(pagination.limit).lean();
  const items = rows.map(row => ({ id: String(row._id), type: row.type, message: row.message, createdAt: row.createdAt, readAt: row.readAt, url: urlFor(row, prefix) }));
  return { code: config.error ? 'error' : 'success', message: config.error, listError: config.error, items, pagination, filters, query: filters, before: before.toISOString(), unread: await count(accountId, permissions) };
}
async function count(accountId, permissions) { return Notice.countDocuments({ recipientId: accountId, readAt: null, ...visible(permissions) }); }
async function readOne(accountId, permissions, id) {
  if (!objectId(id)) return false;
  const row = await Notice.findOne({ _id: id, recipientId: accountId, ...visible(permissions) });
  if (!row) return false;
  await Notice.updateOne({ _id: row._id, recipientId: accountId, readAt: null }, { $set: { readAt: new Date() } });
  await invalidate(accountId); return true;
}
async function readAll(accountId, permissions, before) {
  if (typeof before !== 'string' || !/^\d{4}-\d\d-\d\dT/.test(before)) return false;
  const at = new Date(before); if (!Number.isFinite(at.getTime()) || at.getTime() > Date.now()) return false;
  await Notice.updateMany({ recipientId: accountId, readAt: null, createdAt: { $lte: at }, ...visible(permissions) }, { $set: { readAt: new Date() } });
  await invalidate(accountId); return true;
}
module.exports = { initialize, snapshot, record, watch, resolveWatch, drain, start, stop, invalidate, bus, canReceiveNotifications, eligible, list, count, readOne, readAll };
