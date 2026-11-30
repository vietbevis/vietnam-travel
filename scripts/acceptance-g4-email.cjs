'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.G17_PLAYWRIGHT || 'playwright');

const root = path.resolve(__dirname, '..');
const web = 'http://127.0.0.1:3302';
const mock = 'http://localhost:3303';
const agent = 'http://127.0.0.1:32033';
const original = 'g4-member@g1.example.com';
const updated = 'g4-member-changed@g1.example.com';
const password = fs.readFileSync(path.join(root, 'scripts/acceptance-g1-web.cjs'), 'utf8')
  .match(/^const password = '([^']+)';$/m)?.[1];
let step = 'setup';

async function enterPin(page, pin) {
  const dialog = page.locator('dialog[card-pin-modal][open]');
  await dialog.locator('[card-pin-input]').fill(pin);
  await dialog.locator('button[type=submit]').click();
}

async function logIn(page, pin, firstPin) {
  await page.goto(web + '/account/login');
  await page.locator('[data-card-login]').click();
  if (firstPin) {
    await enterPin(page, firstPin);
    await enterPin(page, pin);
  }
  await enterPin(page, pin);
  await page.waitForURL(web + '/account/card');
}

async function otpFor(email) {
  const deadline = Date.now() + 4000;
  do {
    const inbox = await (await fetch(mock + '/mailbox')).text();
    for (const message of inbox.split('\n\n')) {
      if (!message.startsWith(email + '\nMã xác minh đổi email')) continue;
      const code = message.match(/\b[0-9]{6}\b/)?.[0];
      if (code) return code;
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  } while (Date.now() < deadline);
  throw new Error('Fixture inbox has not received an email-verification message.');
}

async function main() {
  const { g4: fixture } = await (await fetch(mock + '/fixture-ids')).json();
  assert.ok(fixture?.memberId, 'Start a fresh --g4 fixture.');
  const switched = await fetch(agent + '/v1/sim/slot', { method: 'POST',
    headers: { origin: web, 'content-type': 'application/json' }, body: JSON.stringify({ slot: 3 }) });
  assert.ok(switched.ok, 'Fixture Agent must be in simulator mode.');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.G17_CHROMIUM });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
    await context.route('**/*', route => {
      const { origin } = new URL(route.request().url());
      return [web, mock, agent].includes(origin) ? route.continue() : route.abort();
    });
    const admin = await context.newPage();
    step = 'actual customer issuance and PIN login';
    await admin.goto(web + '/admin/account/login');
    await admin.locator('#login-form #email').fill('admin@g1.example.com');
    await admin.locator('#login-form #password').fill(password);
    await admin.locator('#login-form button[type=submit]').click();
    await admin.waitForURL('**/admin/dashboard');
    await admin.goto(web + '/admin/card/issue');
    await admin.locator('#ownerType').selectOption('customer');
    await admin.locator('#customerId').selectOption(fixture.memberId);
    await admin.locator('#photo').setInputFiles(path.join(root, 'public/admin/assets/images/avatar.jpg'));
    await admin.locator('[data-card-issue] button[type=submit]').click();
    await admin.locator('dialog[data-card-pin-dialog][open]').waitFor();
    let initial = (await admin.locator('[data-card-pin]').textContent()).trim();
    const pin = initial === '482913' ? '728405' : '482913';
    await admin.locator('[data-card-pin-dismiss]').click();
    const member = await context.newPage();
    await logIn(member, pin, initial);
    initial = '';
    await member.locator('[data-card-read]').click();
    await enterPin(member, pin);
    await member.locator('[data-card-observed]').filter({ hasText: /Đọc lúc/ }).waitFor();
    await member.locator('#wallet-source').selectOption('refund');
    await member.waitForURL('**walletSource=refund#wallet-history');
    assert.equal(await member.locator('#wallet-source').inputValue(), 'refund');
    console.log('PASS client chip observation, wallet filter and owner session through real jCardSim');

    step = 'signed reauthentication, two OTP values and session rollover';
    await member.getByRole('link', { name: 'Thông tin cá nhân' }).first().click();
    await member.waitForURL('**/account/profile');
    await member.locator('#profile-email-new').fill(updated);
    await member.getByRole('button', { name: 'Xác thực thẻ và gửi mã' }).click();
    await enterPin(member, pin);
    await member.locator('#profile-email-otp-old').waitFor();
    const [oldCode, newCode] = await Promise.all([otpFor(original), otpFor(updated)]);
    const confirmation = member.getByRole('button', { name: 'Xác nhận đổi email' });
    await member.locator('#profile-email-otp-old').fill(oldCode === '000000' ? '111111' : '000000');
    await member.locator('#profile-email-otp-new').fill(newCode);
    const rejected = member.waitForResponse(response => response.url().endsWith('/profile/email/confirm'));
    await confirmation.click();
    assert.ok(!(await rejected).ok());
    await member.locator('#profile-email-otp-old').fill(oldCode);
    await member.locator('#profile-email-otp-new').fill(newCode);
    await confirmation.click();
    await member.getByRole('link', { name: 'Đăng nhập lại bằng thẻ' }).waitFor();
    const oldSession = await context.request.get(web + '/account/card', { maxRedirects: 0 });
    assert.equal(oldSession.status(), 302);
    await logIn(member, pin);
    await member.goto(web + '/account/profile');
    await member.locator('[data-profile-email]').getByText(updated, { exact: true }).waitFor();
    console.log('PASS signed email change, wrong OTP rejection, double mailbox confirmation and fresh card login');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error('FAIL', step, error.name, error.message.split('\n')[0]);
  process.exitCode = 1;
});
