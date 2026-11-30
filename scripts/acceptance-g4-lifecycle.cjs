'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomInt } = require('node:crypto');
const { MongoClient } = require('mongodb');
const { INS, isWeakPin } = require('../public/assets/js/card/card-shared');

const root = path.resolve(__dirname, '..');
const web = 'http://127.0.0.1:3302';
const agent = 'http://127.0.0.1:32033';
const mock = 'http://localhost:3303';
const consoleUrl = 'http://[::1]:3304/';
const staffEmail = 'backup@g1.example.com';
const memberEmail = 'customer@g1.example.com';
const newMemberEmail = 'g4-lifecycle@g1.example.com';

const [runId, ...args] = process.argv.slice(2);
assert.match(runId || '', /^[a-f0-9]{16}$/, 'Pass the Run ID of a fresh G3 or G4 fixture.');
assert.ok(args.every(option => ['--expect-stale-read','--replacement','--checkin','--checkin-partial'].includes(option)));
const expectStaleRead = args.includes('--expect-stale-read');
const partialCheckin = args.includes('--checkin-partial');
const checkinRun = partialCheckin || args.includes('--checkin');
const { chromium } = require(process.env.G17_PLAYWRIGHT || 'playwright');
const password = fs.readFileSync(path.join(root, 'scripts/acceptance-g1-web.cjs'), 'utf8')
  .match(/^const password = '([^']+)';$/m)?.[1];
assert.ok(password, 'Fixture password is unavailable.');

let currentCheck = 'fixture setup';
let passed = 0;
let observations = 0;
async function check(label, task) {
  currentCheck = label;
  await task();
  passed++;
  console.log('PASS ' + label);
}

function makePin(excluded = []) {
  let value;
  do value = String(randomInt(100000, 1000000));
  while (excluded.includes(value) || isWeakPin(value, '19900203') || isWeakPin(value, '19940415'));
  return value;
}

async function restrictNetwork(context) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if ([web, agent, mock, new URL(consoleUrl).origin].includes(url.origin)) return route.continue();
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/sweetalert2@11.26.25/dist/')) {
      const file = path.basename(url.pathname);
      const fixtureAsset = path.join(root, '.superpowers/g17/vendor', file);
      if (['sweetalert2.all.min.js', 'sweetalert2.min.css'].includes(file) && fs.existsSync(fixtureAsset)) {
        return route.fulfill({ path: fixtureAsset });
      }
    }
    return route.abort();
  });
}

async function selectSlot(page, number) {
  const slot = page.locator(`[data-slot="${number}"]`);
  await slot.waitFor();
  if (await slot.getAttribute('aria-pressed') === 'true') return;
  await slot.click();
  await page.locator('#confirm-switch').click();
  await page.waitForFunction(n => document.querySelector(`[data-slot="${n}"]`).getAttribute('aria-pressed') === 'true', number);
}

async function submitPin(page, pin) {
  const modal = page.locator('dialog[card-pin-modal][open]');
  await modal.locator('[card-pin-input]').fill(pin);
  await modal.locator('button[type=submit]').click();
}

async function buyWalletTicket(page, pin, passengers) {
  await page.goto(web + '/tour/detail/g1-tour-co-cho');
  await page.locator('[input-stock-adult]').fill(String(passengers));
  await Promise.all([page.waitForURL(web + '/cart'), page.locator('.inner-button-add-cart').click()]);
  await page.locator('label[for="methodCard"]').click();
  await page.locator('#order-form button[type=submit]').click();
  await page.waitForURL('**/order/payment-card?orderId=*');
  await page.locator('[data-card-pay-button]').click();
  await submitPin(page, pin);
  await page.waitForURL('**/order/success?orderId=*');
}

