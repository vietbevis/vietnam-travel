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
const Account=require('../../models/account-admin.model');
const Role=require('../../models/role.model');
const Op=require('../../models/card-operation.model');
const Log=require('../../models/card-log.model');
const Order=require('../../models/order.model');
const Tx=require('../../models/card-transaction.model');
const Tour=require('../../models/tour.model');
const E=require('../../helpers/card-op.helper');
const T=require('../../helpers/ticket.helper');
const Sync=require('../../helpers/card-sync.helper');
const it=(name,fn)=>test(name,{skip:!db.enabled},fn);
const permissions=['card-view','card-checkin','card-edit'];
const keys=crypto.generateKeyPairSync('rsa',{modulusLength:1024});
const modulus=Buffer.from(keys.publicKey.export({format:'jwk'}).n,'base64url').toString('hex').toUpperCase();
const tourId='0123456789abcdef01234567',otherTourId='76543210fedcba9876543210',challenge='AB'.repeat(16);
const NOT_ALLOWED='Bạn không có quyền sử dụng tính năng này!';
let server,base,admin,token,staffCard,owner,customerCard,seq=0;
before(async()=>{
  process.env.JWT_SECRET='task15-isolated-secret';process.env.CARD_SERVER_KEY_PATH=path.resolve('smartcard/test-vectors/server-test-key.pem');
  if(db.enabled){await db.connect();await Promise.all([Card,Customer,Account,Role,Op,Log,Order].map(model=>model.init()));}
  const app=express();app.set('view engine','pug');app.set('views',path.resolve('views'));app.locals.pathAdmin='admin';app.locals.messages={};app.use(express.json());app.use(cookies());
  // Kiểm cách order.controller huỷ đơn mà không cần toàn bộ middleware flash/permission của trang quản trị.
  app.patch('/order-edit/:id',(req,res)=>{req.flash=()=>{};req.account={id:String(admin.id)};req.permissions=['order-edit'];require('../../controllers/admin/order.controller').editPatch(req,res);});
  app.use('/admin',require('../../routes/admin/index.route'));app.use('/card-api',require('../../routes/client/card-api.route'));
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));base='http://127.0.0.1:'+server.address().port;
});
beforeEach(async()=>{
  if(!db.enabled)return;await db.reset();seq=0;
  const role=await Role.create({name:'Task15',permissions});admin=await Account.create({fullName:'Nhân viên',email:'admin@example.invalid',role:role.id,status:'active'});
  staffCard=await Card.create({cardId:'FA'.repeat(16),cardType:'staff',ownerId:admin.id,status:'active',publicKeyModulus:modulus});
  token=jwt.sign({id:admin.id,email:admin.email,cardId:staffCard.cardId,stepUpAt:Date.now()},process.env.JWT_SECRET,{expiresIn:3600});
  owner=await Customer.create({fullName:'Trần Thị B',email:'owner@example.invalid',phone:'0900000001',bloodType:'O+',allergies:'Hải sản'});
  binding='customer:'+owner.id;sys={actorType:'customer',actorId:owner.id};
  customerCard=await Card.create({cardId:crypto.randomBytes(16).toString('hex').toUpperCase(),cardType:'customer',ownerId:owner.id,status:'active',isCurrent:true,publicKeyModulus:modulus});
});
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));if(db.enabled)await db.close();});
const soon=()=>new Date(Date.now()+86400000*0.5);
async function order(extra={},itemExtra={}) {
  seq+=1;
  return Order.create({orderCode:'TASK15'+String(seq).padStart(6,'0'),customerId:owner.id,paymentStatus:'paid',status:'confirmed',fullName:'Trần Thị B',phone:'0900000001',items:[{tourId,departureDate:soon(),quantityAdult:2,quantityChildren:1,quantityBaby:0,ticketStatus:'written',...itemExtra}],...extra});
}
async function post(url,body,cookie=token) {
  const response=await fetch(base+'/admin/card/checkin/'+url,{method:'POST',headers:{'content-type':'application/json',...(cookie?{cookie:'token='+cookie}:{})},body:JSON.stringify(body)});
  let json={};try{json=await response.json();}catch{}
  return{http:response.status,...json};
}
const lookup=(extra={})=>post('lookup',{cardId:customerCard.cardId,tourId,...extra});
const use=(o,itemIndex=0,extra={})=>post('use',{cardId:customerCard.cardId,orderId:String(o._id),itemIndex,...extra});
const actor={actorType:'admin'};
let binding,sys;
async function checkinPage(query={},cookie=token) {
  const response=await fetch(base+'/admin/card/checkin?'+new URLSearchParams(query),{headers:{accept:'text/html',cookie:'token='+cookie}});
  return { http: response.status, html: await response.text() };
}
const vietnamDay=instant=>new Date(instant.getTime()+7*3600000).toISOString().slice(0,10);
const countCheckinRows=html=>(html.match(/data-checkin-row/g)||[]).length;

