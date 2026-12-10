const Order = require('../../models/order.model');
const Tour = require('../../models/tour.model');
const City = require('../../models/city.model');
const config = require('../../config/variable');
const { objectId, listFilters, nameSearch, escapeRegex, vietnamDate } = require('../../helpers/admin-list.helper');
const { paginate, paginationLinks } = require('../../helpers/admin-pagination.helper');
const { ticketStatusLabel } = require('../../helpers/card-presentation.helper');
const { orderRefundInfo } = require('../../helpers/order-refund-presentation.helper');

const money = value => Number.isSafeInteger(value) && value >= 0 ? value.toLocaleString('vi-VN') + ' đ' : 'Chưa xác định';
const label = (rows, value) => rows.find(row => row.value === value)?.label || 'Chưa xác định';
const publicFields = 'orderCode fullName phone note items customerId subTotal discount total paymentMethod paymentStatus status paidAt paidAmount refundTxRef createdAt walletHoldExpiresAt walletHoldReleasedAt';
const scope = req => ({ customerId: String(req.customer._id), deleted: { $ne: true } });
const labels = { money, vietnamDate, ticketStatusLabel, paymentMethodLabel: config.paymentMethodLabel,
  paymentStatusLabel: value => label(config.paymentStatus, value), orderStatusLabel: value => label(config.orderStatus, value) };

module.exports.list = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { filter, filters, error } = listFilters(req.query, {
    where: scope(req), searchKey: 'q', dateField: 'createdAt',
    enums: { status: config.orderStatus.map(row => row.value), paymentStatus: config.paymentStatus.map(row => row.value), paymentMethod: [...config.paymentMethod.map(row => row.value), 'momo'] },
    search: value => [{ orderCode: new RegExp(escapeRegex(value), 'i') }, { 'items.name': nameSearch(value) }]
  });
  const page = paginate(req.query, error ? 0 : await Order.countDocuments(filter));
  const rows = !error && page.totalRecord ? await Order.find(filter).select(publicFields).sort({ createdAt: -1, _id: -1 }).skip(page.skip).limit(page.limit).lean() : [];
  const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ''));
  params.pageSize = String(page.limit);
  res.status(error ? 400 : 200).render('client/pages/my-orders', {
    pageTitle: 'Đơn hàng của tôi', rows, filters, listError: error,
    pagination: paginationLinks(page, params), ...labels, config
  });
};

module.exports.detail = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const id = req.params.id;
  const order = objectId(id) ? await Order.findOne({ _id: id, ...scope(req) }).select(publicFields).lean() : null;
  if (!order) return res.status(404).render('client/pages/error-404', { pageTitle: 'Không tìm thấy đơn hàng' });
  for (const item of order.items || []) {
    const tour = objectId(item.tourId) ? await Tour.findOne({ _id: item.tourId, deleted: false, status: 'active' }).select('slug').lean() : null;
    const city = objectId(item.locationFrom) ? await City.findById(item.locationFrom).select('name').lean() : null;
    item.currentSlug = tour?.slug;
    item.locationFromName = item.locationFromName || city?.name || 'Điểm đi không còn trong danh mục';
  }
  const refundInfo = await orderRefundInfo(order);
  res.render('client/pages/my-order-detail', { pageTitle: 'Chi tiết đơn hàng', order, refundInfo, ...labels });
};
