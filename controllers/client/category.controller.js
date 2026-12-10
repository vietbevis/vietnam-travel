const Category = require('../../models/category.model');
const Tour = require('../../models/tour.model');
const City = require('../../models/city.model');
const categoryHelper = require('../../helpers/category.helper');
const { sanitizeTourHtml } = require('../../helpers/tour-rich-text.helper');
const { listTours } = require('../../helpers/tour-listing.helper');

module.exports.list = async (req, res) => {
  const slug = req.params.slug;
  const tree = res.locals.categoryList || [];
  const node = typeof slug === 'string' && categoryHelper.findCategoryNode(tree, item => item.slug === slug);
  const category = node && await Category.findOne({ slug, deleted: false, status: 'active' });
  if (!category) return res.status(404).render('client/pages/error-404', { pageTitle: 'Không tìm thấy danh mục' });
  category.description = sanitizeTourHtml(category.description);
  const breadcrumb = { image: category.avatar, title: category.name, list: [{ link: '/', title: 'Trang Chủ' }] };
  if (category.parent) {
    const parent = categoryHelper.findCategoryNode(tree, item => item.id === category.parent.toLowerCase());
    if (parent) breadcrumb.list.push({ link: `/category/${parent.slug}`, title: parent.name });
  }
  breadcrumb.list.push({ link: `/category/${category.slug}`, title: category.name });
  const listing = await listTours(Tour, req.query, tree, node);
  const cityList = await City.find({});
  return res.status(listing.listErrors.length ? 400 : 200).render('client/pages/tour-list', {
    pageTitle: 'Danh sách tour', breadcrumb, category, cityList,
    listingAction: `/category/${category.slug}`, ...listing
  });
};
