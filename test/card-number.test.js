const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../public/assets/js/card/card-shared');
const Counter = require('../models/counter.model');
const { generateCardId } = require('../helpers/card-number.helper');

let seq = 0;
const stubCounter = start => { seq = start; Counter.findOneAndUpdate = () => ({ lean: async () => ({ _id: 'card-pan', seq: ++seq }) }); };

test('Luhn: vector chuẩn và PAN hợp lệ', () => {
  assert.equal(S.luhnDigit('7992739871'), '3');
  assert.equal(S.luhnDigit('411111111111111'), '1');
  assert.equal(S.isValidPan('4111111111111111'), true);
  assert.equal(S.isValidPan('4111111111111112'), false);
  assert.equal(S.isValidPan('411111111111111'), false);
});

test('generateCardId tạo PAN đúng IIN, loại, đệm F và tăng dần', async () => {
  delete process.env.CARD_IIN;
  stubCounter(0);
  const a = await generateCardId('customer'), b = await generateCardId('staff');
  assert.match(a, /^[A-F0-9]{32}$/);
  assert.match(a, /^9900011\d{8}\dF{16}$/);
  assert.match(b, /^9900012\d{8}\dF{16}$/);
  assert.equal(a.slice(7, 15), '00000001');
  assert.equal(b.slice(7, 15), '00000002');
  assert.ok(S.panFromCardId(a) && S.panFromCardId(b));
  assert.equal(S.formatCardId(a), '9900 0110 0000 001' + a[15] + '');
});

test('generateCardId dùng CARD_IIN, từ chối IIN sai và tràn dãy số', async () => {
  stubCounter(0);
  process.env.CARD_IIN = '990002';
  assert.match(await generateCardId('customer'), /^9900021/);
  process.env.CARD_IIN = '12345';
  await assert.rejects(generateCardId('customer'), /CARD_IIN/);
  process.env.CARD_IIN = '990001';
  stubCounter(99999999);
  await assert.rejects(generateCardId('customer'), /hết dải/);
  stubCounter(0);
  await assert.rejects(generateCardId('other'));
  delete process.env.CARD_IIN;
});

test('formatCardId, panFromCardId và cardIdFromPan', () => {
  const pan = '9900011' + '00000001' + S.luhnDigit('990001100000001');
  const hex = S.cardIdFromPan(pan);
  assert.equal(hex, pan + 'F'.repeat(16));
  assert.equal(S.panFromCardId(hex), pan);
  assert.equal(S.panFromCardId(hex.toLowerCase()), pan);
  assert.equal(S.formatCardId(hex), pan.replace(/(\d{4})(?=\d)/g, '$1 '));
  const legacy = 'A1B2C3D4E5F60718293A4B5C6D7E8F90';
  assert.equal(S.formatCardId(legacy), legacy);
  assert.equal(S.panFromCardId(legacy), null);
  const badLuhn = pan.slice(0, 15) + String((Number(pan[15]) + 1) % 10) + 'F'.repeat(16);
  assert.equal(S.panFromCardId(badLuhn), null);
  assert.equal(S.formatCardId(badLuhn), badLuhn);
  assert.equal(S.panFromCardId(pan + 'F'.repeat(15) + '0'), null);
  assert.equal(S.panFromCardId(pan + 'E'.repeat(16)), null);
  assert.throws(() => S.cardIdFromPan('4111111111111112'));
});

test('cardIdSearchDigits chuẩn hoá từ khoá tìm thẻ', () => {
  assert.equal(S.cardIdSearchDigits('9900 0110-0000'), '990001100000');
  assert.equal(S.cardIdSearchDigits('1'), '1');
  assert.equal(S.cardIdSearchDigits('12345678901234567'), '');
  assert.equal(S.cardIdSearchDigits('nguyen 123'), '');
  assert.equal(S.cardIdSearchDigits(''), '');
});
