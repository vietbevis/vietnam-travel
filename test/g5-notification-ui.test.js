const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pug = require('pug');
const parse5 = require('parse5');
const { paginate, paginationLinks } = require('../helpers/admin-pagination.helper');
const { documentFrom, Node } = require('./helpers/notification-dom');
let ui = {};
try { ui = require('../public/admin/assets/js/admin-notifications'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
const item = { id: 'a'.repeat(24), message: 'Đơn fixture mới', type: 'order-created', createdAt: '2026-11-30T01:00:00.000Z', readAt: null, url: '/admin/order/edit/' + 'b'.repeat(24) };
const before = '2026-11-30T02:00:00.000Z';
const ok = data => ({ ok: true, status: 200, json: async () => ({ code: 'success', ...data }) });
function create(extra = {}) {
  assert.equal(typeof ui.createClient, 'function', 'notification browser controller must exist');
  const states = [], navigated = [], requests = [];
  const client = ui.createClient({
    base: '/admin/notification', origin: 'http://fixture.test',
    fetch: async (url, options) => {
      requests.push({ url, options });
      return url.endsWith('/count') ? ok({ unread: 7 }) : ok({ items: [item], before, unread: 7 });
    },
    render: state => states.push(structuredClone(state)),
    navigate: url => navigated.push(url), ...extra
  });
  return { client, states, navigated, requests, state: () => states.at(-1) };
}
function nodes(html, predicate) {
  const found = [];
  function visit(node) { if (predicate(node)) found.push(node); for (const child of node.childNodes || []) visit(child); }
  visit(parse5.parse(html)); return found;
}
const attr = (node, name) => node.attrs?.find(row => row.name === name)?.value;
const locals = {
  pathAdmin: 'admin', pageTitle: 'Thông báo', messages: {}, settingWebsiteInfo: {}, permissions: [],
  account: { fullName: 'Fixture', roleName: 'Fixture' }, cardAgentUrl: ''
};

test('G5 notification bell uses source permissions and accessible native controls', () => {
  const view = path.resolve('views/admin/layouts/default.pug');
  for (const permissions of [[], ['category-view'], ['order-view'], ['card-view']]) {
    const html = pug.renderFile(view, { ...locals, permissions });
    const bells = nodes(html, node => node.tagName === 'button' && attr(node, 'data-notification-toggle') !== undefined);
    assert.equal(bells.length, permissions.includes('order-view') || permissions.includes('card-view') ? 1 : 0);
    if (bells.length) {
      assert.equal(attr(bells[0], 'aria-expanded'), 'false');
      assert.ok(attr(bells[0], 'aria-controls'));
      assert.ok(attr(bells[0], 'aria-label'));
    }
  }
  const hidden = pug.renderFile(view, { ...locals, permissions: ['order-view'], notificationEnabled: false });
  assert.equal(nodes(hidden, node => attr(node, 'data-notification-toggle') !== undefined).length, 0);
});

test('G5 notification page keeps shared filter/search/paging and escaped notification content', () => {
  const file = path.resolve('views/admin/pages/notification-list.pug');
  assert.ok(fs.existsSync(file), 'notification list page must exist');
  const pagination = paginationLinks(paginate({ pageSize: '5', page: '2' }, 9), { read: 'unread', keyword: 'fixture', pageSize: '5' });
  const html = pug.renderFile(file, { ...locals, permissions: ['order-view'], items: [{ ...item, message: '<script>unsafe()</script>' }], unread: 9, before, pagination, filters: { read: 'unread', keyword: 'fixture' } });
  assert.ok(nodes(html, node => node.tagName === 'form' && attr(node, 'data-admin-list') !== undefined).length);
  assert.ok(nodes(html, node => node.tagName === 'select' && attr(node, 'name') === 'read').length);
  assert.ok(nodes(html, node => node.tagName === 'input' && attr(node, 'name') === 'keyword').length);
  assert.ok(nodes(html, node => node.tagName === 'select' && attr(node, 'data-list-page-size')?.includes('read=unread')).length);
  assert.equal(nodes(html, node => node.tagName === 'script' && node.childNodes?.some(row => row.value === 'unsafe()')).length, 0);
});

test('G5 notification data comes from authenticated JSON requests and server unread count', async () => {
  const { client, requests, state } = create();
  await client.refresh();
  assert.equal(state().unread, 7);
  assert.deepEqual(state().items, [item]);
  assert.equal(state().before, before);
  assert.equal(state().loading, false);
  assert.ok(requests.some(row => row.url === '/admin/notification/count'));
  for (const { options } of requests) {
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.headers.Accept, 'application/json');
    assert.equal(options.headers.Authorization, undefined);
  }
});

test('G5 read-one waits for HTTP acknowledgement before navigation and never navigates after failure', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const { client, navigated, state } = create({ fetch: async (url, options) => options.method === 'PATCH' ? pending : ok({ items: [item], before, unread: 7 }) });
  await client.refresh();
  const operation = client.open(item.id, item.url);
  assert.deepEqual(navigated, []);
  finish({ ok: false, status: 500, json: async () => ({ code: 'error', message: 'Không lưu được trạng thái đọc' }) });
  await operation;
  assert.deepEqual(navigated, []);
  assert.match(state().error, /Không lưu được/);
  assert.equal(state().items[0].readAt, null);
  assert.equal(state().unread, 7);
});

