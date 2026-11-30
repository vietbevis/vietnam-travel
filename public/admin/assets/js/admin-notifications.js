(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root.document) api.mount(root);
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';

  function createClient(options) {
    const base = options.base.replace(/\/$/, '');
    const adminRoot = base.replace(/\/notification$/, '') + '/';
    const origin = new URL(options.origin).origin;
    let generation = 0, inFlight, socket;
    let state = { items: [], page: null, unread: null, before: null, loading: false, busy: false, error: '', connected: false, disabled: false, connection: 'Đang kết nối thông báo trực tiếp…' };
    const publish = changes => { state = { ...state, ...changes }; options.render(state); };

    function destination(value) {
      if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) throw new Error('Liên kết thông báo không hợp lệ.');
      const url = new URL(value, origin);
      if (url.origin !== origin || !url.pathname.startsWith(adminRoot)) throw new Error('Liên kết thông báo không hợp lệ.');
      return url.href;
    }

    function invalidate() {
      generation++;
      inFlight?.abort();
      publish({ items: [], page: null, unread: null, before: null, loading: false, busy: false, disabled: true, connected: false, error: 'Phiên hoặc quyền đã thay đổi. Hãy tải lại trang.', connection: 'Kết nối thông báo đã đóng.' });
      socket?.disconnect();
    }

    async function request(url, init, controller) {
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await options.fetch(url, {
          ...init, credentials: 'same-origin',
          headers: { Accept: 'application/json', ...(init.method === 'PATCH' ? { 'Content-Type': 'application/json' } : {}) },
          signal: controller.signal
        });
        if (response.redirected || response.status === 401 || response.status === 403) {
          invalidate();
          throw new Error('Phiên hoặc quyền đã thay đổi. Hãy tải lại trang.');
        }
        const data = await response.json();
        if (!response.ok || data.code !== 'success') throw new Error(data.message || 'Không thể tải hoặc lưu thông báo.');
        return data;
      } finally {
        clearTimeout(timeout);
      }
    }

    async function refresh() {
      if (state.disabled) return false;
      const sequence = ++generation;
      inFlight?.abort();
      const controller = new AbortController();
      inFlight = controller;
      publish({ loading: true, error: '' });
      try {
        const [preview, count, page] = await Promise.all([
          request(base + '/list?pageSize=5', { method: 'GET' }, controller),
          request(base + '/count', { method: 'GET' }, controller),
          options.query !== undefined ? request(base + '/list' + options.query, { method: 'GET' }, controller) : Promise.resolve(null)
        ]);
        if (sequence !== generation || state.disabled) return false;
        if (!Array.isArray(preview.items) || !Number.isSafeInteger(count.unread) || count.unread < 0 || (page && !Array.isArray(page.items))) throw new Error('Dữ liệu thông báo không hợp lệ.');
        publish({ items: preview.items, page, unread: count.unread, before: preview.before || null, loading: false });
        return true;
      } catch (error) {
        if (sequence === generation && !state.disabled) publish({ loading: false, error: error.name === 'AbortError' ? 'Tải thông báo quá hạn. Vui lòng thử lại.' : error.message });
        return false;
      }
    }

    async function mutate(url, body, target) {
      if (state.disabled || state.busy) return false;
      generation++;
      inFlight?.abort();
      publish({ busy: true, error: '', loading: false });
      try {
        await request(url, { method: 'PATCH', body: JSON.stringify(body) }, new AbortController());
        if (state.disabled) return false;
        await refresh();
        if (!state.disabled && target) options.navigate(target);
        return true;
      } catch (error) {
        if (!state.disabled) publish({ error: error.message });
        return false;
      } finally {
        if (!state.disabled) publish({ busy: false });
      }
    }

    async function open(id, url) {
      try {
        const target = destination(url);
        if (typeof id !== 'string' || !id || id.length > 128) throw new Error('Thông báo không hợp lệ.');
        return await mutate(base + '/read/' + encodeURIComponent(id), {}, target);
      } catch (error) {
        publish({ error: error.message });
        return false;
      }
    }

    function readAll() {
      const watermark = state.before;
      if (!watermark || Number.isNaN(Date.parse(watermark))) {
        publish({ error: 'Hãy tải lại danh sách trước khi đánh dấu đã đọc.' });
        return Promise.resolve(false);
      }
      return mutate(base + '/read-all', { before: watermark });
    }

    function connect() {
      if (socket || state.disabled) return;
      if (typeof options.io !== 'function') {
        publish({ connection: 'Chưa kết nối được thông báo trực tiếp. Bạn có thể bấm Tải lại.' });
        return;
      }
      socket = options.io('/admin-notifications', { path: '/socket.io', withCredentials: true });
      socket.on('connect', () => {
        if (state.disabled) return false;
        publish({ connected: true, connection: 'Đã kết nối thông báo trực tiếp.' });
        return refresh();
      });
      socket.on('disconnect', () => { if (!state.disabled) publish({ connected: false, connection: 'Mất kết nối trực tiếp. Đang kết nối lại; bạn vẫn có thể bấm Tải lại.' }); });
      socket.on('connect_error', () => { if (!state.disabled) publish({ connected: false, connection: 'Chưa kết nối được thông báo trực tiếp. Đang thử lại.' }); });
      socket.on('notifications:changed', () => refresh());
      socket.on('notifications:reset', invalidate);
    }

    return { refresh, open, readAll, connect, invalidate, destination };
  }

  function mount(window) {
    const document = window.document;
    const bell = document.querySelector('[data-admin-notifications]');
    if (!bell) return;
    const page = document.querySelector('[data-notification-page]');
    const toggle = bell.querySelector('[data-notification-toggle]');
    const panel = bell.querySelector('[data-notification-panel]');
    const badge = bell.querySelector('[data-notification-count]');
    const preview = bell.querySelector('[data-notification-preview]');
    let client, renderedPreview, renderedPage;
    const date = value => {
      const parsed = new Date(value);
      return value && !Number.isNaN(parsed.getTime()) ? parsed.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa xác định';
    };
    function element(tag, text, className) {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      if (className) node.className = className;
      return node;
    }
    function link(item, text, className) {
      const anchor = element('a', text, className);
      try { anchor.href = client.destination(item.url); } catch { return element('span', text); }
      anchor.dataset.notificationOpen = item.id;
      anchor.dataset.notificationUrl = item.url;
      return anchor;
    }
    function previewRows(items) {
      const fragment = document.createDocumentFragment();
      for (const item of items) {
        const row = element('li', undefined, item.readAt ? '' : 'admin-notification-unread');
        row.append(link(item, item.message, 'admin-notification-message'), element('small', date(item.createdAt)), element('small', item.readAt ? 'Đã đọc' : 'Chưa đọc'));
        fragment.append(row);
      }
      preview.replaceChildren(fragment);
    }
    function pageRows(items) {
      const fragment = document.createDocumentFragment();
      for (const item of items) {
        const row = element('tr', undefined, item.readAt ? '' : 'admin-notification-unread');
        row.append(element('td', item.message), element('td', date(item.createdAt)), element('td', item.readAt ? 'Đã đọc' : 'Chưa đọc'));
        const action = element('td');
        action.append(link(item, 'Xem chi tiết', 'ca-btn'));
        row.append(action);
        fragment.append(row);
      }
      if (!items.length) {
        const row = element('tr');
        const cell = element('td', 'Không có thông báo phù hợp.');
        cell.colSpan = 4;
        row.append(cell); fragment.append(row);
      }
      page.querySelector('[data-notification-rows]').replaceChildren(fragment);
    }
    function pagePagination(data) {
      const paging = data.pagination;
      if (!paging) return;
      const container = page.querySelector('[data-notification-pagination]');
      const nav = element('nav', undefined, 'section-7');
      nav.setAttribute('aria-label', 'Trang thông báo');
      const count = data.items.length;
      nav.append(element('span', `Hiển thị ${count ? paging.skip + 1 : 0} - ${count ? paging.skip + count : 0} của ${paging.totalRecord}`, 'inner-label'));
      const params = new URLSearchParams(window.location.search);
      params.set('page', '1');
      const href = '?' + params;
      const sizeLabel = element('label');
      sizeLabel.append(element('span', 'Bản ghi mỗi trang'));
      const sizeSelect = element('select', undefined, 'inner-pagination');
      sizeSelect.setAttribute('aria-label', 'Số bản ghi mỗi trang');
      sizeSelect.dataset.listPageSize = href;
      sizeSelect.dataset.listSizeKey = 'pageSize';
      for (const size of paging.pageSizes || [5, 10, 20, 50, 100]) {
        const option = element('option', size);
        option.value = String(size); option.selected = size === paging.limit;
        sizeSelect.append(option);
      }
      sizeLabel.append(sizeSelect); nav.append(sizeLabel);
      if (paging.totalPage > 0) {
        const pageLabel = element('label');
        pageLabel.append(element('span', `Trang ${paging.page}/${paging.totalPage}`));
        const jump = element('select', undefined, 'inner-pagination');
        jump.setAttribute('aria-label', 'Đến trang');
        jump.dataset.listPageJump = href;
        jump.dataset.listPageKey = 'page';
        for (let number = 1; number <= paging.totalPage; number++) {
          const option = element('option', `Trang ${number}`);
          option.value = String(number); option.selected = number === paging.page;
          jump.append(option);
        }
        pageLabel.append(jump); nav.append(pageLabel);
      }
      container.replaceChildren(nav);
    }
    function render(state) {
      badge.hidden = !state.unread || state.disabled;
      badge.textContent = state.unread > 99 ? '99+' : String(state.unread || '');
      toggle.setAttribute('aria-label', state.unread === null ? 'Thông báo quản trị' : `Thông báo quản trị, ${state.unread} chưa đọc`);
      bell.querySelector('[data-notification-connection]').textContent = state.connection;
      const status = state.error || (state.loading ? 'Đang tải thông báo…' : state.items.length ? '' : 'Chưa có thông báo.');
      bell.querySelector('[data-notification-status]').textContent = status;
      if (renderedPreview !== state.items) {
        previewRows(state.items);
        renderedPreview = state.items;
      }
      for (const scope of [bell, page].filter(Boolean)) {
        for (const button of scope.querySelectorAll('[data-notification-read-all]')) button.disabled = state.loading || state.busy || state.disabled || !state.before || !state.unread;
        for (const button of scope.querySelectorAll('[data-notification-refresh]')) button.disabled = state.loading || state.busy || state.disabled;
      }
      if (page) {
        page.querySelector('[data-notification-total]').textContent = state.unread === null ? '' : `Chưa đọc: ${state.unread}`;
        page.querySelector('[data-notification-page-status]').textContent = state.error || (state.loading ? 'Đang tải thông báo…' : '');
        if (state.disabled) {
          pageRows([]);
          page.querySelector('[data-notification-pagination]').hidden = true;
        } else if (state.page && renderedPage !== state.page) {
          pageRows(state.page.items);
          pagePagination(state.page);
          renderedPage = state.page;
        }
      }
    }
    client = createClient({ base: bell.dataset.api, origin: window.location.origin, fetch: window.fetch.bind(window), query: page ? window.location.search : undefined, render, navigate: url => window.location.assign(url), io: window.io });
    function setOpen(open, restoreFocus = false) {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (restoreFocus) toggle.focus();
    }
    toggle.addEventListener('click', () => setOpen(panel.hidden));
    toggle.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown') return;
      event.preventDefault(); setOpen(true);
      panel.querySelector('button:not([disabled]), a')?.focus();
    });
    bell.querySelector('[data-notification-close]').addEventListener('click', () => setOpen(false, true));
    document.addEventListener('click', event => { if (!panel.hidden && !bell.contains(event.target)) setOpen(false); });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); setOpen(false, true); }
    });
    for (const scope of [bell, page].filter(Boolean)) {
      scope.addEventListener('click', event => {
        const open = event.target.closest('[data-notification-open]');
        if (open && scope.contains(open)) { event.preventDefault(); client.open(open.dataset.notificationOpen, open.dataset.notificationUrl); }
        if (event.target.closest('[data-notification-read-all]')) client.readAll();
        if (event.target.closest('[data-notification-refresh]')) client.refresh();
      });
    }
    client.refresh();
    client.connect();
  }

  return { createClient, mount };
});
