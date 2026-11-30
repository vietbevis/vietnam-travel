'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { chromium } = require(process.env.G17_PLAYWRIGHT || 'C:/Users/asus/AppData/Local/npm-cache/_npx/381cec31605a419a/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const web = 'http://127.0.0.1:3302', mock = 'http://localhost:3303', agent = 'http://127.0.0.1:32033';
const runId = process.argv[2];
const output = path.join(root, '.superpowers', 'g5');
const password = fs.readFileSync(path.join(root, 'scripts/acceptance-g1-web.cjs'), 'utf8').match(/^const password = '([^']+)';$/m)[1];
const failures = [], checks = [], pageErrors = [];
const scenarioId = Date.now().toString(36);
const vendors = new Map([
  ['sweetalert2.all.min.js', '.superpowers/g17/vendor/sweetalert2.all.min.js'], ['sweetalert2.min.css', '.superpowers/g17/vendor/sweetalert2.min.css'],
  ['chart.js', '.superpowers/g17/vendor/chart.js'], ['swiper-bundle.min.js', '.superpowers/g17/vendor/swiper-bundle.min.js'], ['swiper-bundle.min.css', '.superpowers/g17/vendor/swiper-bundle.min.css']
]);
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
async function eventually(condition, label, timeout = 8000) {
  const end = Date.now() + timeout;
  do { if (await condition()) return; await pause(100); } while (Date.now() < end);
  throw new Error(label || 'Timed out waiting for fixture state.');
}
async function check(name, action) {
  if (process.env.G5_ONLY && !name.includes(process.env.G5_ONLY)) return;
  try { await action(); checks.push(name); console.log('PASS', name); }
  catch (error) { failures.push({ name, error: error.message.split('\n').slice(0, 4).join(' ') }); console.error('FAIL', name, error.message.split('\n')[0]); }
}
async function guardedConnect(ids) {
  assert.match(runId || '', /^[a-f0-9]{16}$/);
  assert.equal(ids.g5?.runId, runId);
  const uri = `mongodb://127.0.0.1:27022/vietnam-travel-g16-acceptance-${runId}?directConnection=true&replicaSet=vtG16Manual`;
  await mongoose.connect(uri, { autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 2000 });
  const admin = mongoose.connection.db.admin();
  const hello = await admin.command({ hello: 1 }), options = await admin.command({ getCmdLineOpts: 1 });
  assert.equal(hello.me, '127.0.0.1:27022'); assert.equal(hello.setName, 'vtG16Manual'); assert.equal(hello.isWritablePrimary, true);
  assert.equal(path.resolve(options.parsed?.storage?.dbPath || ''), path.join(root, '.superpowers', 'g16-manual', runId, 'db'));
}
async function contextFor(browser, width, email = 'admin') {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.addInitScript(() => {
    const NativeSocket = window.WebSocket;
    window.__g5Sockets = [];
    window.WebSocket = class extends NativeSocket {
      constructor(...args) { super(...args); window.__g5Sockets.push(this); }
    };
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if ([web, mock, agent].includes(url.origin)) return route.continue();
    const asset = vendors.get(url.pathname.split('/').at(-1));
    return asset ? route.fulfill({ path: path.join(root, asset) }) : route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => pageErrors.push({ route: new URL(page.url()).pathname, error: error.message }));
  if (email) {
    await page.goto(web + '/admin/account/login');
    await page.locator('#email').fill(email + '@g1.example.com');
    await page.locator('#password').fill(password);
    await page.locator('#login-form button[type=submit]').click();
    await page.waitForURL(url => !url.pathname.startsWith('/admin/account/'));
  }
  return { context, page };
}
async function search(page, url, keyword) {
  await page.goto(web + url);
  await page.locator('input[name=keyword]').fill(keyword);
  await page.locator('input[name=keyword]').press('Enter');
  await page.waitForURL(url => url.searchParams.get('keyword') === keyword);
}
async function confirm(page, action, accept = true, reload = true) {
  await action();
  await page.locator('.swal2-popup').waitFor();
  if (!accept) { await page.locator('.swal2-cancel').click(); return; }
  if (reload) await Promise.all([page.waitForNavigation(), page.locator('.swal2-confirm').click()]);
  else await page.locator('.swal2-confirm').click();
}
async function syntheticNotice(ids, suffix, message) {
  const notices = require('../helpers/admin-notification.helper');
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(() => notices.record({ key: `g5-browser:${runId}:${suffix}`, type: 'order-new', resourceType: 'order', resourceId: ids.g5.orderId, permissions: ['order-view'], message }, session));
  } finally { await session.endSession(); }
  // Source is deliberately synthetic. The fixture website worker must deliver
  // it: draining from this runner would consume its signal on a different bus.
}

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const ids = await (await fetch(mock + '/fixture-ids')).json();
  await guardedConnect(ids);
  const db = mongoose.connection.db;
  const browser = await chromium.launch({ headless: true, executablePath: process.env.G17_CHROMIUM || 'C:/Users/asus/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe' });
  try {
    for (const width of [360, 1440]) {
      const { context, page } = await contextFor(browser, width);
      const publicSession = await contextFor(browser, width, null);
      const customer = publicSession.page;
      await check(`${width} Client contact register/case duplicate and persisted canonical email`, async () => {
        await customer.goto(web + '/');
        const value = `G5-BROWSER-${width}@G5.EXAMPLE`;
        await customer.locator('#email-input').fill(value);
        await Promise.all([customer.waitForNavigation(), customer.locator('#email-form button').click()]);
        const canonical = value.toLowerCase();
        assert.equal(await db.collection('contacts').countDocuments({ emailKey: canonical, deleted: false }), 1);
        await customer.locator('#email-input').fill(canonical);
        const response = customer.waitForResponse(r => r.url().endsWith('/contact/create'));
        await customer.locator('#email-form button').click();
        assert.equal((await response).status(), 409);
        await customer.locator('.swal2-popup').waitFor();
        await customer.locator('.swal2-confirm').click();
        assert.equal(await db.collection('contacts').countDocuments({ emailKey: canonical }), 1);
      });
      await check(`${width} Contact literal search/date/page and cancel/single/bulk delete persist`, async () => {
        await search(page, '/admin/contact/list', 'g5-contact-');
        await page.locator('[page-size]').selectOption('5');
        await page.waitForURL(url => url.searchParams.get('pageSize') === '5');
        assert.equal(await page.locator('tbody [data-list-check]').count(), 5);
        await page.locator('[pagination]').selectOption('2');
        await page.waitForURL(url => url.searchParams.get('page') === '2');
        await page.locator('input[name=startDate]').fill('2026-11-05');
        await page.waitForURL(url => url.searchParams.get('startDate') === '2026-11-05');
        assert.equal(new URL(page.url()).searchParams.get('page'), null);
        await page.locator('input[name=endDate]').fill('2026-11-25');
        await page.waitForURL(url => url.searchParams.get('endDate') === '2026-11-25');
        const first = page.locator('[data-list-action=delete]').first();
        const id = (await first.getAttribute('data-api')).split('/').at(-1);
        const count = await db.collection('contacts').countDocuments({ deleted: false });
        await confirm(page, () => first.click(), false);
        assert.equal(await db.collection('contacts').countDocuments({ deleted: false }), count);
        await confirm(page, () => first.click());
        assert.equal((await db.collection('contacts').findOne({ _id: new mongoose.Types.ObjectId(id) })).deleted, true);
        const selected = await page.locator('[data-list-check]').evaluateAll(nodes => nodes.map(node => node.getAttribute('check-item')));
        await page.locator('[data-list-check-all]').check();
        await page.locator('[data-list-bulk] select').selectOption('delete');
        await confirm(page, () => page.locator('[data-list-bulk] button').click(), false);
        assert.equal(await db.collection('contacts').countDocuments({ _id: { $in: selected.map(value => new mongoose.Types.ObjectId(value)) }, deleted: false }), selected.length);
        await confirm(page, () => page.locator('[data-list-bulk] button').click());
        assert.equal(await db.collection('contacts').countDocuments({ _id: { $in: selected.map(value => new mongoose.Types.ObjectId(value)) }, deleted: true }), selected.length);
      });
      await check(`${width} Staff role/position/status/card filters and metadata`, async () => {
        await search(page, '/admin/setting/account-admin/list', 'G5 Staff');
        await page.locator('select[name=role]').selectOption(ids.g5.staffRoleId);
        await page.waitForURL(url => url.searchParams.get('role') === ids.g5.staffRoleId);
        await page.locator('select[name=positionCompany]').selectOption('G5 Điều hành');
        await page.waitForURL(url => url.searchParams.get('positionCompany') === 'G5 Điều hành');
        assert.equal(await page.locator('tbody tr').count(), 2);
        await page.locator('select[name=status]').selectOption('initial');
        await page.waitForURL(url => url.searchParams.get('status') === 'initial');
        assert.match(await page.locator('tbody').textContent(), /G5 Staff Pending/);
        await page.goto(web + '/admin/setting/account-admin/list?cardState=active&keyword=G5');
        assert.match(await page.locator('tbody').textContent(), new RegExp(ids.g5.staffCardId));
        assert.ok(await page.locator(`a[href="/admin/card/detail/${ids.g5.staffCardId}"]`).count());
      });
      await check(`${width} Staff quick status, create/edit/delete and current-card deletion guard`, async () => {
        await search(page, '/admin/setting/account-admin/list', 'g5-active@');
        const before = await db.collection('accounts-admin').findOne({ _id: new mongoose.Types.ObjectId(ids.g5.activeId) });
        await confirm(page, () => page.locator('[data-list-action]').first().click());
        const changed = await db.collection('accounts-admin').findOne({ _id: before._id });
        assert.notEqual(changed.status, before.status);
        await page.goto(web + '/admin/setting/account-admin/create');
        await page.locator('#fullName').fill(`G5 Browser Staff ${width}`);
        await page.locator('#email').fill(`g5-created-${width}@g1.example.com`);
        await page.locator('#phone').fill('0912345678');
        await page.locator('#role').selectOption(ids.g5.staffRoleId);
        await page.locator('#positionCompany').fill('G5 Browser');
        await page.locator('#status').selectOption('active');
        await page.locator('#password').fill(password);
        await page.locator('.section-8 form button[type=submit]').click();
        await page.waitForURL('**/setting/account-admin/list');
        const created = await db.collection('accounts-admin').findOne({ email: `g5-created-${width}@g1.example.com` });
        assert.ok(created);
        await page.goto(web + '/admin/setting/account-admin/edit/' + created._id);
        await page.locator('#fullName').fill(`G5 Browser Updated ${width}`);
        await Promise.all([page.waitForNavigation(), page.locator('.section-8 form button[type=submit]').click()]);
        assert.equal((await db.collection('accounts-admin').findOne({ _id: created._id })).fullName, `G5 Browser Updated ${width}`);
        await search(page, '/admin/setting/account-admin/list', `g5-created-${width}@`);
        await confirm(page, () => page.locator('[data-list-action=delete]').click());
        assert.equal((await db.collection('accounts-admin').findOne({ _id: created._id })).deleted, true);
        await search(page, '/admin/setting/account-admin/list', 'g5-card@');
        await confirm(page, () => page.locator('[data-list-action=delete]').click(), true, false);
        await page.locator('.swal2-popup').filter({ hasText: /thẻ|thu hồi/ }).waitFor();
        assert.equal((await db.collection('accounts-admin').findOne({ _id: new mongoose.Types.ObjectId(ids.g5.cardAccountId) })).deleted, false);
        await page.locator('.swal2-confirm').click();
      });
      await check(`${width} Role count/in-use guard plus create/edit/delete`, async () => {
        await search(page, '/admin/setting/role/list', 'G5 Staff in use');
        assert.match(await page.locator('tbody tr').textContent(), /4/);
        await confirm(page, () => page.locator('[data-list-action=delete]').click(), true, false);
        await page.locator('.swal2-popup').filter({ hasText: /tài khoản|nhân viên|sử dụng/ }).waitFor();
        await page.locator('.swal2-confirm').click();
        assert.equal((await db.collection('roles').findOne({ _id: new mongoose.Types.ObjectId(ids.g5.staffRoleId) })).deleted, false);
        await page.goto(web + '/admin/setting/role/create');
        await page.locator('#name').fill(`G5 Browser Role ${width}`);
        await page.locator('#description').fill('G5 browser fixture role');
        await page.locator('label[for=grant-contact-view]').click();
        assert.equal(await page.locator('#grant-contact-view').isChecked(), true);
        await page.locator('.section-8 form button[type=submit]').click();
        await page.waitForURL('**/setting/role/list');
        const role = await db.collection('roles').findOne({ name: `G5 Browser Role ${width}` }); assert.ok(role);
        await page.goto(web + '/admin/setting/role/edit/' + role._id);
        await page.locator('#description').fill('G5 changed description');
        await Promise.all([page.waitForNavigation(), page.locator('.section-8 form button[type=submit]').click()]);
        assert.equal((await db.collection('roles').findOne({ _id: role._id })).description, 'G5 changed description');
        await search(page, '/admin/setting/role/list', `G5 Browser Role ${width}`);
        await confirm(page, () => page.locator('[data-list-action=delete]').click());
        assert.equal((await db.collection('roles').findOne({ _id: role._id })).deleted, true);
      });
      await check(`${width} Profile readonly contract and actual name/phone update reflected in header`, async () => {
        await page.goto(web + '/admin/profile/edit');
        for (const id of ['email', 'positionCompany', 'role', 'account-status', 'card-required']) assert.equal(await page.locator('#' + id).getAttribute('readonly'), '');
        await page.locator('#fullName').fill(`G5 Browser Admin ${width}`);
        await page.locator('#phone').fill('0912345678');
        await Promise.all([page.waitForNavigation(), page.locator('.section-8 form button[type=submit]').click()]);
        assert.match(await page.locator('.header .inner-name').textContent(), new RegExp(String(width)));
        assert.equal((await db.collection('accounts-admin').findOne({ _id: new mongoose.Types.ObjectId(ids.g5.actorId) })).phone, '0912345678');
      });
      await check(`${width} Settings six fields update Admin/Auth/Client; image provider mocked`, async () => {
        await page.goto(web + '/admin/setting/website-info');
        const name = `G5 Browser Travel ${width}`;
        await page.locator('#websiteName').fill(name); await page.locator('#phone').fill('0901234567');
        await page.locator('#email').fill('contact@g5.example'); await page.locator('#address').fill(`G5 địa chỉ fixture ${width}`);
        await page.locator('#logo').setInputFiles(path.join(root, 'public/admin/assets/images/avatar.jpg'));
        await page.locator('#favicon').setInputFiles(path.join(root, 'public/admin/assets/images/avatar.jpg'));
        await Promise.all([page.waitForNavigation(), page.locator('.section-8 form button[type=submit]').click()]);
        const setting = await db.collection('setting-website-info').findOne({});
        assert.equal(setting.websiteName, name); assert.ok(setting.logo.startsWith(mock + '/images/')); assert.ok(setting.favicon.startsWith(mock + '/images/'));
        assert.match(await page.title(), new RegExp(name));
        assert.equal(await page.locator('link[rel=icon]').getAttribute('href'), setting.favicon);
        assert.equal(await page.locator('.header .inner-logo img').getAttribute('src'), setting.logo);
        await customer.goto(web + '/admin/account/login'); assert.match(await customer.title(), new RegExp(name));
        assert.equal(await customer.locator('.account-website-brand img').getAttribute('src'), setting.logo);
        await customer.goto(web + '/'); assert.match(await customer.title(), new RegExp(name));
        for (const value of [setting.phone, setting.email, setting.address]) assert.ok((await customer.locator('body').textContent()).includes(value));
        assert.match(await customer.locator('.inner-copyright').textContent(), new RegExp(name));
        await page.goto(web + '/admin/setting/website-info');
        await page.locator('.inner-upload-image').filter({ has: page.locator('#favicon') }).getByRole('button', { name: 'Bỏ ảnh này' }).click();
        await Promise.all([page.waitForNavigation(), page.locator('.section-8 form button[type=submit]').click()]);
        assert.equal(await page.locator('link[rel=icon]').count(), 0);
        await page.screenshot({ path: path.join(output, `settings-${width}.png`) });
      });
      await check(`${width} Notifications stored offline/read-one/read-all/keyboard/reconnect/cross-account`, async () => {
        console.log('STEP notification', width, 'initial connect');
        await page.goto(web + '/admin/notification/list');
        await page.waitForFunction(() => document.querySelector('[data-notification-connection]')?.textContent.includes('Đã kết nối'));
        await page.locator('[data-notification-toggle]').press('ArrowDown');
        assert.equal(await page.locator('[data-notification-panel]').isVisible(), true);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('[data-notification-toggle]').evaluate(node => node === document.activeElement), true);
        const message = `G5 Browser Notification ${width} ${scenarioId}`;
        console.log('STEP notification', width, 'live delivery');
        await syntheticNotice(ids, `${width}-read-${scenarioId}`, message);
        await page.waitForFunction(value => document.querySelector('[data-notification-preview]')?.textContent.includes(value), message);
        await page.locator('[data-notification-toggle]').click();
        const target = page.locator('[data-notification-preview] a').filter({ hasText: message });
        const noticeId = await target.getAttribute('data-notification-open');
        const failRead = async route => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'error', message: 'G5 injected read acknowledgement failure' }) });
        await context.route('**/admin/notification/read/' + noticeId, failRead);
        await target.click();
        await page.waitForFunction(() => document.querySelector('[data-notification-status]')?.textContent.includes('G5 injected read acknowledgement failure'));
        assert.equal(new URL(page.url()).pathname, '/admin/notification/list');
        assert.equal((await db.collection('admin-notifications').findOne({ _id: new mongoose.Types.ObjectId(noticeId) })).readAt, null);
        await context.unroute('**/admin/notification/read/' + noticeId, failRead);
        await target.click(); await page.waitForURL('**/order/edit/' + ids.g5.orderId);
        assert.ok((await db.collection('admin-notifications').findOne({ _id: new mongoose.Types.ObjectId(noticeId) })).readAt);
        const viewer = await contextFor(browser, width, 'g5-view');
        const denied = await viewer.context.request.patch(web + '/admin/notification/read/' + noticeId, { data: {} });
        assert.equal(denied.status(), 404);
        await viewer.context.close();
        console.log('STEP notification', width, 'read all snapshot');
        const baselineMessage = `G5 read all baseline ${width} ${scenarioId}`;
        await syntheticNotice(ids, `${width}-readall-${scenarioId}`, baselineMessage);
        await page.waitForFunction(value => document.querySelector('[data-notification-preview]')?.textContent.includes(value), baselineMessage);
        await page.goto(web + '/admin/notification/list');
        await page.waitForFunction(() => !document.querySelector('[data-notification-page] [data-notification-read-all]')?.disabled);
        await context.route('**/admin/notification/read-all', async route => {
          await syntheticNotice(ids, `${width}-later-${scenarioId}`, `G5 after watermark ${width}`);
          await route.continue();
        }, { times: 1 });
        const readAllAck = page.waitForResponse(response => response.url().endsWith('/admin/notification/read-all') && response.request().method() === 'PATCH');
        await page.locator('[data-notification-page] [data-notification-read-all]').click();
        assert.equal((await readAllAck).status(), 200);
        await eventually(() => db.collection('admin-notifications').countDocuments({ recipientId: ids.g5.actorId, readAt: null }).then(count => count === 1), 'read all did not preserve later notification');
        await page.waitForFunction(value => document.querySelector('[data-notification-preview]')?.textContent.includes(value), `G5 after watermark ${width}`);
        console.log('STEP notification', width, 'offline then reconnect');
        const socketCount = await page.evaluate(() => { const sockets = window.__g5Sockets.filter(socket => socket.readyState === 1); sockets.forEach(socket => socket.close()); return sockets.length; });
        assert.ok(socketCount, 'Socket.IO must have a live native WebSocket transport.');
        await context.setOffline(true);
        await page.waitForFunction(() => document.querySelector('[data-notification-connection]')?.textContent.includes('Mất kết nối'));
        await syntheticNotice(ids, `${width}-offline-${scenarioId}`, `G5 Offline Reconnect ${width} ${scenarioId}`);
        await context.setOffline(false);
        await page.waitForFunction(value => document.querySelector('[data-notification-preview]')?.textContent.includes(value), `G5 Offline Reconnect ${width} ${scenarioId}`, { timeout: 15000 });
        await page.waitForFunction(() => document.querySelector('[data-notification-connection]')?.textContent.includes('Đã kết nối'));
        await page.waitForFunction(() => document.querySelector('[data-notification-count]')?.textContent === '2');
        await page.locator('[data-notification-toggle]').click();
        await page.screenshot({ path: path.join(output, `notifications-${width}.png`) });
      });
      await context.close(); await publicSession.context.close();
    }
    await check('Missing settings renders safe Admin/Auth/Client fallbacks without broken logo/favicon', async () => {
      const saved = await db.collection('setting-website-info').findOne({});
      assert.ok(saved);
      const admin = await contextFor(browser, 360), publicSession = await contextFor(browser, 360, null);
      try {
        await db.collection('setting-website-info').deleteOne({ _id: saved._id });
        for (const [target, url] of [[admin.page, '/admin/dashboard'], [publicSession.page, '/admin/account/login'], [publicSession.page, '/']]) {
          const response = await target.goto(web + url); assert.equal(response.status(), 200);
          assert.equal(await target.locator('link[rel=icon]').count(), 0);
          assert.equal(await target.locator('.inner-logo img, .account-website-brand img').count(), 0);
          assert.doesNotMatch(await target.title(), /G5 Browser Travel/);
        }
      } finally {
        await db.collection('setting-website-info').insertOne(saved);
        await admin.context.close(); await publicSession.context.close();
      }
    });
    await check('View-only and zero-permission direct URLs/actions stay denied', async () => {
      const viewer = await contextFor(browser, 360, 'g5-view');
      await viewer.page.goto(web + '/admin/contact/list');
      assert.equal(await viewer.page.locator('[data-list-action=delete], [data-list-bulk]').count(), 0);
      const contact = await db.collection('contacts').findOne({ deleted: false });
      assert.equal((await viewer.context.request.patch(web + '/admin/contact/delete/' + contact._id)).status(), 403);
      assert.equal((await viewer.context.request.get(web + '/admin/setting/account-admin/create')).status(), 403);
      await viewer.page.goto(web + '/admin/setting/website-info');
      assert.equal(await viewer.page.locator('#setting-website-info-form button[type=submit]').count(), 0);
      await viewer.context.close();
      const none = await contextFor(browser, 360, 'g5-none');
      assert.equal(await none.page.locator('[data-notification-toggle]').count(), 0);
      assert.equal((await none.context.request.get(web + '/admin/notification/count')).status(), 403);
      assert.equal((await none.context.request.get(web + '/admin/contact/list')).status(), 403);
      await none.context.close();
    });
  } finally { await browser.close(); await mongoose.disconnect(); }
  const report = { runId, checks, failures, pageErrors, mocked: ['CDN asset transport from cached SweetAlert/Swiper/Chart; other external CDN requests aborted', 'Cloudinary form image storage', 'SMTP/gateways', 'notification source records and missing-settings fixture setup are explicitly synthetic', 'one HTTP read-acknowledgement failure injected to verify real browser error behavior'], physicalDevice: 'NOT_RUN' };
  fs.writeFileSync(path.join(output, 'browser-actions.json'), JSON.stringify(report, null, 2));
  console.log('ACTION GROUPS', checks.length, 'PASS', failures.length, 'FAIL', 'PAGE ERRORS', pageErrors.length);
  if (failures.length || pageErrors.length) process.exitCode = 1;
}
main().catch(async error => { console.error('FATAL', error.message); await mongoose.disconnect(); process.exitCode = 1; });
