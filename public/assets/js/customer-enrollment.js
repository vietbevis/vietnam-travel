(() => {
  const form = document.querySelector('[data-guest-enrollment]');
  if (!form) return;
  const status = form.querySelector('[data-enrollment-status]');
  const proof = form.querySelector('[data-enrollment-proof]');
  const send = form.querySelector('[data-send-enrollment]');
  let challengeId;
  let busy = false;
  async function post(path, body) {
    const response = await fetch(form.dataset.base + path, { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', redirect: 'error' });
    const data = await response.json();
    if (!response.ok || data.code !== 'success') throw new Error(data.message || 'Chưa thể xác minh.');
    return data;
  }
  async function perform(fn) {
    if (busy) return;
    busy = true;
    form.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try { await fn(); } catch (error) { status.textContent = error.message || 'Lỗi kết nối. Vui lòng thử lại.'; }
    finally { busy = false; form.querySelectorAll('button').forEach(button => { button.disabled = false; }); }
  }
  send.addEventListener('click', () => perform(async () => {
    if (!form.elements.email.value || !form.elements.email.reportValidity()) throw new Error('Hãy nhập email hợp lệ.');
    challengeId = undefined; proof.hidden = true; proof.textContent = '';
    const data = await post('/request', { email: form.elements.email.value });
    challengeId = data.challengeId; status.textContent = data.message;
  }));
  form.addEventListener('submit', event => {
    event.preventDefault();
    void perform(async () => {
      const invitation = form.elements.invitation.value;
      if (!invitation && !challengeId) throw new Error('Hãy gửi mã xác minh hoặc nhập mã mời trong email.');
      const data = await post(invitation ? '/invitation-confirm' : '/confirm', { ...(invitation ? { invitation } : { challengeId }), otp: form.elements.otp.value });
      challengeId = undefined; form.elements.otp.value = ''; form.elements.invitation.value = '';
      status.textContent = data.message; proof.textContent = data.proof; proof.hidden = false;
    });
  });
})();
