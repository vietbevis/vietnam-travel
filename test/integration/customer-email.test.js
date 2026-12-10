const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const cookies = require('cookie-parser');
const db = require('../helpers/db');
const Card = require('../../models/card.model');
const Customer = require('../../models/customer.model');
const Nonce = require('../../models/card-nonce.model');
const Forgot = require('../../models/forgot-password.model');
const EmailChange = require('../../models/customer-email-change.model');
const Log = require('../../models/card-log.model');
const mail = require('../../helpers/mail.helper');
const cloud = require('../../helpers/cloudinary.helper');
const auth = require('../../middlewares/client/customer-auth.middleware');
const cardLog = require('../../helpers/card-log.helper');
const { buildAuthMessage } = require('../../helpers/card-apdu.helper');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
const modulus = Buffer.from(publicKey.export({ format: 'jwk' }).n, 'base64url').toString('hex').toUpperCase();
const oldEmail = 'old-change@g1.example.com';
const newEmail = 'new-change@g1.example.com';
const endpoint = '/account/profile/email/';
const originalMail = mail.sendMail;
const it = (name, fn) => test(name, { skip: !db.enabled }, fn);
let server, base, owner, card, messages;

before(async () => {
  if (!db.enabled) return;
  process.env.JWT_SECRET = 'customer-email-integration-fixture-only';
  process.env.CARD_SERVER_KEY_PATH = path.resolve('smartcard/test-vectors/server-test-key.pem');
  await db.connect();
  await Promise.all([Card, Customer, Nonce, Forgot, EmailChange, Log].map(model => model.init()));
  mail.sendMail = async (email, subject, content) => {
    messages.push({ email, subject, content });
    return { sent: true };
  };
  const app = express();
  app.use(express.json(), cookies());
  app.use('/card-api', require('../../routes/client/card-api.route'));
  app.use('/account', auth.optional, require('../../routes/client/account.route'));
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});

beforeEach(async () => {
  if (!db.enabled) return;
  await db.reset();
  messages = [];
  owner = await Customer.create({ email: oldEmail, fullName: 'Khách đổi email', totalSpent: 200000 });
  card = await Card.create({ cardId: 'F1'.repeat(16), ownerId: owner.id, cardType: 'customer', status: 'active', publicKeyModulus: modulus, balance: 700000 });
});

after(async () => {
  mail.sendMail = originalMail;
  if (server) await new Promise(resolve => server.close(resolve));
  if (db.enabled) await db.close();
});

async function post(route, input, cookie, origin = base) {
  const response = await fetch(base + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(input)
  });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : {};
  return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}

function proof(nonce, chip = card) {
  const counter = 0;
  const signature = crypto.sign('sha256', buildAuthMessage({ nonceHex: nonce, cardIdHex: chip.cardId, counter }), privateKey).toString('hex');
  return { nonce, cardId: chip.cardId, counter, signature };
}

async function login(chip = card) {
  const challenge = await post('/card-api/login/challenge', {});
  const result = await post('/card-api/login/verify', proof(challenge.data.nonce, chip));
  assert.equal(result.status, 200);
  return result.cookie;
}

async function start(cookie, email = newEmail, chip = card) {
  const challenge = await post(endpoint + 'challenge', { email }, cookie);
  assert.equal(challenge.status, 200);
  const verified = await post(endpoint + 'verify', { email, ...proof(challenge.data.nonce, chip) }, cookie);
  assert.equal(verified.status, 200);
  assert.match(verified.data.intentId, /^[a-f\d]{24}$/i);
  return verified.data.intentId;
}

function code(address, subjectPattern) {
  const message = messages.findLast(item => item.email === address && subjectPattern.test(item.subject));
  const otp = /\b\d{6}\b/.exec(message?.content || '')?.[0];
  assert.match(otp || '', /^\d{6}$/);
  return otp;
}

