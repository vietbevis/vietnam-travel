const {test,before,beforeEach,after}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const path=require('node:path');
const mongoose=require('mongoose');
const db=require('../helpers/db');
const Order=require('../../models/order.model');
const Customer=require('../../models/customer.model');
const Account=require('../../models/account-admin.model');
const Role=require('../../models/role.model');
const Card=require('../../models/card.model');
const Tx=require('../../models/card-transaction.model');
const Op=require('../../models/card-operation.model');
const Event=require('../../models/admin-event.model');
const Watch=require('../../models/admin-notification-watch.model');
const notices=require('../../helpers/admin-notification.helper');
const settlement=require('../../helpers/order-payment.helper');
const engine=require('../../helpers/card-op.helper');
const express=require('express');
const cookies=require('cookie-parser');
const jwt=require('jsonwebtoken');
const fs=require('node:fs');
const {spawn}=require('node:child_process');
const Tour=require('../../models/tour.model');
const City=require('../../models/city.model');
const Log=require('../../models/card-log.model');
const IssueRequest=require('../../models/card-issuance-request.model');
const Forgot=require('../../models/forgot-password.model');
const mail=require('../../helpers/mail.helper');
const cardController=require('../../controllers/admin/card.controller');
const staffController=require('../../controllers/admin/setting.controller');
let server,base;
const it=(name,fn)=>test(name,{skip:!db.enabled},fn);
const ownerId='0123456789abcdef01234567',cardId='AA'.repeat(16),txRef='BB'.repeat(8);
const pair=crypto.generateKeyPairSync('rsa',{modulusLength:1024});
before(async()=>{
  process.env.CARD_SERVER_KEY_PATH=path.resolve('smartcard/test-vectors/server-test-key.pem');process.env.CARD_ESCROW_MASTER='11'.repeat(32);
  process.env.JWT_SECRET='g5-business-isolated-secret';global.pathAdmin='admin';
  if(db.enabled){
    await db.connect();await Promise.all([Order,Customer,Account,Role,Card,Tx,Op,Event,Watch,Tour,City,Log,IssueRequest,Forgot].map(Model=>Model.init()));
    const app=express();app.set('views',path.resolve('views'));app.set('view engine','pug');
    Object.assign(app.locals,{pathAdmin:'admin',messages:{},settingWebsiteInfo:{},categoryList:[],cardAgentUrl:''});
    app.use(express.json(),cookies());
    app.use((req,res,next)=>{if(req.path==='/card-api/op/confirm'&&req.get('x-fixture-drop')==='yes')res.json=()=>res.destroy();next();});
    app.use('/admin/card',cardController.authenticate,(req,res,next)=>{res.locals.account=req.account;res.locals.permissions=req.permissions;next();},require('../../routes/admin/card.route'));
    app.use('/order',require('../../routes/client/order.route'));
    app.use('/account',require('../../routes/client/account.route'));
    app.use('/card-api',require('../../routes/client/card-api.route'));
    server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));base='http://127.0.0.1:'+server.address().port;
  }
});
beforeEach(async()=>{if(db.enabled){await db.reset();const role=await Role.create({name:'Receiver',permissions:['order-view','card-view','card-lock','card-log-view']});await Account.create({email:'recipient@example.invalid',status:'active',role:role.id});}});
after(async()=>{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}if(db.enabled)await db.close();});
async function makeOrder(extra={}){return Order.create({orderCode:'G5-FIXTURE',total:100000,paymentMethod:'zalopay',paymentStatus:'unpaid',status:'initial',...extra});}
async function wallet(extra={}){
  await Customer.create({_id:ownerId,email:'wallet@example.invalid',status:'active',totalSpent:0});
  return Card.create({cardId,ownerId,cardType:'customer',status:'active',publicKeyModulus:Buffer.from(pair.publicKey.export({format:'jwk'}).n,'base64url').toString('hex'),balance:0,...extra});
}
function receipt(amount=100000){const data=Buffer.alloc(38);data[0]=0x52;Buffer.from(cardId,'hex').copy(data,1);data[17]=1;Buffer.from(txRef,'hex').copy(data,18);data.writeUInt32BE(amount,26);data.writeUInt32BE(amount,30);data.writeUInt32BE(1,34);return Buffer.concat([data,crypto.sign('sha256',data,pair.privateKey)]).toString('hex');}

