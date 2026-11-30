'use strict';

const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

async function assertFixture() {
  const run = process.env.G16_RUN_ID;
  const root = path.resolve(__dirname, '..');
  const directory = path.join(root, '.superpowers', 'g16-manual', run || '');
  if (process.env.G5_ACCEPTANCE !== '1' || !/^[a-f0-9]{16}$/.test(run || '') ||
      process.cwd() !== directory || fs.existsSync(path.join(directory, '.env')) ||
      mongoose.connection.readyState !== 1 || mongoose.connection.name !== 'vietnam-travel-g16-acceptance-' + run) {
    throw new Error('G5 seed requires its owned fresh acceptance fixture.');
  }
  const uri = new URL(process.env.DATABASE || 'http://invalid');
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const options = await mongoose.connection.db.admin().command({ getCmdLineOpts: 1 });
  if (uri.protocol !== 'mongodb:' || uri.hostname !== '127.0.0.1' || ['27018', '27039'].includes(uri.port) ||
      hello.setName !== 'vtG16Manual' || !hello.isWritablePrimary || hello.me !== uri.host ||
      path.resolve(options.parsed?.storage?.dbPath || '') !== path.join(directory, 'db')) {
    throw new Error('G5 seed refused an unowned MongoDB process.');
  }
  return run;
}

module.exports = async function seedG5({ Role, Account, Order, Card, Contact, hash, domain, actor }) {
  const runId = await assertFixture();
  const notices = require('../helpers/admin-notification.helper');
  await notices.initialize();
  await Promise.all(['admin-email-lock', 'contact-email-lock'].map(name => require('../models/' + name + '.model').init()));
  await Contact.init();
  const [staffRole, emptyRole, viewRole, noneRole] = await Role.create([
    { name: 'G5 Staff in use', description: 'Fixture assigned staff role', permissions: ['contact-view'] },
    { name: 'G5 Empty role', description: 'Fixture disposable empty role', permissions: ['contact-view'] },
    { name: 'G5 View only', permissions: ['contact-view', 'account-admin-view', 'role-view', 'website-view', 'order-view'] },
    { name: 'G5 No permissions', permissions: [] }
  ]);
  const rows = await Account.create([
    { fullName: 'G5 Staff Pending', email: 'g5-pending' + domain, positionCompany: 'G5 Điều hành', status: 'initial', role: staffRole.id, password: hash },
    { fullName: 'G5 Staff Active', email: 'g5-active' + domain, positionCompany: 'G5 Kế toán', status: 'active', role: staffRole.id, password: hash },
    { fullName: 'G5 Staff Inactive', email: 'g5-inactive' + domain, positionCompany: 'G5 Điều hành', status: 'inactive', role: staffRole.id, password: hash },
    { fullName: 'G5 Staff Card', email: 'g5-card' + domain, positionCompany: 'G5 Thẻ', status: 'active', role: staffRole.id, password: hash },
    { fullName: 'G5 View Only', email: 'g5-view' + domain, positionCompany: 'G5 Kiểm thử', status: 'active', role: viewRole.id, password: hash },
    { fullName: 'G5 No Permissions', email: 'g5-none' + domain, status: 'active', role: noneRole.id, password: hash }
  ]);
  const card = await Card.create({ cardId: 'F6000000000000000000000000000001', cardType: 'staff', ownerId: rows[3].id, status: 'active', issuedBy: actor.id, issuedAt: new Date() });
  await Contact.insertMany(Array.from({ length: 27 }, (_, index) => ({
    email: `g5-contact-${String(index + 1).padStart(2, '0')}@g5.example`,
    emailKey: `g5-contact-${String(index + 1).padStart(2, '0')}@g5.example`,
    createdAt: new Date(Date.UTC(2026, 10, 1 + index, 3)), updatedAt: new Date(Date.UTC(2026, 10, 1 + index, 3))
  })));
  const order = await Order.findOne({ orderCode: 'G1-LEGACY' });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await notices.record({ key: 'g5-fixture-offline:' + runId, type: 'order-new', resourceType: 'order', resourceId: order.id,
        permissions: ['order-view'], message: 'G5 fixture — thông báo đã lưu khi người nhận offline' }, session);
    });
  } finally { await session.endSession(); }
  await notices.drain();
  return { runId, actorId: actor.id, pendingId: rows[0].id, activeId: rows[1].id, inactiveId: rows[2].id,
    cardAccountId: rows[3].id, viewerId: rows[4].id, noneId: rows[5].id,
    staffRoleId: staffRole.id, emptyRoleId: emptyRole.id, viewRoleId: viewRole.id,
    staffCardId: card.cardId, orderId: order.id, contacts: 27, syntheticNotification: true };
};
