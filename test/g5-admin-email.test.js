const { test } = require('node:test');
const assert = require('node:assert/strict');
const validate = require('../validates/admin/account.validate');
let email;
try { email = require('../helpers/admin-email.helper'); } catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

function checked(kind, body) {
  const req = { body };
  let accepted = false, response;
  validate[kind](req, { json(data) { response = data; } }, () => { accepted = true; });
  return { accepted, body: req.body, response };
}
test('Admin email canonicalization rejects operator, non ASCII, malformed and oversized values', () => {
  assert.ok(email, 'canonical email helper must exist');
  assert.equal(email.emailKey('  Staff.User+tag@EXAMPLE.com  '), 'staff.user+tag@example.com');
  for (const input of [null, {}, ['a@example.com'], 'bad', 'user@éxample.com', 'é@example.com', 'a'.repeat(250) + '@example.com']) {
    assert.equal(email.emailKey(input), null);
  }
});
test('Admin legacy email matching escapes regex metacharacters and accepts surrounding whitespace only', () => {
  assert.ok(email, 'canonical email helper must exist');
  const pattern = email.emailMatch('Staff.User+tag@example.com');
  assert.equal(pattern.test('  STAFF.User+tag@EXAMPLE.com \t'), true);
  for (const input of ['staffXuser+tag@example.com', 'staff.user@example.com', 'xstaff.user+tag@example.com', 'staff.user+tag@example.com.evil']) assert.equal(pattern.test(input), false);
});
test('Admin register validator passes canonical email to controller', () => {
  const result = checked('registerPost', { fullName: 'Valid Staff', email: '  STAFF@EXAMPLE.COM  ', password: 'Password1!' });
  assert.equal(result.accepted, true);
  assert.equal(result.body.email, 'staff@example.com');
});
test('Admin register rejects bcrypt truncation while permitting a bounded strong password', () => {
  for (const password of ['Password1!' + 'x'.repeat(63), 'Password1!' + 'é'.repeat(32)]) {
    assert.equal(checked('registerPost', { fullName: 'Valid Staff', email: 'staff@example.com', password }).accepted, false);
  }
  assert.equal(checked('registerPost', { fullName: 'Valid Staff', email: 'staff@example.com', password: 'Password1!' }).accepted, true);
});
test('Admin login canonicalizes email without applying new-password policy to old credentials', () => {
  const result = checked('loginPost', { email: '  STAFF@EXAMPLE.COM  ', password: 'legacy', rememberPassword: true });
  assert.equal(result.accepted, true);
  assert.equal(result.body.email, 'staff@example.com');
  for (const body of [{ email: { $ne: null }, password: 'Password1!' }, { email: 'a@example.com', password: {} }]) assert.equal(checked('loginPost', body).accepted, false);
});
