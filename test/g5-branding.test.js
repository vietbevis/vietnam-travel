const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const pug = require('pug');
const parse5 = require('parse5');
const Setting = require('../models/setting-website-info.model');
const middleware = require('../middlewares/client/setting.middleware');
const sharedMiddleware = require('../middlewares/website-info.middleware');
const express = require('express');

const settings = {
  websiteName: 'Du lịch G5 & Gia đình',
  logo: '/assets/fixture/g5-logo.png',
  favicon: '/assets/fixture/g5-icon.png',
  phone: '0901234567',
  email: 'contact@g5.example',
  address: 'Địa chỉ doanh nghiệp fixture'
};
const layouts = ['admin/layouts/default', 'admin/layouts/account', 'client/layouts/default'];
const authPages = ['login', 'register', 'register-initial', 'forgot-password', 'otp-password', 'reset-password'];
const base = {
  pageTitle: 'Trang kiểm thử', pathAdmin: 'admin', messages: {}, permissions: [],
  account: { fullName: 'Nhân viên fixture', roleName: 'Role fixture' }, categoryList: [],
  cardAgentUrl: '', email: 'owner@example.com'
};
function render(view, info) {
  return pug.renderFile(path.join(__dirname, '..', 'views', `${view}.pug`), {
    ...base, settingWebsiteInfo: info
  });
}
function nodes(html, predicate) {
  const found = [];
  function visit(node) {
    if (predicate(node)) found.push(node);
    for (const child of node.childNodes || []) visit(child);
  }
  visit(parse5.parse(html));
  return found;
}
const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;
const text = node => node.nodeName === '#text' ? node.value : (node.childNodes || []).map(text).join('');

test('G5 all shared layouts render with missing or null website settings and omit broken image URLs', () => {
  for (const view of layouts) {
    for (const info of [undefined, null, {}]) {
      const html = render(view, info);
      const title = nodes(html, node => node.tagName === 'title')[0];
      assert.match(text(title), /Trang kiểm thử/);
      assert.equal(nodes(html, node => node.tagName === 'link' && attr(node, 'rel') === 'icon').length, 0);
      assert.equal(nodes(html, node => node.tagName === 'img' && !attr(node, 'src')).length, 0);
      assert.doesNotMatch(html, /KMA\.|Quang Ninh/);
    }
  }
});

test('G5 Admin, Auth and Client page titles, favicon and visible logo follow settings', () => {
  for (const view of layouts) {
    const html = render(view, settings);
    assert.equal(text(nodes(html, node => node.tagName === 'title')[0]), 'Trang kiểm thử | Du lịch G5 & Gia đình');
    assert.equal(attr(nodes(html, node => node.tagName === 'link' && attr(node, 'rel') === 'icon')[0], 'href'), settings.favicon);
    assert.ok(nodes(html, node => node.tagName === 'img' && attr(node, 'src') === settings.logo && attr(node, 'alt') === settings.websiteName).length);
    assert.doesNotMatch(html, /KMA\.|Quang Ninh/);
  }
});

test('G5 auth screens share configured branding while preserving example email placeholders', () => {
  for (const page of authPages) {
    const html = render(`admin/pages/${page}`, settings);
    assert.match(text(nodes(html, node => node.tagName === 'title')[0]), /Du lịch G5 & Gia đình/);
    assert.ok(nodes(html, node => node.tagName === 'img' && attr(node, 'src') === settings.logo).length);
  }
  assert.ok(nodes(render('admin/pages/login', settings), node => node.tagName === 'input' && attr(node, 'placeholder') === 'Ví dụ: levana@gmail.com').length);
});

test('G5 Client displays configured phone, email and address in header and footer without invented fallback contacts', () => {
  const html = render('client/layouts/default', settings);
  for (const value of [settings.phone, settings.email, settings.address]) {
    assert.ok(text(parse5.parse(html)).split(value).length >= 3, value);
  }
  assert.ok(nodes(html, node => node.tagName === 'a' && attr(node, 'href') === `tel:${settings.phone}`).length);
  assert.ok(nodes(html, node => node.tagName === 'a' && attr(node, 'href') === `mailto:${settings.email}`).length);
  const empty = render('client/layouts/default', {});
  assert.equal(nodes(empty, node => node.tagName === 'a' && /^(tel|mailto):/.test(attr(node, 'href') || '')).length, 0);
});

