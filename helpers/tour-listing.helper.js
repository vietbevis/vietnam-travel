const moment = require('moment');
const slugify = require('slugify');
const categoryHelper = require('./category.helper');

const sortOptions = {
  price_asc: { priceNewAdult: 1, _id: 1 },
  price_desc: { priceNewAdult: -1, _id: 1 },
  discount_desc: { discountRate: -1, position: -1, _id: 1 },
  views_desc: { viewCount: -1, position: -1, _id: 1 }
};
const filterNames = ['q', 'locationFrom', 'locationTo', 'departureDate', 'stockAdult', 'stockChildren', 'stockBaby', 'price'];
const queryNames = [...filterNames, 'sort', 'page'];
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function normalizeQuery(query = {}) {
  const filters = Object.fromEntries(filterNames.map(name => [name, '']));
  const listErrors = [];
  const input = {};
  for (const name of queryNames) {
    if (query[name] === undefined) continue;
    if (typeof query[name] !== 'string' || query[name].length > 200) {
      listErrors.push('Tham số tìm kiếm không hợp lệ.');
      continue;
    }
    input[name] = query[name].trim();
  }
  for (const name of ['q', 'locationTo']) filters[name] = input[name] || '';
  if (input.locationFrom) {
    if (categoryHelper.isCategoryId(input.locationFrom)) filters.locationFrom = input.locationFrom.toLowerCase();
    else listErrors.push('Điểm đi không hợp lệ.');
  }
  if (input.departureDate) {
    const day = moment(input.departureDate, 'YYYY-MM-DD', true);
    if (day.isValid() && /^\d{4}-\d{2}-\d{2}$/.test(input.departureDate)) filters.departureDate = input.departureDate;
    else listErrors.push('Ngày khởi hành không hợp lệ.');
  }
  for (const name of ['stockAdult', 'stockChildren', 'stockBaby']) {
    if (!input[name]) continue;
    const quantity = Number(input[name]);
    if (/^\d+$/.test(input[name]) && Number.isSafeInteger(quantity)) filters[name] = String(quantity);
    else listErrors.push('Số lượng hành khách phải là số nguyên không âm.');
  }
  if (input.price) {
    const range = /^(\d+)-(\d+)$/.exec(input.price);
    const min = range && Number(range[1]), max = range && Number(range[2]);
    if (range && Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max) filters.price = `${min}-${max}`;
    else listErrors.push('Khoảng giá không hợp lệ.');
  }
  const sortKey = Object.hasOwn(sortOptions, input.sort || '') ? input.sort : 'discount_desc';
  if (input.sort && !Object.hasOwn(sortOptions, input.sort)) listErrors.push('Thứ tự sắp xếp không hợp lệ.');
  let requestedPage = 1;
  if (input.page) {
    const number = Number(input.page);
    if (/^\d+$/.test(input.page) && Number.isSafeInteger(number) && number > 0) requestedPage = number;
    else listErrors.push('Số trang không hợp lệ.');
  }
  return { filters, sortKey, requestedPage, listErrors: [...new Set(listErrors)] };
}

function buildFind(filters, tree, node) {
  const find = { deleted: false, status: 'active', ...(node
    ? { category: { $in: categoryHelper.categoryReferences(categoryHelper.treeIds([node])) } }
    : categoryHelper.publicTourCategoryFilter(tree)) };
  if (filters.locationFrom) find.locations = filters.locationFrom;
  const and = [];
  for (const name of ['q', 'locationTo']) {
    if (!filters[name]) continue;
    const slug = slugify(filters[name], { lower: true });
    const or = [{ name: new RegExp(escapeRegex(filters[name]), 'i') }];
    if (slug) or.push({ slug: new RegExp(escapeRegex(slug), 'i') });
    and.push({ $or: or });
  }
  if (and.length) find.$and = and;
  if (filters.departureDate) {
    const start = new Date(`${filters.departureDate}T00:00:00+07:00`);
    find.departureDate = { $gte: start, $lt: new Date(start.getTime() + 86400000) };
  }
  for (const name of ['stockAdult', 'stockChildren', 'stockBaby']) {
    if (filters[name]) find[name] = { $gte: Number(filters[name]) };
  }
  if (filters.price) {
    const [min, max] = filters.price.split('-').map(Number);
    find.priceNewAdult = { $gte: min, $lte: max };
  }
  return find;
}

const formatTourDates = tours => {
  for (const tour of tours) tour.departureDateFormat = tour.departureDate
    ? moment(tour.departureDate).utcOffset(7).format('DD/MM/YYYY') : 'Chưa xác định';
  return tours;
};

async function listTours(Tour, query, tree = [], node = null) {
  const normalized = normalizeQuery(query);
  const { filters, sortKey, listErrors } = normalized;
  const limit = 9;
  const find = buildFind(filters, tree, node);
  const totalTour = listErrors.length ? 0 : await Tour.countDocuments(find);
  const totalPages = Math.ceil(totalTour / limit);
  const page = Math.min(normalized.requestedPage, Math.max(1, totalPages));
  const startPage = Math.max(1, Math.min(page - 2, totalPages - 4));
  const pageNumbers = Array.from({ length: Math.min(5, totalPages) }, (_, index) => startPage + index);
  const tourList = listErrors.length || !totalTour ? [] : await Tour.aggregate([
    { $match: find },
    { $addFields: { discountRate: { $cond: [
      { $and: [{ $isNumber: '$priceAdult' }, { $isNumber: '$priceNewAdult' }, { $gt: ['$priceAdult', 0] }] },
      { $divide: [{ $subtract: ['$priceAdult', '$priceNewAdult'] }, '$priceAdult'] }, 0
    ] } } },
    { $sort: sortOptions[sortKey] }, { $skip: (page - 1) * limit }, { $limit: limit }
  ]);
  const filterEntries = Object.entries(filters).filter(([, value]) => value !== '');
  return { filters, sortKey, listErrors, totalTour, totalPages, page, pageNumbers,
    filterEntries, pagingEntries: [...filterEntries, ['sort', sortKey]], tourList: formatTourDates(tourList) };
}

module.exports = { normalizeQuery, buildFind, listTours, formatTourDates, sortOptions };
