const Customer = require('../../models/customer.model');
const Card = require('../../models/card.model');
const Order = require('../../models/order.model');
const Tx = require('../../models/card-transaction.model');
const { requirePermission } = require('../../middlewares/admin/permission.middleware');
const { paginate } = require('../../helpers/admin-pagination.helper');
const { listFilters, nameSearch, escapeRegex, objectId, vietnamDate } = require('../../helpers/admin-list.helper');
const { tiers, tierOf } = require('../../helpers/tier.helper');
const { unresolvedFilter } = require('../../helpers/card-op.helper');
const { acceptedReceipt, lateDebitSummary } = require('../../helpers/ledger-report.helper');
const { cardTxType, cardTxStatus, cardTxSource, ticketStatusLabel } = require('../../helpers/card-presentation.helper');
const { orderStatus, paymentStatus, paymentMethod } = require('../../config/variable');
const management = require('../../helpers/customer-management.helper');
const enrollment = require('../../helpers/customer-management-enrollment.helper');
const transaction = require('../../helpers/mongo-transaction.helper');
const { lockAccount, lockRole } = require('../../helpers/admin-write-lock.helper');
const adminToken = require('../../helpers/admin-token.helper');
const { hasPermission } = require('../../config/permission');

const activeCustomers = { deleted: { $ne: true }, status: 'active' };
const newest = { createdAt: -1, _id: -1 };
const cardStates = [
  { value: 'none', label: 'Chưa có thẻ hiện hành' }, { value: 'issuing', label: 'Đang phát hành' },
  { value: 'active', label: 'Hoạt động' }, { value: 'locked', label: 'Đã khóa' },
  { value: 'revoked', label: 'Từng thu hồi và chưa có thẻ hiện hành' }
];
const tabConfig = {
  profile: { label: 'Hồ sơ', allowed: () => true },
  orders: { label: 'Đơn hàng', allowed: permissions => permissions.includes('order-view') },
  wallet: { label: 'Giao dịch ví', allowed: permissions => permissions.includes('card-view') },
  tickets: { label: 'Vé', allowed: permissions => permissions.includes('order-view') &&
    (permissions.includes('card-view') || permissions.includes('card-checkin')) },
  cards: { label: 'Lịch sử thẻ', allowed: permissions => permissions.includes('card-view') }
};
const money = value => Number.isSafeInteger(value) && value >= 0;
const label = (choices, value) => choices.find(choice => choice.value === value)?.label || 'Chưa xác định';
const historyOrderFields = 'orderCode total paymentMethod paymentStatus status createdAt deleted adminVisibleAfterRestore';
const baseProjection = { fullName: 1, email: 1, phone: 1, avatar: 1, webAvatar: 1, customerKind: 1, source: 1, membershipVerifiedAt: 1 };

function customerSearch(value) {
  const literal = new RegExp(escapeRegex(value), 'i');
  return [{ fullName: nameSearch(value) }, { email: literal }, { phone: literal }];
}

function ownerCards(ownerId) {
  return { ownerId, cardType: 'customer' };
}

async function aggregatePage(Model, pipeline, query, tail, sort = newest) {
  const [{ total = 0 } = {}] = await Model.aggregate([...pipeline, { $count: 'total' }]);
  const pagination = paginate(query, total);
  const rows = !total ? [] : await Model.aggregate([
    ...pipeline, { $sort: sort }, { $skip: pagination.skip }, { $limit: pagination.limit }, ...tail
  ]);
  return { rows, pagination };
}

async function findPage(Model, where, query, select) {
  const pagination = paginate(query, await Model.countDocuments(where));
  const rows = pagination.totalRecord ? await Model.find(where).select(select).sort(newest)
    .skip(pagination.skip).limit(pagination.limit).lean() : [];
  return { pagination, rows };
}

function tierFilter(code) {
  const index = tiers.findIndex(tier => tier.code === code);
  const range = { $gte: tiers[index].min, $lte: Number.MAX_SAFE_INTEGER };
  if (index > 0) range.$lt = tiers[index - 1].min;
  return { totalSpent: range, $expr: {
    $cond: [
      { $in: [{ $type: '$totalSpent' }, ['int', 'long', 'double']] },
      { $eq: ['$totalSpent', { $trunc: '$totalSpent' }] },
      false
    ]
  } };
}

