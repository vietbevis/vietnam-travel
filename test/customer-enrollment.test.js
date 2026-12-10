const { test } = require('node:test');
const assert = require('node:assert/strict');
const enrollment = require('../helpers/customer-management-enrollment.helper');

test('enrollment proof binds guest scope, current profile revision and verified email', () => {
  const guest = { _id: 'a'.repeat(24), customerKind: 'guest', guestScopeHash: 'b'.repeat(64), fullName: 'Alice', __v: 2 };
  assert.equal(enrollment.ownsGuest('guest:' + 'b'.repeat(64), guest), true);
  assert.equal(enrollment.ownsGuest('guest:' + 'c'.repeat(64), guest), false);
  assert.equal(enrollment.ownsGuest('guest:' + 'b'.repeat(64), { ...guest, customerKind: 'member' }), false);
  assert.notEqual(enrollment.revision(guest), enrollment.revision({ ...guest, fullName: 'Bob' }));
  assert.notEqual(enrollment.revision(guest), enrollment.revision({ ...guest, email: 'new@example.com' }));
  assert.notEqual(enrollment.revision(guest), enrollment.revision({ ...guest, __v: 3 }));
});

test('OTP digest uses separate scope and destination bindings', () => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'isolated-enrollment-test-key';
  try {
    const base = enrollment.digest('otp', 'guest-a', 'alice@example.com', '123456');
    assert.notEqual(base, enrollment.digest('otp', 'guest-b', 'alice@example.com', '123456'));
    assert.notEqual(base, enrollment.digest('otp', 'guest-a', 'bob@example.com', '123456'));
    assert.notEqual(base, enrollment.digest('proof', 'guest-a', 'alice@example.com', '123456'));
    assert.equal(enrollment.equalHash(base, base), true);
    assert.equal(enrollment.equalHash(base, 'invalid'), false);
  } finally { if (previous === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previous; }
});
