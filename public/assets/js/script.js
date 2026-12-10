// Menu Mobile
const buttonMenuMobile = document.querySelector(".header .inner-menu-mobile");
if (buttonMenuMobile) {
  const menu = document.querySelector(".header .inner-menu");
  const close = menu.querySelector("[data-nav-close]");
  const list = menu.firstElementChild;
  const more = list.querySelector("[data-nav-more]");
  const morePanel = more?.lastElementChild;
  const categories = Array.from(list.querySelectorAll(":scope > [data-nav-category]"));
  const fixed = Array.from(list.children).filter(item => item !== more &&
    !item.matches("[data-nav-category], .inner-mobile-close"));
  const mobile = matchMedia("(max-width: 991.98px)");
  const toggles = menu.querySelectorAll("[data-nav-toggle]");
  const panelFor = toggle => document.getElementById(toggle.getAttribute("aria-controls"));
  const positionPanel = toggle => {
    const panel = panelFor(toggle);
    panel.style.removeProperty("left");
    panel.style.removeProperty("top");
    panel.removeAttribute("data-align-end");
    toggle.removeAttribute("data-nav-left");
    if (mobile.matches) return;
    if (panel.parentElement.parentElement === list) {
      if (panel.getBoundingClientRect().right > innerWidth - 8) panel.setAttribute("data-align-end", "");
      return;
    }
    const anchor = panel.previousElementSibling.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    const left = anchor.right + bounds.width <= innerWidth - 8
      ? anchor.right - 1
      : anchor.left - bounds.width + 1;
    panel.style.left = Math.max(8, Math.min(left, innerWidth - bounds.width - 8)) + "px";
    panel.style.top = Math.max(8, Math.min(anchor.top, innerHeight - bounds.height - 8)) + "px";
    toggle.toggleAttribute("data-nav-left", left < anchor.left);
  };
  const setPanel = (toggle, open) => {
    if (!toggle) return;
    const panel = panelFor(toggle);
    toggle.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    if (open) positionPanel(toggle);
    else {
      panel.querySelectorAll('[data-nav-toggle][aria-expanded="true"]').forEach(child => {
        child.setAttribute("aria-expanded", "false");
        panelFor(child).hidden = true;
      });
    }
  };

  let frame;
  function fitCategories() {
    if (!more) return;
    const focused = document.activeElement;
    const focusedCategory = categories.find(item => item.contains(focused));
    const oldParents = categories.map(item => item.parentElement);
    const batch = new DocumentFragment();
    batch.append(...categories);
    list.insertBefore(batch, more);
    menu.toggleAttribute("data-nav-fit", !mobile.matches);

    let count = categories.length;
    if (!mobile.matches) {
      more.hidden = false;
      const gap = parseFloat(getComputedStyle(list).columnGap);
      const width = item => item.getBoundingClientRect().width + gap;
      const available = list.clientWidth - 1 + gap - fixed.reduce((sum, item) => sum + width(item), 0);
      const widths = categories.map(width);
      if (widths.reduce((sum, value) => sum + value, 0) > available) {
        let remaining = available - width(more);
        count = 0;
        while (count < widths.length && remaining >= widths[count]) remaining -= widths[count++];
      }
    }

    morePanel.append(...categories.slice(count));
    more.hidden = count === categories.length;
    const moreToggle = more.firstElementChild;
    if (more.hidden) setPanel(moreToggle, false);
    categories.forEach((item, index) => {
      if (item.parentElement !== oldParents[index]) {
        setPanel(item.querySelector(":scope > .inner-category-row > [data-nav-toggle]"), false);
      }
    });
    if (focusedCategory || more.contains(focused)) {
      let target = focused;
      if (focusedCategory && morePanel.contains(focusedCategory) && morePanel.hidden) target = moreToggle;
      else if (focusedCategory && focused.closest("[hidden]")) target = focusedCategory.querySelector("a");
      else if (more.hidden && focused === moreToggle) target = list.querySelector("a");
      if (!target.closest("[hidden]")) target.focus({ preventScroll: true });
    }
    menu.querySelectorAll('[data-nav-toggle][aria-expanded="true"]').forEach(positionPanel);
  }
  function requestFit() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fitCategories);
  }

  const setOpen = (open, restoreFocus = true) => {
    menu.classList.toggle("active", open);
    buttonMenuMobile.setAttribute("aria-expanded", String(open));
    if (open) close.focus();
    else {
      toggles.forEach(toggle => setPanel(toggle, false));
      if (restoreFocus) buttonMenuMobile.focus();
    }
  };
  buttonMenuMobile.addEventListener("click", () => setOpen(true));
  close.addEventListener("click", () => setOpen(false));
  menu.querySelector(".inner-overlay").addEventListener("click", () => setOpen(false));
  mobile.addEventListener("change", () => {
    setOpen(false, false);
    fitCategories();
  });
  toggles.forEach(toggle => {
    const item = toggle.closest("li");
    toggle.addEventListener("click", () => setPanel(toggle, panelFor(toggle).hidden));
    item.addEventListener("pointerenter", event => {
      if (event.pointerType === "mouse" && !mobile.matches) setPanel(toggle, true);
    });
    item.addEventListener("pointerleave", event => {
      if (event.pointerType === "mouse" && !mobile.matches) setPanel(toggle, false);
    });
    item.addEventListener("focusout", event => {
      if (event.relatedTarget && !item.contains(event.relatedTarget)) setPanel(toggle, false);
    });
  });
  menu.addEventListener("scroll", event => {
    if (!mobile.matches && event.target.matches(".inner-category-panel")) {
      event.target.querySelectorAll('[data-nav-toggle][aria-expanded="true"]').forEach(toggle => setPanel(toggle, false));
    }
  }, true);
  document.addEventListener("click", event => {
    toggles.forEach(toggle => {
      if (!toggle.closest("li").contains(event.target)) setPanel(toggle, false);
    });
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const open = Array.from(menu.querySelectorAll('[data-nav-toggle][aria-expanded="true"]')).reverse();
    const toggle = open.find(item => item.closest("li").contains(event.target)) || open[0];
    if (toggle) {
      setPanel(toggle, false);
      toggle.focus();
    } else if (menu.classList.contains("active")) setOpen(false);
  });
  menu.querySelectorAll("a").forEach(link => {
    if (link.getAttribute("href") === location.pathname) link.setAttribute("aria-current", "page");
    link.addEventListener("click", () => {
      if (mobile.matches) setOpen(false, false);
    });
  });
  if (more) {
    fitCategories();
    const observer = new ResizeObserver(requestFit);
    observer.observe(menu);
    window.addEventListener("resize", requestFit);
    document.fonts?.ready.then(requestFit);
    document.fonts?.addEventListener("loadingdone", requestFit);
  }
}
// End Menu Mobile

