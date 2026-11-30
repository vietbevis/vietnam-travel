const notifications = require('./admin-notification.helper');

const messages = {
  'order-new': 'Có đơn đặt tour mới.',
  'order-paid': 'Đơn đặt tour đã được xác nhận thanh toán.',
  'card-topup-paid': 'Cổng thanh toán đã xác nhận thu tiền nạp thẻ.',
  'card-lost': 'Khách hàng đã xác nhận báo mất; thẻ đã được khóa.',
  'refund-pending': 'Đã tạo khoản hoàn tiền; tiền đang chờ ghi lên thẻ.',
  'refund-completed': 'Khoản hoàn tiền đã được xác nhận ghi lên thẻ.',
  reconciliation: 'Giao dịch thẻ cần kiểm tra đối soát.'
};
function orderInput(type, order, identity = String(order._id)) {
  return { key: `${type}:order:${identity}`, type, resourceType: 'order', resourceId: String(order._id), permissions: ['order-view'], message: messages[type] };
}
function cardInput(type, cardId, identity) {
  return { key: `${type}:card:${identity}`, type, resourceType: 'card', resourceId: cardId,
    permissions: type === 'card-lost' ? ['card-view', 'card-lock'] : ['card-view', 'card-log-view'], message: messages[type] };
}
module.exports = {
  orderInput, cardInput,
  order: (type, order, session, identity) => notifications.record(orderInput(type, order, identity), session),
  card: (type, cardId, identity, session) => notifications.record(cardInput(type, cardId, identity), session)
};
