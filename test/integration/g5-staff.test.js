const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const db = require('../helpers/db');
const Account = require('../../models/account-admin.model');
const Role = require('../../models/role.model');
const Card = require('../../models/card.model');
const controller = require('../../controllers/admin/setting.controller');
const profile = require('../../controllers/admin/profile.controller');
const all = require('../../config/permission').permissionList.map(item => item.value);
const it = (name, work) => test(name, { skip: !db.enabled }, work);
before(async () => { global.pathAdmin = 'admin'; if (db.enabled) { await db.connect(); await Card.init(); } });
beforeEach(async () => { if (db.enabled) await db.reset(); });
after(async () => { if (db.enabled) await db.close(); });
function response() { return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, render(view, locals) { this.view = view; this.locals = locals; }, redirect(url) { this.url = url; } }; }
const request = (extra = {}) => ({ query: {}, body: {}, params: {}, permissions: all, account: { id: '0123456789abcdef01234567' }, flash() {}, ...extra });
async function account(role, extra = {}) { return Account.create({ fullName: 'Nhân viên kiểm thử', email: 'staff@example.com', password: await bcrypt.hash('Fixture-A1!', 4), status: 'active', role: role.id, ...extra }); }

test('G5 staff mutation endpoints and shared document locks are exported', () => {
  assert.equal(typeof controller.accountAdminDelete, 'function');
  assert.equal(typeof controller.accountAdminStatusPatch, 'function');
  assert.equal(typeof controller.roleDelete, 'function');
  const locks = require('../../helpers/admin-write-lock.helper');
  assert.equal(typeof locks.lockRole, 'function');
  assert.equal(typeof locks.lockAccount, 'function');
});

test('profile accepts an empty optional phone consistently with its browser form', async t => {
  const update = t.mock.method(Account, 'updateOne', async () => ({ matchedCount: 1 }));
  const res = response();
  await profile.editPatch(request({ body: { fullName: 'Tên hợp lệ', phone: '' } }), res);
  assert.equal(res.body.code, 'success');
  assert.equal(update.mock.calls[0].arguments[1].$set.phone, '');
});

test('profile rejects readonly account, role and card policy fields before writes', async t => {
  const update = t.mock.method(Account, 'updateOne', async () => ({ matchedCount: 1 }));
  for (const body of [{ role: 'a'.repeat(24) }, { positionCompany: 'Manager' }, { status: 'active' }, { cardRequired: false }]) {
    const res = response(); await profile.editPatch(request({ body }), res);
    assert.equal(res.statusCode, 400); assert.equal(res.body.code, 'error');
  }
  assert.equal(update.mock.callCount(), 0);
});

it('staff literal search, position/role/status/card filters and exact pagination share one predicate', async () => {
  const role = await Role.create({ name: 'Nhân viên', permissions: [] });
  const target = await account(role, { email: 'a+b@example.com', positionCompany: 'Kế toán' });
  await account(role, { email: 'ab@example.com', positionCompany: 'Bán hàng' });
  await Card.create({ cardId: 'A'.repeat(32), cardType: 'staff', ownerId: target.id.toUpperCase(), status: 'locked' });
  const res = response();
  await controller.accountAdminList(request({ query: { keyword: 'a+b', positionCompany: 'Kế toán', role: role.id.toUpperCase(), status: 'active', cardState: 'locked', pageSize: '5', page: '99' } }), res);
  assert.equal(res.locals.pagination.totalRecord, 1);
  assert.equal(res.locals.pagination.page, 1);
  assert.equal(res.locals.accountAdminList[0].id, target.id);
  assert.equal(res.locals.accountAdminList[0].staffCard.status, 'locked');
  assert.equal(res.locals.accountAdminList[0].roleName, role.name);
});

it('role member count includes initial/inactive and mixed case refs; role in use cannot be deleted', async () => {
  const role = await Role.create({ name: 'Support + literal', permissions: [] });
  await account(role, { status: 'initial' });
  await account(role, { role: role.id.toUpperCase(), status: 'inactive', email: 'other@example.com' });
  const listed = response();
  await controller.roleList(request({ query: { keyword: '+' } }), listed);
  assert.equal(listed.locals.pagination.totalRecord, 1);
  assert.equal(listed.locals.roleList[0].memberCount, 2);
  const res = response(); await controller.roleDelete(request({ params: { id: role.id } }), res);
  assert.equal(res.body.code, 'error'); assert.equal((await Role.findById(role.id)).deleted, false);
});