// Box Address Section 1
const boxAddressSection1 = document.querySelector(".section-1 .inner-form .inner-box.inner-address");
if (boxAddressSection1) {
  // Ẩn/hiện box suggest
  const input = boxAddressSection1.querySelector(".inner-input");

  input.addEventListener("focus", () => {
    boxAddressSection1.classList.add("active");
  })

  input.addEventListener("blur", () => {
    boxAddressSection1.classList.remove("active");
  })

  // Sự kiện click vào từng item
  const listItem = boxAddressSection1.querySelectorAll(".inner-suggest-list .inner-item");
  listItem.forEach(item => {
    item.addEventListener("mousedown", () => {
      const title = item.querySelector(".inner-item-title").textContent.trim();
      if (title) {
        input.value = title;
      }
    })
  })
}
// End Box Address Section 1

// Box User Section 1
const boxUserSection1 = document.querySelector(".section-1 .inner-form .inner-box.inner-user");
if (boxUserSection1) {
  // Hiện box quantity
  const input = boxUserSection1.querySelector(".inner-input");

  input.addEventListener("focus", () => {
    boxUserSection1.classList.add("active");
  })

  // Ẩn box quantity
  document.addEventListener("click", (event) => {
    // Kiểm tra nếu click không nằm trong khối `.inner-box.inner-user`
    if (!boxUserSection1.contains(event.target)) {
      boxUserSection1.classList.remove("active");
    }
  });

  // Thêm số lượng vào ô input
  const updateQuantityInput = () => {
    const listBoxNumber = boxUserSection1.querySelectorAll(".inner-count .inner-number");
    const listNumber = [];
    listBoxNumber.forEach(boxNumber => {
      const number = parseInt(boxNumber.innerHTML.trim());
      listNumber.push(number);
    })
    const value = `NL: ${listNumber[0]}, TE: ${listNumber[1]}, EB: ${listNumber[2]}`;
    input.value = value;
  }

  // Bắt sự kiện click nút up
  const listButtonUp = boxUserSection1.querySelectorAll(".inner-count .inner-up");
  listButtonUp.forEach(button => {
    button.addEventListener("click", () => {
      const parent = button.parentNode;
      const boxNumber = parent.querySelector(".inner-number");
      const number = parseInt(boxNumber.innerHTML.trim());
      const numberUpdate = number + 1;
      boxNumber.innerHTML = numberUpdate;
      updateQuantityInput();
    })
  })

  // Bắt sự kiện click nút down
  const listButtonDown = boxUserSection1.querySelectorAll(".inner-count .inner-down");
  listButtonDown.forEach(button => {
    button.addEventListener("click", () => {
      const parent = button.parentNode;
      const boxNumber = parent.querySelector(".inner-number");
      const number = parseInt(boxNumber.innerHTML.trim());
      if (number > 0) {
        const numberUpdate = number - 1;
        boxNumber.innerHTML = numberUpdate;
        updateQuantityInput();
      }
    })
  })
}
// End Box User Section 1