test('G5 branding escapes configured HTML text', () => {
  const html = render('admin/layouts/default', { websiteName: '<script>brand()</script>' });
  assert.equal(nodes(html, node => node.tagName === 'script' && text(node) === 'brand()').length, 0);
  assert.match(text(nodes(html, node => node.tagName === 'title')[0]), /<script>brand\(\)<\/script>/);
});

test('G5 settings loader supplies a safe empty object when no record exists', async t => {
  t.mock.method(Setting, 'findOne', async () => null);
  const res = { locals: {} };
  await middleware.websiteInfo({}, res, error => { if (error) throw error; });
  assert.deepEqual(res.locals.settingWebsiteInfo, {});
});

test('G5 shared and legacy page loaders query once per request and refresh all six fields next request', async t => {
  let current = settings;
  let queries = 0;
  t.mock.method(Setting, 'findOne', async () => { queries++; return current; });
  const req = {};
  const res = { locals: {} };
  await sharedMiddleware.websiteInfo(req, res, assert.ifError);
  await middleware.websiteInfo(req, res, assert.ifError);
  assert.equal(queries, 1);
  const changed = { websiteName: 'Thương hiệu mới', logo: '/new.png', favicon: '/new.ico', phone: '0987654321', email: 'new@g5.example', address: 'Địa chỉ mới' };
  current = changed;
  const next = { locals: {} };
  await middleware.websiteInfo({}, next, assert.ifError);
  assert.deepEqual(next.locals.settingWebsiteInfo, changed);
  assert.equal(queries, 2);
  const html = render('client/layouts/default', next.locals.settingWebsiteInfo);
  for (const value of Object.values(changed)) assert.ok(html.includes(value), value);
  assert.ok(!html.includes(settings.logo));
});

test('G5 settings database errors reach Express error handling with safe locals', async t => {
  const failure = new Error('fixture unavailable');
  t.mock.method(Setting, 'findOne', async () => { throw failure; });
  const res = { locals: {} };
  let forwarded;
  await assert.doesNotReject(middleware.websiteInfo({}, res, error => { forwarded = error; }));
  assert.equal(forwarded, failure);
  assert.deepEqual(res.locals.settingWebsiteInfo, {});
});

test('G5 HTTP page reload renders fresh branding for Admin, Auth and Client through the shared loader', async t => {
  let current = settings;
  t.mock.method(Setting, 'findOne', async () => current);
  const app = express();
  app.set('views', path.join(__dirname, '..', 'views'));
  app.set('view engine', 'pug');
  app.use(sharedMiddleware.websiteInfo);
  for (const [url, view] of [['/admin', 'admin/layouts/default'], ['/login', 'admin/pages/login'], ['/', 'client/layouts/default']]) {
    app.get(url, (req, res) => res.render(view, base));
  }
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const config of [null, settings, { ...settings, websiteName: 'Thương hiệu lần tải sau', logo: '', favicon: '' }]) {
    current = config;
    for (const url of ['/admin', '/login', '/']) {
      const response = await fetch(`${origin}${url}`);
      assert.equal(response.status, 200);
      const html = await response.text();
      const title = text(nodes(html, node => node.tagName === 'title')[0]);
      assert.equal(title, config ? `Trang kiểm thử | ${config.websiteName}` : 'Trang kiểm thử');
      const icons = nodes(html, node => node.tagName === 'link' && attr(node, 'rel') === 'icon');
      assert.equal(icons.length, config?.favicon ? 1 : 0);
      if (config?.favicon) assert.equal(attr(icons[0], 'href'), settings.favicon);
      if (!config?.logo) assert.equal(nodes(html, node => node.tagName === 'img' && attr(node, 'src') === settings.logo).length, 0);
    }
  }
});
