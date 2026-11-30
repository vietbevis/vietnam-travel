(() => {
  function navigate(control, href, key) {
    if (!href || !/^\d+$/.test(control.value)) return;
    const url = new URL(href, window.location.href);
    url.searchParams.set(key, control.value);
    window.location.assign(url.href);
  }

  document.addEventListener('change', ({ target }) => {
    if (target.matches('select[data-list-page-size]')) {
      navigate(target, target.dataset.listPageSize, target.dataset.listSizeKey);
    } else if (target.matches('select[data-list-page-jump]')) {
      navigate(target, target.dataset.listPageJump, target.dataset.listPageKey);
    } else if (target.matches('select[data-list-auto-submit]')) {
      target.form?.requestSubmit();
    }
  });
})();