// Clock Expire
const clockExpire = document.querySelector("[clock-expire]");
if (clockExpire) {
  const expireDateTimeString = clockExpire.getAttribute("clock-expire");

  // Chuyển đổi chuỗi thời gian thành đối tượng Date
  const expireDateTime = new Date(expireDateTimeString);

  // Hàm cập nhật đồng hồ
  const updateClock = () => {
    const now = new Date();
    const remainingTime = expireDateTime - now; // quy về đơn vị mili giây

    if (remainingTime > 0) {
      const days = Math.floor(remainingTime / (24 * 60 * 60 * 1000));
      // Tính số ngày, 24 * 60 * 60 * 1000 Tích của các số này = số mili giây trong 1 ngày

      const hours = Math.floor((remainingTime / (60 * 60 * 1000)) % 24);
      // Tính số giờ, 60 * 60 * 1000 Chia remainingTime cho giá trị này để nhận được tổng số giờ.
      // % 24 Lấy phần dư khi chia tổng số giờ cho 24 để chỉ lấy số giờ còn lại trong ngày.

      const minutes = Math.floor((remainingTime / (60 * 1000)) % 60);
      // Tính số phút, 60 * 1000 Chia remainingTime cho giá trị này để nhận được tổng số phút.
      // % 60 Lấy phần dư khi chia tổng số phút cho 60 để chỉ lấy số phút còn lại trong giờ.

      const seconds = Math.floor((remainingTime / 1000) % 60);
      // Tính số giây, 1000 Chia remainingTime cho giá trị này để nhận được tổng số giây.
      // % 60 Lấy phần dư khi chia tổng số giây cho 60 để chỉ lấy số giây còn lại trong phút.

      // Cập nhật giá trị vào thẻ span
      const listBoxNumber = clockExpire.querySelectorAll('.inner-number');
      listBoxNumber[0].innerHTML = `${days}`.padStart(2, '0');
      listBoxNumber[1].innerHTML = `${hours}`.padStart(2, '0');
      listBoxNumber[2].innerHTML = `${minutes}`.padStart(2, '0');
      listBoxNumber[3].innerHTML = `${seconds}`.padStart(2, '0');
    } else {
      // Khi hết thời gian, dừng đồng hồ
      clearInterval(intervalClock);
    }
  }

  // Gọi hàm cập nhật đồng hồ mỗi giây
  const intervalClock = setInterval(updateClock, 1000);
}
// End Clock Expire

