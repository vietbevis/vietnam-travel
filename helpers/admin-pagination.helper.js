const pageSizes = Object.freeze([5, 10, 20, 50, 100]);
const defaultSize = 10;
const digits = value => typeof value === 'string' && /^\d+$/.test(value);

function pageSize(query, fallback) {
  const requested = digits(query?.pageSize) ? Number(query.pageSize) : fallback;
  return pageSizes.includes(requested) ? requested : fallback;
}

function requestedPage(value) {
  return digits(value) ? Math.max(1, Math.min(Number(value), Number.MAX_SAFE_INTEGER)) : 1;
}

function paginate(query, totalRecord, fallback = defaultSize) {
  const limit = pageSize(query, fallback);
  const totalPage = Math.ceil(totalRecord / limit);
  const requested = requestedPage(query?.page);
  const page = Math.max(1, Math.min(requested, totalPage));
  return { limit, page, skip: (page - 1) * limit, totalRecord, totalPage, pageSizes };
}

function paginationLinks(paging, params, { pageKey = 'page', sizeKey = 'pageSize', anchor = '' } = {}) {
  function href(page, size) {
    const query = new URLSearchParams(params);
    query.set(pageKey, page);
    if (size !== undefined) query.set(sizeKey, size);
    return '?' + query + (anchor ? '#' + anchor : '');
  }
  return {
    ...paging, href, sizeKey, pageKey
  };
}

module.exports = { paginate, paginationLinks, requestedPage };
