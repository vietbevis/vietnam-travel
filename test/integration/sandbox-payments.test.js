const {test,before,after,beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const axios = require('axios').default;
const db = require('../helpers/db');
const Order = require('../../models/order.model');
const Customer = require('../../models/customer.model');
const Card = require('../../models/card.model');
const Tx = require('../../models/card-transaction.model');
const Event = require('../../models/admin-event.model');
const it=(name,fn)=>test(name,{skip:!db.enabled},fn);
const saved={...process.env}; let post=axios.post,server,base,service,Attempt;
before(async()=> {
  if(!db.enabled)return;
  await db.connect();
  service=require('../../helpers/gateway-payment.helper'); Attempt=require('../../models/payment-attempt.model');
  await Promise.all([Order,Customer,Card,Tx,Event,Attempt].map(m=>m.init()));
  Object.assign(process.env,{VNPAY_CODE:'FIXTURE',VNPAY_SECRET:'fixture-vnp',VNPAY_URL:'https://vnp.example.invalid/pay',DOMAIN_WEBSITE:'http://localhost:3002',DOMAIN_CALLBACK:'https://callback.example.invalid',ZALOPAY_APPID:'1234',ZALOPAY_KEY1:'fixture-zalo',ZALOPAY_KEY2:'fixture-callback',ZALOPAY_DOMAIN:'https://zalo.example.invalid'});
  const app=express(); app.use(express.json());
  app.use('/payment',require('../../routes/client/payment.route'));
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;
});
beforeEach(async()=>{if(db.enabled){await db.reset();axios.post=post;}});
after(async()=>{axios.post=post;if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}if(db.enabled)await db.close();for(const k of Object.keys(process.env))if(!(k in saved))delete process.env[k];Object.assign(process.env,saved);});
function sign(a,extra={}) {
  const q={vnp_TmnCode:'FIXTURE',vnp_TxnRef:a.reference,vnp_Amount:String(a.amount*100),vnp_ResponseCode:'00',vnp_TransactionStatus:'00',...extra};
  const raw=Object.keys(q).sort().map(k=>encodeURIComponent(k)+'='+encodeURIComponent(q[k]).replace(/%20/g,'+')).join('&');
  q.vnp_SecureHash=crypto.createHmac('sha512','fixture-vnp').update(raw).digest('hex');return q;
}
async function ipn(q){return (await fetch(base+'/payment/vnpay/ipn?'+new URLSearchParams(q))).json();}
async function order(extra={}){const owner=await Customer.create({email:crypto.randomBytes(6).toString('hex')+'@example.invalid',totalSpent:0});return Order.create({customerId:owner.id,phone:'0901234567',total:100000,paymentMethod:'vnpay',paymentStatus:'unpaid',status:'initial',items:[{ticketStatus:'none'}],...extra});}
async function attempt(o,extra={}){return Attempt.create({gateway:o.paymentMethod,purpose:'order',targetId:o.id,reference:o.id+'-'+Date.now(),amount:o.total,createDate:'20261130123000',...extra});}
it('VNPay IPN works without browser/session; concurrent retries settle spend, tickets and event once',async()=>{
  const o=await order(),a=await attempt(o);
  const answers=await Promise.all(Array.from({length:6},()=>ipn(sign(a))));
  assert.equal(answers.filter(x=>x.RspCode==='00').length,1);assert.equal(answers.filter(x=>x.RspCode==='02').length,5);
  assert.equal((await Order.findById(o.id)).paymentStatus,'paid');assert.equal((await Customer.findById(o.customerId)).totalSpent,100000);
  assert.equal((await Order.findById(o.id)).items[0].ticketStatus,'pending');assert.equal(await Event.countDocuments({type:'order-paid'}),1);
});
it('VNPay IPN rejects checksum, merchant, amount and missing reference without writes; late signed success settles once',async()=>{
  const o=await order(),a=await attempt(o);
  assert.equal((await ipn({...sign(a),vnp_SecureHash:'0'.repeat(128)})).RspCode,'97');
+  assert.equal((await ipn(sign(a,{vnp_TmnCode:'OTHER'}))).RspCode,'97');
  assert.equal((await ipn(sign(a,{vnp_Amount:'100'}))).RspCode,'04');
  assert.equal((await ipn(sign(a,{vnp_TxnRef:'UNKNOWN'}))).RspCode,'01');
  assert.equal((await Order.findById(o.id)).paymentStatus,'unpaid');
  assert.equal((await ipn(sign(a,{vnp_TransactionStatus:'01'}))).RspCode,'99');
  assert.equal((await Attempt.findById(a.id)).state,'pending');
  assert.equal((await ipn(sign(a,{vnp_ResponseCode:'24',vnp_TransactionStatus:'02'}))).RspCode,'00');
  assert.equal((await Order.findById(o.id)).paymentStatus,'unpaid');
  assert.equal((await ipn(sign(a))).RspCode,'00');
  assert.equal((await Order.findById(o.id)).paymentStatus,'paid');
});
it('creating an order payment persists reference before transport and concurrent tabs reuse one checkout',async()=>{
  const o=await order({paymentMethod:'zalopay'});let calls=0;
  axios.post=async(url,body,options)=> {
    calls++;const p=options.params;
    assert.ok(await Attempt.findOne({gateway:'zalopay',reference:p.app_trans_id,targetId:o.id}));
    assert.equal((await Attempt.findOne({reference:p.app_trans_id})).callbackUrl,p.callback_url);
    assert.equal(p.description,'Thanh toán đơn hàng TEST-CREATE');assert.match(p.callback_url,/^https:\/\/callback\.example\.invalid\//);
    return {data:{return_code:1,order_url:'https://zalo.example.invalid/checkout'}};
  };
  o.orderCode='TEST-CREATE';
  const urls=await Promise.all(Array.from({length:5},()=>service.createOrderPayment(o,{socket:{remoteAddress:'127.0.0.1'}})));
  assert.equal(calls,1);assert.ok(urls.includes('https://zalo.example.invalid/checkout'));assert.equal(await Attempt.countDocuments({targetId:o.id}),1);
  assert.equal((await Attempt.findOne({targetId:o.id})).merchantAppId,'1234');
  assert.equal(await service.createOrderPayment(o,{}),'https://zalo.example.invalid/checkout');
  assert.equal((await Order.findById(o.id)).paymentStatus,'unpaid');
});
it('switching primary Zalo merchant preserves old callbacks and binds every receipt/query to its original app',async t=>{
  Object.assign(process.env,{ZALOPAY_PREVIOUS_APPID:'554',ZALOPAY_PREVIOUS_KEY1:'previous-request',ZALOPAY_PREVIOUS_KEY2:'previous-callback'});
  t.after(()=>{for(const key of ['ZALOPAY_PREVIOUS_APPID','ZALOPAY_PREVIOUS_KEY1','ZALOPAY_PREVIOUS_KEY2'])delete process.env[key];});
  const old=await order({paymentMethod:'zalopay'}),current=await order({paymentMethod:'zalopay'});
  const a=await attempt(old,{reference:'261130_oldapp',appUser:'0901234567-'+old.id,merchantAppId:'554'});
  const b=await attempt(current,{reference:'261130_newapp',appUser:'0901234567-'+current.id,merchantAppId:'1234'});
  function body(a,app,key){const data=JSON.stringify({app_id:app,app_trans_id:a.reference,app_user:a.appUser,amount:a.amount});return {type:1,data,mac:crypto.createHmac('sha256',key).update(data).digest('hex')};}
  assert.notEqual((await service.zaloCallback(body(a,1234,'fixture-callback'),undefined,'order')).return_code,1);
  assert.equal((await Order.findById(old.id)).paymentStatus,'unpaid');
  let request;
  axios.post=async(url,p)=>{request=p;return {data:{return_code:1,is_processing:false,amount:old.total,zp_trans_id:12345}};};
  await service.reconcile(a);assert.equal(request.app_id,554);assert.equal((await Order.findById(old.id)).paymentStatus,'paid');
  assert.equal((await service.zaloCallback(body(a,554,'previous-callback'),undefined,'order')).return_code,1);
  assert.equal((await service.zaloCallback(body(b,1234,'fixture-callback'),undefined,'order')).return_code,1);
  assert.equal((await Order.findById(current.id)).paymentStatus,'paid');assert.equal(await Event.countDocuments({type:'order-paid'}),2);
});
it('a second collected Zalo reference for one topup becomes reconciliation and never queues a second chip credit',async()=>{
  const o=await order(),c=await Card.create({cardId:'E'.repeat(32),cardType:'customer',ownerId:o.customerId,status:'active',isCurrent:true,balance:0});
  const tx=await Tx.create({cardId:c.cardId,txRef:'E'.repeat(16),type:'credit',source:'zalopay',amount:10000,status:'awaiting-payment'});
  const refs=['261130_one','261130_two'];
  for(const reference of refs){
    const data=JSON.stringify({app_id:1234,app_user:'topup-'+tx.id,app_trans_id:reference,amount:10000});
    const body={data,type:1,mac:crypto.createHmac('sha256','fixture-callback').update(data).digest('hex')};
    assert.equal((await service.zaloCallback(body,undefined,'topup')).return_code,1);
    assert.equal((await service.zaloCallback(body,undefined,'topup')).return_code,1);
  }
  assert.equal((await Attempt.findOne({reference:refs[1]})).state,'reconciliation');assert.equal(await Tx.countDocuments({status:'pending-card'}),1);
  assert.equal(await Event.countDocuments({type:'card-topup-paid'}),1);assert.equal(await Event.countDocuments({type:'reconciliation'}),1);
});
it('background reconciliation visits due rows, recovers payment, and keeps timeout evidence for retry',async()=>{
  const o=await order({paymentMethod:'zalopay'}),a=await attempt(o,{reference:'261130_worker',nextQueryAt:new Date(0)});
  axios.post=async()=>{throw new Error('timeout');};await service.drain();
  let row=await Attempt.findById(a.id);assert.equal(row.state,'pending');assert.equal(row.lastQueryState,'unknown');
  await Attempt.updateOne({_id:a.id},{$set:{nextQueryAt:new Date(0)}});
  axios.post=async()=>({data:{return_code:1,is_processing:false,amount:o.total,zp_trans_id:12345}});await service.drain();
  assert.equal((await Order.findById(o.id)).paymentStatus,'paid');assert.equal(await Event.countDocuments({type:'order-paid'}),1);
});
it('real-shape Visa query response persists diagnostics and settles exactly once after invalid-data errors',async()=>{
  const o=await order({paymentMethod:'zalopay',total:1590000});
  const a=await attempt(o,{reference:'261130_visa_response',merchantAppId:'1234',amount:1590000});
  let response={return_code:2,sub_return_code:-401,return_message:'Giao dịch thất bại',sub_return_message:'Dữ liệu yêu cầu không hợp lệ'};
  axios.post=async(url,body)=>{assert.equal(typeof body.app_id,'number');return {status:200,data:response};};
  await service.reconcile(a);let stored=await Attempt.findById(a.id);assert.equal(stored.state,'pending');assert.equal(stored.lastQueryDetails.subReturnCode,-401);assert.equal((await Order.findById(o.id)).paymentStatus,'unpaid');
  response={return_code:1,sub_return_code:1,return_message:'Giao dịch thành công',is_processing:false,amount:1590000,zp_trans_id:261130000004146,server_time:1796030347098};
  await service.reconcile(a);await service.reconcile(a);stored=await Attempt.findById(a.id);
  assert.equal(stored.state,'paid');assert.equal(stored.lastQueryDetails.httpStatus,200);assert.equal(stored.lastQueryDetails.providerTransactionId,'261130000004146');assert.equal((await Order.findById(o.id)).paidAmount,1590000);assert.equal(await Event.countDocuments({type:'order-paid'}),1);
});
it('failed query settlement receives a retry date so a broken attempt cannot monopolize the worker',async t=>{
  const o=await order({paymentMethod:'zalopay'}),a=await attempt(o,{reference:'261130_broken',nextQueryAt:new Date(0)});
  axios.post=async()=>({data:{return_code:1,is_processing:false,amount:o.total,zp_trans_id:12345}});
  const paid=require('../../helpers/order-payment.helper');
  t.mock.method(paid,'markOrderPaidInSession',async()=>{throw new Error('transient persistence failure');});
  await assert.rejects(service.reconcile(a));
  const row=await Attempt.findById(a.id);assert.ok(row.nextQueryAt.getTime()>Date.now());assert.equal(row.lastQueryState,'paid');assert.equal(row.receivedAt,undefined);
});
it('a failed alternate topup reference cannot inherit another payment; later success remains an additional liability',async()=>{
  const o=await order(),c=await Card.create({cardId:'1'.repeat(32),cardType:'customer',ownerId:o.customerId,status:'active',isCurrent:true,balance:0});
  const tx=await Tx.create({cardId:c.cardId,txRef:'1'.repeat(16),type:'credit',source:'zalopay',amount:10000,status:'awaiting-payment'});
  const first=await Attempt.create({gateway:'zalopay',purpose:'topup',targetId:tx.id,reference:'261130_first',appUser:'topup-'+tx.id,amount:10000});
  const second=await Attempt.create({gateway:'zalopay',purpose:'topup',targetId:tx.id,reference:'261130_second',appUser:'topup-'+tx.id,amount:10000});
  axios.post=async()=>({data:{return_code:1,is_processing:false,amount:10000,zp_trans_id:12345}});await service.reconcile(first);
  axios.post=async()=>({data:{return_code:2,is_processing:false,sub_return_code:-63}});await service.reconcile(second);
  let row=await Attempt.findById(second.id);assert.equal(row.state,'failed');assert.equal(row.receivedAt,undefined);
  axios.post=async()=>({data:{return_code:1,is_processing:false,amount:10000,zp_trans_id:12346}});await service.reconcile(second);
  row=await Attempt.findById(second.id);assert.equal(row.state,'reconciliation');assert.ok(row.receivedAt);assert.equal(await Tx.countDocuments({status:'pending-card'}),1);
});
it('actual Admin Socket.IO receives payment and topup notifications once through the persisted outbox',async()=>{
  const notices=require('../../helpers/admin-notification.helper');
  const Role=require('../../models/role.model'),Account=require('../../models/account-admin.model');
  const Notice=require('../../models/admin-notification.model');
  await notices.initialize();process.env.JWT_SECRET='payment-socket-fixture';
  const role=await Role.create({name:'Payment admin',permissions:['order-view','card-view','card-log-view']});
  const admin=await Account.create({email:'payment-admin@example.invalid',role:role.id,status:'active'});
  const http=require('node:http').createServer(express());
  const sockets=require('../../helpers/admin-notification-socket.helper');sockets.attach(http);
  http.listen(0,'127.0.0.1');await new Promise(r=>http.once('listening',r));const origin='http://127.0.0.1:'+http.address().port;
  const token=require('jsonwebtoken').sign({id:admin.id,email:admin.email,sv:admin.sessionVersion||0},process.env.JWT_SECRET,{expiresIn:'1h'});
  const socket=require('socket.io-client').io(origin+'/admin-notifications',{transports:['websocket'],extraHeaders:{Origin:origin,Cookie:'token='+token},reconnection:false,timeout:2000});
  let changes=0;
  try {
    await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('connect_error',reject);});socket.on('notifications:changed',()=>changes++);
    const o=await order(),a=await attempt(o);await ipn(sign(a));await ipn(sign(a));
    const c=await Card.create({cardId:'F'.repeat(32),cardType:'customer',ownerId:o.customerId,status:'active',isCurrent:true,balance:0});
    const tx=await Tx.create({cardId:c.cardId,txRef:'F'.repeat(16),type:'credit',source:'vnpay',amount:10000,status:'awaiting-payment'});
    const b=await Attempt.create({gateway:'vnpay',purpose:'topup',targetId:tx.id,reference:tx.txRef,amount:tx.amount});await ipn(sign(b));await ipn(sign(b));
    await notices.drain();await notices.drain();
    await new Promise((resolve,reject)=>{const deadline=setTimeout(()=>reject(new Error('Missing live socket delivery')),2000);const check=()=>{if(changes===2){clearTimeout(deadline);resolve();}else setTimeout(check,20);};check();});
    assert.equal(changes,2);assert.equal(await Notice.countDocuments({recipientId:admin.id}),2);
    assert.deepEqual((await Notice.find({recipientId:admin.id}).lean()).map(x=>x.type).sort(),['card-topup-paid','order-paid']);
  } finally {socket.disconnect();await sockets.close();if(http.listening)await new Promise(r=>http.close(r));}
});
it('Return URL is navigation only even when signed; it cannot pay an order or prepare chip credit',async()=>{
  const o=await order(),a=await attempt(o);const urls=[];
  await require('../../controllers/client/order.controller').paymentVNPayResult({query:sign(a)},{set(){},redirect(url){urls.push(url);}});
  assert.match(urls[0],/^http:\/\/localhost:3002\/order\//);assert.equal((await Order.findById(o.id)).paymentStatus,'unpaid');
  const c=await Card.create({cardId:'A'.repeat(32),cardType:'customer',ownerId:o.customerId,status:'active',isCurrent:true,balance:0});
  const tx=await Tx.create({cardId:c.cardId,txRef:'A'.repeat(16),type:'credit',source:'vnpay',amount:10000,status:'awaiting-payment'});
  await require('../../controllers/client/card-api.controller').topupVnpayResult({query:sign({reference:tx.txRef,amount:tx.amount})},{set(){},redirect(url){assert.equal(url,'http://localhost:3002/account/card/return');}});
  assert.equal((await Tx.findById(tx.id)).status,'awaiting-payment');
});
it('topup success queues chip credit once and leaves server balance unchanged; expired and unavailable cards retain money liability',async()=>{
  const o=await order(); const c=await Card.create({cardId:'B'.repeat(32),cardType:'customer',ownerId:o.customerId,status:'active',isCurrent:true,balance:25000});
  const tx=await Tx.create({cardId:c.cardId,txRef:'B'.repeat(16),type:'credit',source:'vnpay',amount:10000,status:'awaiting-payment'});
  const a=await Attempt.create({gateway:'vnpay',purpose:'topup',targetId:tx.id,reference:tx.txRef,amount:tx.amount,createDate:'20261130123000'});
  await Promise.all(Array.from({length:5},()=>ipn(sign(a))));
  assert.equal((await Tx.findById(tx.id)).status,'pending-card');assert.equal((await Card.findById(c.id)).balance,25000);
  assert.equal(await Event.countDocuments({type:'card-topup-paid'}),1);
  await Card.updateOne({_id:c.id},{$set:{status:'locked'}});
  const late=await Tx.create({cardId:c.cardId,txRef:'C'.repeat(16),type:'credit',source:'vnpay',amount:10000,status:'failed',failReason:'expired'});
  const b=await Attempt.create({gateway:'vnpay',purpose:'topup',targetId:late.id,reference:late.txRef,amount:late.amount,createDate:'20261130123000'});
  assert.equal((await ipn(sign(b))).RspCode,'00'); assert.equal((await Tx.findById(late.id)).status,'reconciliation');
  assert.ok((await Tx.findById(late.id)).paymentReceivedAt);assert.equal((await Card.findById(c.id)).balance,25000);
});
it('cancelled order and second collected attempt are persisted for reconciliation and never duplicate spend',async()=>{
  const o=await order(),a=await attempt(o);await Order.updateOne({_id:o.id},{$set:{status:'cancel'}});
  assert.equal((await ipn(sign(a))).RspCode,'00');assert.equal((await Attempt.findById(a.id)).state,'reconciliation');assert.equal((await Order.findById(o.id)).paymentStatus,'unpaid');
  const p=await order(),b=await attempt(p);await ipn(sign(b));
  const d=await attempt(p,{reference:p.id+'-'+(Date.now()+1)});await ipn(sign(d));
  assert.equal((await Attempt.findById(d.id)).state,'reconciliation');assert.equal((await Customer.findById(p.customerId)).totalSpent,100000);
});
it('missing callback recovers by query using persisted reference; timeout leaves pending; query replay has one event',async()=>{
  const o=await order({paymentMethod:'zalopay'}),a=await attempt(o,{reference:'261130_123456789012',appUser:'0901234567-'+o.id});
  axios.post=async()=>{throw new Error('timeout');};await service.reconcile(a);assert.equal((await Order.findById(o.id)).paymentStatus,'unpaid');
  axios.post=async()=>({data:{return_code:1,is_processing:false,amount:o.total,zp_trans_id:12345}});
  await Promise.all([service.reconcile(a),service.reconcile(a)]);assert.equal((await Order.findById(o.id)).paymentStatus,'paid');assert.equal(await Event.countDocuments({type:'order-paid'}),1);
});
it('Zalo callback for order and topup binds stored reference, app_user and amount; duplicate callbacks do not duplicate events',async()=>{
  const o=await order({paymentMethod:'zalopay'}),a=await attempt(o,{reference:'261130_123456789012',appUser:'0901234567-'+o.id});
  function body(a,extra={}) {const data=JSON.stringify({app_id:1234,app_user:a.appUser,app_trans_id:a.reference,amount:a.amount,...extra});return {data,type:1,mac:crypto.createHmac('sha256','fixture-callback').update(data).digest('hex')};}
  assert.notEqual((await service.zaloCallback(body(a,{amount:1}))).return_code,1);
  for(let i=0;i<3;i++)assert.equal((await service.zaloCallback(body(a))).return_code,1);
  assert.equal(await Event.countDocuments({type:'order-paid'}),1);
  const c=await Card.create({cardId:'D'.repeat(32),cardType:'customer',ownerId:o.customerId,status:'active',isCurrent:true,balance:0});
  const tx=await Tx.create({cardId:c.cardId,txRef:'D'.repeat(16),type:'credit',source:'zalopay',amount:10000,status:'awaiting-payment'});
  const b=await Attempt.create({gateway:'zalopay',purpose:'topup',targetId:tx.id,reference:'261130_999999999999',appUser:'topup-'+tx.id,amount:tx.amount});
  for(let i=0;i<3;i++)assert.equal((await service.zaloCallback(body(b))).return_code,1);
  assert.equal((await Tx.findById(tx.id)).status,'pending-card');assert.equal((await Card.findById(c.id)).balance,0);assert.equal(await Event.countDocuments({type:'card-topup-paid'}),1);
});