test('G5 acknowledged read-one follows only an internal destination and refreshes authoritative count', async () => {
  let saved = false;
  const { client, navigated, state } = create({ fetch: async (url, options) => {
    if (options.method === 'PATCH') { assert.equal(url, `/admin/notification/read/${item.id}`); saved = true; return ok({}); }
    return ok({ items: [item], before, unread: saved ? 3 : 7 });
  } });
  await client.refresh();
  await client.open(item.id, item.url);
  assert.deepEqual(navigated, ['http://fixture.test' + item.url]);
  assert.equal(state().unread, 3);
  await client.open(item.id, 'https://outside.example/steal');
  assert.equal(navigated.length, 1);
  assert.match(state().error, /liên kết/i);
});

test('G5 read-all sends the displayed server snapshot watermark and leaves later notifications unread', async () => {
  let after = false;
  const { client, state } = create({ fetch: async (url, options) => {
    if (options.method === 'PATCH') {
      assert.equal(url, '/admin/notification/read-all');
      assert.deepEqual(JSON.parse(options.body), { before });
      after = true; return ok({});
    }
    return ok({ items: [item], before, unread: after ? 1 : 7 });
  } });
  await client.refresh();
  await client.readAll();
  assert.equal(state().unread, 1);
});

test('G5 list reload aborts stale requests and ignores JSON that finishes after a newer response', async () => {
  let resolveJson;
  let first = true;
  const staleJson = new Promise(resolve => { resolveJson = resolve; });
  const { client, state } = create({ fetch: async url => {
    if (url.endsWith('/count')) return ok({ unread: 4 });
    if (first) { first = false; return { ok: true, status: 200, json: () => staleJson }; }
    return ok({ items: [{ ...item, message: 'Mới' }], before, unread: 4 });
  } });
  const stale = client.refresh();
  await new Promise(resolve => setImmediate(resolve));
  await client.refresh();
  resolveJson({ code: 'success', items: [{ ...item, message: 'Cũ' }], before, unread: 99 });
  await stale;
  assert.equal(state().items[0].message, 'Mới');
  assert.equal(state().unread, 4);
});

test('G5 Socket.IO reconnect and duplicate signals refetch rather than increment unread or append duplicate rows', async () => {
  const handlers = {};
  const socket = { on: (event, fn) => { handlers[event] = fn; }, disconnect() {} };
  const { client, state } = create({ io: (namespace, options) => {
    assert.equal(namespace, '/admin-notifications');
    assert.deepEqual(options, { path: '/socket.io', withCredentials: true });
    return socket;
  } });
  client.connect();
  await handlers.connect();
  await handlers['notifications:changed']({ id: item.id });
  await handlers['notifications:changed']({ id: item.id });
  assert.equal(state().unread, 7);
  assert.equal(state().items.length, 1);
  handlers.disconnect();
  assert.equal(state().connected, false);
  await handlers.connect();
  assert.equal(state().connected, true);
  assert.equal(state().unread, 7);
});