// Box Filter
const buttonFilterMobile = document.querySelector(".section-9 .inner-filter-mobile");
if (buttonFilterMobile) {
  const boxLeft = document.querySelector(".section-9 .inner-left");
  buttonFilterMobile.addEventListener("click", () => {
    boxLeft.classList.add("active");
  })

  const overlay = document.querySelector(".section-9 .inner-left .inner-overlay");
  overlay.addEventListener("click", () => {
    boxLeft.classList.remove("active");
  })
}
// End Box Filter

// Box Tour Info
const boxTourInfo = document.querySelector(".box-tour-info");
if (boxTourInfo) {
  const buttonReadMore = boxTourInfo.querySelector(".inner-read-more button");
  buttonReadMore.addEventListener("click", () => {
    boxTourInfo.classList.add("active");
  })

  if (window.Viewer) new Viewer(boxTourInfo);
}
// End Box Tour Info

// Khởi tạo AOS
if (window.AOS) window.AOS.init();
else document.documentElement.classList.add("no-aos");
// Hết Khởi tạo AOS

// Swiper Section 2
function tourCarousel(selector, breakpoints) {
  const element = document.querySelector(selector);
  if (!element) return;
  const slideCount = element.querySelectorAll(".swiper-wrapper > .swiper-slide").length;
  if (!window.Swiper || slideCount < 2) {
    element.classList.add("swiper-static");
    return;
  }
  const maxVisible = Math.max(...Object.values(breakpoints).map(point => point.slidesPerView));
  const pagination = element.querySelector(".swiper-pagination");
  const loop = slideCount >= maxVisible + 1;
  return new window.Swiper(element, {
    slidesPerView: 1,
    spaceBetween: 20,
    autoplay: matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { delay: 4000 },
    loop,
    rewind: !loop,
    watchOverflow: true,
    ...(pagination ? { pagination: { el: pagination, clickable: true } } : {}),
    breakpoints
  });
}
tourCarousel(".swiper-section-2", { 992: { slidesPerView: 2 }, 1200: { slidesPerView: 3 } });
tourCarousel(".swiper-section-3", { 576: { slidesPerView: 2 }, 992: { slidesPerView: 3 } });

// Swiper Box Images
const boxImages = document.querySelector(".box-images");
if (boxImages && window.Swiper) {
  const swiperBoxImagesThumb = new Swiper(".swiper-box-images-thumb", {
    spaceBetween: 5,
    slidesPerView: 4,
    breakpoints: {
      576: {
        spaceBetween: 10,
      },
    },
  });

  const swiperBoxImagesMain = new Swiper(".swiper-box-images-main", {
    spaceBetween: 0,
    thumbs: {
      swiper: swiperBoxImagesThumb,
    },
  });
}
// End Swiper Box Images

// Zoom Box Images Main
const boxImagesMain = document.querySelector(".box-images .inner-images-main");
if (boxImagesMain && window.Viewer) {
  new Viewer(boxImagesMain);
}
// End Zoom Box Images Main

// Box Tour Schedule
const boxTourSchedule = document.querySelector(".box-tour-schedule");
if (boxTourSchedule && window.Viewer) {
  new Viewer(boxTourSchedule);
}
// End Box Tour Schedule

// Newsletter
const emailForm = document.querySelector("#email-form");
if (emailForm) {
  emailForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = emailForm.querySelector('button[type="submit"]');
    if (button.disabled || !emailForm.reportValidity()) return;
    button.disabled = true;
    try {
      await travelRequest("/contact/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: emailForm.elements.email.value })
      });
      location.reload();
    } catch (error) {
      showTravelNotice(error.message || "Chưa nhận được kết quả đăng ký.", "error");
    } finally {
      button.disabled = false;
    }
  });
}