module.exports.list = async (req, res) => {
  const canReadProfile = req.permissions.includes('customer-view');
  const availableStates = req.permissions.includes('card-view') ? cardStates : cardStates.filter(state => state.value !== 'revoked');
  const { filter, filters, error } = listFilters(req.query, {
    where: req.customerTrash ? { deleted: true } : activeCustomers, search: customerSearch, searchMax: 120,
    enums: { cardStatus: availableStates.map(state => state.value),
      tier: canReadProfile ? tiers.map(tier => tier.code) : [], customerKind: ['guest', 'member'], source: ['checkout', 'admin', 'card-issue'] },
    dateField: req.customerTrash ? 'deletedAt' : 'createdAt'
  });
  const projection = canReadProfile ? { ...baseProjection, createdAt: 1, totalSpent: 1 } : baseProjection;
  let pagination = paginate(req.query, 0);
  let customers = [];
  if (!error) {
    delete filter.cardStatus;
    delete filter.tier;
    if (filters.customerKind === 'member') filter.customerKind = { $ne: 'guest' };
    if (filters.source === 'card-issue') filter.source = { $nin: ['admin', 'checkout'] };
    if (filters.tier) { Object.assign(filter, tierFilter(filters.tier)); filter.$and = [{ customerKind: { $ne: 'guest' } }]; }
    if (filters.cardStatus) {
      // Count customers after filtering their current card. Never unwind old cards.
      const withoutCurrent = ['none', 'revoked'].includes(filters.cardStatus);
      const pipeline = [
        { $match: filter },
        { $set: { ownerKey: { $toString: '$_id' } } },
        { $lookup: {
          from: Card.collection.name, localField: 'ownerKey', foreignField: 'ownerId',
          pipeline: [{ $match: { isCurrent: true, cardType: 'customer' } }, { $project: { _id: 0, status: 1, lockSource: 1 } }],
          as: 'current'
        } },
        { $match: withoutCurrent ? { 'current.0': { $exists: false } } : { 'current.0.status': filters.cardStatus } }
      ];
      if (filters.cardStatus === 'revoked') {
        pipeline.push(
          { $lookup: {
            from: Card.collection.name, localField: 'ownerKey', foreignField: 'ownerId',
            pipeline: [
              { $match: { isCurrent: false, cardType: 'customer', status: 'revoked' } },
              { $limit: 1 }, { $project: { _id: 1 } }
            ], as: 'revoked'
          } },
          { $match: { 'revoked.0': { $exists: true } } }
        );
      }
      const page = await aggregatePage(Customer, pipeline, req.query, [
        { $project: { ...projection, card: { $arrayElemAt: ['$current', 0] } } }
      ]);
      ({ rows: customers, pagination } = page);
    } else {
      ({ rows: customers, pagination } = await findPage(Customer, filter, req.query, projection));
      if (customers.length) {
        const cards = await Card.find(ownerCards({ $in: customers.map(customer => String(customer._id)) }))
          .where({ isCurrent: true }).select('ownerId status lockSource').lean();
        const byOwner = new Map(cards.map(card => [card.ownerId, card]));
        for (const customer of customers) customer.card = byOwner.get(String(customer._id));
      }
    }
  }
  for (const customer of customers) {
    customer.tier = money(customer.totalSpent) ? tierOf(customer.totalSpent) : undefined;
    customer.joined = vietnamDate(customer.createdAt, 'DD/MM/YYYY');
  }
  if (canReadProfile && req.permissions.includes('order-view')) await Promise.all(customers.map(async customer => {
    customer.summary = await management.orderSummary(customer, req.permissions.includes('order-trash') ? {} : {
      $or: [{ deleted: { $ne: true } }, { deleted: true, adminVisibleAfterRestore: true }]
    });
  }));
  res.status(error ? 400 : 200).render('admin/pages/user-list', {
    pageTitle: 'Quản lý khách hàng', customers, filters, pagination, listError: error,
    canReadProfile, cardStates: availableStates, tiers, isTrash: !!req.customerTrash
  });
};

function notFound(req, res) {
  if (req.accepts(['html', 'json']) === 'json') {
    return res.status(404).json({ code: 'error', message: 'Không tìm thấy khách hàng.' });
  }
  return res.status(404).render('admin/pages/error-404', { pageTitle: '404 Not Found' });
}

function ownedLedger(owner) {
  return [
    { $match: ownerCards(owner) },
    { $lookup: { from: Tx.collection.name, localField: 'cardId', foreignField: 'cardId', as: 'entry' } },
    { $unwind: '$entry' },
    { $replaceWith: '$entry' }
  ];
}

