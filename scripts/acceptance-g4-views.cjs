'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.G17_PLAYWRIGHT || 'playwright');

const root = path.resolve(__dirname, '..');
const web = 'http://127.0.0.1:3302';
const mock = 'http://localhost:3303';
const agent = 'http://127.0.0.1:32033';
const password = fs.readFileSync(path.join(root, 'scripts/acceptance-g1-web.cjs'), 'utf8')
  .match(/^const password = '([^']+)';$/m)?.[1];
let check = 'setup';

async function logIn(context, email, destination) {
  const page = await context.newPage();
  await page.goto(web + '/admin/account/login');
  await page.locator('#login-form #email').fill(email + '@g1.example.com');
  await page.locator('#login-form #password').fill(password);
  await page.locator('#login-form button[type=submit]').click();
  await page.waitForURL(web + destination);
  return page;
}

async function bodyHas(page, selector, pattern) {
  try {
    await page.waitForFunction(([query, source]) => new RegExp(source).test(document.querySelector(query)?.textContent || ''),
      [selector, pattern.source], {timeout:8000});
  } catch (error) {
    const actual = await page.locator(selector).first().textContent({timeout:1000}).catch(()=>'');
    throw new Error(`${new URL(page.url()).pathname} ${selector} expected ${pattern}; received ${actual.slice(0, 240)}`, {cause:error});
  }
}

