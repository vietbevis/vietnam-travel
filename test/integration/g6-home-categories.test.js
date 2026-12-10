const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const pug = require('pug');
const parse5 = require('parse5');
const db = require('../helpers/db');
const Category = require('../../models/category.model');
const Tour = require('../../models/tour.model');
const categoryHelper = require('../../helpers/category.helper');
const home = require('../../controllers/client/home.controller');

const it = (title, run) => test(title, { skip: !db.enabled }, run);
before(async () => {
  if (!db.enabled) return;
  await db.connect();
  await Promise.all([Category.init(), Tour.init()]);
});
beforeEach(async () => { if (db.enabled) await db.reset(); });
after(async () => { if (db.enabled) await db.close(); });

async function renderHome() {
  const res = { locals: { categoryList: await categoryHelper.publicCategoryTree() },
    render(view, data) { this.view = view; this.data = data; } };
  await home.home({ query: {} }, res);
  return res;
}
async function category(name, extra = {}) {
  return Category.create({ name, parent: '', status: 'active', ...extra });
}
async function tour(name, parent, extra = {}) {
  return Tour.create({ name, category: parent.id, status: 'active', position: 1, ...extra });
}

it('Home loads domestic root and deep descendant tours without marker writes and links to the rendered header roots', async () => {
  const domestic = await category('Tour Trong Nước');
  const branch = await category('Miền Bắc fixture', { parent: domestic.id });
  const leaf = await category('Hà Giang fixture', { parent: branch.id });
  const foreign = await category('Tour Nước Ngoài');
  const hidden = await category('Hidden fixture', { parent: domestic.id, status: 'inactive' });
  const orphan = await category('Active below hidden fixture', { parent: hidden.id });
  const deleted = await category('Deleted fixture', { parent: domestic.id, deleted: true });
  const rootTour = await tour('Root domestic fixture', domestic);
  const deepTour = await tour('Deep domestic fixture', leaf);
  await tour('Foreign fixture', foreign);
  await tour('Hidden ancestry fixture', orphan);
  await tour('Deleted category fixture', deleted);
  await tour('Inactive tour fixture', leaf, { status: 'inactive' });
  await tour('Deleted tour fixture', leaf, { deleted: true });
  const beforeCategories = await Category.find().sort({ _id: 1 }).lean();

  const res = await renderHome();
  assert.deepEqual(res.data.tourListSection4.map(item => item.id).sort(), [rootTour.id, deepTour.id].sort());
  assert.equal(res.data.domesticToursHref, '/category/tour-trong-nuoc');
  assert.equal(res.data.foreignToursHref, '/category/tour-nuoc-ngoai');
  const html = pug.renderFile('views/client/pages/home.pug', {
    messages: {}, settingWebsiteInfo: {}, ...res.locals, ...res.data
  });
  const links = [];
  function visit(node) {
    if (node.tagName === 'a') links.push({
      href: node.attrs.find(attr => attr.name === 'href')?.value,
      text: (function text(item) { return item.value || (item.childNodes || []).map(text).join(''); })(node).trim()
    });
    for (const child of node.childNodes || []) visit(child);
  }
  visit(parse5.parse(html));
  for (const [header, action, expected] of [
    ['Tour Trong Nước', 'Xem tất cả', '/category/tour-trong-nuoc'],
    ['Tour Nước Ngoài', 'Tìm tour nước ngoài', '/category/tour-nuoc-ngoai']
  ]) {
    assert.equal(links.find(link => link.text === header)?.href, expected);
    assert.equal(links.find(link => link.text === action)?.href, expected);
  }
  assert.deepEqual(await Category.find().sort({ _id: 1 }).lean(), beforeCategories);
});

it('Home uses persisted explicit semantics with noncanonical category names and slugs', async () => {
  const domestic = await category('Danh mục đổi tên fixture', { semanticKey: 'domestic' });
  const foreign = await category('Another fixture', { semanticKey: 'foreign' });
  await category('Tour Trong Nước');
  const included = await tour('Configured domestic fixture', domestic);
  await tour('Configured foreign fixture', foreign);
  const res = await renderHome();
  assert.equal(res.data.domesticToursHref, '/category/danh-muc-doi-ten-fixture');
  assert.equal(res.data.foreignToursHref, '/category/another-fixture');
  assert.deepEqual(res.data.tourListSection4.map(item => item.id), [included.id]);
});

it('Home never recovers canonical roots hidden by inactive or deleted ancestors', async () => {
  const hidden = await category('Inactive ancestor fixture', { status: 'inactive' });
  const domestic = await category('Tour Trong Nước', { parent: hidden.id });
  const foreign = await category('Tour Nước Ngoài', { deleted: true });
  await tour('Hidden domestic fixture', domestic);
  await tour('Hidden foreign fixture', foreign);
  const res = await renderHome();
  assert.deepEqual(res.data.tourListSection4, []);
  assert.equal(res.data.domesticToursHref, '/search');
  assert.equal(res.data.foreignToursHref, '/search');
});
