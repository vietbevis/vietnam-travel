'use strict';
// Run only against the owned --g5 acceptance fixture; providers are mocked.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { chromium } = require(process.env.G17_PLAYWRIGHT || 'C:/Users/asus/AppData/Local/npm-cache/_npx/381cec31605a419a/node_modules/playwright');
const root = path.resolve(__dirname, '..'), web = 'http://127.0.0.1:3302', mock = 'http://localhost:3303';
const runId = process.argv[2], output = path.join(root, '.superpowers/g5-website');
const checks = [], errors = [];
const values = {
  facebookUrl: 'https://facebook.com/g5-fixture', youtubeUrl: 'https://youtube.com/@g5-fixture',
  zaloUrl: 'https://zalo.me/0901234567', tiktokUrl: 'https://www.tiktok.com/@g5-fixture', instagramUrl: 'https://instagram.com/g5-fixture',
  bankAccountName: 'NGUYEN VAN FIXTURE', bankAccountNumber: '001234567890', bankName: 'Ngân hàng kiểm thử G5'
};
async function context(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    const cache = '.superpowers/g5-followup/';
    if (url.href.includes('font-awesome/6.6.0/css/all.min.css')) return route.fulfill({ path: path.join(root, cache, 'fontawesome-6.6.0.css') });
    for (const font of ['fa-solid-900.woff2', 'fa-brands-400.woff2']) if (url.pathname.endsWith('/' + font)) return route.fulfill({ path: path.join(root, cache, font), contentType: 'font/woff2' });
    if ([web, mock, 'http://127.0.0.1:32033'].includes(url.origin)) return route.continue();
    const vendor = ['sweetalert2.all.min.js', 'sweetalert2.min.css'].find(name => url.pathname.endsWith('/' + name));
    return vendor ? route.fulfill({ path: path.join(root, '.superpowers/g17/vendor', vendor) }) : route.abort();
  });
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  return context;
}
async function save(page) {
  const response = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().endsWith('/setting/website-info'));
  await Promise.all([page.waitForNavigation(), page.locator('#setting-website-info-form button[type=submit]').click()]);
  assert.equal((await response).status(), 200);
}
async function main() {
  assert.match(runId || '', /^[a-f0-9]{16}$/);
  const ids = await (await fetch(mock + '/fixture-ids')).json(); assert.equal(ids.g5.runId, runId);
  await mongoose.connect(`mongodb://127.0.0.1:27022/vietnam-travel-g16-acceptance-${runId}?directConnection=true&replicaSet=vtG16Manual`);
  const db = mongoose.connection.db, admin = db.admin();
  const hello = await admin.command({ hello: 1 }), opts = await admin.command({ getCmdLineOpts: 1 });
  assert.equal(hello.me, '127.0.0.1:27022'); assert.equal(hello.setName, 'vtG16Manual');
  assert.equal(path.resolve(opts.parsed.storage.dbPath), path.join(root, '.superpowers/g16-manual', runId, 'db'));
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.G17_CHROMIUM || 'C:/Users/asus/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe' });
  try {
    for (const width of [360, 1440]) {
      const ac = await context(browser, width), gc = await context(browser, width);
      const page = await ac.newPage(), guest = await gc.newPage();
      await page.goto(web + '/admin/account/login'); await page.locator('#email').fill('admin@g1.example.com'); await page.locator('#password').fill('G16Fixture-2026!');
      await Promise.all([page.waitForURL(url => !url.pathname.startsWith('/admin/account/')), page.locator('#login-form button[type=submit]').click()]);
      await page.goto(web + '/admin/setting/website-info');
      for (const [key, value] of Object.entries(values)) await page.locator('#' + key).fill(value);
      await page.locator('#bankQr').setInputFiles(path.join(root, 'public/admin/assets/images/avatar.jpg'));
      await save(page);
      const row = await db.collection('setting-website-info').findOne({});
      for (const [key, value] of Object.entries(values)) assert.equal(row[key], value);
      assert.ok(row.bankQr.startsWith(mock + '/images/'));
      await page.screenshot({ path: path.join(output, `admin-${width}.png`), fullPage: true });
      checks.push(`${width}: Admin save+upload persisted`);
      await guest.goto(web + '/');
      assert.equal(await guest.locator('.box-contact li').count(), 5);
      for (const [name, key] of [['Facebook', 'facebookUrl'], ['YouTube', 'youtubeUrl'], ['Zalo', 'zaloUrl'], ['TikTok', 'tiktokUrl'], ['Instagram', 'instagramUrl']]) {
        const link = guest.locator('.box-contact').getByRole('link', { name, exact: true }); assert.equal(await link.getAttribute('href'), values[key]);
        assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
      }
      await guest.evaluate(() => document.fonts.ready);
      assert.equal(await guest.locator('.box-contact .social-zalo').evaluate(img => img.complete && img.naturalWidth > 0), true);
      assert.equal(await guest.locator('.box-contact .fa-tiktok').evaluate(node => getComputedStyle(node).fontFamily.includes('Font Awesome 6 Brands')), true);
      await guest.locator('.box-contact a').first().focus(); await guest.keyboard.press('Tab');
      assert.equal(await guest.locator(':focus').getAttribute('aria-label'), 'YouTube');
      checks.push(`${width}: five social links+brand assets+keyboard`);
      await guest.evaluate(ids => localStorage.setItem('cart', JSON.stringify([{ tourId: ids.tourId, locationFrom: ids.cityId, quantityAdult: 1, quantityChildren: 0, quantityBaby: 0, checked: true }])), ids);
      await guest.goto(web + '/cart'); await guest.locator('[cart-list] .inner-tour-item').waitFor();
      await guest.locator('#methodBank').check(); await guest.locator('.inner-info-bank.active').waitFor();
      assert.equal(await guest.locator('input[value=momo]').count(), 0);
      assert.ok((await guest.locator('[data-bank-transfer]').textContent()).includes(values.bankAccountNumber));
      await guest.waitForFunction(() => document.querySelector('.bank-transfer-qr')?.naturalWidth > 0);
      await guest.screenshot({ path: path.join(output, `cart-${width}.png`), fullPage: true });
      await guest.locator('#full-name-input').fill('Khách hàng chuyển khoản G5'); await guest.locator('#phone-input').fill('0901234567');
      await Promise.all([guest.waitForURL(url => url.pathname === '/order/success'), guest.locator('#order-form button[type=submit]').click()]);
      const orderId = new URL(guest.url()).searchParams.get('orderId');
      const order = await db.collection('orders').findOne({ _id: new mongoose.Types.ObjectId(orderId) });
      assert.equal(order.paymentMethod, 'bank'); assert.equal(order.paymentStatus, 'unpaid');
      assert.ok((await guest.locator('[data-bank-transfer]').textContent()).includes(order.orderCode));
      assert.ok((await guest.locator('[data-bank-transfer]').textContent()).includes(order.total.toLocaleString('vi-VN')));
      await guest.screenshot({ path: path.join(output, `order-${width}.png`), fullPage: true });
      const foreign = await ac.request.get(web + '/order/success?orderId=' + orderId, { maxRedirects: 0 }); assert.equal(foreign.status(), 302);
      checks.push(`${width}: bank checkout+owned code/amount+unpaid+ownership`);
      await page.goto(web + '/admin/order/edit/' + orderId);
      assert.equal(await page.locator('#paymentMethod option[value=momo]').count(), 0);
      assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await ac.close(); await gc.close();
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ runId, checks, pageErrors: errors, providers: 'mocked; native image input fallback; Chromium responsive emulation' }, null, 2));
    fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify({ runId, checks, errors }, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => mongoose.disconnect());
