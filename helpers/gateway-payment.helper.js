const crypto = require('node:crypto');
const moment = require('moment');
const Attempt = require('../models/payment-attempt.model');
const Order = require('../models/order.model');
const Tx = require('../models/card-transaction.model');
const transaction = require('./mongo-transaction.helper');
const vnp = require('./vnpay.helper');
const zalo = require('./zalopay.helper');
const config = require('./payment-config.helper');
const notifications = require('./admin-notification.helper');
const paid = require('./order-payment.helper');
const demoReset = require('./demo-reset-callback.helper');
const engine = () => require('./card-op.helper');
const final = row => !!row.receivedAt;

function attributes(gateway,purpose,targetId,amount,appUser,reference) {
  const now = moment().utcOffset(7);
  return {gateway,purpose,targetId:String(targetId),amount,appUser,
    ...(gateway==='zalopay'?{merchantAppId:process.env.ZALOPAY_APPID}:{}),
    reference:reference || (gateway === 'vnpay' ? String(targetId)+'-'+Date.now() : now.format('YYMMDD')+'_'+crypto.randomBytes(12).toString('hex')),
    createDate:now.format('YYYYMMDDHHmmss')};
}
async function prepareOrder(order) {
  return transaction(async session => {
    const locked = await Order.findOneAndUpdate({_id:order._id || order.id,paymentStatus:'unpaid',paymentMethod:order.paymentMethod,deleted:false,status:{$ne:'cancel'}},{$inc:{__v:1}},{new:true,session}).lean();
    if (!locked || locked.total !== order.total) return null;
    // Hết hạn URL không đồng nghĩa chưa thu tiền: vẫn giữ attempt để query/callback muộn.
    await Attempt.updateMany({purpose:'order',targetId:String(order._id || order.id),state:'pending',createdAt:{$lte:new Date(Date.now()-20*60000)}},{$set:{state:'failed',reason:'expired-unconfirmed'},$unset:{paymentUrl:1}},{session});
    const existing = await Attempt.findOne({purpose:'order',targetId:String(order._id || order.id),state:'pending'}).select('+paymentUrl').session(session);
    if (existing) return existing;
    const [created] = await Attempt.create([attributes(order.paymentMethod,'order',order._id || order.id,order.total,`${zalo.normalizePhone(order.phone)}-${order._id || order.id}`)],{session});
    return created;
  });
}
async function prepareTopup(tx) {
  return Attempt.create(attributes(tx.source,'topup',tx._id,tx.amount,'topup-'+tx._id,tx.source==='vnpay'?tx.txRef:undefined));
}
async function paymentUrl(attempt,req,description) {
  if (!attempt) return null;
  if (attempt.paymentUrl) return attempt.paymentUrl;
  const returnPath = attempt.purpose==='order' ? '/order/payment-vnpay-result' : '/card-api/topup-vnpay-result';
  let url;
  if (attempt.gateway==='vnpay') {
    url = vnp.buildPaymentUrl({txnRef:attempt.reference,amount:attempt.amount,orderInfo:'Payment '+attempt.reference,returnPath,ipAddr:config.ip(req),expireMinutes:15,createDate:attempt.createDate});
  } else {
    const callbackPath=attempt.purpose==='order'?'/order/payment-zalopay-result':'/card-api/topup-zalopay-result';
    await Attempt.updateOne({_id:attempt._id,state:'pending'},{$set:{callbackUrl:config.origin('DOMAIN_CALLBACK','DOMAIN_WEBSITE')+callbackPath}});
    url = await zalo.createOrder({appUser:attempt.appUser,amount:attempt.amount,description,
      appTransId:attempt.reference,expireSeconds:900,
      redirectUrl:config.origin('DOMAIN_WEBSITE')+(attempt.purpose==='order'?'/order/processing?orderId='+attempt.targetId+'&return=resume':'/account/card/return'),
      callbackPath});
  }
  if (url) await Attempt.updateOne({_id:attempt._id,state:'pending'},{$set:{paymentUrl:url}});
  return url;
}
async function createOrderPayment(order,req) {
  const attempt = await prepareOrder(order);
  if (!attempt) return null;
  // Một request tạo ZaloPay chưa biết kết quả không được gửi lại với mã mới.
  const claimed = await Attempt.findOneAndUpdate({_id:attempt._id,state:'pending',reason:{$exists:false}},{$set:{reason:'create-requested'}},{new:true});
  if (!claimed) return attempt.paymentUrl || null;
  return paymentUrl(claimed,req,`Thanh toán đơn hàng ${order.orderCode}`);
}