it('requires both OTPs, changes only the normalized address, and invalidates existing sessions and old recovery', async () => {
  const cookie = await login();
  const otherSession = await login();
  await post('/account/card-lock/otp', { email: oldEmail });
  const oldRecovery = code(oldEmail, /khóa thẻ/);
  const intentId = await start(cookie, newEmail.toUpperCase());
  const oldOtp = code(oldEmail, /đổi email/);
  const newOtp = code(newEmail, /đổi email/);
  assert.notEqual(oldOtp, newOtp);
  const wrong = await post(endpoint + 'confirm', { intentId, oldOtp, newOtp: oldOtp }, cookie);
  assert.equal(wrong.status, 400);
  assert.equal((await Customer.findById(owner.id)).email, oldEmail);
  const pair = { intentId, oldOtp, newOtp };
  const confirmations = await Promise.all([post(endpoint + 'confirm', pair, cookie), post(endpoint + 'confirm', pair, cookie)]);
  assert.equal(confirmations.filter(result => result.status === 200).length, 1);
  const saved = await Customer.findById(owner.id);
  assert.equal(saved.email, newEmail);
  assert.equal(saved.fullName, owner.fullName);
  assert.equal(saved.totalSpent, owner.totalSpent);
  assert.equal((await Card.findById(card.id)).balance, 700000);
  assert.equal((await post(endpoint + 'challenge', { email: oldEmail }, otherSession)).status, 401);
  assert.equal((await post('/account/card-lock/confirm', { email: oldEmail, otp: oldRecovery })).status, 400);
  assert.equal((await Card.findById(card.id)).status, 'active');
  assert.ok(await login());
  const audit = JSON.stringify(await Log.find({ action: /^customer-email-change/ }).lean());
  for (const secret of [oldEmail, newEmail, oldOtp, newOtp, cookie]) assert.ok(!audit.includes(secret));
  await post('/account/card-lock/otp', { email: newEmail });
  assert.equal((await post('/account/card-lock/confirm', { email: newEmail, otp: code(newEmail, /khóa thẻ/) })).status, 200);
});

