'use strict';
const path = require('node:path');
const mongoose = require('mongoose');
module.exports = async function ({ Category, Tour, City, Customer, Order, Card, common, city, actor }) {
  const run = process.env.G16_RUN_ID;
  const expected = path.resolve(__dirname, '..', '.superpowers/g16-manual', run || '');
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const options = await mongoose.connection.db.admin().command({ getCmdLineOpts: 1 });
  if (process.env.G6_ACCEPTANCE !== '1' || !/^[a-f0-9]{16}$/.test(run || '') ||
    mongoose.connection.name !== 'vietnam-travel-g16-acceptance-' + run ||
    hello.me !== '127.0.0.1:27022' || hello.setName !== 'vtG16Manual' || !hello.isWritablePrimary ||
    path.resolve(options.parsed?.storage?.dbPath || '') !== path.join(expected, 'db')) throw new Error('G6 requires its isolated fixture.');
  const domestic = await Category.create({ name: 'Hành trình Việt Nam G6', semanticKey: 'domestic', status: 'active', position: 300 });
  const foreign = await Category.create({ name: 'Khám phá thế giới G6', semanticKey: 'foreign', status: 'active', position: 299 });
  const secondCity = await City.create({ name: 'Hải Phòng G6' });
  const rows = await Tour.create(Array.from({ length: 15 }, (_, index) => ({ ...common,
    name: 'G6 Hành trình biển ' + (index + 1), slug: 'g6-hanh-trinh-bien-' + (index + 1),
    locations: [city.id, secondCity.id], category: domestic.id, position: 200 - index,
    priceNewAdult: 100000 + index * 10000, status: 'active', departureDate: new Date(Date.now() + 20 * 86400000) })));
  const expired = await Tour.create({ ...common, name: 'G6 Đã khởi hành', slug: 'g6-da-khoi-hanh', category: domestic.id,
    status: 'active', departureDate: new Date('2000-01-01') });
  const owner = await Customer.create({ fullName: 'G6 Chủ đơn hàng', email: 'g6-orders@g1.example.com', phone: '0900000060' });
  const card = await Card.create({ cardId: 'A6'.repeat(16), cardType: 'customer', ownerId: owner.id, status: 'active' });
  const orders = await Order.create(Array.from({ length: 12 }, (_, index) => ({ orderCode: 'G6-OWN-' + String(index + 1).padStart(2, '0'),
    customerId: owner.id, fullName: owner.fullName, phone: owner.phone,
    paymentMethod: 'money', paymentStatus: index % 2 ? 'paid' : 'unpaid', status: index % 2 ? 'done' : 'initial',
    ...(index % 2 ? { paidAt: new Date(), paidAmount: 100000 } : {}),
    subTotal: 100000, discount: 0, total: 100000,
    items: [{ tourId: rows[0].id, name: rows[0].name, departureDate: rows[0].departureDate, locationFrom: city.id,
      locationFromName: city.name, quantityAdult: 1, quantityChildren: 0, quantityBaby: 0,
      priceNewAdult: 100000, priceNewChildren: 150000, priceNewBaby: 0, ticketStatus: index % 2 ? 'written' : 'none' }] })));
  return { runId: run, domesticId: domestic.id, domesticSlug: domestic.slug, foreignId: foreign.id,
    tourId: rows[0].id, tourSlug: rows[0].slug, expiredSlug: expired.slug,
    cityId: city.id, secondCityId: secondCity.id, customerId: owner.id, cardId: card.cardId, orderId: orders[0].id,
    actorId: actor.id };
};