async function settleOrder(id,state,req) {
  return transaction(async session => {
    const a = await Attempt.findById(id).session(session).lean();
    if (!a) return {missing:true};
    if (final(a)) return {duplicate:true,state:a.state};
    if (state!=='paid') {
      if (a.state==='failed') return {duplicate:true,state:'failed'};
      await Attempt.updateOne({_id:a._id},{$set:{state:'failed',reason:'gateway-failed'},$unset:{paymentUrl:1}},{session});
      return {state:'failed'};
    }
    const order = await Order.findById(a.targetId).session(session).lean();
    const changed = order && await paid.markOrderPaidInSession({_id:a.targetId,total:a.amount},a.gateway,session);
    const result = changed ? 'paid' : 'reconciliation';
    // Một lần thu tiền khác trên đơn đã paid hoặc huỷ: giữ số tiền nhận, không tăng chi tiêu/lập vé lần hai.
    await Attempt.updateOne({_id:a._id},{$set:{state:result,receivedAt:new Date(),reason:changed?'settled':'order-unavailable-or-already-paid'},$unset:{paymentUrl:1}},{session});
    if (!changed) await notifications.record({key:'reconciliation:payment:'+a._id,type:'reconciliation',resourceType:'order',resourceId:a.targetId,permissions:['order-view'],message:'Cổng đã thu tiền nhưng đơn không thể ghi nhận. Cần đối soát giao dịch '+a.reference+'.'},session);
    return {state:result};
  });
}
async function settleTopup(a,state,req) {
  const identity={_id:a.targetId,source:a.gateway,type:'credit',amount:a.amount};
  const before=await Tx.findOne(identity).lean();
  if (!before) throw new Error('Topup identity unavailable.');
  if (state==='paid') await engine().markTopupPaid(a.targetId,a.gateway,req,a.reference);
  else await engine().markTopupFailed(a.targetId,a.gateway);
  const tx = await Tx.findOne(identity).lean();
  if (!tx) throw new Error('Topup identity unavailable.');
  if(state==='failed' && tx.gatewayReference && tx.gatewayReference!==a.reference) {
    const result=await Attempt.updateOne({_id:a._id,receivedAt:{$exists:false}},{$set:{state:'failed',reason:'gateway-failed'},$unset:{paymentUrl:1}});
    return {state:'failed',duplicate:result.modifiedCount===0};
  }
  if(state==='paid' && tx.gatewayReference && tx.gatewayReference!==a.reference) {
    return transaction(async session=> {
      const current=await Attempt.findById(a._id).session(session).lean();
      if(final(current))return {state:current.state,duplicate:true};
      await Attempt.updateOne({_id:a._id},{$set:{state:'reconciliation',receivedAt:new Date(),reason:'additional-payment-for-topup'}},{session});
      await notifications.record({key:'reconciliation:payment:'+a._id,type:'reconciliation',resourceType:'card',resourceId:tx.cardId,permissions:['card-view','card-log-view'],message:'Có khoản thu thêm cho cùng yêu cầu nạp thẻ. Cần đối soát giao dịch '+a.reference+'.'},session);
      return {state:'reconciliation'};
    });
  }
  // Chip engine sở hữu transaction, audit và outbox. Retry sau crash giữa 2 commit chỉ đọc lại cùng Tx.
  if (tx.paymentReceivedAt || ['pending-card','sent','done','reconciliation'].includes(tx.status) || ['moved','refunded'].includes(tx.failReason)) {
    const s = tx.status==='reconciliation'?'reconciliation':'paid';
    const updated = await Attempt.updateOne({_id:a._id,receivedAt:{$exists:false}},{$set:{state:s,receivedAt:tx.paymentReceivedAt||new Date()},$unset:{paymentUrl:1}});
    return {state:s,duplicate:updated.modifiedCount===0};
  }
  if (state==='paid') throw new Error('Topup settlement refused.');
  const updated=await Attempt.updateOne({_id:a._id,receivedAt:{$exists:false},state:{$ne:'failed'}},{$set:{state:'failed',reason:'gateway-failed'},$unset:{paymentUrl:1}});
  return {state:'failed',duplicate:updated.modifiedCount===0};
}
async function settle(a,state,req) {
  if (await demoReset.isBlocked(Attempt.db,a)) return {duplicate:true,reset:true};
  if (!['paid','failed'].includes(state)) return {state};
  return a.purpose==='order'?settleOrder(a._id,state,req):settleTopup(a,state,req);
}
// Các giao dịch tạo trước bản sửa vẫn nhận được IPN/callback đã ký. Không suy đoán số tiền/mã từ browser.
async function legacy(gateway,reference,amount,appUser,createDate,merchantAppId) {
  if (await demoReset.isBlocked(Attempt.db,{gateway,reference,appUser})) return null;
  let purpose,target;
  if (gateway==='vnpay') {
    const match=/^([a-fA-F0-9]{24})-\d{13}$/.exec(reference);
    if (match) {purpose='order';target=await Order.findOne({_id:match[1],paymentMethod:gateway,total:amount}).lean();}
    else if (/^[A-Fa-f0-9]{16}$/.test(reference)) {purpose='topup';target=await Tx.findOne({txRef:reference.toUpperCase(),source:gateway,type:'credit',amount}).lean();}
  } else {
    const match=/^(topup|\+?\d{8,15})-([a-fA-F0-9]{24})$/.exec(appUser||'');
    if (match?.[1]==='topup') {purpose='topup';target=await Tx.findOne({_id:match[2],source:gateway,type:'credit',amount}).lean();}
    else if (match) {purpose='order';target=await Order.findOne({_id:match[2],paymentMethod:gateway,total:amount}).lean();if(target&&zalo.normalizePhone(target.phone)!==match[1])target=null;}
  }
  if (!target) return null;
  try {return await Attempt.findOneAndUpdate({gateway,reference},{$setOnInsert:{gateway,reference,purpose,targetId:String(target._id),amount,appUser,...(gateway==='zalopay'?{merchantAppId}:{}),createDate:/^\d{14}$/.test(createDate||'')?createDate:undefined}},{upsert:true,new:true,runValidators:true,setDefaultsOnInsert:true});}
  catch(e) {if(e.code===11000)return Attempt.findOne({gateway,reference});throw e;}
}
async function vnpIpn(query,req) {
  const verified = vnp.verifyReturn(query);
  if (!verified.valid || query.vnp_TmnCode!==process.env.VNPAY_CODE) return {RspCode:'97',Message:'Invalid Checksum or Merchant'};
  if (!/^\d{2}$/.test(query.vnp_ResponseCode||'') || !/^\d{2}$/.test(query.vnp_TransactionStatus||'')) return {RspCode:'99',Message:'Invalid status'};
  const scaled=typeof query.vnp_Amount==='string'&&/^[1-9]\d*$/.test(query.vnp_Amount)?Number(query.vnp_Amount):NaN;
  if (!Number.isSafeInteger(scaled)||scaled%100!==0) return {RspCode:'04',Message:'Invalid Amount'};
  // Only locally reset demo identities are ignored, after the normal signature/merchant checks.
  if (await demoReset.isBlocked(Attempt.db,{gateway:'vnpay',reference:verified.txnRef})) return {RspCode:'02',Message:'Demo reset: callback ignored'};
  const a = await Attempt.findOne({gateway:'vnpay',reference:verified.txnRef}) || await legacy('vnpay',verified.txnRef,scaled/100,undefined,query.vnp_CreateDate);
  if (!a) return {RspCode:'01',Message:'Order not Found'};
  if (a.amount!==scaled/100) return {RspCode:'04',Message:'Invalid Amount'};
  if (['01','05','06'].includes(query.vnp_TransactionStatus)) return {RspCode:'99',Message:'Payment still processing; retry'};
  const result = await settle(a,verified.success?'paid':'failed',req);
  return {RspCode:result.duplicate?'02':'00',Message:result.duplicate?'Order already confirmed':'Confirm Success'};
}
async function zaloCallback(body,req,expectedPurpose) {
  const verified=zalo.verifyCallback(body);
  if (!verified.valid) return {return_code:-1,return_message:'mac not equal'};
  const d=verified.data;
  if (await demoReset.isBlocked(Attempt.db,{gateway:'zalopay',reference:d.app_trans_id,appUser:d.app_user})) return {return_code:1,return_message:'demo reset: callback ignored'};
  const known=await Attempt.findOne({gateway:'zalopay',reference:d.app_trans_id});
  // Bộ cũ chỉ xử lý các reference lịch sử đã gắn Merchant, không được nhận target mới qua legacy fallback.
  if(String(d.app_id)!==process.env.ZALOPAY_APPID && (!known || known.merchantAppId!==String(d.app_id)))return {return_code:-1,return_message:'invalid payment'};
  const a=known || await legacy('zalopay',d.app_trans_id,d.amount,d.app_user,undefined,String(d.app_id));
  if (!a || a.merchantAppId&&a.merchantAppId!==String(d.app_id) || a.amount!==d.amount || a.appUser!==d.app_user || expectedPurpose && a.purpose!==expectedPurpose) return {return_code:-1,return_message:'invalid payment'};
  await settle(a,'paid',req);
  return {return_code:1,return_message:'success'};
}
async function reconcile(attempt) {
  if (await demoReset.isBlocked(Attempt.db,attempt)) return {state:'unknown',reset:true};
  const result = await (attempt.gateway==='vnpay'?vnp:zalo).queryTransaction({reference:attempt.reference,amount:attempt.amount,createDate:attempt.createDate,...(attempt.gateway==='zalopay'?{merchantAppId:attempt.merchantAppId}:{})});
  // Lưu bằng chứng query và lịch thử lại cả khi transaction settlement bị lỗi.
  await Attempt.updateOne({_id:attempt._id},{$set:{lastQueryAt:new Date(),lastQueryState:result.state,nextQueryAt:new Date(Date.now()+300000),...(attempt.gateway==='zalopay'&&result.diagnostics?{lastQueryDetails:result.diagnostics}:{})}});
  await settle(attempt,result.state);
  return result;
}
let timer,busy=false;
async function drain() {
  if (busy) return;busy=true;
  try {
    const rows=await Attempt.find({state:{$in:['pending','failed']},reviewRequired:false,nextQueryAt:{$lte:new Date()}}).sort({nextQueryAt:1}).limit(10).lean();
    for (const row of rows) {
      if (Date.now()-row.createdAt.getTime()>48*3600000) {
        await Attempt.updateOne({_id:row._id},{$set:{reviewRequired:true,reason:'query-window-ended'}});
        console.error('[payment] Cần đối soát trên Merchant Portal: '+row.gateway+' '+row.reference);continue;
      }
      try {await reconcile(row);} catch {console.error('[payment] Đối soát chưa hoàn tất: '+row.gateway+' '+row.reference);}
    }
  } finally {busy=false;}
}
function start() {if(timer)return;timer=setInterval(()=>drain().catch(()=>console.error('[payment] Hàng đợi đối soát chưa sẵn sàng.')),30000);timer.unref();}
function stop() {clearInterval(timer);timer=undefined;}
module.exports={prepareTopup,paymentUrl,createOrderPayment,vnpIpn,zaloCallback,reconcile,drain,start,stop};