async function checkinTickets(admin, member, sim, pin, orders, chip) {
  const fixture = await fetch(mock + '/fixture-ids').then(response => response.json());
  const [first, ...others] = await Promise.all(chip.tickets.map(ticket => orders.findOne({orderCode:ticket.orderCode})));
  assert.equal(chip.wallet.balance,200000);
  assert.deepEqual(chip.tickets.map(ticket => ticket.pax).sort(),[1,2,3]);
  const target = fixture.tourId + ':' + fixture.g4.departureDay;
  const otherTrip = fixture.g4.tourId + ':' + fixture.g4.departureDay;
  const search = new URLSearchParams({tourId:fixture.tourId,orderCode:first.orderCode,pageSize:5,page:99});
  await admin.goto(web + '/admin/card/checkin?' + search);
  const scanner = admin.locator('[data-checkin-scan]');
  const trip = admin.locator('[data-checkin-trip]');
  const result = admin.locator('[data-checkin-result]');
  const message = '[data-checkin-message]';
  const tickets = admin.locator('[data-checkin-items] li');
  const choices = tickets.locator('input[type=checkbox]');
  const confirm = admin.locator('[data-checkin-confirm]');
  const scan = async () => { await scanner.click(); await submitPin(admin,pin); };
  const accept = async () => { await confirm.click(); await admin.locator('.swal2-confirm').click(); };
  assert.equal(await admin.locator('[data-checkin-row]').count(),1);
  assert.equal(await trip.inputValue(),target);

  await scanner.click();
  await admin.locator('[card-pin-modal][open] [card-pin-cancel]').click();
  await waitText(admin,message,/hủy nhập PIN/i);
  assert.ok(await result.isHidden());

  await scanner.click();
  await admin.locator('[card-pin-modal][open]').waitFor();
  await selectSlot(sim,2);
  await submitPin(admin,pin);
  await waitText(admin,message,/thẻ khác|không thể đọc thẻ|cắm thẻ/i);
  assert.ok(await result.isHidden());
  await selectSlot(sim,1);
  await scanner.click();
  await submitPin(admin,'000000');
  await waitText(admin,message,/sai mã PIN/i);

  let releaseLookup;
  const slowLookup = new Promise(resolve => { releaseLookup = resolve; });
  const lookupPath = web + '/admin/card/checkin/lookup';
  await admin.route(lookupPath,async route => {
    const reply = await route.fetch();
    await slowLookup;
    try { await route.fulfill({response:reply}); } catch { /* Browser canceled a stale lookup. */ }
  },{times:1});
  const request = admin.waitForRequest(lookupPath);
  await scan();
  await request;
  await trip.selectOption(otherTrip);
  releaseLookup();
  await waitText(admin,message,/chuyến vừa chọn/);
  assert.ok(await result.isHidden());
  await scan();
  await waitText(admin,message,/Không có vé đủ điều kiện/);
  assert.equal(await choices.count(),0);
  await trip.selectOption(target);
  assert.ok(await result.isHidden());
  await scan();
  await choices.nth(2).waitFor();
  assert.equal(await choices.count(),3);
  assert.equal(await admin.locator('[data-checkin-row]').count(),1);
  const firstChoice = tickets.filter({hasText:first.orderCode}).locator('input');
  await firstChoice.check();
  await waitText(admin,'[data-checkin-selection]',new RegExp('1/3 vé · '+first.items[0].quantityAdult+' khách'));
  assert.equal(await admin.locator('[data-checkin-select-all] input').evaluate(input => input.indeterminate),true);
  await confirm.click();
  await admin.locator('.swal2-cancel').click();
  assert.equal(await orders.countDocuments({_id:{$in:[first,...others].map(row=>row._id)},'items.ticketStatus':'used'}),0);
  await accept();
  await waitText(admin,message,/Đã check-in 1 vé/);
  await waitText(admin,'[data-checkin-row]',/Đã check-in/);
  assert.equal((await orders.findOne({_id:first._id})).items[0].ticketStatus,'used');
  assert.equal(await orders.countDocuments({_id:{$in:others.map(row=>row._id)},'items.ticketStatus':'written'}),2);
  assert.equal(new URL(admin.url()).searchParams.get('orderCode'),first.orderCode);
  await admin.locator('input[name=orderCode]').fill('');
  await admin.locator('input[name=orderCode]').press('Enter');
  await admin.waitForURL(url => !url.searchParams.has('orderCode'));
  await scan();
  await choices.nth(1).waitFor();
  await admin.locator('[data-checkin-select-all] input').check();
  const remaining = 6 - first.items[0].quantityAdult;
  await waitText(admin,'[data-checkin-selection]',new RegExp('2/2 vé · '+remaining+' khách'));
  let attempts = 0;
  const confirmPath = web + '/admin/card/op/confirm';
  await admin.route(confirmPath,async route => {
    attempts++;
    if (partialCheckin && attempts > 1) return route.abort('connectionreset');
    if (!partialCheckin && attempts === 2) {
      const response = await route.fetch();
      assert.equal((await response.json()).ok,true);
      return route.abort('connectionreset');
    }
    return route.continue();
  });
  await accept();
  const memberIds = [first,...others].map(row=>row._id);
  await waitText(admin,message,partialCheckin ? /Đã xác nhận 1\/2 vé/ : /Đã check-in 2 vé/);
  assert.equal(attempts,3);
  await admin.unroute(confirmPath);
  const unknown = await orders.findOne({_id:{$in:memberIds},'items.checkinOpId':{$exists:true}});
  if (partialCheckin) {
    assert.ok(unknown);
    await admin.locator('[data-checkin-row]').filter({hasText:unknown.orderCode}).filter({hasText:'Chờ đối soát check-in'}).waitFor();
  } else {
    assert.equal(unknown,null);
    assert.ok(await result.isHidden());
  }
  await scan();
  await waitText(admin,message,/Không có vé đủ điều kiện/);
  assert.equal(await choices.count(),0);
  assert.equal(await orders.countDocuments({_id:{$in:memberIds},'items.ticketStatus':'used'}),partialCheckin?2:3);
  await admin.goto(web+'/admin/order/edit/'+(unknown||first)._id);
  assert.ok(await admin.locator('#status option[value=cancel]').isDisabled());
  await member.goto(web+'/account/card');
  const after = await readChip(member,pin);
  assert.equal(after.wallet.balance,chip.wallet.balance);
  assert.equal(after.tickets.filter(ticket=>ticket.status===2).length,3);
}