async function main() {
  const { g4: fixture } = await (await fetch(mock + '/fixture-ids')).json();
  assert.equal(fixture.inventoryCount, 202, 'Start a fresh isolated --g4 fixture.');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.G17_CHROMIUM });
  const restrict = context => context.route('**/*', route => {
    const { origin } = new URL(route.request().url());
    return [web, mock, agent].includes(origin) ? route.continue() : route.abort();
  });
  try {
    const context = await browser.newContext({ viewport: { width: 360, height: 900 } });
    await restrict(context);
    const page = await logIn(context, 'admin', '/admin/dashboard');

    check = 'inventory filters, route active, native pagination and return query';
    await page.goto(web + '/admin/card/list');
    const inventory = page.getByRole('navigation', { name: 'Phân trang thẻ' });
    await page.locator('select[name=status]').selectOption('locked');
    await page.waitForURL(url => url.searchParams.get('status') === 'locked');
    await page.locator('input[name=keyword]').fill('G4 Kiem ke');
    await page.locator('input[name=keyword]').press('Enter');
    await page.waitForURL(url => url.searchParams.get('keyword') === 'G4 Kiem ke');
    await inventory.locator('[data-list-page-size]').selectOption('5');
    await page.waitForURL(url => url.searchParams.get('pageSize') === '5');
    assert.equal(await page.locator('tr[data-card-row]').count(), 5);
    await bodyHas(page, '.ca-pagination', /Hiển thị 1 - 5 của 202/);
    await inventory.getByRole('combobox', { name: 'Đến trang' }).selectOption('20');
    await page.waitForURL(url => url.searchParams.get('page') === '20');
    await bodyHas(page, '.ca-pagination', /Hiển thị 96 - 100 của 202/);
    assert.equal(await inventory.getByRole('link').count(), 0);
    await inventory.getByRole('combobox', { name: 'Đến trang' }).selectOption('41');
    await bodyHas(page, '.ca-pagination', /Hiển thị 201 - 202 của 202/);
    await page.locator('tr[data-card-row] a').first().click();
    await page.waitForURL('**/card/detail/**');
    assert.equal(await page.locator('.sider a.active').count(), 1);
    await bodyHas(page, '.ca-page', /Trạng thái PIN chip/);
    await page.locator('.ca-back').click();
    await bodyHas(page, '.ca-pagination', /Trang 41\/41/);
    await page.reload();
    assert.equal(await page.locator('select[name=status]').inputValue(), 'locked');
    await page.goBack();
    await page.waitForURL('**/card/detail/**');
    await page.goForward();
    await bodyHas(page, '.ca-pagination', /Trang 41\/41/);
    for (const requested of ['-5', '0', '9999']) {
      await page.goto(web + '/admin/card/list?status=locked&keyword=G4+Kiem+ke&pageSize=5&page=' + requested);
      await bodyHas(page, '.ca-pagination', requested === '9999' ? /Trang 41\/41/ : /Trang 1\/41/);
    }
    await page.locator('input[name=keyword]').fill('no-card-in-fixture');
    await page.locator('input[name=keyword]').press('Enter');
    await bodyHas(page, '.ca-table', /Không có thẻ phù hợp/);
    await page.getByRole('link', { name: 'Xóa bộ lọc' }).click();
    await page.waitForURL(web + '/admin/card/list');
    assert.equal(await inventory.locator('[data-list-page-size]').inputValue(), '20');
    console.log('PASS inventory filters, keyboard submit, Back/Forward, F5 and active sidebar');

    check = 'refund and independent card log history';
    await page.goto(web + '/admin/order/edit/' + fixture.refundOrderId);
    await bodyHas(page, 'body', /FA00000000000001/);
    await bodyHas(page, 'body', /FA00000000000002/);
    await bodyHas(page, 'body', /hạn mức/);
    await page.goto(web + '/admin/card/detail/' + fixture.currentId);
    await bodyHas(page, '.ca-page', /49\.990\.000/);
    const audit = page.getByRole('navigation', { name: 'Trang nhật ký thẻ' });
    await audit.getByRole('combobox', { name: 'Đến trang' }).selectOption('2');
    await page.waitForURL('**logPage=2#card-logs');
    assert.equal(await page.locator('[data-card-log-row]').count(), 2);
    await page.locator('details.ca-audit-detail summary').first().press('Enter');
    assert.equal(await page.locator('details.ca-audit-detail[open]').count(), 1);
    assert.doesNotMatch(await page.locator('body').textContent(), /G4-AUDIT-FIXTURE-PRIVATE/);
    await page.getByRole('navigation', { name: 'Trang giao dịch' }).getByRole('combobox', { name: 'Đến trang' }).selectOption('2');
    await page.waitForURL(url => url.searchParams.get('txPage') === '2');
    assert.equal(new URL(page.url()).searchParams.get('logPage'), '2');
    assert.equal(new URL(page.url()).searchParams.get('txPage'), '2');
    const pending = page.getByRole('navigation', { name: 'Trang khoản ghi có' });
    await pending.locator('[data-list-page-size]').selectOption('5');
    await page.waitForURL(url => url.searchParams.get('pendingPageSize') === '5');
    assert.equal(new URL(page.url()).searchParams.get('logPage'), '2');
    assert.equal(new URL(page.url()).searchParams.get('txPage'), '2');
    console.log('PASS refund lineage, independent history pages and read-only audit');

    check = 'check-in trip and customer filters';
    await page.goto(web + '/admin/card/checkin');
    assert.ok(await page.locator('[data-checkin-scan]').isVisible());
    assert.ok(await page.locator('[data-checkin-scan]').isDisabled());
    await page.locator('select[name=tourId]').selectOption(fixture.tourId);
    await page.waitForURL(url => url.searchParams.get('tourId') === fixture.tourId);
    await page.locator('input[name=departureDate]').fill(fixture.departureDay);
    await page.waitForURL(url => url.searchParams.get('departureDate') === fixture.departureDay);
    await page.locator('input[name=orderCode]').fill('G4-VESAN');
    await page.locator('input[name=customer]').fill('0900000040');
    await page.locator('input[name=customer]').press('Enter');
    await page.waitForURL(url => url.searchParams.get('customer') === '0900000040');
    assert.equal(await page.locator('[data-checkin-row]').count(), 1);
    await bodyHas(page, '.ca-checkin-metrics', /Số mục vé1Tổng số khách3/);
    assert.ok(await page.locator('[data-checkin-scan]').isEnabled());
    assert.equal(await page.locator('.sider a.active').count(), 1);
    for (const width of [320, 360, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.evaluate(() => {
        const section = document.querySelector('.ca-checkin-lookup');
        const wrap = section.querySelector('.ca-table-wrap');
        const table = wrap.querySelector('table');
        const title = table.querySelector('.ca-checkin-tour');
        return {
          pageWidth: document.documentElement.scrollWidth, sectionWidth: section.clientWidth,
          wrapWidth: wrap.clientWidth, tableWidth: table.offsetWidth, tourWidth: title.offsetWidth,
          scrollable: wrap.scrollWidth > wrap.clientWidth && getComputedStyle(wrap).overflowX === 'auto',
          scannerAbove: document.querySelector('[data-card-checkin]').getBoundingClientRect().bottom <= section.getBoundingClientRect().top
        };
      });
      assert.ok(layout.pageWidth <= width, JSON.stringify({width, ...layout}));
      assert.ok(layout.scannerAbove && layout.wrapWidth === layout.sectionWidth);
      if (width <= 768) assert.ok(layout.scrollable);
      if (width === 1440) assert.ok(layout.tableWidth >= layout.wrapWidth - 1 && layout.tourWidth >= 170);
    }
    console.log('PASS check-in filters and one ticket for three passengers');

    check = 'role-limited direct URLs';
    const restricted = await browser.newContext();
    await restrict(restricted);
    await logIn(restricted, 'g4-log', '/admin/card/log');
    assert.equal((await restricted.request.get(web + '/admin/card/list')).status(), 403);
    const logPage = restricted.pages()[0];
    check = 'role-limited automatic result filter';
    await logPage.locator('select[name=result]').selectOption('fail');
    await logPage.waitForURL(url => url.searchParams.get('result') === 'fail');
    await logPage.locator('input[name=cardId]').fill(fixture.currentId);
    check = 'role-limited card ID Enter search';
    await logPage.locator('input[name=cardId]').press('Enter');
    await logPage.waitForURL(url => url.searchParams.get('cardId') === fixture.currentId);
    assert.equal(await logPage.locator('[data-card-log-row]').count(), 10);
    await bodyHas(logPage, '.ca-pagination', /Hiển thị 1 - 10 của 26/);
    assert.equal(await logPage.locator('.sider a.active').count(), 1);
    console.log('PASS least-privilege log filtering and direct card-list denial');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error('FAIL', check, error.name, error.message.split('\n')[0]);
  process.exitCode = 1;
});