it('staff soft delete keeps history and cardRequired, rejects self and current staff card', async () => {
  const role = await Role.create({ name: 'Staff', permissions: [] });
  const target = await account(role, { cardRequired: true });
  const own = response(); await controller.accountAdminDelete(request({ params: { id: target.id }, account: { id: target.id } }), own);
  assert.equal(own.body.code, 'error');
  const card = await Card.create({ cardId: 'B'.repeat(32), cardType: 'staff', ownerId: target.id, status: 'issuing' });
  const blocked = response(); await controller.accountAdminDelete(request({ params: { id: target.id } }), blocked);
  assert.equal(blocked.body.code, 'error'); assert.match(blocked.body.message, /thẻ/i);
  await Card.updateOne({ _id: card._id }, { $set: { status: 'failed', isCurrent: false } });
  const deleted = response(); await controller.accountAdminDelete(request({ params: { id: target.id } }), deleted);
  assert.equal(deleted.body.code, 'success');
  const stored = await Account.findById(target.id); assert.equal(stored.deleted, true); assert.equal(stored.cardRequired, true); assert.equal(stored.sessionVersion, 1); assert.ok(stored.deletedAt);
});

it('last valid manager and targets above the actor cannot be deleted or suspended', async () => {
  const role = await Role.create({ name: 'Manager', permissions: all });
  const target = await account(role);
  for (const method of ['accountAdminDelete', 'accountAdminStatusPatch']) {
    const res = response(); await controller[method](request({ params: { id: target.id }, body: { status: 'inactive' } }), res);
    assert.equal(res.body.code, 'error');
  }
  const high = response(); await controller.accountAdminDelete(request({ params: { id: target.id }, permissions: ['account-admin-delete'] }), high);
  assert.equal(high.body.code, 'error'); assert.equal((await Account.findById(target.id)).status, 'active');
});

it('concurrent role assignment and delete cannot leave a live account with a deleted role', async () => {
  const role = await Role.create({ name: 'Race', permissions: [] });
  const created = response(), deleted = response();
  await Promise.all([
    controller.accountAdminCreatePost(request({ body: { fullName: 'Race fixture', email: 'race@example.com', password: 'Fixture-A1!', status: 'active', role: role.id } }), created),
    controller.roleDelete(request({ params: { id: role.id } }), deleted)
  ]);
  const stored = await Role.findById(role.id); const member = await Account.findOne({ email: 'race@example.com', deleted: false });
  assert.equal(!!member && stored.deleted, false);
  assert.equal([created, deleted].filter(res => res.body.code === 'success').length, 1);
});

it('staff canonical email create is atomic and cannot select ambiguous legacy records', async () => {
  const role = await Role.create({ name: 'Race email', permissions: [] });
  const replies = [response(), response()];
  await Promise.all(replies.map((res, index) => controller.accountAdminCreatePost(request({ body: { role: role.id, email: index ? 'Canonical@example.com' : ' canonical@example.com ', password: 'Fixture-A1!', status: 'initial' } }), res)));
  assert.equal(replies.filter(res => res.body.code === 'success').length, 1);
  assert.equal(await Account.countDocuments(), 1);
});

it('own profile exposes minimal card metadata without issuance secrets or requiring card-view', async () => {
  const role = await Role.create({ name: 'Staff', permissions: [] }); const owner = await account(role);
  await Card.create({ cardId: 'C'.repeat(32), cardType: 'staff', ownerId: owner.id, status: 'active', issuedAt: new Date(), issuance: { pinCipher: 'never expose' }, publicKeyModulus: 'A'.repeat(256) });
  const res = response(); await profile.edit(request({ account: owner, permissions: [] }), res);
  assert.equal(res.locals.staffCard.cardId, 'C'.repeat(32));
  assert.equal(res.locals.staffCard.issuance, undefined); assert.equal(res.locals.staffCard.publicKeyModulus, undefined);
});

