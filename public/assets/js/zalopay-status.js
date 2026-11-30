(() => {
  'use strict';
  const panel = document.querySelector('[data-zalopay-status]');
  if (!panel) return;
  const { orderId, zalopayStatus } = panel.dataset;
  if (!/^[a-f0-9]{24}$/i.test(orderId || '')) return;
  const endpoint = new URL(zalopayStatus, window.location.origin);
  if (endpoint.origin !== window.location.origin || endpoint.pathname !== '/order/payment-status' || endpoint.searchParams.get('orderId') !== orderId) return;
  const hint = panel.querySelector('[data-payment-status-hint]');
  let timer, request, busy = false, active = true, finished = false, generation = 0;
  const deadline = Date.now() + 15 * 60 * 1000;
  const message = text => { if (hint) hint.textContent = text; };
  const pause = () => { generation++; clearTimeout(timer); request?.abort(); };

  async function check() {
    if (!active || finished || busy || document.hidden) return;
    if (Date.now() >= deadline) {
      finished = true;
      message('Chưa nhận được xác nhận cuối cùng. Bạn có thể tải lại để kiểm tra; hãy liên hệ hỗ trợ trước khi thanh toán lại.');
      return;
    }
    busy = true;
    const version = generation;
    request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 10000);
    try {
      const response = await window.fetch(endpoint.href, { method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: request.signal });
      const data = response.ok ? await response.json() : null;
      if (!active || version !== generation || document.hidden) return;
      if ([401, 403, 404].includes(response.status)) {
        finished = true;
        message('Phiên hiện tại không mở được đơn này. Hãy mở lại bằng phiên đã đặt tour hoặc đăng nhập đúng tài khoản.');
      } else if (data?.code === 'success' && data.orderId === orderId) {
        if (data.paymentStatus === 'paid') {
          finished = true;
          window.location.replace('/order/success?orderId=' + encodeURIComponent(orderId));
        } else if (data.orderStatus === 'cancel') {
          finished = true;
          message('Đơn đã hủy. Nếu cổng đã thu tiền, hãy liên hệ hỗ trợ để đối soát.');
        }
      }
    } catch {
      // Mất mạng không phải kết luận thanh toán thất bại; tiếp tục đọc trạng thái đã xác minh.
    } finally {
      clearTimeout(timeout);
      busy = false;
      if (active && !finished && !document.hidden) timer = setTimeout(check, 5000);
    }
  }
  document.addEventListener('visibilitychange', () => { pause(); if (!document.hidden) void check(); });
  window.addEventListener('pagehide', () => { active = false; pause(); });
  window.addEventListener('pageshow', event => { if (event.persisted) { active = true; void check(); } });
  void check();
})();
