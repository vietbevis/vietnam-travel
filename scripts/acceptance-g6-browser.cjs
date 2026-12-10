'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { chromium } = require(process.env.G17_PLAYWRIGHT || 'C:/Users/asus/AppData/Local/npm-cache/_npx/381cec31605a419a/node_modules/playwright');
const root = path.resolve(__dirname, '..'), web = 'http://127.0.0.1:3302', mock = 'http://localhost:3303';
const run = process.argv[2], out = path.join(root, '.superpowers/g6');
const errors = [], checks = [], failures = [];
const vendor = new Map(['sweetalert2.all.min.js', 'sweetalert2.min.css', 'swiper-bundle.min.js', 'swiper-bundle.min.css'].map(file => [file, path.join(root, '.superpowers/g17/vendor', file)]));
const password = fs.readFileSync(path.join(root, 'scripts/acceptance-g1-web.cjs'), 'utf8').match(/^const password = '([^']+)';$/m)[1];
async function check(name, run) { if (process.env.G6_ONLY && !name.includes(process.env.G6_ONLY)) return; try { await run(); checks.push(name); console.log('PASS', name); } catch (error) { failures.push({ name, error: error.message }); console.error('FAIL', name, error.message.split('\n')[0]); } }
async function eventual(work) { for (let i = 0; i < 60; i++) { if (await work()) return; await new Promise(resolve => setTimeout(resolve, 100)); } throw new Error('Persisted/browser state not reached'); }
async function guard() {
  assert.match(run || '', /^[a-f0-9]{16}$/);
  const ids = await (await fetch(mock + '/fixture-ids')).json();
  assert.equal(ids.g6?.runId, run);
  await mongoose.connect(`mongodb://127.0.0.1:27022/vietnam-travel-g16-acceptance-${run}?directConnection=true&replicaSet=vtG16Manual`, { autoIndex: false, autoCreate: false });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const options = await mongoose.connection.db.admin().command({ getCmdLineOpts: 1 });
  assert.equal(hello.me, '127.0.0.1:27022'); assert.equal(hello.setName, 'vtG16Manual'); assert.equal(hello.isWritablePrimary, true);
  assert.equal(path.resolve(options.parsed.storage.dbPath), path.join(root, '.superpowers/g16-manual', run, 'db'));
  return ids;
}
async function context(browser, width = 1440) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    if ([web, mock, 'http://127.0.0.1:32033'].includes(url.origin)) return route.continue();
    const file = vendor.get(url.pathname.split('/').at(-1));
    return file && fs.existsSync(file) ? route.fulfill({ path: file }) : route.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', error => errors.push({ route: new URL(page.url()).pathname, message: error.message }));
  return { ctx, page };
}
async function login(page) {
  await page.goto(web + '/admin/account/login');
  await page.locator('#email').fill('admin@g1.example.com');
  await page.locator('#password').fill(password);
  await page.locator('#login-form button[type=submit]').click();
  await page.waitForURL(url => !url.pathname.startsWith('/admin/account/'));
}
async function main() {
  const ids = await guard(), g6 = ids.g6;
  const Tour = require('../models/tour.model'), Order = require('../models/order.model'), Customer = require('../models/customer.model');
  const Account = require('../models/account-admin.model'), Role = require('../models/role.model');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.G6_CHROMIUM || 'C:/Users/asus/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe' });
  try {
    const { ctx, page } = await context(browser);
    if (process.env.G6_ONLY) await login(page);
    await check('Home semantic links follow category ID and name changes', async () => {
      await page.goto(web);
      assert.ok(await page.locator(`a[href="/category/${g6.domesticSlug}"]`).count());
      await login(page);
      await page.goto(web + '/admin/category/edit/' + g6.domesticId);
      await page.locator('[name=name]').fill('G6 Danh mục đã đổi tên');
      await Promise.all([page.waitForNavigation(), page.locator('#category-edit-form button[type=submit]').click()]);
      await eventual(async () => (await require('../models/category.model').findById(g6.domesticId)).name === 'G6 Danh mục đã đổi tên');
      const category = await require('../models/category.model').findById(g6.domesticId).lean();
      assert.equal(category.name, 'G6 Danh mục đã đổi tên');
      await page.goto(web);
      assert.ok(await page.locator(`a[href="/category/${category.slug}"]`).count());
      g6.domesticSlug = category.slug;
    });
    for (const route of ['/category/' + g6.domesticSlug, '/search']) await check(route + ' shared name/filter/sort/page preserve conditions', async () => {
      await page.goto(web + route);
      await page.locator('#tour-q').fill('G6 Hành trình biển');
      await page.locator('#tour-from').selectOption(g6.secondCityId);
      await page.locator('#tour-price').selectOption('0-999999');
      await page.locator('[data-tour-filter] button[type=submit]').click();
      await page.waitForURL(url => url.searchParams.get('q') === 'G6 Hành trình biển');
      assert.equal(new URL(page.url()).pathname, route);
      await page.locator('button[name=sort][value=price_asc]').click();
      await page.waitForURL(url => url.searchParams.get('sort') === 'price_asc');
      await page.locator('button[name=page][value="2"]').first().click();
      await page.waitForURL(url => url.searchParams.get('page') === '2');
      const query = new URL(page.url()).searchParams;
      assert.equal(query.get('locationFrom'), g6.secondCityId); assert.equal(query.get('price'), '0-999999');
      assert.equal(await page.locator('#tour-q').inputValue(), 'G6 Hành trình biển');
      assert.ok(await page.locator('.inner-list-tour .product-item').count() || (await page.locator('.inner-list-tour').textContent()).includes('G6 Hành trình biển'));
    });
    await check('past departure detail blocks Add', async () => {
      await page.goto(web + '/tour/detail/' + g6.expiredSlug);
      assert.equal(await page.locator('.inner-button-add-cart').isDisabled(), true);
      assert.match(await page.locator('.section-10').textContent(), /quá ngày khởi hành/);
    });
    await check('same tour different origins retain independent rows and quantity updates', async () => {
      await page.goto(web + '/tour/detail/' + g6.tourSlug);
      await page.evaluate(() => localStorage.setItem('cart', '[]'));
      for (const location of [g6.cityId, g6.secondCityId]) {
        await page.goto(web + '/tour/detail/' + g6.tourSlug);
        await page.locator('[location-from]').selectOption(location);
        await page.locator('.inner-button-add-cart').click();
        await page.waitForURL('**/cart');
        await eventual(async () => (await page.locator('[data-cart-feedback]').textContent()).includes('Đã cập nhật'));
      }
      assert.equal(await page.locator('[data-cart-key]').count(), 2);
      await page.locator('[data-cart-quantity=quantityAdult]').nth(1).fill('2');
      await page.locator('[data-cart-quantity=quantityAdult]').nth(1).press('Tab');
      await eventual(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart'))[1].quantityAdult === 2));
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('cart')));
      assert.deepEqual(stored.map(row => row.quantityAdult), [1, 2]);
    });
    await check('price/seat/status changes warn and retain selections, network failure preserves bytes', async () => {
      await Tour.updateOne({ _id: g6.tourId }, { $set: { priceNewAdult: 140000, stockAdult: 1 } });
      await page.reload();
      await eventual(async () => (await page.locator('[cart-list]').textContent()).includes('Giá tour đã thay đổi'));
      assert.match(await page.locator('[cart-list]').textContent(), /Số chỗ còn lại đã thay đổi/);
      await Tour.updateOne({ _id: g6.tourId }, { $set: { status: 'inactive' } });
      await page.reload();
      await eventual(async () => (await page.locator('[cart-list]').textContent()).includes('ngừng hoạt động'));
      assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('cart')))).length, 2);
      const before = await page.evaluate(() => localStorage.getItem('cart'));
      await page.route('**/cart/detail', route => route.abort());
      await page.reload();
      await eventual(async () => !(await page.locator('[data-cart-feedback]').textContent()).includes('Đang cập nhật'));
      assert.equal(await page.evaluate(() => localStorage.getItem('cart')), before);
      await page.unroute('**/cart/detail');
      await Tour.updateOne({ _id: g6.tourId }, { $set: { status: 'active', stockAdult: 12 } });
    });
    await check('guest checkout persists scoped profile, no member claim, and clears only booked cart rows', async () => {
      await page.reload();
      await eventual(() => page.evaluate(() => window.TravelCartUI.isReady()));
      await page.locator('#full-name-input').fill('G6 Khách trình duyệt'); await page.locator('#phone-input').fill('0901234567');
      await page.locator('#order-form button[type=submit]').click();
      await page.waitForURL('**/order/success?*');
      const orderId = new URL(page.url()).searchParams.get('orderId');
      const order = await Order.findById(orderId).lean();
      assert.ok(order.guestCustomerId); assert.equal(order.customerId, undefined);
      assert.equal((await Customer.findById(order.guestCustomerId)).customerKind, 'guest');
      assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('cart')))).length, 0);
      g6.browserGuestId = order.guestCustomerId;
    });
    await check('guest verifies inbox OTP then Admin converts profile and links past orders once', async () => {
      await page.locator('a[href="/account/guest-enrollment"]').click();
      await page.locator('[data-guest-enrollment] [name=email]').fill('g6-browser@g1.example.com'); await page.locator('[data-send-enrollment]').click();
      await eventual(async () => (await page.locator('[data-enrollment-status]').textContent()).includes('Đã gửi'));
      const mailbox = await (await fetch(mock + '/mailbox')).text();
      const otp = mailbox.match(/Mã xác minh của bạn:\s*(\d{6})/)[1];
      await page.locator('[name=otp]').fill(otp); await page.locator('[data-guest-enrollment] button[type=submit]').click();
      await page.locator('[data-enrollment-proof]').waitFor({ state: 'visible' });
      const proof = await page.locator('[data-enrollment-proof]').textContent();
      await page.goto(web + '/admin/user/detail/' + g6.browserGuestId);
      await page.locator('[data-customer-enroll] [name=proof]').fill(proof.trim());
      await Promise.all([page.waitForNavigation(), page.locator('[data-customer-enroll] button[type=submit]').click()]);
      await eventual(async () => (await Customer.findById(g6.browserGuestId)).customerKind === 'member');
      assert.equal(await Order.countDocuments({ guestCustomerId: g6.browserGuestId, customerId: g6.browserGuestId }), 1);
      assert.ok(await page.locator(`a[href="/admin/card/issue?customerId=${g6.browserGuestId}"]`).count());
    });
    await check('Customer form create/edit/delete/trash/restore persists through browser', async () => {
      await page.goto(web + '/admin/user/create');
      await page.locator('[name=fullName]').fill('G6 Hồ sơ thủ công'); await page.locator('[name=phone]').fill('0906666666');
      await page.locator('[data-customer-form] button[type=submit]').click();
      await page.waitForURL('**/admin/user/list');
      console.log('OBSERVED customer created');
      const row = await Customer.findOne({ fullName: 'G6 Hồ sơ thủ công' }).sort({createdAt:-1}).lean(); assert.ok(row);
      await page.goto(web + '/admin/user/edit/' + row._id);
      await page.locator('[name=fullName]').fill('G6 Hồ sơ đã sửa'); await page.locator('[data-customer-form] button[type=submit]').click();
      await page.waitForURL('**/admin/user/detail/*', { timeout: 7000 }).catch(async () => { throw new Error('Customer edit stayed at ' + page.url() + ': ' + await page.locator('[data-customer-status]').textContent()); });
      console.log('OBSERVED customer edited');
      await page.locator('[data-customer-action]').click(); await page.locator('.swal2-confirm').click();
      await page.waitForURL('**/admin/user/list'); assert.equal((await Customer.findById(row._id)).deleted, true);
      console.log('OBSERVED customer deleted');
      await page.goto(web + '/admin/user/trash?keyword=G6%20Hồ%20sơ%20đã%20sửa');
      await Promise.all([page.waitForNavigation(), page.locator('[data-customer-action]').click()]);
      if (await page.locator('.swal2-confirm').isVisible()) await page.locator('.swal2-confirm').click();
      await eventual(async () => (await Customer.findById(row._id)).deleted === false);
    });
    await check('account and role single/bulk restore preserve inactive accounts in persisted DB', async () => {
      const role = await Role.create({ name: 'G6 browser trash role', permissions: [], deleted: true, deletedAt: new Date() });
      const accounts = await Account.create([1, 2].map(index => ({ fullName: 'G6 restore browser ' + index, email: `g6-restore-${index}@g1.example.com`, role: role.id, status: 'active', deleted: true, deletedAt: new Date() })));
      await page.goto(web + '/admin/setting/role/trash?keyword=G6%20browser');
      await page.locator('[data-list-action=undo]').click(); await Promise.all([page.waitForNavigation(), page.locator('.swal2-confirm').click()]);
      await eventual(async () => (await Role.findById(role.id)).deleted === false);
      await page.goto(web + '/admin/setting/account-admin/trash?keyword=G6%20restore%20browser');
      await page.locator('[check-all]').check();
      await page.locator('[data-list-bulk] select').selectOption('undo');
      await page.locator('[data-list-bulk] button').click(); await Promise.all([page.waitForNavigation(), page.locator('.swal2-confirm').click()]);
      await eventual(async () => (await Account.countDocuments({ _id: { $in: accounts.map(row => row._id) }, deleted: false, status: 'inactive' })) === 2);
    });
    await check('My Orders browser filter/page/details and guessed foreign ID denial', async () => {
      const session = await (await fetch(mock + '/fixture-g6-member-session')).json();
      await ctx.addCookies([{ name: 'customerToken', value: session.token, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Strict' }]);
      await page.goto(web + '/order/mine');
      assert.match(await page.locator('main').textContent(), /G6-OWN/);
      await page.locator('[data-list-page-jump]').selectOption('2');
      await page.waitForURL(url => url.searchParams.get('page') === '2');
      await page.locator('#orders-q').fill('G6-OWN'); await page.locator('#orders-status').selectOption('done');
      await page.locator('main button[type=submit]').click(); await page.waitForURL(url => url.searchParams.get('status') === 'done');
      await page.locator('a[href^="/order/mine/"]').first().click();
      assert.match(await page.locator('main').textContent(), /Tour và vé điện tử/);
      assert.match(await page.locator('main').textContent(), /Hoàn tiền/);
      const foreign = await Order.findOne({ customerId: { $ne: g6.customerId }, deleted: false }).lean();
      assert.equal((await page.goto(web + '/order/mine/' + foreign._id)).status(), 404);
    });
    await page.screenshot({ path: path.join(out, 'g6-desktop.png'), fullPage: true });
    await ctx.close();
    for (const viewport of [{ width: 360, height: 800 }, { width: 320, height: 568 }, { width: 844, height: 390 }]) await check('mobile filter reachable ' + viewport.width + 'x' + viewport.height, async () => {
      const mobile = await context(browser, viewport.width); await mobile.page.setViewportSize(viewport);
      await mobile.page.goto(web + '/search?q=G6'); await mobile.page.locator('.inner-filter-mobile').click();
      await mobile.page.locator('[data-tour-filter] a').scrollIntoViewIfNeeded();
      const box = await mobile.page.locator('[data-tour-filter] a').boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= viewport.height);
      await mobile.page.locator('[data-tour-filter] button[type=submit]').focus();
      await mobile.page.keyboard.press('Enter'); await mobile.page.waitForURL(url => url.searchParams.has('stockAdult'));
      await mobile.page.screenshot({ path: path.join(out, `g6-${viewport.width}x${viewport.height}.png`), fullPage: true });
      await mobile.ctx.close();
    });
  } finally { await browser.close(); await mongoose.disconnect(); }
  fs.writeFileSync(path.join(out, 'browser-results.json'), JSON.stringify({ run, checks, failures, pageErrors: errors, sessionScope: 'My Orders browser session injected by fixture mock; auth protocol separately covered by integration' }, null, 2));
  console.log(JSON.stringify({ pass: checks.length, fail: failures.length, pageErrors: errors.length }));
  if (failures.length || errors.length) process.exitCode = 1;
}
main().catch(async error => { console.error(error); await mongoose.disconnect(); process.exitCode = 1; });
