const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Forgot = require('../models/forgot-password.model');
const mail = require('./mail.helper');

const purpose = 'customer-email-change';
const otpTtl = 5 * 60 * 1000;
const rateWindow = 15 * 60 * 1000;
const retention = 24 * 60 * 60 * 1000;
const digest = (...fields) => crypto.createHmac('sha256', process.env.JWT_SECRET)
  .update(JSON.stringify([purpose, ...fields])).digest('hex');
const generateOtp = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

async function transaction(fn) {
  const session = await mongoose.startSession();
  try { return await session.withTransaction(() => fn(session)); }
  finally { await session.endSession(); }
}

async function bucket(kind, scope, value, limit, now, session) {
  const key = digest('rate', kind, scope, value);
  const row = await Forgot.findOne({ key }).session(session).lean();
  const sameWindow = row && +now - +row.windowStart < rateWindow;
  if (sameWindow && row.count >= limit) return false;
  await Forgot.updateOne({ key }, { $set: {
    purpose: purpose + '-limit', windowStart: sameWindow ? row.windowStart : now,
    count: sameWindow ? row.count + 1 : 1, expireAt: new Date(+now + retention)
  } }, { upsert: true, session });
  return true;
}

async function allowed(kind, context, now, session, destination) {
  const [ipLimit, customerLimit] = { challenge: [80, 20], send: [30, 5], confirm: [100, 20] }[kind];
  const { customerId, ip } = context;
  if (!await bucket(kind, 'ip', ip, ipLimit, now, session)) return false;
  if (!await bucket(kind, 'customer', customerId, customerLimit, now, session)) return false;
  return !destination || await bucket(kind, 'destination', destination, 5, now, session);
}

let outbound = 0;
function reserveMailPair() {
  if (outbound >= 4) return null;
  outbound++;
  const release = () => { outbound--; };
  const send = (email, channel, otp) => mail.sendMail(email, `Mã xác minh đổi email (${channel})`,
    `Mã xác minh đổi email: <b>${otp}</b>. Mã có hiệu lực 5 phút. Không chia sẻ mã này.`);
  return {
    release,
    send(oldAddress, oldOtp, newAddress, newOtp) {
      void Promise.allSettled([
        Promise.resolve().then(() => send(oldAddress, 'email hiện tại', oldOtp)),
        Promise.resolve().then(() => send(newAddress, 'email mới', newOtp))
      ]).finally(release);
    }
  };
}

module.exports = { purpose, otpTtl, digest, generateOtp, transaction, allowed, reserveMailPair };
