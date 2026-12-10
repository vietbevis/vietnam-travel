'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { chromium } = require(process.env.G17_PLAYWRIGHT || 'C:/Users/asus/AppData/Local/npm-cache/_npx/381cec31605a419a/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const web = 'http://127.0.0.1:3302', mock = 'http://localhost:3303';
const run = process.argv[2], baseline = process.argv.includes('--baseline');
const out = path.join(root, '.superpowers/g6-admin-ui', baseline ? 'before' : 'after');
const checks = [], failures = [], errors = [];
const routes = ['user/list', 'user/trash', 'setting/list', 'setting/account-admin/list', 'setting/role/list', 'setting/account-admin/trash', 'setting/role/trash'];
const password = fs.readFileSync(path.join(root, 'scripts/acceptance-g1-web.cjs'), 'utf8').match(/^const password = '([^']+)';$/m)[1];
const Customer = require('../models/customer.model');
const Account = require('../models/account-admin.model');
const Role = require('../models/role.model');
async function seed() {
  const marker = 'UI G6 ' + Date.now();
  const role = await Role.create({ name: marker + ' staff', permissions: [], deleted: false });
  const deletedRoles = await Role.create(Array.from({ length: 13 }, (_, n) => ({ name: marker + ' role ' + n, description: 'Nhóm quyền kiểm tra giao diện', permissions: [], deleted: true, deletedAt: new Date() })));
  const customers = await Customer.create(Array.from({ length: 14 }, (_, n) => ({ fullName: marker + ' khách ' + n, email: `ui-${Date.now()}-${n}@g1.example.com`, phone:'0901234567', customerKind:'guest', source:'admin', deleted:n < 13, ...(n < 13 ? {deletedAt:new Date()} : {}) })));
  const accounts = await Account.create(Array.from({ length: 14 }, (_, n) => ({ fullName: marker + ' admin ' + n, email:`ui-admin-${Date.now()}-${n}@g1.example.com`, role:role.id, status:'inactive', deleted:n < 13, ...(n < 13 ? {deletedAt:new Date()} : {}) })));
  const trashOnly = await Role.create({ name: marker + ' trash only', permissions:['account-admin-trash','role-trash'] });
  const reader = await Account.create({ fullName:'UI Trash reader', email:`ui-reader-${Date.now()}@g1.example.com`, role:trashOnly.id, status:'active', password:await require('bcryptjs').hash(password, 10) });
  return { marker, role, deletedRoles, customers, accounts, reader };
}
async function check(name, work) {
  try { await work(); checks.push(name); console.log('PASS', name); }
  catch (error) { failures.push({ name, error: error.message }); console.error('FAIL', name, error.message.split('\n')[0]); }
}
async function guard() {
  assert.match(run || '', /^[a-f0-9]{16}$/);
  const ids = await (await fetch(mock + '/fixture-ids')).json();
  assert.equal(ids.g6?.runId, run);
  await mongoose.connect(`mongodb://127.0.0.1:27022/vietnam-travel-g16-acceptance-${run}?directConnection=true&replicaSet=vtG16Manual`, { autoIndex: false, autoCreate: false });
  const admin = mongoose.connection.db.admin();
  const hello = await admin.command({ hello: 1 }), opts = await admin.command({ getCmdLineOpts: 1 });
  assert.equal(hello.me, '127.0.0.1:27022'); assert.equal(hello.setName, 'vtG16Manual'); assert.equal(hello.isWritablePrimary, true);
  assert.equal(path.resolve(opts.parsed.storage.dbPath), path.join(root, '.superpowers/g16-manual', run, 'db'));
}
async function context(browser, width, email = 'admin@g1.example.com') {
  const ctx = await browser.newContext({ viewport: { width, height: 960 } });
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    if ([web, mock].includes(url.origin)) return route.continue();
    const localName = url.hostname === 'fonts.googleapis.com' ? 'nunito.css' : url.pathname.endsWith('/css/all.min.css') ? 'fontawesome.css' : url.pathname.split('/').at(-1);
    const localAsset = path.join(root, '.superpowers/g6-admin-ui/vendor', localName);
    if (fs.existsSync(localAsset) && fs.statSync(localAsset).isFile()) return route.fulfill({ path: localAsset });
    const file = path.join(root, '.superpowers/g17/vendor', url.pathname.split('/').at(-1));
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
    return route.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push({ url: page.url(), message: e.message }));
  await page.goto(web + '/admin/account/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.locator('#login-form button[type=submit]').click();
  await page.waitForURL(url => !url.pathname.startsWith('/admin/account/'));
  return { ctx, page };
}
async function visuals(page, width, pages = routes) {
  for (const route of pages) {
    await page.goto(web + '/admin/' + route);
    await page.evaluate(() => document.fonts.ready);
    await check(`${width} ${route} icon font loaded`, async () => assert.ok(await page.evaluate(() => document.fonts.check('900 16px "Font Awesome 6 Free"'))));
    await page.screenshot({ path: path.join(out, route.replaceAll('/', '-') + '-' + width + '.png'), fullPage: true });
    await check(`${width} ${route} contained layout`, async () => {
      const dimensions = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: innerWidth }));
      assert.ok(dimensions.page <= dimensions.viewport + 1, JSON.stringify(dimensions));
      const controls = page.locator('.section-5 .inner-wrap > *');
      const rects = await controls.evaluateAll(items => items.map(item => { const r = item.getBoundingClientRect(); return { x:r.x, y:r.y, right:r.right, bottom:r.bottom }; }));
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        assert.ok(a.right <= b.x + 1 || b.right <= a.x + 1 || a.bottom <= b.y + 1 || b.bottom <= a.y + 1, 'overlapping toolbar controls');
      }
      const reset = page.locator('.section-5 .inner-reset');
      if (await reset.count()) {
        const wrapper = await reset.evaluate(node => node.parentElement.classList.contains('inner-change-status'));
        assert.ok(wrapper, 'reset missing the existing alignment wrapper');
        const rect = await reset.boundingBox(), search = await page.locator('.section-5 .inner-search').boundingBox();
        if (Math.abs(rect.y - search.y) < 10) assert.ok(Math.abs(rect.y + rect.height / 2 - search.y - search.height / 2) <= 2, 'reset not vertically centered');
      }
    });
    if (route === 'user/list') {
      const table = page.locator('.customer-list-table');
      await table.evaluate(node => { node.scrollLeft = node.scrollWidth; });
      await page.screenshot({ path: path.join(out, 'user-list-actions-' + width + '.png'), fullPage: true });
      await check(`${width} customer icon actions stay in one row`, async () => {
        const actions = page.locator('tbody .inner-buttons').first();
        const boxes = await actions.locator('a,button').evaluateAll(items => items.map(item => ({y:item.getBoundingClientRect().y, title:item.title, icon:!!item.querySelector('i')})));
        assert.equal(boxes.length,3);
        assert.ok(boxes.every(item => item.y === boxes[0].y && item.title && item.icon));
      });
    }
  }
}
async function interactions(page, fixture) {
  await check('customer create/detail/edit/delete icon flows persist',async () => {
    const name = 'UI mới ' + Date.now();
    await page.goto(web + '/admin/user/list');
    await page.locator('.inner-button-create a').click();
    await page.waitForURL('**/user/create');
    await page.locator('[name=fullName]').fill(name);
    await page.locator('[name=phone]').fill('0901234567');
    await page.locator('[data-customer-form] button[type=submit]').click();
    await page.waitForURL('**/user/list');
    const customer = await Customer.findOne({fullName:name}).lean();
    assert.ok(customer);
    const filtered = web + '/admin/user/list?keyword=' + encodeURIComponent(name);
    await page.goto(filtered);
    await page.locator('.inner-detail').click();
    await page.waitForURL('**/user/detail/' + customer._id);
    await page.goto(filtered);
    await page.locator('.inner-edit').click();
    await page.waitForURL('**/user/edit/' + customer._id);
    await page.locator('[name=address]').fill('Hà Nội UI');
    await page.locator('[data-customer-form] button[type=submit]').click();
    await page.waitForURL('**/user/detail/' + customer._id);
    assert.equal((await Customer.findById(customer._id)).address,'Hà Nội UI');
    await page.goto(filtered);
    await page.locator('.inner-delete').click();
    await page.locator('.swal2-cancel').click();
    assert.equal((await Customer.findById(customer._id)).deleted,false);
    await page.locator('.inner-delete').click();
    await page.locator('.swal2-confirm').click();
    await page.waitForFunction(() => !!document.querySelector('tbody [role=status]'));
    assert.equal((await Customer.findById(customer._id)).deleted,true);
  });
  for (const route of routes.filter(route => route !== 'setting/list')) await check(route + ' search/reset/page size/pagination/list navigation', async () => {
    await page.goto(web + '/admin/' + route);
    await page.locator('input[name=keyword]').fill(fixture.marker);
    await page.locator('.inner-search button').click();
    await page.waitForURL(url => url.searchParams.get('keyword') === fixture.marker);
    assert.match(await page.locator('tbody').innerText(), new RegExp(fixture.marker));
    await page.locator('[page-size]').selectOption('20');
    await page.waitForURL(url => url.searchParams.get('pageSize') === '20');
    assert.equal(new URL(page.url()).searchParams.get('keyword'), fixture.marker);
    await page.locator('[page-size]').selectOption('10');
    await page.waitForURL(url => !url.searchParams.has('pageSize'));
    const pager = page.locator('[pagination]');
    if (await pager.count() && await pager.locator('option').count() > 1) {
      await pager.selectOption('2');
      await page.waitForURL(url => url.searchParams.get('page') === '2');
      assert.equal(new URL(page.url()).searchParams.get('keyword'), fixture.marker);
    }
    await page.locator('.inner-reset').click();
    await page.waitForURL(url => url.pathname === '/admin/' + route && !url.search);
    if (route.endsWith('/trash')) {
      await page.locator('.inner-button-create a').click();
      await page.waitForURL(url => url.pathname === '/admin/' + route.replace('/trash','/list'));
    } else if (await page.locator('.inner-button-trash a').count()) {
      await page.locator('.inner-button-trash a').click();
      await page.waitForURL(url => url.pathname === '/admin/' + route.replace('/list','/trash'));
    }
  });
  await check('customer filters retain values and dates submit together', async () => {
    await page.goto(web + '/admin/user/list');
    await page.locator('[name=customerKind]').selectOption('guest');
    await page.waitForURL(url => url.searchParams.get('customerKind') === 'guest');
    await page.locator('[name=source]').selectOption('admin');
    await page.waitForURL(url => url.searchParams.get('source') === 'admin');
    await page.locator('[name=startDate]').fill('2020-01-01');
    await page.waitForURL(url => url.searchParams.get('startDate') === '2020-01-01');
    await page.locator('[name=endDate]').fill('2099-01-01');
    await page.waitForURL(url => url.searchParams.get('endDate') === '2099-01-01');
    assert.equal(await page.locator('[name=customerKind]').inputValue(),'guest');
    assert.equal(await page.locator('[name=startDate]').inputValue(),'2020-01-01');
  });
  for (const [prefix, model, sample, label] of [
    ['user', Customer, fixture.customers, 'customer'],
    ['setting/account-admin', Account, fixture.accounts, 'account'],
    ['setting/role', Role, fixture.deletedRoles, 'role']
  ]) await check(label + ' select all/keyboard/cancel/bulk restore persists', async () => {
    await page.goto(web + '/admin/' + prefix + '/trash?keyword=' + encodeURIComponent(fixture.marker));
    const all = page.locator('[data-list-check-all]');
    await all.focus(); await page.keyboard.press('Space');
    assert.ok(await all.isChecked());
    const first = page.locator('[data-list-check]').first();
    await first.uncheck(); assert.equal(await all.evaluate(node => node.indeterminate),true);
    await first.check(); assert.ok(await all.isChecked());
    const selected = await page.locator('[data-list-check]:checked').evaluateAll(nodes => nodes.map(node => node.getAttribute('check-item')));
    await page.locator('[data-list-bulk] select').selectOption('undo');
    await page.locator('[data-list-bulk] button').click();
    await page.locator('.swal2-cancel').click();
    assert.equal(await model.countDocuments({_id:{$in:selected},deleted:true}),selected.length);
    await page.locator('[data-list-bulk] button').click();
    const response = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/trash/change-multi'))
      .then(r => ({ status:r.status(), request:r.request().postDataJSON() }));
    await page.locator('.swal2-confirm').click();
    const received = await response;
    assert.deepEqual(received.request,{option:'undo',ids:selected});
    assert.equal(received.status,200);
    await page.waitForLoadState('networkidle');
    assert.equal(await model.countDocuments({_id:{$in:selected},deleted:false}),selected.length);
    if (label === 'account') assert.equal(await model.countDocuments({_id:{$in:selected},status:'inactive'}),selected.length);
    await page.goto(web + '/admin/' + prefix + '/trash?keyword=' + encodeURIComponent(fixture.marker));
    const button = page.locator(label === 'customer' ? '[data-customer-action]' : '[data-list-action=undo]').first();
    const id = await button.evaluate(node => (node.dataset.customerAction || node.dataset.api).split('/').at(-1));
    const restored = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().endsWith('/restore/' + id)).then(r => r.status());
    await button.click();
    if (label !== 'customer') await page.locator('.swal2-confirm').click();
    assert.equal(await restored,200);
    assert.equal((await model.findById(id).lean()).deleted,false);
  });
  await check('customer bulk restore conflict leaves every selected profile deleted through browser',async () => {
    const name = 'UI Conflict ' + Date.now(), email = 'ui-conflict-' + Date.now() + '@g1.example.com';
    await Customer.create({fullName:name + ' owner',email,customerKind:'member'});
    const customers = await Customer.create([{fullName:name + ' eligible',customerKind:'guest',deleted:true,deletedAt:new Date()},
      {fullName:name + ' conflicting',email,customerKind:'member',deleted:true,deletedAt:new Date()}]);
    await page.goto(web + '/admin/user/trash?keyword=' + encodeURIComponent(name));
    await page.locator('[data-list-check-all]').check();
    await page.locator('[data-list-bulk] select').selectOption('undo');
    await page.locator('[data-list-bulk] button').click();
    const denied = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().endsWith('/trash/change-multi')).then(r => r.status());
    await page.locator('.swal2-confirm').click();
    const result = await denied;
    assert.equal(result,409);
    assert.equal(await Customer.countDocuments({_id:{$in:customers.map(row=>row._id)},deleted:true}),2);
    await page.locator('.swal2-confirm').click();
  });
}
async function main() {
  fs.mkdirSync(out, { recursive: true });
  await guard();
  const fixture = baseline ? null : await seed();
  const browser = await chromium.launch({ headless: true, executablePath: process.env.G6_CHROMIUM || 'C:/Users/asus/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe' });
  try {
    for (const width of [1440, 768, 390, 320]) {
      const { ctx, page } = await context(browser, width);
      await visuals(page, width);
      if (!baseline) await visuals(page, width, ['category/list','category/trash','tour/list','tour/trash']);
      if (width === 1440) {
        await page.goto(web + '/admin/setting/list');
        await check('Settings keeps exactly three cards', async () => assert.equal(await page.locator('.section-9 .inner-item').count(), 3));
        for (const route of ['user/list', 'setting/account-admin/list', 'setting/role/list']) {
          await page.goto(web + '/admin/' + route);
          await check(route + ' create precedes trash using existing styles', async () => {
            const links = await page.locator('.section-5 .inner-button-create a, .section-5 .inner-button-trash a').allTextContents();
            assert.deepEqual(links.map(text => text.trim()), ['+ Tạo mới', 'Thùng rác']);
          });
        }
        if (!baseline) await interactions(page, fixture);
      }
      if (!baseline && width !== 1440) await check(width + ' mobile/tablet search/reset/trash and keyboard table scroll',async () => {
        await page.goto(web + '/admin/user/list');
        await page.locator('.inner-button-trash a').click();
        await page.waitForURL('**/user/trash');
        await page.locator('[name=keyword]').fill(fixture.marker);
        await page.locator('.inner-search button').click();
        await page.waitForURL(url=>url.searchParams.get('keyword')===fixture.marker);
        await page.locator('.inner-reset').click();
        await page.waitForURL(url=>url.pathname.endsWith('/user/trash')&&!url.search);
        const table = page.locator('.table-2'); await table.focus(); await page.keyboard.press('ArrowRight');
        await page.waitForFunction(()=>document.querySelector('.table-2').scrollLeft>0);
        await page.locator('.inner-button-create a').click();
        await page.waitForURL('**/user/list');
      });
      if (!baseline && width === 390) for(const route of ['user/trash','setting/account-admin/trash','setting/role/trash']) await check(route+' empty trash has disabled bulk controls',async()=>{
        await page.goto(web+'/admin/'+route+'?keyword=NoSuchProfile_UI_G6');
        assert.equal(await page.locator('[data-list-check]').count(),0);
        assert.equal(await page.locator('[data-list-check-all]').isDisabled(),true);
        assert.equal(await page.locator('[data-list-bulk] button').isDisabled(),true);
        await page.screenshot({path:path.join(out,route.replaceAll('/','-')+'-empty-390.png'),fullPage:true});
      });
      await ctx.close();
    }
    if (!baseline) {
      const {ctx,page} = await context(browser,768,fixture.reader.email);
      await check('trash-only settings cards navigate to authorized trash without list permission',async () => {
        await page.goto(web + '/admin/setting/list');
        assert.equal(await page.locator('.section-9 a').count(),2);
        for (const prefix of ['account-admin','role']) {
          await page.goto(web + '/admin/setting/list');
          await page.locator(`.section-9 a[href="/admin/setting/${prefix}/trash"]`).click();
          await page.waitForURL('**/setting/' + prefix + '/trash');
          assert.equal(await page.locator('.inner-button-create a').count(),0);
          assert.equal(await page.locator('[data-list-bulk], [data-list-check]').count(),0);
          assert.equal((await page.goto(web + '/admin/setting/' + prefix + '/list')).status(),403);
        }
        await page.goto(web + '/admin/setting/list');
        await page.screenshot({path:path.join(out,'setting-trash-only-768.png'),fullPage:true});
      });
      await ctx.close();
      const restricted = await context(browser,390,'cardreader@g1.example.com');
      await check('card reader customer list retains existing limited profile visibility',async()=>{
        await restricted.page.goto(web+'/admin/user/list');
        assert.equal(await restricted.page.locator('thead th').count(),5);
        assert.equal(await restricted.page.locator('[name=customerKind], [name=tier], .inner-buttons, .inner-button-create, .inner-button-trash').count(),0);
      });
      await restricted.ctx.close();
    }
  } finally { await browser.close(); await mongoose.disconnect(); }
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ run, baseline, checks, failures, pageErrors: errors }, null, 2));
  console.log(JSON.stringify({ pass: checks.length, fail: failures.length, pageErrors: errors.length }));
  if (failures.length || errors.length) process.exitCode = 1;
}
main().catch(async error => { console.error(error); await mongoose.disconnect(); process.exitCode = 1; });
