(function (root) {
  const state = root.TravelCart;
  let generation = 0;
  let ready = false;
  const read = () => state.parse(localStorage.getItem('cart'));
  const money = value => Number.isSafeInteger(value) && value >= 0 ? value.toLocaleString('vi-VN') : 'Chưa xác định';
  const esc = state.escape;
  const safeImage = value => /^(?:https?:\/\/|\/(?!\/))/.test(value || '') ? esc(value) : '';
  function feedback(text) {
    const node = document.querySelector('[data-cart-feedback]');
    if (node) node.textContent = text;
  }
  function update(key, work) {
    const rows = read();
    const index = rows.findIndex(row => state.key(row) === key);
    if (index < 0) return;
    work(rows, index);
    localStorage.setItem('cart', JSON.stringify(rows));
  }
  async function draw() {
    const list = document.querySelector('[cart-list]');
    if (!list) return;
    const current = ++generation;
    ready = false;
    const saved = localStorage.getItem('cart');
    try {
      const rows = state.parse(saved);
      feedback('Đang cập nhật giá, số chỗ và trạng thái tour…');
      const response = await fetch('/cart/detail', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rows), signal: AbortSignal.timeout(15000), cache: 'no-store'
      });
      const data = await response.json();
      if (current !== generation) return;
      if (localStorage.getItem('cart') !== saved) return draw();
      if (!response.ok || data.code !== 'success' || !Array.isArray(data.cart) || data.cart.length !== rows.length) {
        throw new Error(data.message || 'Không thể cập nhật giỏ hàng. Dữ liệu giỏ hàng đã được giữ nguyên.');
      }
      const quantities = [['Adult', 'Người lớn'], ['Children', 'Trẻ em'], ['Baby', 'Em bé']];
      list.innerHTML = data.cart.map(item => {
        const itemKey = esc(state.key(item));
        const link = item.slug ? '/tour/detail/' + encodeURIComponent(item.slug) : '';
        const name = link ? `<a href="${link}">${esc(item.name)}</a>` : esc(item.name);
        return `<div class="inner-tour-item" data-cart-key="${itemKey}">
          <div class="inner-actions"><button type="button" class="inner-delete" data-cart-delete aria-label="Bỏ tour khỏi giỏ"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
          <input class="inner-check" type="checkbox" data-cart-check aria-label="Chọn tour để đặt" ${item.checked ? 'checked' : ''}></div>
          <div class="inner-product"><div class="inner-image">${item.avatar ? `<img src="${safeImage(item.avatar)}" alt="">` : ''}</div>
          <div class="inner-content"><div class="inner-title">${name}</div><div class="inner-meta">
          <div class="inner-meta-item">Ngày Khởi Hành: <b>${esc(item.departureDateFormat)}</b></div>
          <div class="inner-meta-item">Khởi Hành Tại: <b>${esc(item.locationFromName)}</b></div>
          <div class="inner-meta-item">Chỗ còn hiện tại: <b>Người lớn ${item.stockAdult}, Trẻ em ${item.stockChildren}, Em bé ${item.stockBaby}</b></div>
          ${(item.notices || []).map(message => `<p class="card-alert card-alert-warning" role="status">${esc(message)}</p>`).join('')}
          </div></div></div><div class="inner-quantity"><div class="inner-label">Số Lượng Hành Khách</div><div class="inner-list">
          ${quantities.map(([kind, label]) => `<div class="inner-item"><div class="inner-item-label">${label}:</div>
          <div class="inner-item-input"><input type="number" min="0" max="${item['stock' + kind]}" step="1" value="${item['quantity' + kind]}" data-cart-quantity="quantity${kind}" aria-label="Số ${label.toLowerCase()}"></div>
          <div class="inner-item-price"><span>${item['quantity' + kind]}</span><span>x</span><span class="inner-highlight">${money(item['priceNew' + kind])}</span></div></div>`).join('')}
          </div></div></div>`;
      }).join('');
      // Persist only after the complete successful response has been checked.
      localStorage.setItem('cart', JSON.stringify(data.cart));
      const mini = document.querySelector('[mini-cart]');
      if (mini) mini.textContent = data.cart.length;
      const subtotal = data.cart.reduce((sum, item) => item.checked && item.available ? sum + quantities.reduce((amount, [kind]) => amount + item['priceNew' + kind] * item['quantity' + kind], 0) : sum, 0);
      const percent = Number(document.querySelector('[page-cart]').dataset.discountPercent) || 0;
      const discount = Math.round(subtotal * percent / 100);
      for (const [selector, value] of [['cart-sub-total', subtotal], ['cart-total', subtotal - discount], ['cart-discount', discount]]) {
        const node = document.querySelector('[' + selector + ']');
        if (node) node.textContent = money(value);
      }
      ready = true;
      feedback(!data.cart.length ? 'Giỏ hàng chưa có tour.' : data.cart.some(item => item.checked && !item.available) ? 'Có tour đang chọn không thể đặt. Điều chỉnh số khách hoặc bỏ chọn tour đó; các mục vẫn được giữ trong giỏ.' : 'Đã cập nhật giỏ hàng. Vui lòng kiểm tra thông tin trước khi đặt.');
    } catch (error) {
      if (current === generation) feedback(error.name === 'SyntaxError' ? 'Chưa đọc được giỏ hàng. Dữ liệu đã được giữ nguyên, vui lòng thử lại.' : error.message || 'Không thể tải giỏ hàng. Dữ liệu đã được giữ nguyên.');
    }
  }
  document.addEventListener('change', event => {
    const control = event.target, row = control.closest('[data-cart-key]');
    if (!row) return;
    try {
      if (control.matches('[data-cart-check]')) update(row.dataset.cartKey, (rows, index) => { rows[index].checked = control.checked; });
      else if (control.matches('[data-cart-quantity]')) {
        const value = /^\d+$/.test(control.value) ? Number(control.value) : NaN;
        if (!Number.isSafeInteger(value) || value < 0 || value > Number(control.max)) throw new Error('Số khách không hợp lệ hoặc vượt số chỗ hiện tại.');
        update(row.dataset.cartKey, (rows, index) => {
          const revised = { ...rows[index], [control.dataset.cartQuantity]: value };
          if (revised.quantityAdult + revised.quantityChildren + revised.quantityBaby < 1) throw new Error('Mỗi tour phải có ít nhất một hành khách.');
          rows[index] = revised;
        });
      } else return;
      void draw();
    } catch (error) { root.showTravelNotice(error.message); void draw(); }
  });
  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-cart-delete]');
    if (!button || button.disabled) return;
    button.disabled = true;
    try {
      if (!await root.confirmTravelAction({ title: 'Bỏ tour khỏi giỏ?', message: 'Bạn có thể thêm lại tour từ trang chi tiết.', confirmText: 'Bỏ tour' })) return;
      update(button.closest('[data-cart-key]').dataset.cartKey, (rows, index) => rows.splice(index, 1));
      await draw();
    } catch (error) { root.showTravelNotice(error.message); }
    finally { button.disabled = false; }
  });
  root.TravelCartUI = { draw, isReady: () => ready };
  root.addEventListener('storage', event => { if (event.key === 'cart' || event.key === null) void draw(); });
})(window);