async function walletSnapshot(owner, currentCardId) {
  const unresolved = unresolvedFilter({});
  const [lastChip, pendingRows, lateDebit] = await Promise.all([
    currentCardId ? Tx.findOne({
      cardId: currentCardId, status: 'done', completedAt: { $type: 'date' }, balanceAfter: { $gte: 0 },
      $expr: acceptedReceipt()
    }).select('balanceAfter completedAt').sort({ completedAt: -1, _id: -1 }).lean() : null,
    Card.aggregate([
      ...ownedLedger(owner),
      { $match: { $or: [
        unresolved, { type: 'debit', status: 'reconciliation' },
        { type: 'credit', status: { $in: ['pending-card', 'reconciliation'] } }
      ] } },
      { $group: {
        _id: { type: '$type', held: { $or: [
          { $eq: [{ $type: '$capHeldAt' }, 'date'] }, { $eq: ['$reconciliationReason', 'wallet-cap'] }
        ] } },
        amount: { $sum: '$amount' }
      } }
    ]),
    lateDebitSummary(owner)
  ]);
  const pending = { credit: 0, debit: 0, cap: 0 };
  for (const row of pendingRows) {
    if (row._id.type === 'credit') pending[row._id.held ? 'cap' : 'credit'] += row.amount;
    if (row._id.type === 'debit') pending.debit += row.amount;
  }
  return { lastChip, pending, lateDebit };
}

async function customerHistory(tab, customer, query, canReadTrash) {
  const owner = String(customer._id);
  const orderScope = { $and: [management.customerOrderScope(customer), ...(canReadTrash ? [] : [{
    $or: [{ deleted: { $ne: true } }, { deleted: true, adminVisibleAfterRestore: true }]
  }])] };
  if (tab === 'orders') return findPage(Order, orderScope, query, historyOrderFields);
  if (tab === 'cards') return findPage(Card, ownerCards(owner), query, 'cardId status lockSource isCurrent createdAt issuedAt activatedAt revokedAt');
  if (tab === 'wallet') {
    return aggregatePage(Card, [
      ...ownedLedger(owner),
      { $project: { txRef: 1, type: 1, source: 1, amount: 1, status: 1, createdAt: 1, completedAt: 1,
        cardId: 1, txCounter: 1, balanceAfter: 1, receiptHex: 1, failReason: 1, capHeldAt: 1, reconciliationReason: 1, signedOpId: 1 } }
    ], query, [
      { $set: {
        signed: { $eq: [{ $type: '$signedOpId' }, 'string'] },
        receiptMatched: acceptedReceipt(),
        serverDebit: { $and: [{ $eq: ['$type', 'debit'] }, { $in: ['$source', ['transfer', 'refund']] }] }
      } },
      { $unset: ['signedOpId', 'cardId', 'txCounter', 'balanceAfter', 'receiptHex'] }
    ]);
  }
  return aggregatePage(Order, [
    { $match: orderScope },
    { $unwind: { path: '$items', includeArrayIndex: 'itemIndex' } },
    { $match: { 'items.ticketStatus': { $in: ['pending', 'written', 'used', 'pending-delete', 'deleted'] } } },
    { $project: { orderCode: 1, itemIndex: 1, createdAt: 1, deleted: 1, adminVisibleAfterRestore: 1,
      tourName: '$items.name', ticketStatus: '$items.ticketStatus', checkedInAt: '$items.checkedInAt', departureDate: '$items.departureDate' } }
  ], query, [], { createdAt: -1, _id: -1, itemIndex: 1 });
}

