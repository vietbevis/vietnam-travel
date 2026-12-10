const test = require('node:test');
const assert = require('node:assert/strict');
const pug = require('pug');
const Tour = require('../models/tour.model');
const City = require('../models/city.model');
const Category = require('../models/category.model');
const categoryHelper = require('../helpers/category.helper');
const home = require('../controllers/client/home.controller');
const search = require('../controllers/client/search.controller');
const categoryController = require('../controllers/client/category.controller');
const listing = require('../helpers/tour-listing.helper');

const id = '111111111111111111111111';
const response = () => ({ locals: { categoryList: [] }, code: 200,
  status(code) { this.code = code; return this; },
  render(view, data) { this.view = view; this.data = data; return this; }
});
function mockListing(t, count = 0) {
  const calls = [];
  t.mock.method(Tour, 'find', where => {
    calls.push(where);
    const chain = { sort: () => chain, limit: async () => [], then: done => Promise.resolve([]).then(done) };
    return chain;
  });
  t.mock.method(Tour, 'countDocuments', async where => { calls.push(where); return count; });
  t.mock.method(Tour, 'aggregate', async pipeline => { calls.push(pipeline); return []; });
  t.mock.method(City, 'find', async () => []);
  return calls;
}

test('Home resolves category semantics despite changed IDs and translated names', async t => {
  mockListing(t);
  const res = response();
  res.locals.categoryList = [
    { id, name: 'Tên đã đổi', slug: 'new-domestic', semanticKey: 'domestic', children: [] },
    { id: '222222222222222222222222', name: 'Another name', slug: 'new-foreign', semanticKey: 'foreign', children: [] }
  ];
  await home.home({ query: {} }, res);
  assert.equal(res.data.domesticToursHref, '/category/new-domestic');
  assert.equal(res.data.foreignToursHref, '/category/new-foreign');
});

test('Home uses unique canonical header roots without markers and includes their visible descendants', async t => {
  const calls = mockListing(t);
  const res = response();
  res.locals.categoryList = [
    { id, name: '  TOUR   Trong Nước  '.normalize('NFD'), slug: 'domestic-renamed', semanticKey: '', children: [
      { id: '222222222222222222222222', name: 'Miền Bắc', slug: 'mien-bac', children: [
        { id: '333333333333333333333333', name: 'Hà Giang', slug: 'ha-giang', children: [] }
      ] }
    ] },
    { id: '444444444444444444444444', name: 'Đã đổi tên', slug: 'tour-nuoc-ngoai', children: [] }
  ];
  await home.home({ query: {} }, res);
  assert.equal(res.data.domesticToursHref, '/category/domestic-renamed');
  assert.equal(res.data.foreignToursHref, '/category/tour-nuoc-ngoai');
  assert.equal(calls.length, 2);
  const scope = calls[1].category.$in;
  assert.equal(scope.length, 3);
  for (const included of [id, '222222222222222222222222', '333333333333333333333333']) {
    assert.ok(scope.some(pattern => pattern.test(included)), included);
  }
  assert.equal(scope.some(pattern => pattern.test('444444444444444444444444')), false);
});

test('Home explicit semantics override unmarked canonical roots', async t => {
  mockListing(t);
  const res = response();
  res.locals.categoryList = [
    { id, name: 'Tour Trong Nước', slug: 'tour-trong-nuoc', children: [] },
    { id: '222222222222222222222222', name: 'Configured name', slug: 'configured', semanticKey: 'domestic', children: [] }
  ];
  await home.home({ query: {} }, res);
  assert.equal(res.data.domesticToursHref, '/category/configured');
});