// Order Form
const orderForm = document.querySelector("#order-form");
if (orderForm) {
  const pendingKey = "vt.checkout.pending.v1";
  const feedback = orderForm.querySelector("[data-checkout-feedback]");
  const submitButton = orderForm.querySelector('button[type="submit"]');
  let submitting = false;
  const itemKey = item => JSON.stringify([
    String(item.tourId).toLowerCase(), String(item.locationFrom).toLowerCase(), item.quantityAdult, item.quantityChildren, item.quantityBaby
  ]);
  const readCart = () => TravelCart.parse(localStorage.getItem("cart"));

  function setBusy(value) {
    submitting = submitButton.disabled = value;
    orderForm.setAttribute("aria-busy", String(value));
  }

  function completeOrder(data, pending) {
    const booked = new Set(Array.isArray(data.bookedItems) ? data.bookedItems.map(itemKey) : pending.booked || []);
    localStorage.setItem("cart", JSON.stringify(readCart().filter(item => !booked.has(itemKey(item)))));
    sessionStorage.removeItem(pendingKey);
    const gateway = ["zalopay", "vnpay", "card"].includes(data.paymentMethod) &&
      data.paymentStatus === "unpaid" && data.orderStatus !== "cancel";
    const destination = gateway ? "payment-" + data.paymentMethod : "success";
    window.location.assign("/order/" + destination + "?orderId=" + encodeURIComponent(data.orderId));
  }

  async function checkoutSession() {
    const load = async () => {
      const response = await fetch("/order/checkout-session", { cache: "no-store", signal: AbortSignal.timeout(15000) });
      const data = await response.json();
      if (!response.ok || data.code !== "success") throw new Error(data.message);
      return data;
    };
    const locks = window.navigator?.locks;
    return locks ? locks.request("vt.checkout.session", load) : load();
  }

  function readPending() {
    const value = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
    return typeof value?.intentId === "string" && typeof value.scopeTag === "string" ? value : null;
  }

  async function recoverOrder(pending) {
    feedback.textContent = "Đang kiểm tra kết quả lần đặt trước…";
    const response = await fetch("/order/checkout-status", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intentId: pending.intentId }), signal: AbortSignal.timeout(15000)
    });
    const data = await response.json();
    if (response.ok && data.code === "success") {
      completeOrder(data, pending);
      return true;
    }
    if (["INTENT_CLOSED", "INTENT_EXPIRED_NOT_CREATED"].includes(data.errorCode)) sessionStorage.removeItem(pendingKey);
    feedback.textContent = data.errorCode === "INVALID_INTENT"
      ? "Phiên hiện tại chưa thể mở lần đặt trước. Hãy dùng cùng phiên khách hoặc đăng nhập bằng đúng thẻ đã dùng khi đặt. Nếu phiên khách đã hết hạn, hãy liên hệ hỗ trợ để đối soát."
      : data.message || "Chưa xác định được kết quả lần đặt trước.";
    return data.errorCode !== "ORDER_NOT_FOUND";
  }

  async function resumeCheckout() {
    if (submitting) return;
    try {
      const pending = readPending();
      if (!pending) return;
      setBusy(true);
      await recoverOrder(pending);
    } catch {
      feedback.textContent = "Chưa nhận được kết quả. Trang sẽ kiểm tra lại khi tải hoặc khi gửi tiếp lần đặt này.";
    } finally {
      setBusy(false);
    }
  }

  orderForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (submitting) return;
    const phoneInput = orderForm.elements.phone;
    const phone = phoneInput.value.trim();
    if (!/^\+?[0-9 .()\-]+$/.test(phone) || phone.length > 25 || phone.replace(/\D/g, "").length < 7) {
      phoneInput.setCustomValidity("Số điện thoại không đúng định dạng.");
      phoneInput.reportValidity();
      return;
    }
    setBusy(true);
    let pending;
    try {
      pending = readPending();
      if (pending && await recoverOrder(pending)) return;
      if (!window.TravelCartUI.isReady()) {
        feedback.textContent = "Đang kiểm tra giỏ hàng hoặc chưa tải được dữ liệu mới nhất. Hãy thử lại.";
        return;
      }
      if (readCart().some(item => item.checked && !item.available)) {
        feedback.textContent = "Có tour không thể đặt. Vui lòng kiểm tra cảnh báo trong giỏ hàng.";
        return;
      }
      const items = readCart().filter(item => item.checked && item.quantityAdult + item.quantityChildren + item.quantityBaby > 0)
        .map(({ tourId, locationFrom, quantityAdult, quantityChildren, quantityBaby, priceNewAdult, priceNewChildren, priceNewBaby }) =>
          ({ tourId, locationFrom, quantityAdult, quantityChildren, quantityBaby, expectedPrices: [priceNewAdult, priceNewChildren, priceNewBaby] }));
      if (!items.length) {
        feedback.textContent = "Vui lòng chọn ít nhất một tour.";
        return;
      }
      if (!pending) {
        const checkout = await checkoutSession();
        pending = { intentId: checkout.intentId, scopeTag: checkout.scopeTag, booked: items.map(itemKey) };
      } else if (!pending.booked) {
        pending.booked = items.map(itemKey);
      }
      sessionStorage.setItem(pendingKey, JSON.stringify(pending));
      feedback.textContent = "Đang gửi đơn đặt tour…";
      const response = await fetch("/order/create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          fullName: orderForm.elements.fullName.value, phone, note: orderForm.elements.note.value,
          paymentMethod: orderForm.elements.method.value, items, intentId: pending.intentId
        })
      });
      const data = await response.json();
      if (response.ok && data.code === "success") {
        completeOrder(data, { ...pending, booked: items.map(itemKey) });
        return;
      }
      if (["INTENT_CONFLICT", "INTENT_EXPIRED", "INTENT_CLOSED", "ORDER_CREATE_FAILED"].includes(data.errorCode)) {
        await recoverOrder(pending);
      } else if (data.errorCode === "INSUFFICIENT_BALANCE") {
        feedback.textContent = "";
        await showTravelNotice(data.message || "Hãy nạp thêm tiền hoặc chọn phương thức thanh toán khác.", "warning", {
          title: "Số dư ví không đủ", fallbackTarget: feedback
        });
      } else {
        feedback.textContent = data.message || "Không thể hoàn tất lần đặt tour này.";
        if (["OUT_OF_STOCK", "PRICE_CHANGED", "INVALID_TOUR"].includes(data.errorCode)) void drawCart();
      }
    } catch {
      try {
        if (pending && await recoverOrder(pending)) return;
      } catch {
        // The same intent is kept for a later request.
      }
      feedback.textContent = "Chưa xác định được kết quả đặt tour. Tải lại trang hoặc gửi lại trong cùng phiên để tiếp tục.";
    } finally {
      setBusy(false);
    }
  });
  void resumeCheckout();
  window.addEventListener("pageshow", event => { if (event.persisted) void resumeCheckout(); });
  orderForm.elements.phone.addEventListener("input", event => event.target.setCustomValidity(""));

  // List Input Method
  const listInputMethod = orderForm.querySelectorAll("input[name='method']");
  const elementInfoBank = orderForm.querySelector(".inner-info-bank");

  listInputMethod.forEach(inputMethod => {
    inputMethod.addEventListener("change", () => {
      if (feedback.textContent.startsWith("Số dư ví không đủ.")) feedback.textContent = "";
      if (inputMethod.value == "bank") {
        elementInfoBank.classList.add("active");
      } else {
        elementInfoBank.classList.remove("active");
      }
    })
  })
  // End List Input Method
}
// End Order Form