module.exports.detail = async (req, res) => {
  const { id } = req.params;
  const tab = req.query.tab === undefined ? 'profile' : req.query.tab;
  if (!objectId(id) || typeof tab !== 'string' || !Object.hasOwn(tabConfig, tab)) return notFound(req, res);
  if (!tabConfig[tab].allowed(req.permissions)) return requirePermission([])(req, res);
  const customer = await Customer.findOne({ _id: id, ...activeCustomers })
    .select('fullName email phone address dob gender idNumber emergencyName emergencyPhone bloodType allergies avatar webAvatar createdAt status totalSpent customerKind source membershipVerifiedAt').lean();
  if (!customer) return notFound(req, res);
  const owner = String(customer._id);
  const canReadCard = req.permissions.includes('card-view');
  const current = tab === 'profile'
    ? await Card.findOne({ ...ownerCards(owner), isCurrent: true }).select(canReadCard ? 'cardId status lockSource balance' : 'status lockSource').lean()
    : null;
  const snapshot = tab === 'profile' && canReadCard ? await walletSnapshot(owner, current?.cardId) : null;
  const history = tab === 'profile' ? null : await customerHistory(tab, customer, req.query, req.permissions.includes('order-trash'));
  const summary = tab === 'profile' && req.permissions.includes('order-view') ? await management.orderSummary(customer,
    req.permissions.includes('order-trash') ? {} : { $or: [{ deleted: { $ne: true } }, { deleted: true, adminVisibleAfterRestore: true }] }) : null;
  const tabs = Object.entries(tabConfig).filter(([, data]) => data.allowed(req.permissions))
    .map(([value, data]) => ({ value, label: data.label }));
  res.render('admin/pages/user-detail', {
    pageTitle: 'Chi tiết khách hàng', customer, owner, tab, tabs, current, snapshot, history, canReadCard, summary,
    tier: money(customer.totalSpent) ? tierOf(customer.totalSpent) : null,
    label, vietnamDate, cardTxType, cardTxStatus, cardTxSource, ticketStatusLabel, orderStatus, paymentStatus, paymentMethod
  });
};

module.exports.trash = (req, res) => { req.customerTrash = true; return module.exports.list(req, res); };
module.exports.create = (req, res) => res.render('admin/pages/user-form', { pageTitle: 'Tạo hồ sơ khách hàng', customer: {}, editing: false, hasCard: false });
module.exports.edit = async (req, res) => {
  if (!objectId(req.params.id)) return notFound(req, res);
  const customer = await Customer.findOne({ _id: req.params.id, ...activeCustomers }).lean();
  if (!customer) return notFound(req, res);
  const hasCard = !!await Card.exists(ownerCards(String(customer._id)));
  res.render('admin/pages/user-form', { pageTitle: 'Sửa hồ sơ khách hàng', customer, editing: true, hasCard });
};

