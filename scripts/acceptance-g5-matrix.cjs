const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.G17_PLAYWRIGHT || 'C:/Users/asus/AppData/Local/npm-cache/_npx/381cec31605a419a/node_modules/playwright');
const web='http://127.0.0.1:3302';
const runId=process.argv[2];
assert.match(runId || '', /^[a-f0-9]{16}$/, 'Pass the owned G5 fixture Run ID.');
const out=path.resolve('.superpowers/g5');
const credentials=fs.readFileSync('scripts/acceptance-g1-web.cjs','utf8').match(/const password = '([^']+)'/)[1];
const g3=true;
const widths=[320,360,390,768,1024,1440];
const files=new Map([
 ['sweetalert2.all.min.js','vendor/sweetalert2.all.min.js'],
 ['sweetalert2.min.css','vendor/sweetalert2.min.css'], ['swiper-bundle.min.js','vendor/swiper-bundle.min.js'], ['swiper-bundle.min.css','vendor/swiper-bundle.min.css'], ['chart.js','vendor/chart.js']
]);
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.G17_CHROMIUM || 'C:/Users/asus/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe'});
 const contexts=[];
 const failed=[];
 try{
  async function fixture(email){
   const context=await browser.newContext({viewport:{width:1440,height:900}});
   contexts.push(context);
   const page=await context.newPage();
   await page.route('**/*',route=>{
    const url=route.request().url();
    if([web+'/','http://localhost:3303/','http://127.0.0.1:32033/'].some(origin=>url.startsWith(origin)))return route.continue();
    const asset=files.get(url.split('/').pop());
    return asset?route.fulfill({path:path.resolve('.superpowers/g17',asset)}):route.abort();
   });
   page.on('console', log=>{if(/Swiper Loop Warning/.test(log.text()))failed.push({path:new URL(page.url()).pathname,error:log.text()});});
   page.on('pageerror',error=>failed.push({path:new URL(page.url()).pathname,error:error.message}));
   if(email){
    const response=await context.request.post(web+'/admin/account/login',{data:{email:email+'@g1.example.com',password:credentials}});
    assert.equal((await response.json()).code,'success');
   }
   return page;
  }
  const admin=await fixture('backup'),viewer=await fixture('viewer'),client=await fixture();
  const ids=await (await admin.request.get('http://localhost:3303/fixture-ids')).json();
  assert.equal(ids.g5?.runId, runId, 'The matrix must target its owned G5 fixture.');
  async function open(page,route,expected=200){
   const response=await page.goto(web+route,{waitUntil:'load',timeout:12000});
   if(response.status()!==expected)failed.push({path:route,expected,actual:response.status()});
   return response;
  }
  async function firstLink(page,url,selector){
   await open(page,url);
   return page.locator(selector).first().getAttribute('href',{timeout:3500});
  }
  const categoryEdit=await firstLink(admin,'/admin/category/list','a[href^="/admin/category/edit/"]');
  const accountEdit=await firstLink(admin,'/admin/setting/account-admin/list','a[href^="/admin/setting/account-admin/edit/"]');
  const roleEdit=await firstLink(admin,'/admin/setting/role/list','a[href^="/admin/setting/role/edit/"]');
  const orderEdit=await firstLink(admin,'/admin/order/list','a[href^="/admin/order/edit/"]');
  const categoryHref=await firstLink(client,'/','#site-navigation [data-nav-category] a');
  const adminRoutes=['/dashboard','/category/list','/category/trash','/category/create','/tour/list','/tour/create','/tour/edit/'+ids.tourId,'/tour/trash','/order/list','/order/trash','/user/list','/contact/list','/notification/list','/setting/list','/setting/website-info','/setting/account-admin/list','/setting/account-admin/create','/setting/role/list','/setting/role/create','/profile/edit','/profile/change-password','/card/list','/card/issue','/card/checkin','/card/log'].map(p=>'/admin'+p).concat(categoryEdit,accountEdit,roleEdit,orderEdit);
  if(g3){const member='/admin/user/detail/'+ids.g3.customerId;adminRoutes.push(member,...['orders','wallet','tickets','cards'].map(tab=>member+'?tab='+tab));}
  adminRoutes.push('/admin/card/detail/'+ids.g4.currentId, '/admin/user/detail/'+ids.g4.memberId);
  const publicAdmin=['login','register','register-initial','forgot-password','otp-password','reset-password'].map(p=>'/admin/account/'+p);
  const clientRoutes=['/','/search','/search?locationTo=none-g17',categoryHref,'/tour/detail/g1-tour-co-cho','/cart','/account/login','/account/card-lock','/account/card/return','/account/profile','/order/processing'];
  const checked=[];
  async function audit(page,route,expected=200){
   const response=await open(page,route,expected);
   for(const width of widths){
    await page.setViewportSize({width,height:800});
    const result=await page.evaluate(()=>({actual:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth),screen:innerWidth,
     outside:[...document.querySelectorAll('body *')].filter(e=>{const box=e.getBoundingClientRect();return box.right>innerWidth+4&&box.width>0}).slice(0,8).map(e=>(e.id||e.className||e.tagName).toString())
    }));
    if(result.actual>result.screen+1)failed.push({path:route,width,...result});
   }
   checked.push({route,status:response.status(),sizes:widths.length});
  }
  for(const route of adminRoutes)await audit(admin,route);
  for(const route of publicAdmin)await audit(client,route);
  for(const route of clientRoutes)await audit(client,route);
  await audit(viewer,'/admin/category/create',403);
  await audit(viewer,'/admin/dashboard',403);
  await audit(admin,'/admin/g17-not-found',404);
  await audit(client,'/g17-not-found',404);
  for(const route of ['/admin/category/create','/admin/dashboard']){
   await open(viewer,route,403);
   assert.equal(await viewer.locator('[data-no-permission]').count(),1);
   assert.equal(await viewer.locator('#admin-navigation a[href="/admin/dashboard"]').count(),0);
   const json=await viewer.request.get(web+route,{headers:{accept:'application/json'}});
   assert.equal(json.status(),403);assert.equal((await json.json()).code,'error');
  }
  await open(viewer,'/admin/start');
  assert.equal(new URL(viewer.url()).pathname,'/admin/category/list');
  await client.setViewportSize({width:360,height:800});
  await open(client,'/');
  const slideVerification=await client.evaluate(()=>{const el=document.querySelector('.swiper-section-2');return el.swiper ? {loop:el.swiper.params.loop,slides:el.swiper.slides.length} : {loop:false,slides:0};});
  assert.equal(slideVerification.loop,slideVerification.slides>=4);
  const carouselCases=await client.evaluate(()=>[0,1,2,3,5].map(count=>{const root=document.createElement('div');root.className='swiper g17-carousel-case';root.style.width='320px';const wrapper=document.createElement('div');wrapper.className='swiper-wrapper';root.append(wrapper);for(let i=0;i<count;i++){const slide=document.createElement('div');slide.className='swiper-slide';wrapper.append(slide);}document.body.append(root);const sw=tourCarousel('.g17-carousel-case',{992:{slidesPerView:2},1200:{slidesPerView:3}});const actual=sw?.params.loop ?? null;sw?.destroy();root.remove();return actual;}));
  assert.deepEqual(carouselCases,[null,null,false,false,true]);
  console.log('PASS Swiper 11 thresholds 0, 1, 2, 3 and 5 slides');
  await client.locator('.inner-menu-mobile').press('Enter');
  assert.equal(await client.locator('#site-navigation [data-nav-category] a').count(),g3?12:24);
  await client.keyboard.press('Escape');
  assert.equal(await client.locator('.inner-menu-mobile').getAttribute('aria-expanded'),'false');
  assert.ok(await client.getByRole('link',{name:'Giỏ hàng'}).isVisible());
  assert.ok(await client.getByRole('link',{name:'Đăng nhập bằng thẻ'}).isVisible());
  await client.screenshot({path:path.join(out,'client-home-360.png')});
  await open(client,'/account/login');
  await client.evaluate(()=>document.querySelector('[card-pin-modal]').showModal());
  const colors=await client.locator('[card-pin-modal] button[type="submit"]').evaluate(e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor]);
  assert.notEqual(colors[1],'rgba(0, 0, 0, 0)');
  assert.notEqual(colors[0],colors[1]);
  await client.screenshot({path:path.join(out,'client-pin-360.png')});
  await client.keyboard.press('Escape');
  await open(admin,'/admin/tour/trash?pageSize=100');
  const candidate=admin.locator('tr').filter({hasText:'G1 Trash Trống'});
  if(process.argv.includes('--reuse-fixture')) { assert.equal(await candidate.count(),0); } else {
  assert.equal(await candidate.count(),1,'Use a fresh fixture for the destructive scenario');
  const remove=candidate.locator('[data-confirm=destroy]');
  const calls=[];
  admin.on('request',r=>{if(r.method()==='PATCH'&&r.url().includes('/tour/delete-destroy/'))calls.push(r.url());});
  await remove.click();
  await admin.locator('.swal2-popup').waitFor();
  await admin.screenshot({path:path.join(out,'admin-trash-confirm.png')});
  await admin.locator('.swal2-cancel').click();
  assert.equal(calls.length,0);
  await remove.click();
  await Promise.all([admin.waitForNavigation(),admin.locator('.swal2-confirm').click()]);
  assert.equal(calls.length,1);
  assert.equal(await candidate.count(),0);
  }
  console.log('PASS 403 content/JSON/RBAC, Client navigation/keyboard/12 categories, PIN style, confirm cancel zero mutation and confirm one successful delete');
  for(const entry of checked)console.log('ROUTE',entry.status,entry.sizes,entry.route);
  for(const error of failed)console.log('FAIL',JSON.stringify(error));
  console.log('ROUTES',checked.length,'VIEWPORT CHECKS',checked.length*widths.length,'ISSUES',failed.length);
  if(failed.length)process.exitCode=1;
 }finally{for(const context of contexts)await context.close();await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