// Alert
const alertTime = document.querySelector("[alert-time]");
if (alertTime) {
  let time = alertTime.getAttribute("alert-time");
  time = time ? parseInt(time) : 4000;
  setTimeout(() => {
    alertTime.remove(); // Xóa phần tử khỏi giao diện
  }, time);
}
// End Alert

// Box Filter
const boxFilter = document.querySelector(".box-filter");
if (boxFilter && !boxFilter.matches("[data-tour-filter]")) {
  const url = new URL(`${window.location.origin}/search`);

  const buttonApply = boxFilter.querySelector(".inner-button");

  const filterList = [
    "locationFrom",
    "locationTo",
    "departureDate",
    "stockAdult",
    "stockChildren",
    "stockBaby",
    "price"
  ];

  buttonApply.addEventListener("click", () => {
    filterList.forEach(name => {
      const value = boxFilter.querySelector(`[name="${name}"]`).value;
      if (value) {
        url.searchParams.set(name, value);
      } else {
        url.searchParams.delete(name);
      }
    })

    window.location.href = url.href;
  })
}
// End Box Filter

// Form Search
const formSearch = document.querySelector("[form-search]");
if (formSearch) {
  const url = new URL(`${window.location.origin}/search`);

  formSearch.addEventListener("submit", (event) => {
    event.preventDefault();

    // Điểm đến
    const locationTo = formSearch.locationTo.value;
    if (locationTo) {
      url.searchParams.set("locationTo", locationTo);
    } else {
      url.searchParams.delete("locationTo");
    }

    // Số lượng
    const stockAdult = parseInt(formSearch.querySelector("[stock-adult]").innerHTML);
    if (stockAdult > 0) {
      url.searchParams.set("stockAdult", stockAdult);
    } else {
      url.searchParams.delete("stockAdult");
    }

    const stockChildren = parseInt(formSearch.querySelector("[stock-children]").innerHTML);
    if (stockChildren > 0) {
      url.searchParams.set("stockChildren", stockChildren);
    } else {
      url.searchParams.delete("stockChildren");
    }

    const stockBaby = parseInt(formSearch.querySelector("[stock-baby]").innerHTML);
    if (stockBaby > 0) {
      url.searchParams.set("stockBaby", stockBaby);
    } else {
      url.searchParams.delete("stockBaby");
    }

    // Ngày khởi hành
    const departureDate = formSearch.departureDate.value;
    if (departureDate) {
      url.searchParams.set("departureDate", departureDate);
    } else {
      url.searchParams.delete("departureDate");
    }

    window.location.href = url.href;
  })
}
// End Form Search