async function waitText(page, selector, pattern) {
  await page.waitForFunction(([target, source, flags]) => {
    return new RegExp(source, flags).test(document.querySelector(target)?.textContent || '');
  }, [selector, pattern.source, pattern.flags]);
}

async function signInPassword(page, email) {
  await page.goto(web + '/admin/account/login');
  await page.locator('#login-form #email').fill(email);
  await page.locator('#login-form #password').fill(password);
  await page.locator('#login-form button[type=submit]').click();
}

async function changePin(page, current, next) {
  await submitPin(page, current);
  await submitPin(page, next);
  await submitPin(page, next);
}

async function signInMember(page, current, next) {
  await page.goto(web + '/account/login');
  await page.locator('[data-card-login]').click();
  if (next) await changePin(page, current, next);
  else await submitPin(page, current);
  await page.waitForURL(web + '/account/card');
}

async function readChip(page, pin) {
  await page.locator('[data-card-read]').click();
  await submitPin(page, pin);
  await waitText(page, '[data-customer-status]', /^Đã đọc thẻ\.$/);
  return page.evaluate(async () => {
    const photoUrl = document.querySelector('[data-card-photo]').getAttribute('src');
    const image = await (await fetch(photoUrl)).arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', image);
    return {
      wallet: await window.cardClient.readBalance(),
      profile: await window.cardClient.readProfile(),
      tickets: await window.cardClient.readTickets(),
      jpeg: photoUrl.startsWith('blob:') && new Uint8Array(image)[0] === 255 && new Uint8Array(image)[1] === 216,
      photoDigest: Array.from(new Uint8Array(digest))
    };
  });
}

async function photoFor(page, color) {
  const bytes = await page.evaluate(fill => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 200;
    const context = canvas.getContext('2d');
    context.fillStyle = fill;
    context.fillRect(0, 0, 160, 200);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }, color);
  return { name: 'fixture.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(bytes, 'base64') };
}

