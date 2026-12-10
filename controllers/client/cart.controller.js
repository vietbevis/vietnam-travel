const Tour = require("../../models/tour.model");
const City = require("../../models/city.model");
const moment = require("moment");
const tierHelper = require("../../helpers/tier.helper");
const { isCategoryId, publicTourCategoryFilter } = require("../../helpers/category.helper");
const { hydrateCartItem, validNumber } = require('../../helpers/tour-booking.helper');

module.exports.cart = async (req, res) => {
  res.render("client/pages/cart", {
    pageTitle: "Giỏ hàng",
    // Hạng thành viên để giỏ hàng hiển thị mức giảm; null khi chưa đăng nhập
    tier: req.customer ? tierHelper.tierOf(req.customer.totalSpent || 0) : null,
    card: req.card || null
  })
}

module.exports.detail = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const input = req.body;
  if (!Array.isArray(input) || input.length > 100 || input.some(item => !item ||
    !isCategoryId(item.tourId) || !isCategoryId(item.locationFrom) ||
    !['Adult', 'Children', 'Baby'].every(kind => validNumber(item['quantity' + kind])))) {
    return res.status(400).json({ code: 'error', message: 'Dữ liệu giỏ hàng không hợp lệ. Giỏ hàng đã được giữ nguyên.' });
  }
  const cart = [];
  const category = publicTourCategoryFilter(res.locals.categoryList);

  for (const item of input) {
    const tourInfo = await Tour.findOne({ _id: item.tourId });
    const publicTour = tourInfo && await Tour.exists({ _id: item.tourId, ...category });
    const city = await City.findById(item.locationFrom);
    // Hidden/inactive documents do not disclose new content through a guessed ID.
    const visible = publicTour && tourInfo.status === 'active' && !tourInfo.deleted;
    cart.push(hydrateCartItem(item, visible ? tourInfo : null, city, Boolean(publicTour)));
  }

  res.json({
    code: "success",
    cart: cart
  })
}