it('guest paid CAS atomically embeds one durable recipient snapshot without requiring a transaction',async()=>{
  const order=await makeOrder();
  const results=await Promise.all([1,2,3].map(()=>settlement.markOrderPaid({_id:order.id},'zalopay')));
  assert.equal(results.filter(Boolean).length,1);
  const stored=await Order.findById(order.id).select('+adminNotificationEvent').lean();
  assert.equal(stored.adminNotificationEvent.type,'order-paid');
  assert.equal(stored.adminNotificationEvent.resourceId,order.id);
  assert.equal(stored.adminNotificationEvent.recipients.length,1);
  assert.equal(await settlement.markOrderPaid({_id:order.id},'zalopay'),false);
  assert.equal((await Order.findById(order.id).select('+adminNotificationEvent')).adminNotificationEvent.key,stored.adminNotificationEvent.key);
});

it('linked payment records event in source transaction and CAS/rollback never duplicates it',async t=>{
  const owner=await Customer.create({email:'member@example.invalid',totalSpent:0});const order=await makeOrder({customerId:owner.id});
  assert.equal(await settlement.markOrderPaid({_id:order.id},'zalopay'),true);
  assert.equal(await Event.countDocuments({type:'order-paid',resourceId:order.id}),1);
  assert.equal(await settlement.markOrderPaid({_id:order.id},'zalopay'),false);
  const rejected=await makeOrder({customerId:owner.id});
  const record=t.mock.method(notices,'record',async()=>{throw new Error('fixture outbox unavailable');});
  await assert.rejects(settlement.markOrderPaid({_id:rejected.id},'zalopay'),/outbox unavailable/);
  record.mock.restore();
  assert.equal((await Order.findById(rejected.id)).paymentStatus,'unpaid');
  assert.equal((await Customer.findById(owner.id)).totalSpent,100000);
  assert.equal(await Event.countDocuments({resourceId:rejected.id}),0);
});

it('gateway collected topup emits paid and a real reconciliation exception once',async()=>{
  await wallet({status:'locked'});
  const tx=await Tx.create({cardId,txRef,type:'credit',source:'zalopay',status:'awaiting-payment',amount:100000});
  assert.equal(await engine.markTopupPaid(tx.id,'zalopay'),true);
  assert.equal(await engine.markTopupPaid(tx.id,'zalopay'),false);
  assert.equal(await Event.countDocuments({type:'card-topup-paid'}),1);
  assert.equal(await Event.countDocuments({type:'reconciliation'}),1);
});

it('sign holds a durable watch through Op TTL; successful receipt resolves it and completes refund once',async()=>{
  await wallet();
  const order=await makeOrder({customerId:ownerId,paymentMethod:'card',paymentStatus:'paid',status:'cancel',refundTxRef:txRef});
  await Tx.create({cardId,txRef,type:'credit',source:'refund',orderId:order.id,status:'pending-card',amount:100000});
  const actor={actorType:'customer',actorId:ownerId};
  const op=await engine.createOp({cardId,type:'credit',params:{txRef},...actor});
  await engine.signOp({opId:op.id,challengeHex:'CD'.repeat(16),...actor});
  const watch=await Watch.findById(op.id).lean();
  assert.equal(watch.state,'pending');assert.equal(+watch.deadline,+op.expireAt);
  assert.equal(await Event.countDocuments({type:'reconciliation'}),0);
  assert.equal((await engine.confirmOp({opId:op.id,sw:'9000',responseHex:receipt(),...actor})).ok,true);
  assert.equal((await Watch.findById(op.id)).state,'resolved');
  assert.equal(await Event.countDocuments({type:'refund-completed',resourceId:order.id}),1);
  await engine.confirmOp({opId:op.id,sw:'9000',responseHex:receipt(),...actor});
  assert.equal(await Event.countDocuments({type:'refund-completed',resourceId:order.id}),1);
});

