const {test,before,beforeEach,after}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const path=require('node:path');
const express=require('express');
const cookies=require('cookie-parser');
const jwt=require('jsonwebtoken');
const db=require('../helpers/db');
const Card=require('../../models/card.model');
const Customer=require('../../models/customer.model');
const Order=require('../../models/order.model');
const Tour=require('../../models/tour.model');
const City=require('../../models/city.model');
const Tx=require('../../models/card-transaction.model');
const Op=require('../../models/card-operation.model');
const CardLog=require('../../models/card-log.model');
const Nonce=require('../../models/card-nonce.model');
const it=(name,fn)=>test(name,{skip:!db.enabled},fn);
const key=crypto.generateKeyPairSync('rsa',{modulusLength:1024});
const modulus=Buffer.from(key.publicKey.export({format:'jwk'}).n,'base64url').toString('hex').toUpperCase();
const cardId='A1'.repeat(16),otherCardId='B1'.repeat(16),challenge='CD'.repeat(16);
let server,base,A,B,cardA,cardB,tokenA,tokenB,tour,departureCity;
before(async()=> {
  process.env.JWT_SECRET='task13-fixture-secret';
  process.env.CARD_SERVER_KEY_PATH=path.resolve('smartcard/test-vectors/server-test-key.pem');
  process.env.CARD_ESCROW_MASTER='11'.repeat(32);
  if(db.enabled)
    await db.connect();
  if(db.enabled)
    await Promise.all([Card,Customer,Order,Tour,Tx,Op,CardLog,Nonce].map(m=>m.init()));
  const app=express();
  app.set('trust proxy',true);
  app.set('view engine','pug');
  app.set('views',path.resolve('views'));
  app.locals.messages={};
  app.locals.settingWebsiteInfo={};
  app.locals.categoryList=[];
  app.locals.cardAgentUrl='';
  app.use(express.json());
  app.use(cookies());
  app.use('/card-api',require('../../routes/client/card-api.route'));
  app.use('/order',require('../../middlewares/client/customer-auth.middleware').optional,require('../../routes/client/order.route'));
  // Sửa đơn quản trị (editPatch) không qua middleware flash/permission của trang admin.
  app.patch('/order-edit/:id',(req,res)=>{req.flash=()=>{};req.account={id:'0123456789abcdef0123abcd'};req.permissions=['order-edit'];require('../../controllers/admin/order.controller').editPatch(req,res);});
  server=app.listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  base='http://127.0.0.1:'+server.address().port;
});
beforeEach(async()=> {
  if(!db.enabled)
    return;
  await db.reset();
  A=await Customer.create({fullName:'Khách A',email:'a@example.com',phone:'0901111111',totalSpent:30000000});
  B=await Customer.create({fullName:'Khách B',email:'b@example.com',phone:'0902222222',totalSpent:0});
  cardA=await Card.create({cardId,cardType:'customer',ownerId:A.id,status:'active',publicKeyModulus:modulus,balance:2000000});
  cardB=await Card.create({cardId:otherCardId,cardType:'customer',ownerId:B.id,status:'active',publicKeyModulus:modulus,balance:2000000});
  tokenA=jwt.sign({customerId:A.id,cardId},process.env.JWT_SECRET,{expiresIn:'1d'});
  tokenB=jwt.sign({customerId:B.id,cardId:otherCardId},process.env.JWT_SECRET,{expiresIn:'1d'});
  departureCity=await City.create({name:'Điểm xuất phát thử'});
  // Keep the bookable fixture ahead of each test run, without changing the production departure guard.
  const departureDate=new Date(Date.now()+30*24*60*60*1000);
  tour=await Tour.create({name:'Tour thử',status:'active',deleted:false,priceNewAdult:1000000,priceNewChildren:500000,priceNewBaby:0,stockAdult:10,stockChildren:10,stockBaby:10,departureDate,locations:[departureCity.id]});
});
after(async()=> {
  if(server)
    await new Promise(r=>server.close(r));
  if(db.enabled)
    await db.close();
});
async function request(url,body,token=tokenA) {
  let cookie = token ? 'customerToken='+token : '';
  if (url === '/order/create') {
    const access = await fetch(base+'/order/checkout-session', { headers: cookie ? { cookie } : {} });
    assert.equal(access.status, 200);
    const guest = access.headers.get('set-cookie');
    if (guest) cookie = [cookie, guest.split(';')[0]].filter(Boolean).join('; ');
    body = { ...body, intentId: (await access.json()).intentId };
  }
  const r=await fetch(base+url,{
    method:body===undefined?'GET':'POST',
    redirect:'manual',
    headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(cookie?{cookie}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const text=await r.text();
  let json={};
  try {
    json=JSON.parse(text);
  }
  catch {
  }
  return{status:r.status,headers:r.headers,text,...json};
}
function receipt({txRef,balance,amount,counter=1,id=cardId}) {
  const m=Buffer.alloc(38);
  m[0]=0x52;
  Buffer.from(id,'hex').copy(m,1);
  m[17]=2;
  Buffer.from(txRef,'hex').copy(m,18);
  m.writeUInt32BE(amount,26);
  m.writeUInt32BE(balance,30);
  m.writeUInt32BE(counter,34);
  return Buffer.concat([m,crypto.sign('sha256',m,key.privateKey)]).toString('hex');
}
const makeOrder=(customer,extra={})=>Order.create({
  orderCode:'OD1',
  fullName:customer.fullName,
  phone:customer.phone,
  customerId:customer.id,
  subTotal:extra.total??1500000,
  discount:0,
  total:1500000,
  paymentMethod:'card',
  paymentStatus:'unpaid',
  status:'initial',
  items:[{tourId:tour.id,quantityAdult:1,quantityChildren:1,quantityBaby:0,ticketStatus:'none'}],
  ...extra
});
const orderBody=(extra={})=>({fullName:'Khách A',phone:'0901111111',note:'',paymentMethod:'card',items:[{tourId:tour.id,locationFrom:departureCity.id,quantityAdult:2,quantityChildren:0,quantityBaby:0}],...extra});

it('wallet checkout applies the current tier before reserving stock and excludes pending credits', async () => {
  await Card.updateOne({_id:cardA.id},{$set:{balance:1899999}});
  await Tx.create({cardId,txRef:'12'.repeat(8),type:'credit',source:'cash',amount:10000,status:'pending-card'});
  const refused=await request('/order/create',orderBody());
  assert.equal(refused.errorCode,'INSUFFICIENT_BALANCE');
  assert.equal(await Order.countDocuments(),0);
  assert.equal((await Tour.findById(tour.id)).stockAdult,10);
  await Card.updateOne({_id:cardA.id},{$set:{balance:1900000}});
  const accepted=await request('/order/create',orderBody());
  assert.equal(accepted.code,'success');
  const order=await Order.findById(accepted.orderId).lean();
  assert.equal(order.total,1900000);
  assert.ok(order.walletHoldExpiresAt>Date.now());
  assert.equal((await Tour.findById(tour.id)).stockAdult,8);
});

it('concurrent wallet orders do not reserve seats against the same available funds', async () => {
  const responses=await Promise.all([request('/order/create',orderBody()),request('/order/create',orderBody())]);
  assert.equal(responses.filter(r=>r.code==='success').length,1);
  assert.equal(responses.filter(r=>r.errorCode==='INSUFFICIENT_BALANCE').length,1);
  assert.equal((await Tour.findById(tour.id)).stockAdult,8);
});

it('wallet hold expiry closes an unsigned debit and restores all quantities exactly once', async () => {
  const created=await request('/order/create',orderBody({items:[{...orderBody().items[0],quantityAdult:1,quantityChildren:1,quantityBaby:1}]}));
  assert.equal(created.code,'success');
  assert.equal((await request('/card-api/pay/prepare',{orderId:created.orderId})).code,'success');
  const order=await Order.findById(created.orderId).lean();
  const {expireWalletHold}=require('../../helpers/wallet-hold.helper');
  assert.equal(await expireWalletHold(order._id,new Date(+order.walletHoldExpiresAt-1)),false);
  const releases=await Promise.all([expireWalletHold(order._id,order.walletHoldExpiresAt),expireWalletHold(order._id,order.walletHoldExpiresAt)]);
  assert.equal(releases.filter(Boolean).length,1);
  const stock=await Tour.findById(tour.id).lean();
  assert.deepEqual([stock.stockAdult,stock.stockChildren,stock.stockBaby],[10,10,10]);
  const cancelled=await Order.findById(order._id).lean();
  assert.equal(cancelled.status,'cancel');
  assert.equal(cancelled.paymentStatus,'unpaid');
  assert.equal(cancelled.items[0].ticketStatus,'none');
  assert.equal(await Tx.countDocuments({type:'credit'}),0);
  assert.equal((await Tx.findOne({orderId:order._id.toString()})).failReason,'voided');
  assert.equal((await Customer.findById(A.id)).totalSpent,30000000);
});

it('wallet hold remains reserved if a debit is signed and settles when receipt returns after expiry', async () => {
  const created=await request('/order/create',orderBody());
  assert.equal(created.code,'success');
  const prepared=await request('/card-api/pay/prepare',{orderId:created.orderId});
  assert.equal((await request('/card-api/op/sign',{opId:prepared.opId,challenge})).code,'success');
  const order=await Order.findById(created.orderId).lean();
  const {expireWalletHold}=require('../../helpers/wallet-hold.helper');
  assert.equal(await expireWalletHold(order._id,order.walletHoldExpiresAt),false);
  const tx=await Tx.findOne({orderId:order._id.toString()}).lean();
  const response=receipt({txRef:tx.txRef,balance:100000,amount:1900000});
  const recovered=await request('/card-api/sync/receipt',{cardId,txRef:tx.txRef,response,sw:'9000'});
  assert.equal(recovered.ok,true);
  assert.equal(await expireWalletHold(order._id,order.walletHoldExpiresAt),false);
  assert.equal((await Tour.findById(tour.id)).stockAdult,8);
  assert.equal((await Order.findById(order._id)).paymentStatus,'paid');
  assert.equal((await Card.findById(cardA.id)).txCounter,1);
});

it('payOtherCustomersOrderRejected',async()=> {
  const order=await makeOrder(B);
  const r=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(r.code,'error');
  // Lệch kế hoạch có chủ đích: trả OP_STATE như đơn không tồn tại để không lộ đơn của khách khác.
  assert.equal(r.errorCode,'OP_STATE');
  assert.equal(r.status,409);
  assert.equal(await Tx.countDocuments(),0);
  assert.equal(await Op.countDocuments(),0);
  assert.equal((await Order.findById(order.id)).cardTxRef,undefined);
});
it('pay prepare blocks while debit sent',async()=> {
  const order=await makeOrder(A,{cardTxRef:'AB'.repeat(8)});
  await Tx.create({cardId,txRef:'AB'.repeat(8),type:'debit',source:'order',amount:1500000,orderId:order.id,status:'sent',signedOpId:'0123456789abcdef01234567'});
  const r=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(r.code,'error');
  assert.equal(r.message,'Giao dịch trước chưa hoàn tất, vui lòng cắm thẻ để đồng bộ');
  assert.equal(await Tx.countDocuments(),1);
  assert.equal(await Op.countDocuments(),0);
});
it('pay prepare blocks while a signed pending-card debit awaits receipt recovery',async()=> {
  const order=await makeOrder(A,{cardTxRef:'AB'.repeat(8)});
  await Tx.create({cardId,txRef:'AB'.repeat(8),type:'debit',source:'order',amount:1500000,orderId:order.id,status:'pending-card',signedOpId:'0123456789abcdef01234567'});
  const r=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(r.code,'error');
  assert.equal(r.message,'Giao dịch trước chưa hoàn tất, vui lòng cắm thẻ để đồng bộ');
  assert.equal(await Op.countDocuments(),0);
});
it('createPost applies tier discount',async()=> {
  const r=await request('/order/create',orderBody({items:[{tourId:tour.id,locationFrom:departureCity.id,quantityAdult:2,quantityChildren:0,quantityBaby:0}]}));
  assert.equal(r.code,'success',r.text);
  const order=await Order.findById(r.orderId).lean();
  assert.equal(order.subTotal,2000000);
  assert.equal(order.discount,100000);
  assert.equal(order.total,1900000);
  assert.equal(order.customerId,A.id);
  assert.ok(order.items.every(i=>i.ticketStatus==='none'));
});
it('createPost ignores client supplied customerId and gives guests no discount',async()=> {
  const r=await request('/order/create',orderBody({paymentMethod:'money',customerId:B.id,cardTxRef:'AB'.repeat(8),discount:999999,total:1}),'');
  assert.equal(r.code,'success',r.text);
  const order=await Order.findById(r.orderId).lean();
  assert.equal(order.customerId,undefined);
  assert.equal(order.cardTxRef,undefined);
  assert.equal(order.discount,0);
  assert.equal(order.total,2000000);
});
it('createPost card payment without login is rejected before touching stock',async()=> {
  const r=await request('/order/create',orderBody(),'');
  assert.equal(r.code,'error');
  assert.equal(await Order.countDocuments(),0);
  assert.equal((await Tour.findById(tour.id)).stockAdult,10);
});
it('debit confirm marks paid and queues tickets',async()=> {
  const order=await makeOrder(A);
  const prepared=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(prepared.code,'success',prepared.text);
  assert.equal(prepared.amount,1500000);
  const tx=await Tx.findOne({orderId:order.id});
  assert.equal(tx.type,'debit');
  assert.equal(tx.source,'order');
  assert.equal(tx.status,'pending-card');
  assert.equal((await Order.findById(order.id)).cardTxRef,tx.txRef);
  const signed=await request('/card-api/op/sign',{opId:prepared.opId,challenge});
  assert.equal(signed.code,'success',signed.text);
  assert.equal(signed.apdu.slice(2,4),'52');
  const confirmed=await request('/card-api/op/confirm',{opId:prepared.opId,response:receipt({txRef:tx.txRef,balance:500000,amount:1500000}),sw:'9000'});
  assert.equal(confirmed.code,'success',confirmed.text);
  const paid=await Order.findById(order.id).lean();
  assert.equal(paid.paymentStatus,'paid');
  const settled=await Tx.findById(tx.id).lean();
  assert.equal(paid.paidAmount,1500000);
  assert.ok(settled.completedAt instanceof Date);
  assert.deepEqual(paid.paidAt,settled.completedAt);
  assert.deepEqual(paid.items.map(i=>i.ticketStatus),['pending']);
  assert.equal((await Customer.findById(A.id)).totalSpent,31500000);
  const stored=await Card.findOne({cardId});
  assert.equal(stored.balance,500000);
  assert.equal((await Tx.findById(tx.id)).status,'done');
  assert.ok(await CardLog.exists({cardId,result:'success',action:'card-pay-prepare'}));
  const again=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(again.code,'error');
});
it('insufficient balance is refused without tx or op',async()=> {
  const order=await makeOrder(A,{total:2500000});
  const r=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(r.code,'error');
  assert.equal(r.message,'Số dư ví không đủ');
  assert.equal(await Tx.countDocuments(),0);
  assert.equal(await Op.countDocuments(),0);
  assert.ok(await CardLog.exists({cardId,result:'fail',action:'card-pay-prepare'}));
});
it('lost confirm is recovered by receipt exactly once and prepare stays blocked until then',async()=> {
  const order=await makeOrder(A);
  const prepared=await request('/card-api/pay/prepare',{orderId:order.id});
  await request('/card-api/op/sign',{opId:prepared.opId,challenge});
  const tx=await Tx.findOne({orderId:order.id});
  assert.equal(tx.status,'sent');
  // Trình duyệt mất kết nối: không gọi op/confirm.
  const blocked=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(blocked.code,'error');
  assert.equal(blocked.message,'Giao dịch trước chưa hoàn tất, vui lòng cắm thẻ để đồng bộ');
  // Đồng bộ kế tiếp phải yêu cầu GET_RECEIPT cho đúng giao dịch.
  const next=await request('/card-api/sync/next',{cardId,cardState:2,challenge},'');
  assert.equal(next.step.kind,'receipt');
  assert.equal(next.step.txRef.toUpperCase(),tx.txRef);
  const body={cardId,txRef:tx.txRef,response:receipt({txRef:tx.txRef,balance:500000,amount:1500000}),sw:'9000'};
  const first=await request('/card-api/sync/receipt',body,'');
  assert.equal(first.ok,true,first.text);
  const timestamp=(await Tx.findById(tx.id)).completedAt;
  assert.ok(timestamp instanceof Date);
  const second=await request('/card-api/sync/receipt',body,'');
  assert.equal(second.ok,false);
  assert.equal((await Order.findById(order.id)).paymentStatus,'paid');
  assert.deepEqual((await Order.findById(order.id)).paidAt,timestamp);
  assert.deepEqual((await Tx.findById(tx.id)).completedAt,timestamp);
  assert.equal((await Customer.findById(A.id)).totalSpent,31500000);
  assert.equal((await Card.findOne({cardId})).balance,500000);
});
it('unsigned abandoned prepare is reused instead of dead-locking the order',async()=> {
  const order=await makeOrder(A);
  const first=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(first.code,'success');
  await Op.deleteMany({});
  const second=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(second.code,'success',second.text);
  assert.equal(await Tx.countDocuments(),1);
  assert.notEqual(second.opId,first.opId);
});
it('prepare refuses unauthenticated, cancelled, paid, non-card orders and bad input',async()=> {
  const order=await makeOrder(A);
  assert.equal((await request('/card-api/pay/prepare',{orderId:order.id},'')).status,401);
  assert.equal((await request('/card-api/pay/prepare',{orderId:'zz'})).status,400);
  assert.equal((await request('/card-api/pay/prepare',{orderId:order.id,extra:1})).status,400);
  for(const extra of [{status:'cancel'},{paymentStatus:'paid'},{paymentMethod:'zalopay'},{deleted:true}]) {
    const o=await makeOrder(A,extra);
    assert.equal((await request('/card-api/pay/prepare',{orderId:o.id})).code,'error');
  }
  assert.equal(await Tx.countDocuments(),0);
});
it('payment page renders for owner only',async()=> {
  const order=await makeOrder(A);
  const mine=await request('/order/payment-card?orderId='+order.id);
  assert.equal(mine.status,200);
  assert.match(mine.text,/1\.500\.000/);
  assert.match(mine.text,/2\.000\.000/);
  const other=await request('/order/payment-card?orderId='+order.id,undefined,tokenB);
  assert.equal(other.status,302);
  const guest=await request('/order/payment-card?orderId='+order.id,undefined,'');
  assert.equal(guest.status,302);
});
const item=(extra={})=>({tourId:tour.id,locationFrom:departureCity.id,quantityAdult:1,quantityChildren:0,quantityBaby:0,...extra});
async function rejected(items,token=tokenA) {
  const before=await Tour.findById(tour.id).lean();
  const r=await request('/order/create',orderBody({items}),token);
  assert.equal(r.code,'error',r.text);
  assert.equal(await Order.countDocuments(),0);
  const after=await Tour.findById(tour.id).lean();
  assert.deepEqual([after.stockAdult,after.stockChildren,after.stockBaby],[before.stockAdult,before.stockChildren,before.stockBaby]);
}
it('createPost still rejects past, current and missing departures before creating an order or reserving stock',async()=> {
  for(const departureDate of [new Date(Date.now()-24*60*60*1000),new Date(),undefined]) {
    await Tour.updateOne({_id:tour.id},departureDate ? {$set:{departureDate}} : {$unset:{departureDate:1}});
    const result=await request('/order/create',orderBody());
    assert.equal(result.errorCode,'OUT_OF_STOCK',result.text);
    assert.equal(result.code,'error');
    assert.equal(await Order.countDocuments(),0);
    assert.equal(await Tx.countDocuments(),0);
    assert.equal(await Op.countDocuments(),0);
    const stored=await Tour.findById(tour.id).lean();
    assert.deepEqual([stored.stockAdult,stored.stockChildren,stored.stockBaby],[10,10,10]);
  }
});
it('createPost rejects unknown, inactive and deleted tours without order or stock change',async()=> {
  const inactive=await Tour.create({name:'Tour tắt',status:'inactive',deleted:false,priceNewAdult:1,priceNewChildren:1,priceNewBaby:1,stockAdult:5,stockChildren:5,stockBaby:5});
  const removed=await Tour.create({name:'Tour xóa',status:'active',deleted:true,priceNewAdult:1,priceNewChildren:1,priceNewBaby:1,stockAdult:5,stockChildren:5,stockBaby:5});
  for(const bad of ['0123456789abcdef01234567',inactive.id,removed.id,'xyz'])
    await rejected([item(),item({tourId:bad,priceNewAdult:1,priceNewChildren:1,priceNewBaby:1})]);
});
it('createPost rejects negative, fractional, non-numeric and all-zero quantities',async()=> {
  for(const q of [{quantityAdult:-1},{quantityAdult:0.001},{quantityChildren:1.5},{quantityBaby:'1'},{quantityBaby:null},{quantityAdult:Number.MAX_SAFE_INTEGER+2}])
    await rejected([item(q)]);
  await rejected([item({quantityAdult:0})]);
  await rejected([]);
  await rejected('not-an-array');
});
it('createPost always prices from the server tour and ignores client priceNew values',async()=> {
  const r=await request('/order/create',orderBody({paymentMethod:'card',items:[item({quantityAdult:1,priceNewAdult:1,priceNewChildren:1,priceNewBaby:1})]}));
  assert.equal(r.code,'success',r.text);
  const order=await Order.findById(r.orderId).lean();
  assert.equal(order.items[0].priceNewAdult,1000000);
  assert.equal(order.subTotal,1000000);
  assert.equal(order.total,950000);
});

async function patchOrder(id,body) {
  const r=await fetch(base+'/order-edit/'+id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  return r.json();
}
it('createPost concurrent last-seat requests admit exactly one order',async()=> {
  await Tour.updateOne({_id:tour.id},{$set:{stockAdult:1}});
  const results=await Promise.all(Array.from({length:6},()=>request('/order/create',orderBody({items:[item()]}))));
  assert.equal(results.filter(r=>r.code==='success').length,1);
  assert.equal(await Order.countDocuments(),1);
  assert.equal((await Tour.findById(tour.id)).stockAdult,0);
});
it('createPost duplicate tour lines cannot oversell or leak a partial reservation',async()=> {
  await Tour.updateOne({_id:tour.id},{$set:{stockAdult:1}});
  await rejected([item(),item()]);
});
it('createPost rolls back earlier tour reservations when a later tour is sold out',async()=> {
  const sold=await Tour.create({name:'Tour hết chỗ',status:'active',stockAdult:0,stockChildren:0,stockBaby:0,priceNewAdult:1,priceNewChildren:1,priceNewBaby:0});
  await rejected([item(),item({tourId:sold.id})]);
});
it('createPost rolls back every stock change when persisting the order fails',async t=> {
  t.mock.method(Order.prototype,'save',async()=>{throw new Error('Lỗi lưu đơn fixture');});
  await rejected([item()]);
});
it('createPost rejects overflow quantities without touching stock',async()=> {
  await rejected([item({quantityAdult:Number.MAX_SAFE_INTEGER,quantityChildren:1})]);
});
const IN_FLIGHT=/giao dịch ví thẻ chưa đối soát/;
it('admin cannot mark a card order paid without a verified debit receipt',async()=> {
  const order=await makeOrder(A);
  assert.equal((await patchOrder(order.id,{paymentStatus:'paid'})).code,'error');
  assert.equal((await Order.findById(order.id)).paymentStatus,'unpaid');
  assert.equal((await Customer.findById(A.id)).totalSpent,30000000);
});
it('admin cannot relabel another payment as card even if the order is already paid',async()=> {
  for(const paymentStatus of ['paid','unpaid']) {
    const order=await makeOrder(A,{paymentMethod:'bank',paymentStatus});
    const r=await patchOrder(order.id,{paymentMethod:'card',paymentStatus:'paid'});
    assert.equal(r.code,'error');
    assert.equal((await Order.findById(order.id)).paymentMethod,'bank');
  }
});
it('generic settlement cannot mark a card order paid without the receipt engine',async()=> {
  const order=await makeOrder(A);
  assert.equal(await require('../../helpers/order-payment.helper').markOrderPaid({_id:order.id},'card'),false);
  assert.equal((await Order.findById(order.id)).paymentStatus,'unpaid');
});
it('in-session card settlement rejects missing or forged receipt evidence',async()=> {
  const mongoose=require('mongoose');
  const payment=require('../../helpers/order-payment.helper');
  for(const proof of ['missing','forged']) {
    await Tx.deleteMany({});
    const ref='AB'.repeat(8),order=await makeOrder(A,{cardTxRef:ref});
    if(proof==='forged')await Tx.create({txRef:ref,cardId,type:'debit',source:'order',amount:order.total,orderId:order.id,status:'done',signedOpId:'11'.repeat(12),balanceAfter:500000,txCounter:1,receiptHex:'00'.repeat(166)});
    const session=await mongoose.startSession();
    try {await session.withTransaction(async()=>assert.equal(await payment.markOrderPaidInSession({_id:order.id},'card',session),false));}
    finally {await session.endSession();}
    assert.equal((await Order.findById(order.id)).paymentStatus,'unpaid');
    assert.equal((await Customer.findById(A.id)).totalSpent,30000000);
  }
});
async function signedDebit(order) {
  const prepared=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(prepared.code,'success',prepared.text);
  const signed=await request('/card-api/op/sign',{opId:prepared.opId,challenge});
  assert.equal(signed.code,'success',signed.text);
  return Tx.findOne({orderId:order.id}).lean();
}
it('admin cannot cancel or change payment fields of an order with an in-flight debit and the receipt still recovers',async()=> {
  const order=await makeOrder(A);
  const tx=await signedDebit(order);
  assert.equal(tx.status,'sent');
  for(const body of [{status:'cancel'},{paymentStatus:'paid'},{paymentMethod:'money'},{status:'done',note:'x'}]) {
    const r=await patchOrder(order.id,body);
    assert.equal(r.code,'error',JSON.stringify(r));
    assert.match(r.message,IN_FLIGHT);
  }
  const kept=await Order.findById(order.id).lean();
  assert.deepEqual([kept.status,kept.paymentStatus,kept.paymentMethod,kept.note],['initial','unpaid','card',undefined]);
  // Form sửa đơn luôn gửi lại đủ trường: giữ nguyên giá trị thì vẫn sửa được thông tin liên hệ.
  const same=await patchOrder(order.id,{fullName:'Tên mới',status:'initial',paymentStatus:'unpaid',paymentMethod:'card'});
  assert.equal(same.code,'success',JSON.stringify(same));
  assert.equal((await Order.findById(order.id)).fullName,'Tên mới');
  const body={cardId,txRef:tx.txRef,response:receipt({txRef:tx.txRef,balance:500000,amount:1500000}),sw:'9000'};
  assert.equal((await request('/card-api/sync/receipt',body,'')).ok,true);
  const paid=await Order.findById(order.id).lean();
  assert.equal(paid.paymentStatus,'paid');
  assert.equal((await Card.findOne({cardId})).balance,500000);
});
it('a signed debit that fell back to pending-card or failed still blocks admin cancel',async()=> {
  for(const status of ['pending-card','failed']) {
    await Tx.deleteMany({});await Order.deleteMany({});
    const order=await makeOrder(A,{cardTxRef:'AB'.repeat(8)});
    await Tx.create({cardId,txRef:'AB'.repeat(8),type:'debit',source:'order',amount:1500000,orderId:order.id,status,signedOpId:'0123456789abcdef01234567'});
    const r=await patchOrder(order.id,{status:'cancel'});
    assert.equal(r.code,'error');assert.match(r.message,IN_FLIGHT);
    assert.equal((await Order.findById(order.id)).status,'initial');
  }
});
it('admin cancel voids the order unsigned debit so it never blocks the card',async()=> {
  const order=await makeOrder(A);
  const prepared=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(prepared.code,'success');
  const r=await patchOrder(order.id,{status:'cancel'});
  assert.equal(r.code,'success',JSON.stringify(r));
  const tx=await Tx.findOne({orderId:order.id}).lean();
  assert.deepEqual([tx.status,tx.failReason,tx.signedOpId],['failed','voided',undefined]);
  // Op nháp còn sót lại không thể ký tiền cho đơn đã huỷ.
  const signed=await request('/card-api/op/sign',{opId:prepared.opId,challenge});
  assert.equal(signed.code,'error');
  assert.equal((await Tx.findById(tx._id)).status,'failed');
});
it('admin marking an unpaid order paid settles it so tickets and spend follow',async()=> {
  const order=await makeOrder(A,{paymentMethod:'bank'});
  const r=await patchOrder(order.id,{paymentStatus:'paid',paymentMethod:'bank',status:'initial'});
  assert.equal(r.code,'success',JSON.stringify(r));
  const paid=await Order.findById(order.id).lean();
  assert.equal(paid.paymentStatus,'paid');
  assert.deepEqual(paid.items.map(i=>i.ticketStatus),['pending']);
  assert.equal((await Customer.findById(A.id)).totalSpent,31500000);
  // Lưu lại form (đã paid) không cộng chi tiêu lần nữa.
  assert.equal((await patchOrder(order.id,{paymentStatus:'paid',note:'đã nhận'})).code,'success');
  assert.equal((await Customer.findById(A.id)).totalSpent,31500000);
  // Đơn khách vãng lai (không customerId) vẫn chuyển paid như trước.
  const guest=await Order.create({orderCode:'OD2',fullName:'Khách lẻ',phone:'0903333333',subTotal:1000000,discount:0,total:1000000,paymentMethod:'money',paymentStatus:'unpaid',status:'initial',items:[{tourId:tour.id,quantityAdult:1,ticketStatus:'none'}]});
  assert.equal((await patchOrder(guest.id,{paymentStatus:'paid'})).code,'success');
  assert.equal((await Order.findById(guest.id)).paymentStatus,'paid');
});
it('admin cannot move a card-paid order back to unpaid and pay prepare refuses an order with a done debit',async()=> {
  const order=await makeOrder(A);
  const tx=await signedDebit(order);
  const confirmed=await request('/card-api/op/confirm',{opId:(await Op.findOne({type:'debit'})).id,response:receipt({txRef:tx.txRef,balance:500000,amount:1500000}),sw:'9000'});
  assert.equal(confirmed.code,'success',confirmed.text);
  const r=await patchOrder(order.id,{paymentStatus:'unpaid'});
  assert.equal(r.code,'error');
  assert.match(r.message,/ví thẻ/);
  assert.equal((await Order.findById(order.id)).paymentStatus,'paid');
  // Dữ liệu cũ đã lỡ về unpaid: ví vẫn không được trừ lần hai.
  await Order.updateOne({_id:order.id},{$set:{paymentStatus:'unpaid'}});
  const again=await request('/card-api/pay/prepare',{orderId:order.id});
  assert.equal(again.code,'error');assert.equal(again.errorCode,'OP_STATE');
  assert.equal(await Tx.countDocuments(),1);
  assert.equal(await Op.countDocuments({status:'draft'}),0);
});
it('admin order edit rejects status and payment values outside the configured lists',async()=> {
  const order=await makeOrder(A);
  for(const body of [{status:'bogus'},{paymentStatus:'refunded'},{paymentMethod:'bitcoin'}]) {
    const r=await patchOrder(order.id,body);
    assert.equal(r.code,'error',JSON.stringify(body));
  }
  const kept=await Order.findById(order.id).lean();
  assert.deepEqual([kept.status,kept.paymentStatus,kept.paymentMethod],['initial','unpaid','card']);
});
it('pay prepare refuses up front while the card has another unresolved transaction',async()=> {
  const first=await makeOrder(A,{orderCode:'OD1'});
  await signedDebit(first);
  const second=await makeOrder(A,{orderCode:'OD3',total:100000});
  const r=await request('/card-api/pay/prepare',{orderId:second.id});
  assert.equal(r.code,'error');
  assert.equal(r.message,'Giao dịch trước chưa hoàn tất, vui lòng cắm thẻ để đồng bộ');
  assert.equal(await Tx.countDocuments({orderId:second.id}),0);
  assert.equal((await Order.findById(second.id)).cardTxRef,undefined);
});