test('Home legacy fallback rejects ambiguous, conflicting, nested and loose keyword matches', async t => {
  const calls = mockListing(t);
  const root = { id, name: 'Tour Trong Nước', slug: 'tour-trong-nuoc', children: [] };
  const trees = [
    [{ ...root, name: 'Tour trong nước khuyến mãi', slug: 'promotions' }],
    [{ id, name: 'Travel', slug: 'travel', children: [{ ...root, id: '222222222222222222222222' }] }],
    [root, { ...root, id: '222222222222222222222222', slug: 'duplicate-caption' }],
    [root, { ...root, id: '222222222222222222222222', name: 'Duplicate slug' }],
    [{ ...root, name: 'Tour Nước Ngoài' }],
    [{ ...root, semanticKey: 'foreign' }],
    [root, { ...root, id: '222222222222222222222222', semanticKey: 'domestic' },
      { ...root, id: '333333333333333333333333', semanticKey: 'domestic' }]
  ];
  for (const tree of trees) {
    const res = response();
    res.locals.categoryList = tree;
    await home.home({ query: {} }, res);
    assert.deepEqual(res.data.tourListSection4, []);
    assert.equal(res.data.domesticToursHref, '/search', JSON.stringify(tree));
  }
  assert.equal(calls.length, trees.length, 'no ambiguous legacy domestic query runs');
});

test('public tree retains explicit category semantics while excluding orphan descendants', () => {
  const tree = categoryHelper.buildCategoryTree([
    { id, name: 'Domestic', slug: 'domestic', parent: '', semanticKey: 'domestic' },
    { id: '222222222222222222222222', parent: '333333333333333333333333', semanticKey: 'foreign' }
  ]);
  assert.equal(tree[0].semanticKey, 'domestic');
  assert.equal(categoryHelper.treeIds(tree).length, 1);
});

test('Search rejects injected query types before running any Tour query', async t => {
  const calls = mockListing(t);
  const res = response();
  await search.list({ query: { locationFrom: { $ne: null } } }, res);
  assert.equal(res.code, 400);
  assert.equal(calls.length, 0);
  assert.ok(res.data.listErrors.length);
});

test('Search applies escaped name search and stable paginated sorting', async t => {
  const calls = mockListing(t, 25);
  const res = response();
  await search.list({ query: { q: 'Đà Nẵng.*', page: '2', sort: 'price_asc', stockAdult: '2' } }, res);
  assert.equal(res.data.page, 2);
  assert.equal(res.data.totalPages, 3);
  assert.equal(res.data.filters.q, 'Đà Nẵng.*');
  const pipeline = calls.find(Array.isArray);
  assert.ok(pipeline);
  assert.equal(pipeline[0].$match.stockAdult.$gte, 2);
  assert.ok(pipeline[0].$match.$and[0].$or[0].name.test('Đà Nẵng.*'));
  assert.equal(pipeline[0].$match.$and[0].$or[0].name.test('Đà Nẵng other'), false);
  assert.deepEqual(pipeline.find(stage => stage.$sort).$sort, { priceNewAdult: 1, _id: 1 });
  assert.equal(pipeline.find(stage => stage.$skip).$skip, 9);
});

test('Home fails safely without configuration and for ambiguous legacy markers', async t => {
  const calls = mockListing(t);
  for (const tree of [[], [
    { id, name: 'Tour Trong Nước', slug: 'a', semanticKey: 'domestic', children: [] },
    { id: '222222222222222222222222', slug: 'b', semanticKey: 'domestic', children: [] }
  ]]) {
    const res = response();
    res.locals.categoryList = tree;
    await home.home({ query: {} }, res);
    assert.deepEqual(res.data.tourListSection4, []);
    assert.equal(res.data.domesticToursHref, '/search');
    assert.equal(res.data.foreignToursHref, '/search');
  }
  assert.equal(calls.length, 2, 'only the public featured query runs, no unconfigured domestic query');
});

test('all supported query fields reject arrays and Mongo operator objects', () => {
  for (const name of ['q', 'locationFrom', 'locationTo', 'departureDate', 'stockAdult', 'stockChildren', 'stockBaby', 'price', 'sort', 'page']) {
    for (const value of [['1', '2'], { $gt: '' }]) {
      const parsed = listing.normalizeQuery({ [name]: value });
      assert.ok(parsed.listErrors.length, name);
      assert.ok(!Object.values(parsed.filters).some(item => typeof item === 'object'));
    }
  }
});

