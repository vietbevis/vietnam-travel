(function (window) {
  'use strict';

  const section = window.document.querySelector('[data-profile-email]');
  if (!section) return;
  const cardId = section.closest('[data-customer-profile]').dataset.cardId;
  const client = window.cardClient;
  const state = {
    start: section.querySelector('[data-email-start]'),
    confirm: section.querySelector('[data-email-confirm]'),
    login: section.querySelector('[data-email-relogin]')
  };
  const startForm = state.start.querySelector('form');
  const confirmForm = state.confirm.querySelector('form');
  const status = section.querySelector('[data-email-status]');
  const endpoint = '/account/profile/email/';
  let intentId, busy = false, generation = 0;

  function show(step) {
    confirmForm.reset();
    for (const [key, element] of Object.entries(state)) element.hidden = key !== step;
    state[step].querySelector('input, a')?.focus();
  }

  function attach(form, operation) {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      busy = true;
      const current = generation;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      status.textContent = 'Đang xử lý…';
      try { await operation(current); }
      catch (error) {
        if (current !== generation) return;
        if (error?.code === 'AUTH_REQUIRED') {
          status.textContent = 'Vui lòng đăng nhập lại bằng thẻ.';
          show('login');
        } else if (error?.code === 'PIN_CANCELLED') status.textContent = 'Đã hủy xác thực thẻ.';
        else if (error?.sw) status.textContent = error.message;
        else if (error?.code === 'Không kết nối được Card Agent') status.textContent = error.code;
        else status.textContent = 'Chưa thể đổi email. Kiểm tra thẻ, kết nối và thông tin xác minh rồi thử lại.';
      } finally {
        button.disabled = false;
        busy = false;
      }
    });
  }

  attach(startForm, async current => {
    if (!client) throw new Error('CARD_AGENT_UNAVAILABLE');
    const email = startForm.elements.email.value.trim();
    const info = await client.openSession({ expectedCardId: cardId, sync: false });
    if (info.cardType !== 1 || info.state !== 2 || info.mustChangePin) throw new Error('CARD_UNAVAILABLE');
    let pin = await client.askPin('Nhập PIN để đổi email');
    try { await client.verifyPin(pin); }
    finally { pin = ''; }
    const body = { email };
    const result = await client.authenticate({ challengeUrl: endpoint + 'challenge', verifyUrl: endpoint + 'verify',
      challengeBody: body, body });
    if (current !== generation) return;
    if (!/^[a-f0-9]{24}$/i.test(result.intentId)) throw new Error('SERVER_RESPONSE');
    intentId = result.intentId;
    status.textContent = result.message;
    show('confirm');
  });

  attach(confirmForm, async current => {
    if (!intentId) return;
    const body = JSON.stringify({ intentId, oldOtp: confirmForm.elements.oldOtp.value, newOtp: confirmForm.elements.newOtp.value });
    confirmForm.reset();
    const response = await window.fetch(endpoint + 'confirm', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
      credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal: window.AbortSignal.timeout(15000)
    });
    const result = await response.json();
    if (current !== generation) return;
    if (!response.ok || result.code !== 'success') throw Object.assign(new Error(), { code: result.errorCode });
    intentId = undefined;
    startForm.reset();
    status.textContent = result.message;
    show('login');
  });

  section.querySelector('[data-email-reset]').addEventListener('click', () => {
    if (busy) return;
    intentId = undefined;
    status.textContent = 'Có thể gửi lại mã sau 60 giây kể từ lần gửi trước.';
    show('start');
  });
  window.addEventListener('pagehide', () => {
    generation++;
    intentId = undefined;
    confirmForm.reset();
    if (!state.confirm.hidden) {
      state.confirm.hidden = true;
      state.start.hidden = false;
      status.textContent = '';
    }
  });
})(window);