const readPassengerQuantity = (value, maximum) => {
  const raw = String(value).trim();
  const limit = Number(maximum);

  if (!/^\d+$/.test(raw)) return null;

  const quantity = Number(raw);

  if (
    !Number.isSafeInteger(quantity) ||
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    quantity > limit
  ) {
    return null;
  }

  return quantity;
};
// End Validation số lượng hành khách

// Box Tour Detail
const boxTourDetail = document.querySelector(".box-tour-detail");
const buttonAddToCart = boxTourDetail?.querySelector(".inner-button-add-cart:not(:disabled)");
if (buttonAddToCart) {
  // Bước 1
  const inputStockAdult = document.querySelector("[input-stock-adult]");
  const inputStockChildren = document.querySelector("[input-stock-children]");
  const inputStockBaby = document.querySelector("[input-stock-baby]");

  // Bước 3
  const drawBoxDetail = () => {
    const quantityAdult = readPassengerQuantity(
      inputStockAdult.value, inputStockAdult.max
    );
    const quantityChildren = readPassengerQuantity(
      inputStockChildren.value, inputStockChildren.max
    );
    const quantityBaby = readPassengerQuantity(
      inputStockBaby.value, inputStockBaby.max
    );

    if ([quantityAdult, quantityChildren, quantityBaby].includes(null)) {
      return;
    }

    const stockAdult = document.querySelector("[stock-adult]");
    const stockChildren = document.querySelector("[stock-children]");
    const stockBaby = document.querySelector("[stock-baby]");

    stockAdult.innerHTML = quantityAdult;
    stockChildren.innerHTML = quantityChildren;
    stockBaby.innerHTML = quantityBaby;

    const priceAdult = parseInt(inputStockAdult.getAttribute("price"));
    const priceChildren = parseInt(inputStockChildren.getAttribute("price"));
    const priceBaby = parseInt(inputStockBaby.getAttribute("price"));
    const totalPrice = (quantityAdult * priceAdult) + (quantityChildren * priceChildren) + (quantityBaby * priceBaby);
    const elementTotalPrice = document.querySelector("[total-price]");
    elementTotalPrice.innerHTML = totalPrice.toLocaleString("vi-VN");
  }

  // Bước 2

  const passengerInputs = [
    inputStockAdult,
    inputStockChildren,
    inputStockBaby
  ];

  passengerInputs.forEach(input => {
    input.dataset.lastValid =
      readPassengerQuantity(input.value, input.max) ?? 0;

    input.addEventListener("change", () => {
      const quantity = readPassengerQuantity(
        input.value,
        input.max
      );

      if (quantity === null) {
        showTravelNotice(
          `Số khách không hợp lệ. ` +
          `Số chỗ còn tối đa: ${input.max}`
        );

        input.value = input.dataset.lastValid;
      } else {
        input.dataset.lastValid = quantity;
      }

      drawBoxDetail();
    });
  });


  // Bước 4
  buttonAddToCart.addEventListener("click", () => {
    const tourId = buttonAddToCart.getAttribute("tour-id");

    const quantityAdult = readPassengerQuantity(
      inputStockAdult.value, inputStockAdult.max
    );
    const quantityChildren = readPassengerQuantity(
      inputStockChildren.value, inputStockChildren.max
    );
    const quantityBaby = readPassengerQuantity(
      inputStockBaby.value, inputStockBaby.max
    );

    if ([quantityAdult, quantityChildren, quantityBaby].includes(null)) {
      showTravelNotice("Số lượng hành khách không hợp lệ hoặc vượt số chỗ còn lại!");
      return;
    }

    if (quantityAdult + quantityChildren + quantityBaby === 0) {
      showTravelNotice("Vui lòng chọn ít nhất một hành khách!");
      return;
    }

    const locationFrom = boxTourDetail.querySelector("[location-from]").value;

    if (quantityAdult > 0 || quantityChildren > 0 || quantityBaby > 0) {
      const cartItem = {
        tourId: tourId,
        quantityAdult: quantityAdult,
        quantityChildren: quantityChildren,
        quantityBaby: quantityBaby,
        locationFrom: locationFrom,
        checked: true,
        priceNewAdult: Number(inputStockAdult.getAttribute("price")),
        priceNewChildren: Number(inputStockChildren.getAttribute("price")),
        priceNewBaby: Number(inputStockBaby.getAttribute("price")),
        stockAdult: Number(inputStockAdult.max),
        stockChildren: Number(inputStockChildren.max),
        stockBaby: Number(inputStockBaby.max)
      };

      let cart;
      try { cart = TravelCart.parse(localStorage.getItem("cart")); }
      catch { showTravelNotice("Chưa đọc được giỏ hàng. Dữ liệu đã được giữ nguyên.", "error"); return; }

      const indexItemExist = cart.findIndex(item => TravelCart.key(item) === TravelCart.key(cartItem));
      if (indexItemExist != -1) {
        cart[indexItemExist] = cartItem;
      } else {
        cart.push(cartItem);
      }

      localStorage.setItem("cart", JSON.stringify(cart));
      window.location.href = "/cart";
    }
  })
}
// End Box Tour Detail

