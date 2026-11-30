module.exports.pathAdmin = "admin";

module.exports.paymentMethod = [
  {
    label: "Thanh toán tiền mặt",
    value: "money"
  },
  {
    label: "ZaloPay",
    value: "zalopay"
  },
  {
    label: "VNPay",
    value: "vnpay"
  },
  {
    label: "Chuyển khoản ngân hàng",
    value: "bank"
  },
  {
    label: "Ví thẻ thành viên",
    value: "card"
  }
];

// Historical records remain readable; this is never an allow-list for writes.
module.exports.paymentMethodLabel = value => value === 'momo' ? 'MoMo (ngừng hỗ trợ)' :
  module.exports.paymentMethod.find(item => item.value === value)?.label || 'Chưa xác định';

module.exports.paymentStatus = [
  {
    label: "Chưa thanh toán",
    value: "unpaid"
  },
  {
    label: "Đã thanh toán",
    value: "paid"
  }
];

module.exports.orderStatus = [
  {
    label: "Khởi tạo",
    value: "initial"
  },
  {
    label: "Hoàn thành",
    value: "done"
  },
  {
    label: "Hủy",
    value: "cancel"
  }
];