test('calendar, price and passenger parsing rejects rollovers, negatives, suffixes and overflow', () => {
  for (const query of [
    { departureDate: '2026-02-29' }, { departureDate: '2026-04-31' }, { departureDate: '2026-1-01' },
    { stockAdult: '-1' }, { stockBaby: '2cats' }, { stockChildren: '1.5' }, { stockAdult: '9007199254740992' },
    { price: '10-2' }, { price: '-10-20' }, { price: '0-NaN' }, { price: '0-9007199254740992' },
    { page: '-1' }, { page: '1e3' }, { sort: '__proto__' }, { q: 'x'.repeat(201) }
  ]) assert.ok(listing.normalizeQuery(query).listErrors.length, JSON.stringify(query));
  assert.deepEqual(listing.normalizeQuery({ departureDate: '2028-02-29', stockAdult: '0', price: '0-0' }).listErrors, []);
});

test('date filtering covers the exact Vietnamese day and formats midnight in Vietnam', () => {
  const { filters } = listing.normalizeQuery({ departureDate: '2026-11-30', stockAdult: '0', price: '0-10' });
  const find = listing.buildFind(filters, []);
  assert.equal(find.departureDate.$gte.toISOString(), '2026-11-29T17:00:00.000Z');
  assert.equal(find.departureDate.$lt.toISOString(), '2026-11-30T17:00:00.000Z');
  assert.deepEqual(find.stockAdult, { $gte: 0 });
  assert.deepEqual(find.priceNewAdult, { $gte: 0, $lte: 10 });
  assert.equal(listing.formatTourDates([{ departureDate: new Date('2026-11-29T17:00:00Z') }])[0].departureDateFormat, '30/11/2026');
});

test('category list shares filters and restricts matches to visible category descendants', async t => {
  const calls = mockListing(t, 20);
  const node = { id, name: 'Parent', slug: 'visible', children: [
    { id: '222222222222222222222222', slug: 'visible-child', children: [] }
  ] };
  t.mock.method(Category, 'findOne', async () => ({ name: 'Parent', slug: 'visible', description: '' }));
  const res = response();
  res.locals.categoryList = [node];
  await categoryController.list({ params: { slug: 'visible' }, query: { q: 'Biển', page: '999', price: '0-10' } }, res);
  assert.equal(res.data.page, 3);
  assert.equal(res.data.listingAction, '/category/visible');
  assert.deepEqual(res.data.filters.price, '0-10');
  const scope = calls[0].category.$in;
  assert.equal(scope.length, 2);
  assert.ok(scope[0].test(id));
  assert.ok(scope[1].test('222222222222222222222222'));
  assert.equal(scope.some(regex => regex.test('333333333333333333333333')), false);
  assert.deepEqual(res.data.pagingEntries, [['q', 'Biển'], ['price', '0-10'], ['sort', 'discount_desc']]);
});

test('category not in public ancestry never queries its tour collection', async t => {
  const calls = mockListing(t);
  const findCategory = t.mock.method(Category, 'findOne', async () => assert.fail('hidden ancestry must not be queried'));
  const res = response();
  await categoryController.list({ params: { slug: 'hidden-child' }, query: {} }, res);
  assert.equal(res.code, 404);
  assert.equal(findCategory.mock.callCount(), 0);
  assert.equal(calls.length, 0);
});