// Initial Cart
const cart = localStorage.getItem("cart");
if (!cart) {
  localStorage.setItem("cart", JSON.stringify([]));
}
// End Initial Cart

// Mini Cart
const miniCart = document.querySelector("[mini-cart]");
if (miniCart) {
  try {
    const cart = TravelCart.parse(localStorage.getItem("cart"));
    miniCart.textContent = cart.length;
  } catch { miniCart.textContent = "!"; }
}
// End Mini Cart

// Page Cart
const drawCart = () => window.TravelCartUI.draw();
const pageCart = document.querySelector('[page-cart]');
if (pageCart) void drawCart();
// End Page Cart


// Sắp xếp và phân trang tour
const tourListPage = document.querySelector(".section-9");

if (tourListPage) {
  const navigate = (key, value) => {
    const url = new URL(window.location.href);
    url.searchParams.set(key, value);

    if (key === "sort") {
      url.searchParams.set("page", "1");
    }

    window.location.href = url.toString();
  };

  tourListPage.querySelectorAll("[data-sort]")
    .forEach(button => {
      button.addEventListener("click", () => {
        navigate("sort", button.dataset.sort);
      });
    });

  tourListPage.querySelectorAll("[data-page]")
    .forEach(button => {
      button.addEventListener("click", () => {
        navigate("page", button.dataset.page);
      });
    });
}
