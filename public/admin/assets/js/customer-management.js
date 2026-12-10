(() => {
  const status = document.querySelector('[data-customer-status]');
  const message = text => { if (status) status.textContent = text; };
  async function request(url, method, body) {
    const response = await fetch(url, { method, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const data = await response.json();
    if (!response.ok || data.code !== 'success') throw new Error(data.message || 'Chưa thể cập nhật.');
    return data;
  }
  document.querySelectorAll('[data-customer-form], [data-customer-enroll], [data-customer-invitation]').forEach(form => {
    let busy = false;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || !form.reportValidity()) return;
      busy = true;
      const button = form.querySelector('button[type="submit"]'); button.disabled = true;
      try {
        const data = await request(form.dataset.api, form.dataset.method || 'POST', Object.fromEntries(new FormData(form)));
        message(data.message || 'Đã lưu hồ sơ.');
        if (form.hasAttribute('data-customer-enroll')) form.elements.proof.value = '';
        if (form.dataset.return) location.assign(form.dataset.return); else if (!form.hasAttribute('data-customer-invitation')) location.reload();
      } catch (error) { message(error.message || 'Không nhận được phản hồi. Hãy kiểm tra kết quả trước khi gửi lại.'); }
      finally { busy = false; button.disabled = false; }
    });
  });
  document.querySelectorAll('[data-customer-action]').forEach(button => button.addEventListener('click', async () => {
    if (button.disabled) return;
    if (button.dataset.confirm && !await window.confirmTravelAction({ title: 'Lưu trữ hồ sơ khách hàng', message: button.dataset.confirm, confirmText: 'Chuyển vào thùng rác' })) return;
    button.disabled = true;
    try {
      await request(button.dataset.customerAction, 'PATCH');
      if (button.dataset.return) location.assign(button.dataset.return); else location.reload();
    } catch (error) { message(error.message || 'Không nhận được phản hồi. Hãy kiểm tra kết quả trước khi thử lại.'); }
    finally { button.disabled = false; }
  }));
})();