async function http(endpoint,body,token){
  const response=await fetch(base+endpoint,{method:body?'POST':'GET',headers:{...(body?{'content-type':'application/json'}:{}),...(token?{cookie:'token='+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const text=await response.text();let json;try{json=JSON.parse(text);}catch{}
  return {response,text,json};
}

it('real checkout HTTP commit records one order-new event; retry and source rollback do not duplicate or leak it',async t=>{
  const city=await City.create({name:'Fixture'});
  const tour=await Tour.create({name:'Fixture tour',status:'active',locations:[city.id],departureDate:new Date('2030-12-01'),priceNewAdult:100000,priceNewChildren:0,priceNewBaby:0,stockAdult:5,stockChildren:0,stockBaby:0});
  const first=await http('/order/checkout-session');
  const cookie=first.response.headers.get('set-cookie').split(';')[0];
  const body={intentId:first.json.intentId,fullName:'Fixture guest',phone:'0901234567',paymentMethod:'money',items:[{tourId:tour.id,locationFrom:city.id,quantityAdult:1,quantityChildren:0,quantityBaby:0}]};
  const place=async input=>{const res=await fetch(base+'/order/create',{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(input)});return res.json();};
  const created=await place(body);assert.equal(created.code,'success');
  const retry=await place(body);assert.equal(retry.orderId,created.orderId);
  assert.equal(await Event.countDocuments({type:'order-new',resourceId:created.orderId}),1);
  const fresh=await fetch(base+'/order/checkout-session',{headers:{cookie}});const {intentId}=await fresh.json();
  const record=t.mock.method(notices,'record',async()=>{throw new Error('fixture outbox unavailable');});
  const rejected=await place({...body,intentId});record.mock.restore();
  assert.equal(rejected.code,'error');assert.equal(await Order.countDocuments(),1);
  assert.equal((await Tour.findById(tour.id)).stockAdult,4);
});

it('real lost-card OTP HTTP emits only after committed customer lock and replay does not duplicate',async t=>{
  await wallet();let resolveMail;
  const delivered=new Promise(resolve=>{resolveMail=resolve;});
  t.mock.method(mail,'sendMail',async(email,subject,content)=>{if(subject.includes('OTP'))resolveMail(content);return {sent:true};});
  assert.equal((await http('/account/card-lock/otp',{email:'wallet@example.invalid'})).json.code,'success');
  const content=await delivered;const otp=/\b\d{6}\b/.exec(content)[0];
  assert.equal(await Event.countDocuments({type:'card-lost'}),0);
  assert.equal((await http('/account/card-lock/confirm',{email:'wallet@example.invalid',otp})).json.code,'success');
  assert.equal((await Card.findOne({cardId})).status,'locked');assert.equal(await Event.countDocuments({type:'card-lost'}),1);
  assert.equal((await http('/account/card-lock/confirm',{email:'wallet@example.invalid',otp})).json.code,'error');
  assert.equal(await Event.countDocuments({type:'card-lost'}),1);
});

it('receipt commit survives lost HTTP ACK and produces no deadline warning after Op removal',async()=>{
  await wallet();await Tx.create({cardId,txRef,type:'credit',source:'cash',status:'pending-card',amount:100000});
  const actor={actorType:'customer',actorId:ownerId};const op=await engine.createOp({cardId,type:'credit',params:{txRef},...actor});
  await engine.signOp({opId:op.id,challengeHex:'CD'.repeat(16),...actor});
  const token=jwt.sign({customerId:ownerId,cardId},process.env.JWT_SECRET,{expiresIn:'1h'});
  await assert.rejects(fetch(base+'/card-api/op/confirm',{method:'POST',headers:{cookie:'customerToken='+token,'content-type':'application/json','x-fixture-drop':'yes'},body:JSON.stringify({opId:op.id,sw:'9000',response:receipt()})}));
  assert.equal((await Tx.findOne({txRef})).status,'done');assert.equal((await Watch.findById(op.id)).state,'resolved');
  await Op.deleteOne({_id:op.id});await Watch.updateOne({_id:op.id},{$set:{deadline:new Date(0)}});
  await notices.drain();assert.equal(await Event.countDocuments({type:'reconciliation'}),0);
});

it('a signed unresolved credit still alerts once at its copied deadline after Op TTL removal',async()=>{
  await wallet();await Tx.create({cardId,txRef,type:'credit',source:'cash',status:'pending-card',amount:100000});
  const actor={actorType:'customer',actorId:ownerId};const op=await engine.createOp({cardId,type:'credit',params:{txRef},...actor});
  await engine.signOp({opId:op.id,challengeHex:'CD'.repeat(16),...actor});
  await notices.drain();assert.equal(await Event.countDocuments({type:'reconciliation'}),0);
  await Op.deleteOne({_id:op.id});await Watch.updateOne({_id:op.id},{$set:{deadline:new Date(0)}});
  await notices.drain();await notices.drain();
  assert.equal(await Event.countDocuments({type:'reconciliation'}),1);assert.equal((await Tx.findOne({txRef})).status,'sent');
});

it('ticket watches track the current signed op, and confirmed delete clears the exact marker',async()=>{
  await wallet();
  const order=await makeOrder({orderCode:'OD1234567890',customerId:ownerId,paymentStatus:'paid',items:[{tourId:'123456789012345678901234',departureDate:new Date(),quantityAdult:1,ticketStatus:'pending'}]});
  const binding={actorType:'system',actorId:'customer:'+ownerId},actor={actorType:'customer',actorId:ownerId};
  const first=await engine.createOp({cardId,type:'write-ticket',params:{orderId:order.id,itemIndex:0},...binding});
  await engine.signOp({opId:first.id,challengeHex:'CD'.repeat(16),...actor});
  const latest=await engine.createOp({cardId,type:'write-ticket',params:{orderId:order.id,itemIndex:0},...binding});
  await engine.signOp({opId:latest.id,challengeHex:'CE'.repeat(16),...actor});
  assert.equal((await Order.findById(order.id)).items[0].writeOpId,latest.id);
  await Watch.updateOne({_id:first.id},{$set:{deadline:new Date(0)}});await notices.drain();
  assert.equal((await Watch.findById(first.id)).state,'resolved');assert.equal(await Event.countDocuments({type:'reconciliation'}),0);
  await engine.confirmOp({opId:latest.id,sw:'9000',...actor});
  await Order.updateOne({_id:order.id},{$set:{status:'cancel','items.0.ticketStatus':'pending-delete'}});
  const deletion=await engine.createOp({cardId,type:'delete-ticket',params:{orderId:order.id,itemIndex:0},...binding});
  await engine.signOp({opId:deletion.id,challengeHex:'CF'.repeat(16),...actor});
  assert.equal((await Order.findById(order.id)).items[0].deleteOpId,deletion.id);
  await engine.confirmOp({opId:deletion.id,sw:'6A88',...actor});
  assert.equal((await Watch.findById(deletion.id)).state,'resolved');assert.equal((await Order.findById(order.id)).items[0].deleteOpId,undefined);
});

it('card-view HTTP detail never queries or renders card logs without card-log-view',async t=>{
  await wallet();
  const role=await Role.create({name:'View only',permissions:['card-view']});
  const actor=await Account.create({email:'view@example.invalid',fullName:'Viewer',status:'active',role:role.id});
  const token=jwt.sign({id:actor.id,email:actor.email},process.env.JWT_SECRET,{expiresIn:'1h'});
  await Log.create({cardId,action:'G5_PRIVATE_LOG_MARKER',actorType:'system',result:'success'});
  const count=t.mock.method(Log,'countDocuments',Log.countDocuments);
  const denied=await http('/admin/card/detail/'+cardId,undefined,token);
  assert.equal(denied.response.status,200,denied.text);assert.equal(count.mock.callCount(),0);
  assert.doesNotMatch(denied.text,/id="card-logs"|G5_PRIVATE_LOG_MARKER/);
  await Role.updateOne({_id:role.id},{$push:{permissions:'card-log-view'}});
  const allowed=await http('/admin/card/detail/'+cardId,undefined,token);
  assert.equal(allowed.response.status,200,allowed.text);assert.match(allowed.text,/id="card-logs"/);assert.ok(count.mock.callCount()>0);
});

function issueChild(actorId,accountId,pause){
  const source=`
    const db=require('./test/helpers/db');
    (async()=>{await db.connect();
      require('./helpers/cloudinary.helper').uploadPhoto=async()=>{process.send({phase:'uploaded'});${pause?"await new Promise(resolve=>process.once('message',resolve));":''}return {secure_url:'https://fixture.invalid/photo.jpg'};};
      const req={body:{ownerType:'staff',accountId:${JSON.stringify(accountId)},photoBase64:require('fs').readFileSync('public/admin/assets/images/avatar.jpg').toString('base64')},cardActor:{id:${JSON.stringify(actorId)},permissions:['card-issue']}};
      let result;const res={statusCode:200,status(code){this.statusCode=code;return this;},json(body){result={statusCode:this.statusCode,...body};}};
      await require('./controllers/admin/card.controller').issuePrepare(req,res);await db.close();process.send({phase:'done',result});process.disconnect();
    })().catch(error=>{process.send({phase:'error',message:error.message});process.disconnect();process.exitCode=1;});`;
  const child=spawn(process.execPath,['-e',source],{cwd:path.resolve('.'),env:{...process.env},windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
  let output='';child.stderr.on('data',chunk=>{output+=chunk;});
  const messages=[];const waits=[];
  child.on('message',message=>{messages.push(message);for(const resolve of waits.splice(0))resolve();});
  async function phase(name){for(;;){const found=messages.find(item=>item.phase===name||item.phase==='error');if(found){assert.notEqual(found.phase,'error',found.message);return found;}await Promise.race([new Promise(resolve=>waits.push(resolve)),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('Child issuance timed out '+output)),10000);timer.unref();})]);}}
  const closed=new Promise(resolve=>child.once('exit',resolve));
  return {child,phase,closed};
}
for(const first of ['delete','issue'])it('staff issue vs delete serializes on Account across two processes: '+first+' commits first',async()=>{
  const role=await Role.create({name:'Staff',permissions:[]});
  const owner=await Account.create({email:'owner@example.invalid',fullName:'Owner Fixture',status:'active',role:role.id});
  const issuer=await Account.findOne();
  const worker=issueChild(issuer.id,owner.id,first==='delete');
  const reply={json(body){this.body=body;return this;}};
  try{
    await worker.phase('uploaded');
    if(first==='issue'){const done=await worker.phase('done');assert.equal(done.result.code,'success',JSON.stringify(done));}
    await staffController.accountAdminDelete({params:{id:owner.id},account:{id:issuer.id},permissions:['account-admin-delete'],flash(){}},reply);
    if(first==='delete'){
      assert.equal(reply.body.code,'success');worker.child.send('continue');
      assert.equal((await worker.phase('done')).result.errorCode,'OWNER_STATE');
      assert.equal(await Card.countDocuments({ownerId:owner.id}),0);
    }else{
      assert.equal(reply.body.code,'error');assert.match(reply.body.message,/thẻ/);
      assert.equal(await Card.countDocuments({ownerId:owner.id,status:'issuing'}),1);
      assert.equal((await Account.findById(owner.id)).deleted,false);
    }
  }finally{if(worker.child.exitCode===null)worker.child.kill();await worker.closed;}
});