it('scanner is visible without a trip and keeps its trip choices outside the lookup filters',async()=>{
  const day=vietnamDay(new Date());
  await order({orderCode:'SCANNER-ONLY'},{departureDate:new Date(day+'T12:00:00+07:00')});
  const {html}=await checkinPage({orderCode:'NO MATCH',page:'99'});
  assert.match(html,/data-card-checkin/);
  assert.match(html,/data-checkin-scan[^>]*disabled|disabled[^>]*data-checkin-scan/);
  assert.match(html,new RegExp(`value="${tourId}:${day}"`));
  assert.equal(countCheckinRows(html),0);
});

it('scanner day isolates departures while two orders of the same card remain eligible together',async()=>{
  const today=vietnamDay(new Date());
  const departure=new Date(today+'T12:00:00+07:00');
  const tomorrow=new Date(departure.getTime()+86400000);
  const first=await order({orderCode:'SCAN00000001'},{departureDate:departure});
  const second=await order({orderCode:'SCAN00000002'},{tourId:tourId.toUpperCase(),departureDate:departure,quantityAdult:1});
  const other=await order({orderCode:'SCAN00000003'},{departureDate:tomorrow});
  await order({orderCode:'SCAN00000004',customerId:new (require('mongoose').Types.ObjectId)().toString()},{departureDate:departure});
  const scanned=await lookup({departureDate:today});
  assert.equal(scanned.http,200);
  assert.deepEqual(scanned.items.map(item=>[item.orderCode,item.pax]),[['SCAN00000001',3],['SCAN00000002',2]]);
  assert.equal((await use(other,0,{tourId,departureDate:today})).http,409);
  assert.equal(await Op.countDocuments(),0);
  const selected=await use(first,0,{tourId,departureDate:today});
  assert.equal(selected.http,200,JSON.stringify(selected));
  await confirmUse(selected.opId);
  assert.equal(await status(first),'used');
  assert.equal(await status(second),'written');
  assert.equal(await status(other),'written');
});

