const { test } = require('node:test');
const assert = require('node:assert/strict');
const pug = require('pug');
const path = require('node:path');
const Setting = require('../models/setting-website-info.model');
const controller = require('../controllers/admin/setting.controller');
const variable = require('../config/variable');
const settings = {
  facebookUrl: 'https://facebook.com/fixture', youtubeUrl: 'https://youtube.com/@fixture',
  zaloUrl: 'https://zalo.me/0901234567', tiktokUrl: 'https://www.tiktok.com/@fixture',
  instagramUrl: 'https://instagram.com/fixture', bankAccountName: 'NGUYEN VAN A',
  bankAccountNumber: '00123456789', bankName: 'Ngân hàng kiểm thử', bankQr: '/assets/fixture/qr.png'
};
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
function render(view, info = settings, extra = {}) {
  return pug.renderFile(path.join(__dirname, '../views', view + '.pug'), {
    pageTitle: 'Kiểm thử', pathAdmin: 'admin', messages: {}, permissions: ['website-view', 'website-edit'],
    account: {}, categoryList: [], settingWebsiteInfo: info, ...extra
  });
}
test('website settings model retains all social and bank fields including leading-zero account numbers', () => {
  const doc = new Setting(settings).toObject();
  for (const [key, value] of Object.entries(settings)) assert.equal(doc[key], value, key);
});
test('website update accepts social and bank strings and preserves images unless explicitly changed', async t => {
  t.mock.method(Setting, 'findOne', async () => ({ id: 'a'.repeat(24), bankQr: settings.bankQr }));
  const write = t.mock.method(Setting, 'updateOne', async () => ({ matchedCount: 1 }));
  const { bankQr, ...body } = settings;
  const res = response();
  await controller.websiteInfoPatch({ body, flash() {} }, res);
  assert.equal(res.body.code, 'success');
  assert.deepEqual(write.mock.calls[0].arguments[1].$set, body);
});
test('social URLs reject unsafe protocols, relative links and embedded credentials without writing', async t => {
  const write = t.mock.method(Setting, 'updateOne', async () => ({ matchedCount: 1 }));
  for (const key of ['facebookUrl', 'youtubeUrl', 'zaloUrl', 'tiktokUrl', 'instagramUrl']) {
    for (const value of ['javascript:alert(1)', 'data:text/html,hello', '/redirect', 'https://user:pass@example.com']) {
      const res = response(); await controller.websiteInfoPatch({ body: { [key]: value }, flash() {} }, res);
      assert.equal(res.body.code, 'error', key + ':' + value);
    }
  }
  assert.equal(write.mock.callCount(), 0);
});
test('Client displays five configured social links with safe new-tab attributes and correct platforms', () => {
  const html = render('client/partials/box-contact');
  for (const key of ['facebookUrl', 'youtubeUrl', 'zaloUrl', 'tiktokUrl', 'instagramUrl']) assert.ok(html.includes(settings[key]), key);
  assert.equal((html.match(/target="_blank"/g) || []).length, 5);
  assert.equal((html.match(/rel="noopener noreferrer"/g) || []).length, 5);
  assert.doesNotMatch(html, /viber|whatsapp|href="#"/);
  assert.match(html, /fa-tiktok/);
});
test('empty or legacy unsafe social settings render five labelled disabled icons without unsafe links', () => {
  for (const info of [{}, { ...settings, zaloUrl: 'javascript:alert(1)' }]) {
    const html = render('client/partials/box-contact', info);
    assert.doesNotMatch(html, /javascript:|href="#"/);
    assert.match(html, /aria-disabled="true"/);
    assert.match(html, /Instagram/); assert.match(html, /Zalo/);
  }
});
test('cart exposes configured payee and QR, excludes MoMo, and provides honest missing-settings fallback', () => {
  const html = render('client/pages/cart', settings, { customer: null });
  for (const key of ['bankAccountName', 'bankAccountNumber', 'bankName', 'bankQr']) assert.ok(html.includes(settings[key]), key);
  assert.doesNotMatch(html, /methodMomo|value="momo"/);
  const empty = render('client/pages/cart', {}, { customer: null });
  assert.match(empty, /liên hệ nhân viên/);
  assert.doesNotMatch(empty, /src="undefined"/);
});
test('MoMo is absent from allowed methods but historical orders retain an explicit read-only label', () => {
  assert.ok(!variable.paymentMethod.some(item => item.value === 'momo'));
  assert.match(variable.paymentMethodLabel('momo'), /MoMo/);
});