test('shared forms retain filters, reset page on sort/filter and keep category scope', async t => {
  mockListing(t, 30);
  const data = await listing.listTours(Tour, { q: '<Biển>', locationTo: 'Đà Nẵng', stockAdult: '2', departureDate: '2026-11-30', price: '0-10', page: '2', sort: 'views_desc' }, []);
  const html = pug.renderFile('views/client/pages/tour-list.pug', {
    messages: {}, settingWebsiteInfo: {}, categoryList: [], pageTitle: 'Fixture',
    breadcrumb: { title: 'Fixture', list: [] }, category: { name: 'Fixture', description: '' },
    listingAction: '/category/fixture', cityList: [], ...data
  });
  assert.equal((html.match(/action="\/category\/fixture"/g) || []).length, 6);
  assert.match(html, /name="q"[^>]*value="&lt;Biển&gt;"/);
  assert.match(html, /name="departureDate"[^>]*value="2026-11-30"/);
  assert.match(html, /name="sort"[^>]*value="views_desc"/);
  assert.match(html, /name="stockAdult"[^>]*value="2"|value="2"[^>]*name="stockAdult"/);
  assert.match(html, /aria-current="page">2/);
  assert.doesNotMatch(html, /data-sort=|data-page=/, 'native GET forms do not invoke legacy JS navigation');
  const filterForm = html.match(/<form class="box-filter"[\s\S]*?<\/form>/)[0];
  assert.doesNotMatch(filterForm, /name="page"/);
});

test('Search and Home Pug compile with shared listing and empty defaults', async t => {
  mockListing(t);
  const data = await listing.listTours(Tour, {}, []);
  const base = { messages: {}, settingWebsiteInfo: {}, categoryList: [], pageTitle: 'Fixture' };
  assert.match(pug.renderFile('views/client/pages/search.pug', { ...base, ...data, listingAction: '/search', cityList: [] }), /data-tour-filter/);
  assert.match(pug.renderFile('views/client/pages/home.pug', { ...base, tourListSection2: [], tourListSection4: [], domesticToursHref: '/search', foreignToursHref: '/search' }), /action="\/search"/);
});

test('Admin semantic field validation accepts supported keys and rejects arbitrary values or objects', () => {
  const validate = require('../validates/admin/category.validate');
  for (const semanticKey of ['', 'domestic', 'foreign']) {
    const req = { body: { name: 'Fixture', semanticKey } };
    let next = false;
    validate.save(req, response(), () => { next = true; });
    assert.equal(next, true);
    assert.equal(req.categoryInput.semanticKey, semanticKey);
  }
  for (const semanticKey of ['other', { $ne: '' }, ['domestic']]) {
    const res = { ...response(), json(data) { this.data = data; } };
    validate.save({ body: { name: 'Fixture', semanticKey } }, res, () => assert.fail('must reject'));
    assert.equal(res.code, 400);
  }
  assert.match(new Category({ semanticKey: 'other' }).validateSync().message, /semanticKey/);
});

test('Admin semantic assignment checks duplicates under the existing category transaction lock', async t => {
  const session = { fixture: true };
  let locked = false;
  t.mock.method(categoryHelper, 'withCategoryWrite', async work => {
    locked = true;
    return work(session);
  });
  t.mock.method(categoryHelper, 'validateParent', async () => undefined);
  const write = t.mock.method(Category, 'create', async () => assert.fail('duplicate must not be saved'));
  t.mock.method(Category, 'exists', where => {
    assert.equal(locked, true);
    assert.equal(where.semanticKey, 'domestic');
    return { session: async actual => { assert.equal(actual, session); return { _id: id }; } };
  });
  const controllerPath = require.resolve('../controllers/admin/category.controller');
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  try {
    const res = { ...response(), json(data) { this.data = data; return this; } };
    await controller.createPost({ categoryInput: { name: 'Fixture', parent: '', position: 1, semanticKey: 'domestic' }, account: { id }, flash: () => {} }, res);
    assert.equal(res.code, 409);
    assert.match(res.data.message, /đã được gán/);
    assert.equal(write.mock.callCount(), 0);
  } finally { delete require.cache[controllerPath]; }
});

test('Admin category create/edit renders the selected semantic configuration', () => {
  const base = { messages: {}, pathAdmin: 'admin', permissions: ['category-create', 'category-edit'], account: {}, pageTitle: 'Fixture', categoryList: [] };
  const create = pug.renderFile('views/admin/pages/category-create.pug', base);
  assert.match(create, /name="semanticKey"/);
  const edit = pug.renderFile('views/admin/pages/category-edit.pug', { ...base, categoryDetail: { id, semanticKey: 'foreign' } });
  assert.match(edit, /value="foreign" selected/);
});