it('check-in list filters the same paid item by tour and VN day with order and customer literal search',async()=>{
  const today=vietnamDay(new Date());
  const localMidnight=new Date(today+'T00:00:00+07:00');
  const departure=new Date(localMidnight.getTime()+1);
  const nextDay=new Date(localMidnight.getTime()+86400000);
  const baseItem={tourId,name:'Tour thử chuyến',departureDate:departure,quantityAdult:2,quantityChildren:1,quantityBaby:0,ticketStatus:'used'};
  await order({orderCode:'LIST.[01]',fullName:'Khách [G4]',items:[baseItem,{...baseItem,tourId:otherTourId,quantityAdult:90},{...baseItem,departureDate:nextDay,quantityAdult:80}]});
  await order({orderCode:'LIST.[02]',fullName:'Khách [G4]'},{...baseItem,departureDate:new Date(localMidnight.getTime()-1)});
  await order({orderCode:'LIST.[03]',fullName:'Khách [G4]',status:'cancel'},{...baseItem});
  await order({orderCode:'LIST.[04]',fullName:'Khách [G4]',paymentStatus:'unpaid'},{...baseItem});
  await order({orderCode:'LIST.[05]',fullName:'Khách [G4]'},{...baseItem,ticketStatus:'pending-delete'});
  await order({orderCode:'LIST.[06]',fullName:'Khách G4'},{...baseItem});
  const query={tourId:tourId.toUpperCase(),departureDate:today,orderCode:'LIST.[',customer:'[g4]'};
  const {http,html}=await checkinPage(query);
  assert.equal(http,200);
  assert.equal(countCheckinRows(html),1);
  assert.match(html,/LIST\.\[01\]/);
  assert.doesNotMatch(html,/LIST\.\[0[2-6]\]/);
  assert.match(html,/Số mục vé<\/dt><dd>1<\/dd>/);
  assert.match(html,/Tổng số khách<\/dt><dd>3<\/dd>/);
  assert.match(html,/Mục đã check-in<\/dt><dd>1<\/dd>/);
  assert.match(html,new RegExp(`value="${tourId}:${today}" selected`));
  const following=await checkinPage({...query,departureDate:vietnamDay(nextDay)});
  assert.equal(countCheckinRows(following.html),1);
  assert.match(following.html,/Tổng số khách<\/dt><dd>81<\/dd>/);
  const outside=await checkinPage({...query,departureDate:vietnamDay(new Date(localMidnight.getTime()-1))});
  assert.equal(countCheckinRows(outside.html),0);
  assert.match(outside.html,/data-checkin-scan[^>]*disabled|disabled[^>]*data-checkin-scan/);
  assert.equal(countCheckinRows((await checkinPage({tourId,keyword:'LIST.[01]'})).html),2);
  await Role.updateOne({_id:admin.role},{$set:{permissions:['card-view']}});
  const denied=await checkinPage(query);
  assert.equal(denied.http,403);
  assert.doesNotMatch(denied.html,/LIST\.\[01\]|Khách \[G4\]/);
});

it('check-in totals span filtered rows while pagination clamps and keeps query values',async()=>{
  const departure=new Date(vietnamDay(new Date())+'T12:00:00+07:00');
  for(let index=0;index<12;index++){
    await order({orderCode:'G4-PAGE-'+String(index).padStart(2,'0'),fullName:'Khách & người nhà'},{departureDate:departure,ticketStatus:index===0?'used':'written',...(index===1?{checkinOpId:'B1'.repeat(12)}:{})});
  }
  await order({orderCode:'G4-OUTSIDE',fullName:'Khách khác'},{departureDate:departure});
  const query={tourId,departureDate:vietnamDay(departure),customer:'Khách & người nhà',pageSize:'5'};
  const first=await checkinPage(query);
  assert.equal(first.http,200);
  assert.equal(countCheckinRows(first.html),5);
  assert.match(first.html,/Số mục vé<\/dt><dd>12<\/dd>/);
  assert.match(first.html,/Tổng số khách<\/dt><dd>36<\/dd>/);
  assert.match(first.html,/Mục đã check-in<\/dt><dd>1<\/dd>/);
  assert.match(first.html,/Chờ đối soát check-in/);
  assert.match(first.html,/<option value="2">Trang 2<\/option>/);
  assert.match(first.html,/customer=Kh%C3%A1ch\+%26\+ng%C6%B0%E1%BB%9Di\+nh%C3%A0/);
  assert.doesNotMatch(first.html,/G4-OUTSIDE/);
  const last=await checkinPage({...query,page:'9999'});
  assert.equal(countCheckinRows(last.html),2);
  assert.match(last.html,/Trang 3\/3/);
  assert.match(last.html,/G4-PAGE-11/);
  assert.doesNotMatch(last.html,/G4-PAGE-00/);
  assert.match(last.html,/Số mục vé<\/dt><dd>12<\/dd>/);
});

async function confirmUse(opId) {
  await E.signOp({opId,challengeHex:challenge,...actor,actorId:String(admin.id)});
  return E.confirmOp({opId,sw:'9000',...actor,actorId:String(admin.id)});
}
const status=async(o,i=0)=>(await Order.findById(o._id)).items[i].ticketStatus;