async function issueForm(page, ownerType, email) {
  await page.goto(web + '/admin/card/issue');
  await page.locator('#ownerType').selectOption(ownerType);
  const select = page.locator(ownerType === 'staff' ? '#accountId' : '#customerId');
  const existing = select.locator('option').filter({ hasText: email });
  if (await existing.count()) {
    await select.selectOption(await existing.getAttribute('value'));
  } else {
    assert.equal(ownerType, 'customer');
    await page.locator('#fullName').fill('Khách kiểm thử vòng đời');
    await page.locator('#email').fill(email);
    await page.locator('#dob').fill('1990-02-03');
    await page.locator('#phone').fill('0912345681');
  }
  await page.locator('#photo').setInputFiles(await photoFor(page, '#125d8f'));
}

async function readIssuePin(page) {
  const dialog = page.locator('dialog[data-card-pin-dialog][open]');
  await dialog.waitFor();
  const pin = await dialog.locator('[data-card-pin]').textContent();
  assert.ok(/^\d{6}$/.test(pin), 'Issue modal must display a six-digit PIN.');
  await dialog.locator('[data-card-pin-dismiss]').click();
  return pin;
}

async function mockMailContains(email, subject) {
  const response = await fetch(mock + '/mailbox');
  assert.ok(response.ok);
  return (await response.text()).split('\n\n').some(mail => mail.startsWith(email + '\n') && mail.includes(subject));
}

async function replacementRun(browser, db) {
  const fixture=(await (await fetch(mock+'/fixture-ids')).json()).g4;
  assert.ok(fixture?.replacementId,'Replacement needs a fresh --g4 fixture.');
  const cards=db.collection('cards');
  const source=await cards.findOne({cardId:fixture.replacementId});
  assert.equal(source.balance,800000);
  const adminContext=await browser.newContext();
  const customerContext=await browser.newContext();
  await Promise.all([adminContext,customerContext].map(restrictNetwork));
  const [admin,sim,member]=await Promise.all([adminContext.newPage(),adminContext.newPage(),customerContext.newPage()]);
  const operator='admin@g1.example.com';
  await sim.goto(consoleUrl);

  let activeCard,memberPin;
  await check('G4.2 browser reissue through fresh staff proof, transfer, first PIN and signed sync',async()=>{
    await selectSlot(sim,0);
    await signInPassword(admin,operator);
    await admin.waitForURL(web+'/admin/dashboard');
    await issueForm(admin,'staff',operator);
    await admin.locator('[data-card-issue] button[type=submit]').click();
    const initial=await readIssuePin(admin);
    await admin.waitForURL('**/account/login?notice=card-required');
    await signInPassword(admin,operator);
    await changePin(admin,initial,makePin([initial]));
    await admin.waitForURL(web+'/admin/dashboard');
    await admin.goto(web+'/admin/card/detail/'+source.cardId);
    await admin.locator('[data-card-replacement-resume]').click();
    await admin.waitForURL('**/card/issue?replaceOf=*');
    assert.equal(await admin.locator('.sider a.active').count(),1);
    await selectSlot(sim,2);
    await admin.locator('#photo').setInputFiles(await photoFor(admin,'#125d8f'));
    await admin.locator('[data-card-issue] button[type=submit]').click();
    const next=await readIssuePin(admin);
    memberPin=makePin([next]);
    await signInMember(member,next,memberPin);
    activeCard=await cards.findOne({ownerId:source.ownerId,isCurrent:true});
    assert.equal(await cards.countDocuments({ownerId:source.ownerId,isCurrent:true}),1);
    assert.equal(activeCard.balance,830000);
    assert.equal((await cards.findOne({cardId:source.cardId})).balance,0);
    assert.equal((await db.collection('orders').findOne({orderCode:'G4-REISSUE-01'})).items[0].ticketStatus,'written');
    assert.equal(await db.collection('card-transactions').countDocuments({cardId:activeCard.cardId,
      txRef:{$exists:true},source:'cash',movedFrom:'FA00000000000005',status:'done'}),1);
  });
  await check('G4.3 browser cash top-up once through signed credit after confirmation',async()=>{
    await admin.goto(web+'/admin/card/detail/'+activeCard.cardId);
    await admin.locator('#cash-amount').fill('20000');
    await admin.locator('[data-card-topup-cash-form] button[type=submit]').click();
    await admin.locator('.swal2-confirm').click();
    await waitText(admin,'[data-card-ops-message]',/đã hoàn tất/);
    const stored=await cards.findOne({cardId:activeCard.cardId});
    const row=await db.collection('card-transactions').findOne({cardId:activeCard.cardId,
      type:'credit',source:'cash',status:'done',amount:20000});
    assert.ok(row?.receiptHex);
    assert.equal(stored.balance,850000);
    await member.reload();
    assert.equal((await readChip(member,memberPin)).wallet.balance,850000);
    assert.equal(await db.collection('card-transactions').countDocuments({cardId:activeCard.cardId,source:'cash',amount:20000}),1);
  });
  console.log(`${passed} PASS; 0 FAIL`);
}