test('G5 socket invalidation removes protected content and stale fetch cannot repopulate it', async () => {
  const handlers = {};
  let disconnected = false;
  const { client, state } = create({ io: () => ({ on: (event, fn) => { handlers[event] = fn; }, disconnect: () => { disconnected = true; } }) });
  await client.refresh();
  client.connect();
  handlers['notifications:reset']();
  assert.deepEqual(state().items, []);
  assert.equal(state().unread, null);
  assert.equal(state().disabled, true);
  assert.equal(disconnected, true);
  await client.refresh();
  assert.deepEqual(state().items, []);
});

test('G5 rejected session clears previous notification payload and never presents stale count', async () => {
  let denied = false;
  const { client, state } = create({ fetch: async () => denied ? { ok: false, status: 403, json: async () => ({ code: 'error', message: 'Forbidden' }) } : ok({ items: [item], before, unread: 7 }) });
  await client.refresh();
  denied = true;
  await client.refresh();
  assert.equal(state().disabled, true);
  assert.deepEqual(state().items, []);
  assert.equal(state().unread, null);
});

test('G5 notification dropdown supports click, ArrowDown, Escape, close and outside dismissal', async () => {
  assert.equal(typeof ui.mount, 'function');
  const html = pug.renderFile(path.resolve('views/admin/layouts/default.pug'), { ...locals, permissions: ['order-view'] });
  const document = documentFrom(html);
  ui.mount({ document, location: { origin: 'http://fixture.test', search: '', assign() {} }, fetch: async () => ok({ items: [item], before, unread: 7 }) });
  await new Promise(resolve => setImmediate(resolve));
  const toggle = document.querySelector('[data-notification-toggle]');
  const panel = document.querySelector('[data-notification-panel]');
  const close = document.querySelector('[data-notification-close]');
  toggle.fire('click');
  assert.equal(panel.hidden, false);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  document.fire('keydown', { key: 'Escape' });
  assert.equal(panel.hidden, true);
  assert.equal(toggle.focused, true);
  toggle.fire('keydown', { key: 'ArrowDown' });
  assert.equal(panel.hidden, false);
  assert.equal(close.focused, true);
  close.fire('click');
  assert.equal(panel.hidden, true);
  toggle.fire('click');
  document.fire('click', { target: new Node('div') });
  assert.equal(panel.hidden, true);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
});

test('G5 refreshed full list updates result range and page controls with current filters', async () => {
  const file = path.resolve('views/admin/pages/notification-list.pug');
  assert.ok(fs.existsSync(file));
  const initial = paginationLinks(paginate({}, 0), { read: 'unread', keyword: 'fixture' });
  const html = pug.renderFile(file, { ...locals, permissions: ['order-view'], items: [], unread: 0, before, pagination: initial, filters: { read: 'unread', keyword: 'fixture' } });
  const document = documentFrom(html);
  const pageData = { items: [item], before, unread: 11, pagination: { page: 2, limit: 5, skip: 5, totalRecord: 11, totalPage: 3, pageSizes: [5, 10, 20, 50, 100] } };
  ui.mount({ document, location: { origin: 'http://fixture.test', search: '?read=unread&keyword=fixture&page=2&pageSize=5', assign() {} }, fetch: async () => ok(pageData) });
  await new Promise(resolve => setImmediate(resolve));
  const pagination = document.querySelector('[data-notification-pagination]');
  assert.match(pagination.textContent, /Hiển thị 6 - 6 của 11/);
  const pageJump = pagination.querySelector('[data-list-page-jump]');
  assert.ok(pageJump);
  assert.ok(pageJump.dataset.listPageJump.includes('read=unread'));
  assert.equal(pageJump.children.length, 3);
});