it('lookup and use require the card-checkin permission',async()=>{
  const o=await order();
  await Role.updateOne({_id:admin.role},{$set:{permissions:['card-view']}});
  for(const response of [await lookup(),await use(o)]){assert.equal(response.http,403);assert.equal(response.code,'error');assert.equal(response.message,NOT_ALLOWED);}
  assert.equal(await Op.countDocuments(),0);
});
it('lookup returns customer and only paid non-cancelled items of the requested tour',async()=>{
  const good=await order();
  await order({paymentStatus:'unpaid'});
  await order({status:'cancel'});
  await order({},{tourId:otherTourId});
  const r=await lookup();
  assert.equal(r.code,'success',JSON.stringify(r));
  assert.deepEqual(r.customer,{fullName:'Trần Thị B',phone:'0900000001',bloodType:'O+',allergies:'Hải sản'});
  const departure = new Date(good.items[0].departureDate.getTime() + 7 * 3600000).toISOString().slice(0,10).replaceAll('-', '');
  assert.deepEqual(r.items,[{orderId:String(good._id),itemIndex:0,orderCode:good.orderCode,pax:3,ticketStatus:'written',departure,ambiguous:false,checkinPending:false}]);
  assert.ok(await Log.findOne({action:'checkin-lookup',result:'success',cardId:customerCard.cardId}));
});
it('lookup rejects outside the check-in window and inactive or non-customer cards',async()=>{
  await order({}, {departureDate:new Date(Date.now()+5*86400000)});
  assert.equal((await lookup()).message,'Chưa tới hoặc đã qua ngày check-in');
  await Order.deleteMany({});
  await order({},{departureDate:new Date(Date.now()-5*86400000)});
  assert.equal((await lookup()).message,'Chưa tới hoặc đã qua ngày check-in');
  await Card.updateOne({_id:customerCard._id},{$set:{status:'locked'}});
  assert.equal((await lookup()).http,409);
  assert.equal((await lookup({cardId:staffCard.cardId})).http,409);
  assert.equal((await lookup({tourId:'x'})).http,400);
  assert.ok(await Log.findOne({action:'checkin-lookup',result:'fail'}));
});
it('use refuses pending, outside window, cancelled, unpaid and foreign orders with the specified messages',async()=>{
  const pending=await order({},{ticketStatus:'pending'});
  assert.equal((await use(pending)).message,'Vé chưa được ghi lên thẻ, hãy đồng bộ trước');
  const early=await order({},{departureDate:new Date(Date.now()+5*86400000)});
  assert.equal((await use(early)).message,'Chưa tới hoặc đã qua ngày check-in');
  const cancelled=await order({status:'cancel'});assert.equal((await use(cancelled)).http,409);
  const unpaid=await order({paymentStatus:'unpaid'});assert.equal((await use(unpaid)).http,409);
  const stranger=await order({customerId:new (require('mongoose').Types.ObjectId)().toString()});assert.equal((await use(stranger)).http,409);
  assert.equal((await use(await order(),9)).http,404);
  assert.equal(await Op.countDocuments(),0);
  assert.equal(await Log.countDocuments({action:'checkin-use',result:'fail'}),6);
});
it('scanner and operation guard exclude legacy cancelled orders and item cancellations',async()=>{
  const eligible=await order();
  const cancelledOrders=[
    await order({status:'cancelled'}),
    await order({},{cancelled:true}),
    await order({},{status:'cancelled'})
  ];
  const scanned=await lookup();
  assert.equal(scanned.code,'success');
  assert.deepEqual(scanned.items.map(item=>item.orderId),[eligible.id]);
  const useArgs={cardId:customerCard.cardId,type:'use-ticket',actorType:'admin',actorId:String(admin.id)};
  for(const cancelled of cancelledOrders){
    assert.equal((await use(cancelled)).http,409);
    await assert.rejects(E.createOp({...useArgs,params:{orderId:cancelled.id,itemIndex:0}}),{code:'OP_STATE'});
  }
  const draft=await use(eligible);
  assert.equal(draft.code,'success');
  await Order.updateOne({_id:eligible._id},{$set:{status:'cancelled'}});
  await assert.rejects(E.signOp({opId:draft.opId,challengeHex:challenge,...actor,actorId:String(admin.id)}),{code:'OP_STATE'});
  assert.equal((await Order.findById(eligible.id)).items[0].checkinOpId,undefined);
  assert.equal(await Op.countDocuments(),1);
});
it('ticket sync skips cancelled legacy writes and keeps canonical pending deletion eligible',async()=>{
  const late=await order({status:'cancelled'},{ticketStatus:'pending'});
  const itemCancelled=await order({},{ticketStatus:'pending',cancelled:true});
  const eligible=await order({},{ticketStatus:'pending'});
  const deletion=await order({status:'cancel'},{ticketStatus:'pending-delete'});
  assert.deepEqual(await T.pendingItem(customerCard,'write-ticket'),{orderId:eligible.id,itemIndex:0});
  assert.deepEqual(await T.pendingItem(customerCard,'delete-ticket'),{orderId:deletion.id,itemIndex:0});
  for(const cancelled of [late,itemCancelled]){
    await assert.rejects(E.createOp({cardId:customerCard.cardId,type:'write-ticket',
      params:{orderId:cancelled.id,itemIndex:0},actorType:'system',actorId:binding}),{code:'OP_STATE'});
  }
  assert.equal(await Op.countDocuments(),0);
});
it('use-ticket confirm marks the item used with checkedInBy and a second check-in says already used',async()=>{
  const o=await order();
  const first=await use(o);
  assert.equal(first.code,'success',JSON.stringify(first));
  const confirmed=await confirmUse(first.opId);
  assert.equal(confirmed.ok,true);
  const item=(await Order.findById(o._id)).items[0];
  assert.equal(item.ticketStatus,'used');assert.equal(item.checkedInBy,String(admin.id));assert.ok(item.checkedInAt instanceof Date);
  const second=await use(o);
  assert.equal(second.http,409);assert.equal(second.message,'Vé đã sử dụng');
  const l=await lookup();assert.equal(l.items[0].ticketStatus,'used');
  assert.ok(await Log.findOne({action:'checkin-use',result:'success',cardId:customerCard.cardId}));
});
it('a signed check-in with missing confirmation blocks refund and a second use', async () => {
  const booking = await order({ status: 'done', paymentMethod: 'card' });
  const prepared = await use(booking);
  const args = { opId: prepared.opId, actorType: 'admin', actorId: String(admin.id) };
  await E.signOp({ ...args, challengeHex: challenge });

  const response = await fetch(base + '/order-edit/' + booking._id, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'cancel' })
  });
  assert.match((await response.json()).message, /check-in.*đối soát/);
  assert.equal((await use(booking)).http, 409);
  assert.equal((await lookup()).items[0].checkinPending, true);
  assert.equal((await E.confirmOp({ ...args, sw: '9000' })).ok, true);
  assert.equal((await E.confirmOp({ ...args, sw: '9000' })).ok, true);
  assert.equal((await Order.findById(booking._id)).items[0].ticketStatus, 'used');
  assert.equal(await Tx.countDocuments({ type: 'credit', source: 'refund' }), 0);
});
it('a browser-reported rejection alone cannot release a signed check-in or allow a second use', async () => {
  const booking = await order({ status: 'done', paymentMethod: 'card' });
  const prepared = await use(booking);
  const args = { opId: prepared.opId, actorType: 'admin', actorId: String(admin.id) };
  await E.signOp({ ...args, challengeHex: challenge });
  assert.equal((await E.confirmOp({ ...args, sw: '6985' })).ok, false);
  assert.equal((await E.confirmOp({ ...args, sw: '9000' })).ok, false);
  const stored = (await Order.findById(booking.id)).items[0];
  assert.equal(stored.checkinOpId, prepared.opId);
  assert.equal(stored.ticketStatus, 'written');
  assert.equal((await use(booking)).http, 409);
  assert.equal((await lookup()).items[0].checkinPending, true);
  assert.equal(await Tx.countDocuments({ type: 'credit', source: 'refund' }), 0);
  assert.equal(await Log.countDocuments({ action: 'card-op-confirm', result: 'fail', cardId: customerCard.cardId }), 2);
  // The marker must outlive the short-lived operation document.
  await Op.deleteOne({ _id: prepared.opId });
  await Role.updateOne({ _id: admin.role }, { $addToSet: { permissions: { $each: ['card-issue', 'card-revoke'] } } });
  const replacement = await fetch(base + '/admin/card/replace', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: 'token=' + token },
    body: JSON.stringify({ cardId: customerCard.cardId, reason: 'Kiểm thử trạng thái đối soát' })
  });
  assert.equal(replacement.status, 409);
  assert.equal((await replacement.json()).errorCode, 'RECONCILIATION_REQUIRED');
  assert.equal((await Card.findById(customerCard.id)).status, 'active');
  assert.equal((await Order.findById(booking.id)).items[0].checkinOpId, prepared.opId);
});
it('admin cancel maps written to pending-delete and pending to none, idempotently, and sync then plans DELETE',async()=>{
  // Huỷ đơn hoàn kho theo tour; đơn chưa thanh toán (tiền mặt) nên không phát sinh hoàn tiền ví.
  // Không dùng vé 'used': đơn có vé đã check-in bị chặn huỷ (xem order-card-refund.test.js).
  await Tour.create({_id:tourId,name:'Tour vé',status:'active',deleted:false,stockAdult:5,stockChildren:5,stockBaby:5});
  const o=await order({paymentMethod:'money',paymentStatus:'unpaid',status:'initial'},{ticketStatus:'written'});
  await Order.updateOne({_id:o._id},{$push:{items:[{tourId,departureDate:soon(),quantityAdult:1,quantityChildren:0,quantityBaby:0,ticketStatus:'pending'},{tourId,departureDate:soon(),quantityAdult:1,quantityChildren:0,quantityBaby:0,ticketStatus:'deleted'}]}});
  const response=await fetch(base+'/order-edit/'+o._id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status:'cancel'})});
  assert.equal((await response.json()).code,'success');
  assert.deepEqual((await Order.findById(o._id)).items.map(i=>i.ticketStatus),['pending-delete','none','deleted']);
  assert.equal((await Tour.findById(tourId)).stockAdult,9);
  const logs=await Log.find({action:'ticket-order-cancel'});assert.equal(logs.length,1);assert.equal(logs[0].cardId,customerCard.cardId);assert.equal(logs[0].actorId,String(admin.id));
  await T.onOrderCancelled(o);await T.onOrderCancelled(await Order.findById(o._id));
  assert.deepEqual((await Order.findById(o._id)).items.map(i=>i.ticketStatus),['pending-delete','none','deleted']);
  assert.equal(await Log.countDocuments({action:'ticket-order-cancel'}),1);
  const context=await Sync.loadSyncContext(await Card.findById(customerCard._id).lean());
  const step=Sync.planNextSync({card:(await Card.findById(customerCard._id).lean()),cardState:2,...context});
  assert.deepEqual(step,{kind:'op',type:'delete-ticket',params:{orderId:String(o._id),itemIndex:0}});
  const op=await E.createOp({cardId:customerCard.cardId,type:'delete-ticket',params:step.params,actorType:'system',actorId:binding});
  await E.signOp({opId:op.id,challengeHex:challenge,...sys});
  assert.equal((await E.confirmOp({opId:op.id,sw:'9000',...sys})).ok,true);
  assert.equal(await status(o),'deleted');
  assert.equal(Sync.planNextSync({card:customerCard.toObject(),cardState:2,...await Sync.loadSyncContext(customerCard.toObject())}),null);
});
it('cancel while a write-ticket op was already signed keeps the ticket tracked for deletion',async()=>{
  const o=await order({},{ticketStatus:'pending'});
  const op=await E.createOp({cardId:customerCard.cardId,type:'write-ticket',params:{orderId:String(o._id),itemIndex:0},actorType:'system',actorId:binding});
  await E.signOp({opId:op.id,challengeHex:challenge,...sys});
  assert.ok((await Order.findById(o._id)).items[0].get('writeSignedAt'));
  await Order.updateOne({_id:o._id},{$set:{status:'cancel'}});
  await T.onOrderCancelled(o);
  // Thẻ có thể đã nhận vé: không được về none mà phải chờ xoá.
  assert.equal(await status(o),'pending-delete');
  // Confirm ghi vé đến muộn bị từ chối, không hồi sinh item.
  await assert.rejects(E.confirmOp({opId:op.id,sw:'9000',...sys}),/OP_STATE/);
  assert.equal(await status(o),'pending-delete');
  const delOp=await E.createOp({cardId:customerCard.cardId,type:'delete-ticket',params:{orderId:String(o._id),itemIndex:0},actorType:'system',actorId:binding});
  await E.signOp({opId:delOp.id,challengeHex:challenge,...sys});
  // Thẻ chưa từng nhận vé (6A88) vẫn kết thúc vòng xoá.
  assert.equal((await E.confirmOp({opId:delOp.id,sw:'6A88',...sys})).ok,true);
  assert.equal(await status(o),'deleted');
});
it('cancel of a pending ticket that was never signed goes straight to none',async()=>{
  const o=await order({status:'cancel'},{ticketStatus:'pending'});
  await T.onOrderCancelled(o);
  assert.equal(await status(o),'none');
});

