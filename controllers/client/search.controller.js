const Tour = require('../../models/tour.model');
const City = require('../../models/city.model');
const { listTours } = require('../../helpers/tour-listing.helper');

module.exports.list = async (req, res) => {
  const listing = await listTours(Tour, req.query, res.locals.categoryList);
  const cityList = await City.find({});
  res.status(listing.listErrors.length ? 400 : 200).render('client/pages/search', {
    pageTitle: 'Kết quả tìm kiếm', listingAction: '/search', cityList, ...listing
  });
};
