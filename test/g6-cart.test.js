const test = require('node:test');
const assert = require('node:assert/strict');
const { bookingProblem, hydrateCartItem } = require('../helpers/tour-booking.helper');
const cartState = require('../public/assets/js/cart-state');

const id = '1'.repeat(24), location = '2'.repeat(24);
const tour = () => ({ _id: id, name: 'Tour', status: 'active', deleted: false,
  departureDate: new Date('2035-01-01'), locations: [location], slug: 'tour',
  priceNewAdult: 100, priceNewChildren: 50, priceNewBaby: 0,
  stockAdult: 4, stockChildren: 2, stockBaby: 1 });
const selection = () => ({ tourId: id, locationFrom: location, quantityAdult: 1, quantityChildren: 0, quantityBaby: 0, checked: true });

test('booking rejects past departure, inactive, deleted, no seats and invalid prices', () => {
  assert.equal(bookingProblem(tour()), null);
  for (const update of [{ departureDate: new Date('2000-01-01') }, { status: 'inactive' }, { deleted: true },
    { stockAdult: 0, stockChildren: 0, stockBaby: 0 }, { priceNewAdult: NaN }]) {
    assert.ok(bookingProblem({ ...tour(), ...update }));
  }
});

test('cart keeps unavailable selection and original quantities; warns price and inventory changes', () => {
  const original = { ...selection(), priceNewAdult: 80, stockAdult: 8 };
  const current = hydrateCartItem(original, tour(), { name: 'Hà Nội' }, true);
  assert.equal(current.available, true);
  assert.match(current.notices.join(' '), /giá/i);
  assert.match(current.notices.join(' '), /chỗ/i);
  assert.equal(original.priceNewAdult, 80);
  const unavailable = hydrateCartItem(selection(), null, null, false);
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.quantityAdult, 1);
  assert.equal(unavailable.tourId, id);
  assert.ok(unavailable.notices.length);
  const reduced = hydrateCartItem({ ...selection(), quantityAdult: 9 }, tour(), { name: 'Hà Nội' }, true);
  assert.equal(reduced.quantityAdult, 9);
  assert.equal(reduced.available, false);
});

test('cart identity isolates departure locations during add, edit and delete', () => {
  const one = selection(), two = { ...one, locationFrom: '3'.repeat(24) };
  const rows = cartState.upsert([one], two);
  assert.equal(rows.length, 2);
  const changed = cartState.upsert(rows, { ...two, quantityAdult: 3 });
  assert.equal(changed[0].quantityAdult, 1);
  assert.equal(changed[1].quantityAdult, 3);
  assert.equal(changed.filter(row => cartState.key(row) !== cartState.key(one)).length, 1);
});

test('malformed storage throws without replacing user data; HTML values are escaped', () => {
  assert.throws(() => cartState.parse('{invalid'));
  assert.throws(() => cartState.parse('{}'));
  assert.deepEqual(cartState.parse(null), []);
  assert.equal(cartState.escape('<img onerror="x">'), '&lt;img onerror=&quot;x&quot;&gt;');
});