const refuse = (message, status = 409) => Object.assign(new Error(message), { status });
function mutation(permission, work) {
  return async (req, res) => {
    try {
      const origin = req.get?.('origin');
      if (origin && origin !== `${req.protocol}://${req.get('host')}`) throw refuse('Yêu cầu không hợp lệ.', 403);
      const result = await transaction(async session => {
        const actor = await lockAccount(req.account.id, session);
        const role = actor && await lockRole(actor.role, session);
        const ctx = adminToken.context(req);
        if (!actor || actor.deleted || actor.status !== 'active' || !ctx || !adminToken.isCurrent(ctx.decoded, actor) ||
          !role || role.deleted || ![permission].flat().every(value => hasPermission(role.permissions, value))) throw refuse('Bạn không có quyền thực hiện thao tác này.', 403);
        return work(req, session);
      });
      if (result?.afterCommit) await result.afterCommit();
      if (result) delete result.afterCommit;
      return res.json({ code: 'success', ...result });
    } catch (error) { return res.status(error.status || 500).json({ code: 'error', message: error.status ? error.message : 'Chưa thể cập nhật hồ sơ. Vui lòng thử lại.' }); }
  };
}
async function lockedCustomer(req, session, deleted = false) {
  if (!objectId(req.params.id)) throw refuse('Không tìm thấy khách hàng.', 404);
  const customer = await Customer.findOne({ _id: req.params.id, deleted }).select('+guestScopeHash').session(session).lean();
  if (!customer) throw refuse('Không tìm thấy khách hàng.', 404);
  return customer;
}
async function updateCustomer(customer, update, session) {
  const result = await Customer.updateOne({ _id: customer._id, __v: customer.__v, deleted: customer.deleted,
    customerKind: customer.customerKind === 'guest' ? 'guest' : { $ne: 'guest' } },
    { ...update, $inc: { __v: 1, ...(update.$inc || {}) } }, { session, runValidators: true });
  if (result.modifiedCount !== 1) throw refuse('Hồ sơ đã thay đổi. Vui lòng tải lại trang.');
}
module.exports.createPost = mutation('customer-create', async (req, session) => {
  const fields = management.normalizeProfile(req.body);
  const [customer] = await Customer.create([{ ...fields, customerKind: 'guest', source: 'admin', createdBy: req.account.id }], { session });
  return { id: String(customer._id), message: 'Đã tạo hồ sơ vãng lai. Đăng ký thành viên cần xác minh riêng.' };
});
module.exports.editPatch = mutation('customer-edit', async (req, session) => {
  const fields = management.normalizeProfile(req.body);
  const customer = await lockedCustomer(req, session);
  const hasCard = await Card.exists(ownerCards(String(customer._id))).session(session);
  const protectedFields = ['fullName', 'email', 'phone', 'dob', 'gender', 'idNumber', 'emergencyName', 'emergencyPhone', 'bloodType', 'allergies'];
  const comparable = (key, value) => !value ? '' : key === 'dob' ? new Date(value).toISOString().slice(0, 10) :
    key === 'email' ? require('../../helpers/customer-email.helper').normalize(value) : String(value);
  if (hasCard && protectedFields.some(key => fields[key] !== undefined &&
    comparable(key, fields[key]) !== comparable(key, customer[key]))) {
    throw refuse('Hồ sơ có lịch sử thẻ. Hãy dùng quy trình sửa hồ sơ thẻ hoặc xác minh đổi email hiện có.');
  }
  if (customer.customerKind !== 'guest' && fields.email !== undefined && comparable('email', fields.email) !== comparable('email', customer.email)) throw refuse('Thành viên phải xác minh đổi email qua tài khoản thẻ.');
  // Readonly form values verify the existing chip identity; they must not rewrite its stored representation.
  if (hasCard) for (const key of protectedFields) delete fields[key];
  else if (customer.customerKind !== 'guest') delete fields.email;
  await updateCustomer(customer, { $set: { ...fields, updatedBy: req.account.id } }, session);
  return { message: 'Đã cập nhật hồ sơ.' };
});
module.exports.deletePatch = mutation('customer-delete', async (req, session) => {
  const customer = await lockedCustomer(req, session);
  const cards = await Card.find(ownerCards(String(customer._id))).select('cardId status isCurrent balance').session(session).lean();
  if (cards.some(card => card.isCurrent || card.balance > 0 || !['revoked', 'failed'].includes(card.status))) {
    throw refuse('Khách còn thẻ hiện hành hoặc số dư. Hãy xử lý thẻ và nghĩa vụ trước khi lưu trữ hồ sơ.');
  }
  if (cards.length && await Tx.exists({ cardId: { $in: cards.map(card => card.cardId) }, $or: [
    { status: { $nin: ['done', 'failed'] } }, { status: 'failed', signedOpId: { $exists: true } }
  ] }).session(session)) throw refuse('Thẻ còn giao dịch cần xử lý hoặc đối soát.');
  await updateCustomer(customer, { $set: { deleted: true, deletedAt: new Date(), deletedBy: req.account.id }, $inc: { authEpoch: 1 } }, session);
  return { message: 'Đã chuyển hồ sơ vào thùng rác.' };
});
async function checkRestore(customer, session, selectedEmails) {
  if (customer.customerKind !== 'guest' && customer.email) {
    const customerEmail = require('../../helpers/customer-email.helper');
    const email = customerEmail.normalize(customer.email);
    if (selectedEmails?.has(email)) throw refuse('Các hồ sơ thành viên đã chọn có cùng email. Không thể tự động khôi phục hoặc gộp hồ sơ.');
    selectedEmails?.add(email);
    await customerEmail.lock(email, session);
    if (await Customer.exists({ _id: { $ne: customer._id }, customerKind: { $ne: 'guest' },
      email: customerEmail.match(email), deleted: { $ne: true } }).session(session)) {
      throw refuse('Email đã thuộc hồ sơ thành viên khác. Không thể tự động khôi phục hoặc gộp hồ sơ.');
    }
  }
}
async function restoreCustomer(customer, req, session) {
  await updateCustomer(customer, { $set: { deleted: false, updatedBy: req.account.id }, $unset: { deletedAt: 1, deletedBy: 1 }, $inc: { authEpoch: 1 } }, session);
}
module.exports.restorePatch = mutation('customer-restore', async (req, session) => {
  const customer = await lockedCustomer(req, session, true);
  await checkRestore(customer, session);
  await restoreCustomer(customer, req, session);
  return { message: 'Đã khôi phục hồ sơ.' };
});
module.exports.changeMultiPatch = mutation(['customer-trash', 'customer-restore'], async (req, session) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2 ||
    body.option !== 'undo' || !Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100 ||
    !body.ids.every(objectId)) throw refuse('Vui lòng chọn từ 1 đến 100 khách hàng hợp lệ để khôi phục.', 400);
  const ids = body.ids.map(id => id.toLowerCase());
  if (new Set(ids).size !== ids.length) throw refuse('Danh sách khách hàng không được trùng lặp.', 400);
  const customers = await Customer.find({ _id: { $in: ids }, deleted: true }).sort({ _id: 1 }).session(session).lean();
  if (customers.length !== ids.length) throw refuse('Không tìm thấy đầy đủ khách hàng trong thùng rác. Vui lòng tải lại trang.', 404);
  const selectedEmails = new Set();
  // Preflight the full selection before the first customer mutation. All reads,
  // email fences and version-checked writes share the same transaction.
  for (const customer of customers) await checkRestore(customer, session, selectedEmails);
  for (const customer of customers) await restoreCustomer(customer, req, session);
  return { count: customers.length, message: `Đã khôi phục ${customers.length} hồ sơ khách hàng.` };
});
module.exports.enrollPost = mutation('customer-enroll', async (req, session) => {
  if (!req.body || Object.keys(req.body).length !== 1 || typeof req.body.proof !== 'string') throw refuse('Mã xác minh không hợp lệ.', 400);
  const customer = await lockedCustomer(req, session);
  await enrollment.consumeProof({ customer, proof: req.body.proof, actorId: req.account.id, session });
  return { message: 'Đã xác minh thành viên và liên kết lịch sử. Khách đăng nhập bằng thẻ sau khi phát hành.' };
});
module.exports.invitationPost = mutation('customer-enroll', async (req, session) => {
  const Joi = require('joi');
  const crypto = require('node:crypto');
  const Enrollment = require('../../models/customer-enrollment.model');
  const mail = require('../../helpers/mail.helper');
  const { value, error } = Joi.object({ email: Joi.string().trim().lowercase().email({ tlds: { allow: false }, allowUnicode: false }).max(254).required() }).unknown(false).required().validate(req.body);
  if (error) throw refuse('Email nhận lời mời không hợp lệ.', 400);
  const customer = await lockedCustomer(req, session);
  if (!await enrollment.eligibleInvitation(customer, session)) throw refuse('Chỉ gửi lời mời cho hồ sơ quản trị viên tạo, chưa có đơn và chưa có lịch sử thẻ. Khách đặt tour phải xác minh từ trình duyệt đã đặt đơn.');
  const scope = 'admin:' + customer._id;
  const now = new Date();
  if (!await enrollment.allowRequest(scope, req.ip, value.email, now, session)) throw refuse('Đã yêu cầu quá nhiều mã. Hãy thử lại sau.', 429);
  const invitation = crypto.randomBytes(32).toString('hex');
  const challengeId = crypto.randomBytes(16).toString('hex');
  const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await Enrollment.updateMany({ customerId: String(customer._id), consumedAt: { $exists: false } }, { $set: { consumedAt: now }, $unset: { proofHash: 1, otpHash: 1, invitationHash: 1 } }, { session });
  await Enrollment.create([{ challengeId, customerId: String(customer._id), scopeHash: scope, email: value.email,
    revision: enrollment.revision(customer), invitationHash: enrollment.digest('invitation', invitation),
    otpHash: enrollment.digest('otp', scope, value.email, challengeId, otp), expireAt: new Date(+now + enrollment.ttl) }], { session });
  return { message: 'Đã gửi lời mời và OTP đến khách. Khách xác nhận tại /account/guest-enrollment rồi gửi mã xác nhận cho nhân viên.',
    afterCommit: async () => {
      try {
        const sent = await mail.sendMail(value.email, 'Lời mời đăng ký thành viên', `Truy cập trang /account/guest-enrollment của website, nhập mã mời <b>${invitation}</b> và OTP <b>${otp}</b>. Có hiệu lực 5 phút. Chỉ tiếp tục nếu bạn đã yêu cầu đăng ký thành viên.`);
        if (sent?.sent === false) throw new Error('mail unavailable');
      } catch {
        await Enrollment.updateOne({ challengeId }, { $set: { consumedAt: new Date() }, $unset: { otpHash: 1, invitationHash: 1 } });
        throw refuse('Chưa gửi được email. Hãy thử lại sau.', 502);
      }
    } };
});
