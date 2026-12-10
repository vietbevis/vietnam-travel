(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TravelCart = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const key = item => JSON.stringify([String(item.tourId).toLowerCase(), String(item.locationFrom).toLowerCase()]);
  function parse(raw) {
    const rows = raw == null ? [] : JSON.parse(raw);
    if (!Array.isArray(rows) || rows.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new Error('Giỏ hàng không hợp lệ. Dữ liệu đã được giữ nguyên.');
    return rows;
  }
  function upsert(rows, item) {
    const result = rows.slice(), index = rows.findIndex(row => key(row) === key(item));
    if (index < 0) result.push(item); else result[index] = item;
    return result;
  }
  const escape = value => String(value ?? '').replace(/[&<>"']/g, letter => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[letter]));
  return { key, parse, upsert, escape };
});