it('guest contact duplicates cannot suppress a member lost-card OTP or claim the member identity', async () => {
  const guests = await Customer.create([
    { fullName: 'Guest duplicate', email: oldEmail, customerKind: 'guest', source: 'admin' },
    { fullName: 'Guest duplicate normalized', email: '  ' + oldEmail.toUpperCase() + '  ', customerKind: 'guest', source: 'admin' }
  ]);
  await post('/account/card-lock/otp', { email: oldEmail });
  for (let attempt = 0; attempt < 20 && !messages.some(message => /khóa thẻ/.test(message.subject)); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const sent = messages.find(message => /khóa thẻ/.test(message.subject));
  assert.ok(sent, 'a unique member must receive lost-card OTP even when unverified guests supplied the same email');
  const row = await Forgot.findOne({ purpose: 'customer-card-lock', customerId: owner.id }).lean();
  assert.ok(row);
  assert.equal((await post('/account/card-lock/confirm', { email: oldEmail, otp: code(oldEmail, /khóa thẻ/) })).status, 200);
  assert.equal((await Card.findById(card.id)).status, 'locked');
  for (const guest of guests) assert.equal((await Customer.findById(guest.id)).customerKind, 'guest');
});

it('guest contact duplicates at either email cannot block a card-and-dual-OTP verified member email change', async () => {
  const guests = await Customer.create([
    { fullName: 'Guest old contact', email: oldEmail, customerKind: 'guest', source: 'admin' },
    { fullName: 'Guest new contact', email: newEmail, customerKind: 'guest', source: 'admin' }
  ]);
  const cookie = await login();
  const intentId = await start(cookie);
  const result = await post(endpoint + 'confirm', { intentId, oldOtp: code(oldEmail, /đổi email/), newOtp: code(newEmail, /đổi email/) }, cookie);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal((await Customer.findById(owner.id)).email, newEmail);
  assert.equal((await Customer.findById(guests[0].id)).email, oldEmail);
  assert.equal((await Customer.findById(guests[1].id)).email, newEmail);
  assert.equal((await Customer.findById(owner.id)).totalSpent, owner.totalSpent);
});

it('requires same-origin current session, destination, dedicated card proof and the same session to confirm', async () => {
  const cookie = await login();
  const secondSession = await login();
  const attempt = body => post(endpoint + 'verify', body, cookie);
  assert.equal((await post(endpoint + 'challenge', { email: newEmail })).status, 401);
  assert.equal((await post(endpoint + 'challenge', { email: newEmail }, cookie, 'https://other.example')).status, 403);
  assert.equal((await post(endpoint + 'challenge', { email: '\u212a@g1.example.com' }, cookie)).status, 400);
  const generic = await post('/card-api/login/challenge', {});
  assert.equal((await attempt({ email: newEmail, ...proof(generic.data.nonce) })).status, 400);
  const challenge = await post(endpoint + 'challenge', { email: newEmail }, cookie);
  const signed = proof(challenge.data.nonce);
  assert.equal((await attempt({ email: 'different@g1.example.com', ...signed })).status, 400);
  assert.equal((await post(endpoint + 'verify', { email: newEmail, ...signed }, secondSession)).status, 400);
  assert.equal((await attempt({ email: newEmail, ...proof(challenge.data.nonce, { cardId: 'F2'.repeat(16) }) })).status, 400);
  assert.equal((await post('/card-api/login/verify', signed)).status, 401);
  assert.equal(messages.length, 0);
  const verified = await attempt({ email: newEmail, ...signed });
  assert.equal(verified.status, 200);
  assert.equal((await attempt({ email: newEmail, ...signed })).status, 400);
  const row = await EmailChange.findById(owner.id).lean();
  assert.match(row.oldHash, /^[a-f0-9]{64}$/);
  assert.match(row.newHash, /^[a-f0-9]{64}$/);
  const input = { intentId: verified.data.intentId, oldOtp: code(oldEmail, /đổi email/), newOtp: code(newEmail, /đổi email/) };
  assert.ok(!JSON.stringify(row).includes('oldOtp'));
  assert.equal((await post(endpoint + 'confirm', input, secondSession)).status, 400);
  assert.equal((await Customer.findById(owner.id)).email, oldEmail);
  assert.equal((await post(endpoint + 'confirm', input, cookie)).status, 200);
});

it('rejects legacy normalized duplicate addresses uniformly both before and after a concurrent verified change', async () => {
  const secondAddress = 'second-change@g1.example.com';
  const other = await Customer.create({ email: secondAddress });
  const otherCard = await Card.create({ cardId: 'F2'.repeat(16), ownerId: other.id, cardType: 'customer', status: 'active', publicKeyModulus: modulus });
  const cookie = await login();
  const otherSession = await login(otherCard);
  const firstIntent = await start(cookie);
  const first = { intentId: firstIntent, oldOtp: code(oldEmail, /đổi email/), newOtp: code(newEmail, /đổi email/) };
  const secondIntent = await start(otherSession, newEmail.toUpperCase(), otherCard);
  const second = { intentId: secondIntent, oldOtp: code(secondAddress, /đổi email/), newOtp: code(newEmail, /đổi email/) };
  const results = await Promise.all([post(endpoint + 'confirm', first, cookie), post(endpoint + 'confirm', second, otherSession)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 400]);
  assert.equal(await Customer.countDocuments({ email: newEmail }), 1);
  const loserIndex = results.findIndex(result => result.status === 400);
  const loser = loserIndex === 0 ? owner : other;
  const loserSession = loserIndex === 0 ? cookie : otherSession;
  const loserCard = loserIndex === 0 ? card : otherCard;
  const legacyEmail = 'legacy-destination@g1.example.com';
  await Customer.collection.insertOne({ email: ` ${legacyEmail.toUpperCase()} ` });
  await EmailChange.updateOne({ _id: loser.id }, { $set: { nextSendAt: new Date(0) } });
  const legacyIntent = await start(loserSession, legacyEmail, loserCard);
  const legacy = await post(endpoint + 'confirm', { intentId: legacyIntent, oldOtp: code(loser.email, /đổi email/),
    newOtp: code(legacyEmail, /đổi email/) }, loserSession);
  assert.equal(legacy.status, 400);
  assert.deepEqual(legacy.data, results[loserIndex].data);
  assert.equal((await Customer.findById(loser.id)).email, loser.email);
});

it('enforces expiry, attempt exhaustion and replacement without saving email', async () => {
  const cookie = await login();
  const intentId = await start(cookie);
  const valid = { intentId, oldOtp: code(oldEmail, /đổi email/), newOtp: code(newEmail, /đổi email/) };
  const invalid = { ...valid, oldOtp: valid.newOtp };
  for (let i = 0; i < 5; i++) assert.equal((await post(endpoint + 'confirm', invalid, cookie)).status, 400);
  assert.equal((await EmailChange.findById(owner.id)).attempts, 5);
  assert.equal((await post(endpoint + 'confirm', valid, cookie)).status, 400);
  await EmailChange.updateOne({ _id: owner.id }, { $set: { attempts: 0, expireAt: new Date(0) } });
  assert.equal((await post(endpoint + 'confirm', valid, cookie)).status, 400);
  await EmailChange.updateOne({ _id: owner.id }, { $set: { expireAt: new Date(Date.now() + 60_000) } });
  await Card.updateOne({ _id: card.id }, { $set: { status: 'revoked', isCurrent: false } });
  const replacement = await Card.create({ cardId: 'F3'.repeat(16), ownerId: owner.id, cardType: 'customer', status: 'active', publicKeyModulus: modulus });
  assert.equal((await post(endpoint + 'confirm', valid, cookie)).status, 401);
  assert.equal((await post(endpoint + 'confirm', valid, await login(replacement))).status, 400);
  assert.equal((await Customer.findById(owner.id)).email, oldEmail);
});

it('a web avatar upload authorized before email change cannot save afterward', async () => {
  const cookie = await login();
  const intentId = await start(cookie);
  const oldUpload = cloud.uploadFormImage, oldRemove = cloud.removeNewFormImage;
  const removed = [];
  let started, resume;
  const waiting = new Promise(resolve => { started = resolve; });
  cloud.uploadFormImage = async () => {
    await new Promise(resolve => { resume = resolve; started(); });
    return { url: 'https://fixture.invalid/g4-avatar.png', publicId: 'fixture-g4-avatar' };
  };
  cloud.removeNewFormImage = async id => removed.push(id);
  const form = new FormData();
  form.set('address', 'Địa chỉ đang tải ảnh');
  form.set('revision', crypto.createHash('sha256').update(JSON.stringify(['', ''])).digest('hex'));
  form.set('webAvatar', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' }), 'avatar.png');
  const pending = fetch(base + '/account/profile/web', { method: 'PATCH', headers: { Origin: base, Cookie: cookie }, body: form });
  try {
    await waiting;
    const outcome = await post(endpoint + 'confirm', { intentId, oldOtp: code(oldEmail, /đổi email/), newOtp: code(newEmail, /đổi email/) }, cookie);
    assert.equal(outcome.status, 200);
    resume();
    assert.equal((await pending).status, 409);
    const customer = await Customer.findById(owner.id);
    assert.equal(customer.address, undefined);
    assert.equal(customer.webAvatar, undefined);
    assert.deepEqual(removed, ['fixture-g4-avatar']);
  } finally {
    resume?.();
    await pending;
    cloud.uploadFormImage = oldUpload;
    cloud.removeNewFormImage = oldRemove;
  }
});

it('defers email change while a signed contact write is prepared and rejects older drafts after the change', async () => {
  const cookie = await login();
  const intentId = await start(cookie);
  const emailProof = { intentId, oldOtp: code(oldEmail, /đổi email/), newOtp: code(newEmail, /đổi email/) };
  const contacts = { phone: '0901234567', emergencyName: 'Khách', emergencyPhone: '0909876543' };
  const build = await post('/card-api/profile/build', contacts, cookie);
  assert.equal(build.status, 200);
  const sign = opId => ({ opId, challenge: 'EF'.repeat(16) });
  assert.equal((await post('/card-api/op/sign', sign(build.data.opId), cookie)).status, 200);
  assert.equal((await post(endpoint + 'confirm', emailProof, cookie)).status, 400);
  assert.equal((await Customer.findById(owner.id)).email, oldEmail);
  const contactConfirm = await post('/card-api/op/confirm', { opId: build.data.opId, response: '', sw: '9000' }, cookie);
  assert.equal(contactConfirm.status, 200);
  assert.equal((await Customer.findById(owner.id)).phone, contacts.phone);
  const laterDraft = await post('/card-api/profile/build', contacts, cookie);
  assert.equal(laterDraft.status, 200);
  assert.equal((await post(endpoint + 'confirm', emailProof, cookie)).status, 200);
  const refreshed = await login();
  assert.equal((await post('/card-api/op/sign', sign(laterDraft.data.opId), refreshed)).status, 409);
  const currentDraft = await post('/card-api/profile/build', contacts, refreshed);
  assert.equal(currentDraft.status, 200);
  assert.equal((await post('/card-api/op/sign', sign(currentDraft.data.opId), refreshed)).status, 200);
});

it('isolates delivery and email commit from transactional audit failures', async () => {
  const cookie = await login();
  const write = cardLog.write;
  let rejectAction = 'customer-email-change-send';
  cardLog.write = async (entry, options) => {
    if (entry.action === rejectAction && options?.session) throw new Error('fixture audit unavailable');
    return write(entry, options);
  };
  try {
    const challenge = await post(endpoint + 'challenge', { email: newEmail }, cookie);
    assert.equal((await post(endpoint + 'verify', { email: newEmail, ...proof(challenge.data.nonce) }, cookie)).status, 400);
    assert.equal(messages.length, 0);
    assert.equal(await EmailChange.findById(owner.id), null);
    rejectAction = 'customer-email-change-confirm';
    const intentId = await start(cookie);
    const input = { intentId, oldOtp: code(oldEmail, /đổi email/), newOtp: code(newEmail, /đổi email/) };
    assert.equal((await post(endpoint + 'confirm', input, cookie)).status, 400);
    assert.equal((await Customer.findById(owner.id)).email, oldEmail);
    assert.equal((await EmailChange.findById(owner.id)).consumedAt, undefined);
    rejectAction = undefined;
    assert.equal((await post(endpoint + 'confirm', input, cookie)).status, 200);
    const committed = await EmailChange.findById(owner.id);
    assert.ok(committed.consumedAt);
    assert.equal(committed.oldHash, undefined);
    assert.equal(committed.newHash, undefined);
  } finally { cardLog.write = write; }
});
