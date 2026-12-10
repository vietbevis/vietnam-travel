const kinds = ['Adult', 'Children', 'Baby'];
const validNumber = value => Number.isSafeInteger(value) && value >= 0;

function bookingProblem(tour, now = new Date()) {
  if (!tour || tour.deleted || tour.status !== 'active') return 'Tour đã ngừng hoạt động hoặc không còn tồn tại.';
  const departure = new Date(tour.departureDate).getTime();
  if (!Number.isFinite(departure) || departure <= Number(now)) return 'Tour đã quá ngày khởi hành hoặc chưa có ngày khởi hành hợp lệ.';
  if (!kinds.every(kind => validNumber(tour['priceNew' + kind]))) return 'Giá tour hiện chưa hợp lệ.';
  if (!kinds.every(kind => validNumber(tour['stock' + kind]))) return 'Thông tin số chỗ hiện chưa hợp lệ.';
  if (!kinds.some(kind => tour['stock' + kind] > 0)) return 'Tour đã hết chỗ.';
  return null;
}

function hydrateCartItem(selection, tour, city, publicCategory, now = new Date()) {
  const result = {
    tourId: selection.tourId, locationFrom: selection.locationFrom,
    checked: selection.checked === true,
    name: String(tour?.name || selection.name || 'Tour không còn mở bán').slice(0, 300),
    avatar: String(tour?.avatar || selection.avatar || '').slice(0, 2000),
    slug: String(tour?.slug || '').slice(0, 300),
    departureDateFormat: tour?.departureDate ? require('moment')(tour.departureDate).utcOffset(420).format('DD/MM/YYYY') : String(selection.departureDateFormat || ''),
    locationFromName: String(city?.name || selection.locationFromName || 'Điểm đi không còn hợp lệ').slice(0, 200),
    notices: []
  };
  let problem = bookingProblem(tour, now);
  if (!problem && !publicCategory) problem = 'Danh mục của tour hiện không mở bán.';
  if (!problem && (!city || !tour.locations?.some(id => String(id).toLowerCase() === selection.locationFrom.toLowerCase()))) {
    problem = 'Điểm khởi hành đã thay đổi hoặc không còn được hỗ trợ.';
  }
  let priceChanged = false, stockChanged = false;
  for (const kind of kinds) {
    const price = 'priceNew' + kind, stock = 'stock' + kind, quantity = 'quantity' + kind;
    result[quantity] = selection[quantity];
    result[price] = validNumber(tour?.[price]) ? tour[price] : validNumber(selection[price]) ? selection[price] : 0;
    result[stock] = validNumber(tour?.[stock]) ? tour[stock] : 0;
    priceChanged ||= selection[price] !== undefined && selection[price] !== result[price];
    stockChanged ||= selection[stock] !== undefined && selection[stock] !== result[stock];
    if (!problem && result[quantity] > result[stock]) problem = 'Số khách đã chọn vượt số chỗ còn lại. Vui lòng điều chỉnh số lượng.';
  }
  if (priceChanged) result.notices.push('Giá tour đã thay đổi. Giỏ hàng đang hiển thị giá mới nhất; hãy kiểm tra trước khi đặt.');
  if (stockChanged) result.notices.push('Số chỗ còn lại đã thay đổi. Giỏ hàng đang hiển thị số chỗ hiện tại.');
  if (problem) result.notices.push(problem);
  result.available = !problem;
  return result;
}
module.exports = { bookingProblem, hydrateCartItem, validNumber };
