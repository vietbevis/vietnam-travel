'use strict';

module.exports = async function seedG4({ Role, Account, Customer, Card, Tx, Log, Order, Tour, common, city, hash, domain, actor }) {
  const [checkinRole, logRole] = await Role.create([
    { name: 'G4 - Chỉ check-in', permissions: ['card-checkin'] },
    { name: 'G4 - Chỉ nhật ký', permissions: ['card-log-view'] }
  ]);
  for (const [name, role] of [['checkin', checkinRole], ['log', logRole]]) {
    await Account.create({ fullName: 'G4 ' + name, email: 'g4-' + name + domain, role: role.id, password: hash, status: 'active' });
  }
  await Account.create({ fullName: 'G4 Nhân viên thử thẻ', email: 'g4-staff' + domain, role: actor.role,
    password: hash, dob: new Date('1990-02-03'), status: 'active' });

  const [owner, member, replacementOwner] = await Customer.create([
    { fullName: 'G4 Khách sổ ví', email: 'g4-ledger' + domain, phone: '0900000040', totalSpent: 30_000_000 },
    { fullName: 'G4 Khách chờ phát hành', email: 'g4-member' + domain, phone: '0900000041', dob: new Date('1994-04-15') },
    { fullName: 'G4 Khách cấp lại', email: 'g4-replace' + domain, phone: '0900000042', dob: new Date('1992-05-16') }
  ]);
  const currentId = 'F4'.padEnd(32, '0'), previousId = 'F3'.padEnd(32, '0'), replacementId = 'F6'.padEnd(32, '0');
  await Card.insertMany([
    { cardId: currentId, ownerId: owner.id, cardType: 'customer', status: 'active', balance: 49_990_000, replaceOf: previousId },
    { cardId: previousId, ownerId: owner.id, cardType: 'customer', status: 'revoked', revokedReason: 'replaced',
      replacement: { targetCardId: currentId, completedAt: new Date() } },
    { cardId: replacementId, ownerId: replacementOwner.id, cardType: 'customer', status: 'revoked', revokedReason: 'replaced',
      balance: 800000, replacement: { actorId: actor.id, reason: 'G4 fixture' } }
  ]);
  const inventoryOwners = await Customer.insertMany(Array.from({ length: 202 }, (_, index) => ({
    fullName: 'G4 Kiểm kê ' + String(index + 1).padStart(3, '0'),
    email: 'g4-inventory-' + (index + 1) + domain
  })));
  await Card.insertMany(inventoryOwners.map((entry, index) => ({
    cardId: 'F5' + String(index + 1).padStart(30, '0'), ownerId: entry.id, cardType: 'customer', status: 'locked'
  })));
  const tour = await Tour.create({ ...common, name: 'G4 Tour Kiểm Vé', slug: 'g4-tour-kiem-ve', status: 'active' });
  const booking = await Order.create({
    customerId: owner.id, orderCode: 'G4-VESAN-001', fullName: owner.fullName, phone: owner.phone, total: 750000,
    paymentMethod: 'money', paymentStatus: 'paid', status: 'done',
    items: [{
      tourId: tour.id, name: tour.name, departureDate: tour.departureDate, locationFrom: city.id,
      quantityAdult: 2, quantityChildren: 1, quantityBaby: 0, priceNewAdult: 300000, priceNewChildren: 150000,
      ticketStatus: 'written'
    }]
  });
  const refundOrder = await Order.create({
    customerId: owner.id, orderCode: 'G4-HOAN-001', fullName: owner.fullName, phone: owner.phone, total: 300000,
    paidAmount: 300000, paymentMethod: 'card', paymentStatus: 'paid', status: 'cancel',
    refundTxRef: 'FA00000000000001', items: []
  });
  await Order.create({ customerId: replacementOwner.id, orderCode: 'G4-REISSUE-01', fullName: replacementOwner.fullName,
    paymentMethod: 'card', paymentStatus: 'paid', status: 'done', total: 300000,
    items: [{ tourId: tour.id, name: tour.name, departureDate: tour.departureDate, locationFrom: city.id,
      quantityAdult: 1, quantityChildren: 0, quantityBaby: 0, ticketStatus: 'written' }] });
  await Tx.insertMany([
    { cardId: previousId, txRef: 'FA00000000000001', type: 'credit', source: 'refund', amount: 300000,
      orderId: refundOrder.id, status: 'failed', failReason: 'moved' },
    { cardId: currentId, txRef: 'FA00000000000002', type: 'credit', source: 'refund', amount: 300000,
      movedFrom: 'FA00000000000001', status: 'pending-card', capHeldAt: new Date() },
    { cardId: currentId, txRef: 'FA00000000000003', type: 'credit', source: 'zalopay', amount: 500000,
      status: 'reconciliation', paymentReceivedAt: new Date(), reconciliationReason: 'wallet-cap' },
    { cardId: currentId, txRef: 'FA00000000000004', type: 'credit', source: 'cash', amount: 10000, status: 'pending-card' },
    { cardId: replacementId, txRef: 'FA00000000000005', type: 'credit', source: 'cash', amount: 30000, status: 'pending-card' },
    ...Array.from({ length: 23 }, (_, index) => ({
      cardId: currentId, txRef: 'FB' + String(index + 1).padStart(14, '0'), type: 'credit', source: 'transfer',
      amount: 10000, status: 'done', createdAt: new Date(Date.UTC(2026, 5, index + 1))
    }))
  ]);
  await Log.insertMany(Array.from({ length: 52 }, (_, index) => ({
    cardId: currentId, action: index === 0 ? 'issue' : 'lock', actorType: index === 0 ? 'system' : 'admin',
    ...(index ? { actorId: actor.id } : {}),
    result: index % 2 ? 'fail' : 'success',
    detail: { reason: 'G4-AUDIT-FIXTURE-PRIVATE', errorCode: 'CARD_STATE' },
    createdAt: new Date(Date.UTC(2026, 10, 15, 0, index))
  })));
  return { tourId: tour.id, bookingId: booking.id, refundOrderId: refundOrder.id, memberId: member.id,
    departureDay: new Date(tour.departureDate.getTime() + 7 * 3600000).toISOString().slice(0, 10),
    currentId, previousId, replacementId, inventoryCount: inventoryOwners.length };
};
