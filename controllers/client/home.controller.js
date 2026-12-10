const Tour = require("../../models/tour.model");
const categoryHelper = require("../../helpers/category.helper");
const { formatTourDates } = require('../../helpers/tour-listing.helper');

module.exports.home = async (req, res) => {
  const tree = res.locals.categoryList || [];
  // Section 2
  const tourListSection2 = await Tour
    .find({
      deleted: false,
      status: "active",
      ...categoryHelper.publicTourCategoryFilter(tree)
    })
    .sort({
      position: -1, _id: 1
    })
    .limit(6)

  formatTourDates(tourListSection2);
  // End Section 2

  // Section 4: Tour Trong Nước
  // Ưu tiên cấu hình tường minh; dữ liệu cũ dùng đúng danh mục gốc trên header.
  const canonicalRoots = {
    domestic: { name: 'tour trong nước', slug: 'tour-trong-nuoc' },
    foreign: { name: 'tour nước ngoài', slug: 'tour-nuoc-ngoai' }
  };
  const normalizeIdentity = value => typeof value === 'string'
    ? value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi')
    : '';
  const hasIdentity = (category, key) =>
    normalizeIdentity(category.name) === canonicalRoots[key].name ||
    normalizeIdentity(category.slug) === canonicalRoots[key].slug;
  const semanticCategory = key => {
    const matches = [];
    categoryHelper.findCategoryNode(tree, category => {
      if (category.semanticKey === key) matches.push(category);
      return false;
    });
    if (matches.length) return matches.length === 1 ? matches[0] : null;
    const roots = tree.filter(category => !category.semanticKey && hasIdentity(category, key));
    if (roots.length !== 1) return null;
    // Không chọn danh mục có tên và slug trỏ đến hai nhóm khác nhau.
    const otherKey = key === 'domestic' ? 'foreign' : 'domestic';
    return hasIdentity(roots[0], otherKey) ? null : roots[0];
  };
  const domesticCategory = semanticCategory('domestic');
  const listCategoryId = domesticCategory ? categoryHelper.treeIds([domesticCategory]) : [];

  const tourListSection4 = domesticCategory ? await Tour
    .find({
      category: { $in: categoryHelper.categoryReferences(listCategoryId) },
      deleted: false,
      status: "active"
    })
    .sort({
      position: -1, _id: 1
    })
    .limit(8) : [];

  formatTourDates(tourListSection4);
  // End Section 4: Tour Trong Nước

  const foreignCategory = semanticCategory('foreign');

  const domesticToursHref = domesticCategory
    ? `/category/${domesticCategory.slug}`
    : "/search";

  const foreignToursHref = foreignCategory
    ? `/category/${foreignCategory.slug}`
    : "/search";

  res.render("client/pages/home", {
    pageTitle: "Trang chủ",
    tourListSection2: tourListSection2,
    domesticToursHref: domesticToursHref,
    foreignToursHref: foreignToursHref,
    tourListSection4: tourListSection4
  })
}