it('card state filters use actual staff cards, distinguish history and never, and ignore cardRequired', async () => {
  const role = await Role.create({ name: 'Staff', permissions: [] });
  const never = await account(role, { email: 'never@example.com', cardRequired: true });
  const old = await account(role, { email: 'old@example.com', cardRequired: true });
  const active = await account(role, { email: 'active@example.com', cardRequired: false });
  await Card.create([
    { cardId: 'D'.repeat(32), cardType: 'staff', ownerId: old.id, status: 'revoked' },
    { cardId: 'E'.repeat(32), cardType: 'staff', ownerId: active.id, status: 'active' }
  ]);
  for (const [cardState, expected] of [['never', never], ['history', old], ['active', active]]) {
    const res = response(); await controller.accountAdminList(request({ query: { cardState } }), res);
    assert.equal(res.locals.pagination.totalRecord, 1); assert.equal(res.locals.accountAdminList[0].id, expected.id);
    assert.equal(res.locals.accountAdminList[0].password, undefined);
  }
});

it('status activation validates role and credentials; role delete preserves its historical document', async () => {
  const role = await Role.create({ name: 'Vacant', permissions: [] });
  const target = await account(role, { status: 'initial' });
  const active = response(); await controller.accountAdminStatusPatch(request({ params: { id: target.id, status: 'active' } }), active);
  assert.equal(active.body.code, 'success'); assert.equal((await Account.findById(target.id)).sessionVersion, 1);
  await Account.updateOne({ _id: target.id }, { $set: { deleted: true } });
  const own = response(); await controller.roleDelete(request({ account: { id: '0123456789abcdef01234567', role: role.id }, params: { id: role.id } }), own);
  assert.equal(own.body.code, 'error');
  const deleted = response(); await controller.roleDelete(request({ params: { id: role.id } }), deleted);
  assert.equal(deleted.body.code, 'success'); assert.equal((await Role.findById(role.id)).deleted, true);
});

it('two authenticated managers concurrently deleting each other preserve one valid manager', async () => {
  const role = await Role.create({ name: 'Managers', permissions: all });
  const first = await account(role, { email: 'first@example.com' });
  const second = await account(role, { email: 'second@example.com' });
  const replies = [response(), response()];
  await Promise.all([
    controller.accountAdminDelete(request({ account: first, params: { id: second.id } }), replies[0]),
    controller.accountAdminDelete(request({ account: second, params: { id: first.id } }), replies[1])
  ]);
  assert.equal(await Account.countDocuments({ deleted: false, status: 'active' }), 1);
  assert.equal(replies.filter(res => res.body.code === 'success').length, 1);
});

it('a revoked middleware identity cannot mutate accounts after password/session or email changes', async () => {
  const managers = await Role.create({ name: 'Managers', permissions: all });
  const staff = await Role.create({ name: 'Staff', permissions: [] });
  const actor = await account(managers, { email: 'actor-stale@example.com' });
  const target = await account(staff, { email: 'target-stale@example.com' });
  for (const update of [{ sessionVersion: 1 }, { sessionVersion: 0, email: 'changed-actor@example.com' }]) {
    await Account.updateOne({ _id: actor.id }, { $set: update });
    const res = response();
    await controller.accountAdminDelete(request({ account: actor, params: { id: target.id } }), res);
    assert.equal(res.body.code, 'error');
    assert.equal((await Account.findById(target.id)).deleted, false);
  }
});

it('quick status retains verified request context when its bound card locks or JWT expires', async () => {
  const managers = await Role.create({ name: 'Managers', permissions: all });
  const staff = await Role.create({ name: 'Staff', permissions: [] });
  const actor = await account(managers, { email: 'status-actor@example.com', cardRequired: true });
  const target = await account(staff, { email: 'status-target@example.com' });
  const card = await Card.create({ cardId: 'F'.repeat(32), cardType: 'staff', ownerId: actor.id, status: 'active' });
  for (const expired of [false, true]) {
    await Card.updateOne({ _id: card._id }, { $set: { status: expired ? 'active' : 'locked' } });
    const req = request({ account: actor, params: { id: target.id, status: 'inactive' }, body: {} });
    require('../../helpers/admin-token.helper').attach(req, { account: actor, role: managers, card,
      decoded: { id: actor.id, email: actor.email, cardId: card.cardId, sv: 0, exp: Math.floor(Date.now() / 1000) + (expired ? -1 : 3600) } });
    const res = response(); await controller.accountAdminStatusPatch(req, res);
    assert.equal(res.body.code, 'error'); assert.equal((await Account.findById(target.id)).status, 'active');
    assert.deepEqual(req.body, {});
  }
});