async function syncNext(cookie=token) {
  const response=await fetch(base+'/card-api/sync/next',{method:'POST',headers:{'content-type':'application/json',cookie:'token='+cookie},body:JSON.stringify({cardId:customerCard.cardId,cardState:2,challenge})});
  return{http:response.status,...await response.json()};
}
it('a card-checkin-only admin may sign write-ticket during sync but nothing else',async()=>{
  await Role.updateOne({_id:admin.role},{$set:{permissions:['card-checkin']}});
  const o=await order({},{ticketStatus:'pending'});
  const r=await syncNext();
  assert.equal(r.step?.kind,'op',JSON.stringify(r));
  const op=await Op.findById(r.step.opId);assert.equal(op.type,'write-ticket');assert.deepEqual(op.params,{orderId:String(o._id),itemIndex:0});
  // Điều kiện loadItem vẫn giữ: đơn chưa thanh toán thì không có vé để ghi.
  await Op.deleteMany({});await Order.deleteMany({});await order({paymentStatus:'unpaid'},{ticketStatus:'pending'});
  assert.equal((await syncNext()).step,null);
  // Credit chờ thẻ vẫn cần card-topup: dừng êm với requiresAuth, không tạo op.
  await Order.deleteMany({});await order({},{ticketStatus:'pending'});
  await Tx.create({cardId:customerCard.cardId,txRef:'AB'.repeat(8),type:'credit',source:'cash',amount:20000,status:'pending-card'});
  await Op.deleteMany({});
  const blocked=await syncNext();
  assert.equal(blocked.step,null);assert.equal(blocked.requiresAuth,true);assert.equal(await Op.countDocuments(),0);
  // Xoá vé (delete-ticket) cũng vẫn cần card-edit.
  await Tx.deleteMany({});await Order.deleteMany({});await order({status:'cancel'},{ticketStatus:'pending-delete'});
  const del=await syncNext();assert.equal(del.step,null);assert.equal(del.requiresAuth,true);
  const stored=await Role.findById(admin.role);assert.deepEqual(stored.permissions,['card-checkin']);
});
it('cancel is terminal and the admin order edit only writes the form fields',async()=>{
  const o=await order({status:'cancel'},{ticketStatus:'pending-delete'});
  const patch=async(id,body)=>{const response=await fetch(base+'/order-edit/'+id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return response.json();};
  const refused=await patch(o._id,{status:'done',note:'đổi'});
  assert.equal(refused.code,'error');assert.match(refused.message,/huỷ/);
  const kept=await Order.findById(o._id);assert.equal(kept.status,'cancel');assert.notEqual(kept.note,'đổi');
  const live=await order({},{ticketStatus:'written'});
  const ok=await patch(live._id,{fullName:'Tên mới',phone:'0900000009',note:'ghi chú',status:'done',orderCode:'HACKED000000',items:[{ticketStatus:'used'}],customerId:'x',total:1});
  assert.equal(ok.code,'success');
  const after=await Order.findById(live._id);
  assert.equal(after.fullName,'Tên mới');assert.equal(after.note,'ghi chú');assert.equal(after.status,'done');
  assert.equal(after.orderCode,live.orderCode);assert.equal(after.items[0].ticketStatus,'written');assert.equal(after.customerId,owner.id);assert.notEqual(after.total,1);
  // Cancel -> cancel (lưu lại) vẫn hợp lệ và idempotent.
  assert.equal((await patch(o._id,{status:'cancel',note:'x'})).code,'success');
});