async function run() {
  const mongo = new MongoClient('mongodb://127.0.0.1:27022/?directConnection=true&replicaSet=vtG16Manual', { serverSelectionTimeoutMS: 3000 });
  let browser;
  try {
    const opts = await mongo.db('admin').command({ getCmdLineOpts: 1 });
    assert.equal(path.resolve(opts.parsed.storage.dbPath), path.join(root, '.superpowers/g16-manual', runId, 'db'));
    const db = mongo.db('vietnam-travel-g16-acceptance-' + runId);
    if(args.includes('--replacement')){
      browser=await chromium.launch({headless:true,executablePath:process.env.G17_CHROMIUM});
      await replacementRun(browser,db);
      return;
    }
    const cards = db.collection('cards');
    const customers = db.collection('customers');
    const accounts = db.collection('accounts-admin');
    const audit = db.collection('card-logs');
    const issuance = db.collection('card-issuance-requests');
    const orders = db.collection('orders');
    const originalMember = await customers.findOne({ email: memberEmail });
    const staff = await accounts.findOne({ email: staffEmail });
    assert.ok(originalMember && staff && !staff.cardRequired, 'Use a fresh fixture.');
    assert.equal(await cards.countDocuments({ ownerId: { $in: [String(staff._id), String(originalMember._id)] } }), 0);
    assert.ok(!(await customers.findOne({ email: newMemberEmail })), 'Use a fresh fixture.');
    const agentStatus = await (await fetch(agent + '/v1/status')).json();
    assert.ok(agentStatus.mode === 'sim' && agentStatus.slotCount === 4);
    browser = await chromium.launch({ headless: true, executablePath: process.env.G17_CHROMIUM });
    const [adminContext, memberContext, newMemberContext, oldAdminContext] = await Promise.all([
      browser.newContext(), browser.newContext({ viewport: { width: 360, height: 900 } }), browser.newContext(), browser.newContext()
    ]);
    await Promise.all([adminContext, memberContext, newMemberContext, oldAdminContext].map(restrictNetwork));
    const [admin, member, newMember, staleAdmin, sim] = await Promise.all([
      adminContext.newPage(), memberContext.newPage(), newMemberContext.newPage(), oldAdminContext.newPage(), adminContext.newPage()
    ]);
    await sim.goto(consoleUrl);
    await sim.locator('.slot-card').first().waitFor();
    assert.equal(await sim.locator('.slot-card').count(), 4);

    let staffPin;
    await check('SC-DEMO 01/02 self-issue staff, one-time PIN, stale password session, card login', async () => {
      for (const page of [admin, staleAdmin]) {
        await signInPassword(page, staffEmail);
        await page.waitForURL(web + '/admin/dashboard');
      }
      await selectSlot(sim, 0);
      await issueForm(admin, 'staff', staffEmail);
      assert.ok(await admin.locator('[data-card-staff]').isVisible());
      assert.ok(!(await admin.locator('[data-card-new-customer]').isVisible()));
      await admin.locator('[data-card-issue] button[type=submit]').click();
      const initial = await readIssuePin(admin);
      await admin.waitForURL('**/admin/account/login?notice=card-required');
      assert.ok((await accounts.findOne({ _id: staff._id })).cardRequired);
      await staleAdmin.goto(web + '/admin/card/issue');
      await staleAdmin.waitForURL('**/admin/account/login?notice=card-required');
      assert.ok(await mockMailContains(staffEmail, 'Thẻ thành viên của bạn'));
      await signInPassword(admin, staffEmail);
      staffPin = makePin([initial]);
      await changePin(admin, initial, staffPin);
      await admin.waitForURL(web + '/admin/dashboard');
      assert.equal(await cards.countDocuments({ ownerId: String(staff._id), status: 'active', isCurrent: true }), 1);
    });

    let memberPin, cardId;
    await check('SC-DEMO 01/02 existing customer issue, first PIN, customer login', async () => {
      await selectSlot(sim, 1);
      await issueForm(admin, 'customer', memberEmail);
      assert.ok(await admin.locator('[data-card-customer]').isVisible());
      assert.ok(!(await admin.locator('[data-card-new-customer]').isVisible()));
      await admin.locator('[data-card-issue] button[type=submit]').click();
      const initial = await readIssuePin(admin);
      assert.ok(!(await admin.locator('[data-card-pin]').textContent()));
      memberPin = makePin([initial]);
      await signInMember(member, initial, memberPin);
      const card = await cards.findOne({ ownerId: String(originalMember._id), status: 'active', isCurrent: true });
      assert.ok(card && await mockMailContains(memberEmail, 'Thẻ thành viên của bạn'));
      cardId = card.cardId;
    });

    await check('SC-DEMO 01 new customer issue, lost prepare response, and double submit', async () => {
      await selectSlot(sim, 2);
      await issueForm(admin, 'customer', newMemberEmail);
      assert.ok(await admin.locator('[data-card-new-customer]').isVisible());
      let prepareAttempts = 0;
      await admin.route(web + '/admin/card/issue/prepare', async route => {
        prepareAttempts++;
        if (prepareAttempts !== 1) return route.continue();
        const upstream = await route.fetch();
        assert.ok(upstream.ok());
        await route.abort();
      });
      const button = admin.locator('[data-card-issue] button[type=submit]');
      await button.evaluate(node => { node.click(); node.click(); });
      const initial = await readIssuePin(admin);
      await admin.unroute(web + '/admin/card/issue/prepare');
      assert.equal(prepareAttempts, 2);
      const owner = await customers.findOne({ email: newMemberEmail });
      assert.ok(owner);
      assert.equal(await customers.countDocuments({ email: newMemberEmail }), 1);
      assert.equal(await cards.countDocuments({ ownerId: String(owner._id), status: 'active', isCurrent: true }), 1);
      assert.equal(await issuance.countDocuments({ ownerId: String(owner._id), state: 'finished' }), 1);
      await signInMember(newMember, initial, makePin([initial]));
      await newMember.locator('[data-card-logout]').click();
      await newMember.waitForURL(web + '/account/login');
    });

    await check('SC-DEMO 03 voluntary PIN change and logout', async () => {
      await selectSlot(sim, 1);
      const next = makePin([memberPin]);
      await member.locator('[data-card-change-pin]').click();
      await changePin(member, memberPin, next);
      await waitText(member, '[data-customer-status]', /Đã đổi PIN/);
      memberPin = next;
      await member.locator('[data-card-logout]').click();
      await member.waitForURL(web + '/account/login');
      assert.equal((await member.request.get(web + '/account/card/snapshot')).status(), 401);
      await signInMember(member, memberPin);
    });

    const detail = () => admin.goto(web + '/admin/card/detail/' + cardId);
    const resetForm = () => admin.locator('[data-card-reset-pin-form] button[type=submit]');
    const confirm = () => admin.locator('.swal2-confirm').click();
    const refreshStepUp = async () => {
      await selectSlot(sim, 0);
      await signInPassword(admin, staffEmail);
      await submitPin(admin, staffPin);
      await admin.waitForURL(web + '/admin/dashboard');
      await selectSlot(sim, 1);
    };

    let beforeEdit, afterEdit;
    await check('SC-DEMO 04/05 Admin signed profile and photo write, chip reread, DB comparison', async () => {
      beforeEdit = await readChip(member, memberPin);
      assert.ok(beforeEdit.jpeg);
      await detail();
      const editedPhone = '0912345682';
      await admin.locator('#profile-phone').fill(editedPhone);
      await admin.locator('#profile-photo').setInputFiles(await photoFor(admin, '#ce6b35'));
      await admin.locator('[data-card-profile-form] button[type=submit]').click();
      await submitPin(admin, memberPin);
      await waitText(admin, '[data-card-profile-message]', /Hồ sơ: đã xác nhận\. Ảnh: đã xác nhận\./);
      afterEdit = await readChip(member, memberPin);
      assert.ok(afterEdit.jpeg && afterEdit.photoDigest.some((byte, index) => byte !== beforeEdit.photoDigest[index]));
      assert.ok(afterEdit.profile.phone === editedPhone);
      assert.ok((await customers.findOne({ _id: originalMember._id })).phone === editedPhone);
      assert.deepEqual(afterEdit.wallet, beforeEdit.wallet);
      assert.deepEqual(afterEdit.tickets, beforeEdit.tickets);
    });

    let beforeReset;
    await check('G4.1 prepare nonzero wallet and a written ticket through existing UI', async () => {
      await refreshStepUp();
      await detail();
      const amount = checkinRun ? 2000000 : 400000;
      await admin.locator('#cash-amount').fill(String(amount));
      await admin.locator('[data-card-topup-cash-form] button[type=submit]').click();
      await confirm();
      await waitText(admin, '[data-card-ops-message]', /đã hoàn tất/);
      assert.equal((await cards.findOne({ cardId })).balance, amount);
      for(const passengers of checkinRun?[1,3,2]:[1])await buyWalletTicket(member,memberPin,passengers);
      await member.goto(web + '/account/card');
      beforeReset = await readChip(member, memberPin);
      assert.equal(beforeReset.wallet.balance, checkinRun?200000:100000);
      assert.equal(beforeReset.tickets.length, checkinRun?3:1);
      assert.equal(beforeReset.tickets[0].status, 1);
      const paid = await orders.findOne({ orderCode: beforeReset.tickets[0].orderCode });
      assert.ok(paid?.paymentStatus === 'paid' && paid.items.some(item => item.ticketStatus === 'written'));
    });

    if (checkinRun) {
      await check('G41F-02 real checkout and multi-order check-in, filters, slot/PIN and lost confirm',async()=>{
        await checkinTickets(admin,member,sim,memberPin,orders,beforeReset);
      });
      console.log(`${passed} PASS; 0 FAIL`);
      return;
    }

    await check('G4.1 invalid Origin, wrong owner, offline Agent, and interrupted profile read', async () => {
      const allowed = await fetch(agent + '/v1/status', { method: 'OPTIONS', headers: { Origin: web } });
      const denied = await fetch(agent + '/v1/status', { method: 'OPTIONS', headers: { Origin: 'http://localhost:3302' } });
      assert.equal(allowed.status, 204);
      assert.equal(allowed.headers.get('access-control-allow-origin'), web);
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.get('access-control-allow-origin'), null);
      await selectSlot(sim, 2);
      await member.locator('[data-card-read]').click();
      await waitText(member, '[data-customer-status]', /cắm thẻ khác/i);
      const observed = await member.evaluate(() => {
        const photo = document.querySelector('[data-card-photo]');
        return Boolean(photo?.getAttribute('src') || document.querySelector('[data-card-profile-read]')?.textContent.trim());
      });
      if (expectStaleRead) {
        assert.ok(observed, 'Baseline stale chip observation did not reproduce.');
        observations++;
        console.log('REPRODUCED stale chip observation after wrong card');
      } else {
        assert.ok(!observed, 'Wrong card retained an old chip observation.');
      }
      assert.equal(await member.locator('[card-pin-modal][open]').count(), 0);
      await selectSlot(sim, 1);
      const transmit = agent + '/v1/transmit';
      const abort = route => route.abort();
      await member.route(transmit, abort);
      await member.locator('[data-card-read]').click();
      await waitText(member, '[data-customer-status]', /Không kết nối.*Card Agent/i);
      await member.unroute(transmit, abort);
      let batches = 0;
      const interrupt = route => {
        batches++;
        const cmd = route.request().postDataJSON().apdus[0];
        const isRead = Number.parseInt(cmd.slice(2, 4), 16) === INS.READ_DATA;
        return isRead ? route.abort() : route.continue();
      };
      await member.route(transmit, interrupt);
      await member.locator('[data-card-read]').click();
      await submitPin(member, memberPin);
      await waitText(member, '[data-customer-status]', /Không kết nối.*Card Agent/i);
      await member.unroute(transmit, interrupt);
      assert.ok(batches > 3, 'Injected fault must follow genuine earlier card batches.');
      assert.ok((await readChip(member, memberPin)).jpeg);
      await issueForm(admin, 'customer', memberEmail);
      await admin.locator('[data-card-issue] button[type=submit]').click();
      await waitText(admin, '[data-card-status]', /CREATED/);
      assert.equal(await cards.countDocuments({ ownerId: String(originalMember._id), isCurrent: true }), 1);
    });

    await check('SC-DEMO 06 five failed PINs and chip-only lock', async () => {
      await member.locator('[data-card-logout]').click();
      await member.waitForURL(web + '/account/login');
      const wrong = makePin([memberPin]);
      for (let remaining = 4; remaining >= 0; remaining--) {
        await member.locator('[data-card-login]').click();
        await submitPin(member, wrong);
        await waitText(member, '[data-customer-status]', remaining > 0 ? new RegExp(`còn ${remaining} lần thử`) : /còn 0 lần thử|PIN đã bị khoá/i);
      }
      const state = await member.evaluate(async () => {
        const info = await window.cardClient.openSession({ sync: false });
        return { triesRemaining: info.triesRemaining, state: info.state };
      });
      assert.deepEqual(state, { triesRemaining: 0, state: 2 });
      assert.equal((await cards.findOne({ cardId })).status, 'active');
      assert.equal((await member.request.get(web + '/account/card/snapshot')).status(), 401);
    });

    await check('SC-DEMO 07 authorized reset, one-time PIN/mail, mandatory change, chip data preserved', async () => {
      await refreshStepUp();
      const stored = await cards.findOne({ cardId });
      await detail();
      await resetForm().click();
      await confirm();
      const dialog = admin.locator('dialog[data-card-new-pin-dialog][open]');
      await dialog.waitFor();
      const resetPin = await dialog.locator('[data-card-new-pin]').textContent();
      assert.ok(/^\d{6}$/.test(resetPin) && resetPin !== memberPin);
      await dialog.locator('[data-card-new-pin-dismiss]').click();
      assert.ok(!(await admin.locator('[data-card-new-pin]').textContent()));
      assert.ok(await mockMailContains(memberEmail, 'Reset PIN thẻ thành viên'));
      const resetState = await member.evaluate(async () => {
        const info = await window.cardClient.openSession({ sync: false });
        return { triesRemaining: info.triesRemaining, mustChangePin: info.mustChangePin };
      });
      assert.deepEqual(resetState, { triesRemaining: 5, mustChangePin: true });
      memberPin = makePin([resetPin, memberPin]);
      await signInMember(member, resetPin, memberPin);
      const after = await readChip(member, memberPin);
      const serverCard = await cards.findOne({ cardId });
      assert.equal(serverCard.balance, stored.balance);
      assert.equal(serverCard.txCounter, stored.txCounter);
      assert.deepEqual(after.wallet, beforeReset.wallet);
      assert.deepEqual(after.tickets, beforeReset.tickets);
      assert.ok(after.profile.phone === '0912345682' && after.jpeg);
      assert.ok(after.photoDigest.every((byte, index) => byte === afterEdit.photoDigest[index]));
      assert.equal(await audit.countDocuments({ cardId, action: 'card-op-confirm', result: 'success', 'detail.type': 'reset-pin' }), 1);
      await member.locator('[data-card-logout]').click();
      await member.waitForURL(web + '/account/login');
    });

    console.log(`${passed} PASS; ${observations} baseline observation(s); 0 FAIL`);
  } finally {
    await browser?.close();
    await mongo.close();
  }
}

run().catch(error => {
  const location = error.stack?.split('\n').find(line => /acceptance-g4-lifecycle\.cjs:\d+/.test(line))?.match(/acceptance-g4-lifecycle\.cjs:(\d+)/)?.[1];
  console.error(`FAIL ${currentCheck} (${error.name}${location ? ', runner line ' + location : ''}); ${passed} PASS before failure`);
  process.exitCode = 1;
});
