const crypto=require('node:crypto');
const mongoose=require('mongoose');
const jwt=require('jsonwebtoken');
const adminToken=require('../../helpers/admin-token.helper');
const authMiddleware=require('../../middlewares/admin/auth.middleware');
const isPageRequest=req=>req.method==='GET'&&!req.xhr&&req.accepts(['html','json'])==='html';
const cardAuth=require('../../helpers/card-auth.helper');
const Card=require('../../models/card.model');
const Customer=require('../../models/customer.model');
const Account=require('../../models/account-admin.model');
const Role=require('../../models/role.model');
const Op=require('../../models/card-operation.model');
const Order=require('../../models/order.model');
const Tx=require('../../models/card-transaction.model');
const Log=require('../../models/card-log.model');
const Request=require('../../models/card-issuance-request.model');
const {lockAccount}=require('../../helpers/admin-write-lock.helper');
const E=require('../../helpers/card-op.helper');
const C=require('../../helpers/card-crypto.helper');
const {generateCardId}=require('../../helpers/card-number.helper');
const A=require('../../helpers/card-apdu.helper');
const S=require('../../public/assets/js/card/card-shared');
const cloud=require('../../helpers/cloudinary.helper');
const mail=require('../../helpers/mail.helper');
const V=require('../../validates/admin/card.validate');
const customerEmail=require('../../helpers/customer-email.helper');
const api=require('../client/card-api.controller');
const cardLog=require('../../helpers/card-log.helper');
const walletRules=require('../../helpers/wallet-rule.helper');
const { paginate, paginationLinks, requestedPage } = require('../../helpers/admin-pagination.helper');
const { dayInVietnam, escapeRegex, nameSearch } = require('../../helpers/admin-list.helper');
const { acceptedReceipt, mongoDate } = require('../../helpers/ledger-report.helper');
const { ticketStatusLabel, cardTxType, walletEntry, auditActions, formatCardAudit } = require('../../helpers/card-presentation.helper');
const objectId=value=>typeof value==='string'&&/^[a-fA-F0-9]{24}$/.test(value);
function fail(code,status=409,message='Yêu cầu phát hành thẻ không hợp lệ hoặc đã kết thúc.'){const error=new Error(message);Object.assign(error,{code,status});throw error;}
function problem(res,error){if(error.code==='STEP_UP_REQUIRED')return res.status(403).json({code:'step-up-required',message:'Hãy xác thực lại thẻ nhân viên trước khi cấp lại thẻ.'});return res.status(error.status||500).json({code:'error',errorCode:error.code||'INTERNAL',message:error.status?error.message:'Không thể xử lý yêu cầu thẻ.'});}
const CASH_AMOUNT_MESSAGE='Số tiền nạp tiền mặt phải là số nguyên từ 10.000 đến 20.000.000 VNĐ mỗi lần.';
module.exports.authenticate=async(req,res,next)=>{
  res.set('Cache-Control','no-store');
  try{
    if(req.method!=='GET'&&!req.is('application/json'))fail('INVALID_INPUT',415);
    if(req.headers.origin){let origin;try{origin=new URL(req.headers.origin).origin;}catch{fail('OP_FORBIDDEN',403);}if(origin!==req.protocol+'://'+req.get('host'))fail('OP_FORBIDDEN',403);}
    if(!req.cookies?.token){
      if(isPageRequest(req) && req.get('accept')?.includes('text/html')) return res.redirect('/'+req.app.locals.pathAdmin+'/account/login');
      fail('AUTH_REQUIRED',401);
    }
    let decoded;try{decoded=jwt.verify(req.cookies.token,process.env.JWT_SECRET,{algorithms:['HS256']});}catch{fail('AUTH_REQUIRED',401);}
    if(decoded.stage!==undefined||!objectId(decoded.id)||typeof decoded.email!=='string')fail('AUTH_REQUIRED',401);
    const ctx=await adminToken.resolve(decoded);
    if(!ctx){
      if(await authMiddleware.needsCardRelogin(decoded)){res.clearCookie('token');if(isPageRequest(req))return res.redirect('/'+req.app.locals.pathAdmin+'/account/login?notice=card-required');fail('CARD_RELOGIN_REQUIRED',403,authMiddleware.CARD_RELOGIN_MESSAGE);}
      fail('OP_FORBIDDEN',403);
    }
    adminToken.attach(req,ctx);
    const account=ctx.account,role=ctx.role;
    req.cardActor={id:decoded.id,permissions:role.permissions||[]};next();
  }catch(error){problem(res,error);}
};
function endpoint(schema,fn){return async(req,res)=>{try{if(!req.cardActor?.permissions.includes('card-issue'))fail('OP_FORBIDDEN',403);const input=schema==='prepare'?V.normalizePrepare(req.body):req.body;const {error,value}=V.schemas[schema].validate(input,{convert:false});if(error)fail('INVALID_INPUT',400,schema==='cash'&&error.details?.some(d=>d.path?.[0]==='amount')?CASH_AMOUNT_MESSAGE:undefined);await fn(req,res,value);}catch(error){if(error.code===11000)return problem(res,{status:409,code:'CURRENT_CARD',message:'Người này đã có thẻ đang hoạt động'});problem(res,error);}};}
async function transaction(fn){const session=await mongoose.startSession();let result;try{await session.withTransaction(async()=>{result=await fn(session);});return result;}finally{await session.endSession();}}
function pinKey(cardId){return crypto.createHmac('sha256',C.deriveEscrowKey(cardId)).update('travel-card-issuance-v1').digest();}
function encryptPin(cardId,pin){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',pinKey(cardId),iv);cipher.setAAD(Buffer.from(cardId));const encrypted=Buffer.concat([cipher.update(pin,'ascii'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('hex');}
function decryptPin(cardId,encrypted){const b=Buffer.from(encrypted,'hex'),cipher=crypto.createDecipheriv('aes-256-gcm',pinKey(cardId),b.subarray(0,12));cipher.setAAD(Buffer.from(cardId));cipher.setAuthTag(b.subarray(12,28));return Buffer.concat([cipher.update(b.subarray(28)),cipher.final()]).toString('ascii');}
async function cleanup(cardId,actorId,session){
  const card=await Card.findOne({cardId,status:'issuing',issuedBy:actorId}).select('+issuance').session(session).lean();
  const update=await Card.updateOne({cardId,status:'issuing',issuedBy:actorId},{$set:{status:'failed',isCurrent:false},$unset:{issuance:1}},{session});
  if(update.modifiedCount&&card?.issuance?.requestId)await Request.updateOne({requestId:card.issuance.requestId,actorId,state:{$in:['preparing','ready']}},{$set:{state:'cancelled'}},{session});
  if(update.modifiedCount){await Op.updateMany({cardId,actorType:'admin',actorId,status:{$in:['draft','prepared']}},{$set:{status:'failed'},$unset:{'params.encryptedPin':1,'params.newPin':1}},{session});await Log.create([{action:'issue-cancel',cardId,actorType:'admin',actorId,result:'success'}],{session});}
}
async function load(cardId,actorId,session,allowExpired=false){
  const card=await Card.findOne({cardId:cardId.toUpperCase()}).select('+issuance').session(session);
  if(!card)fail('CARD_NOT_FOUND',404);
  if(card.issuedBy!==actorId)fail('OP_FORBIDDEN',403);
  if(card.status!=='issuing'||!card.isCurrent)fail('CARD_STATE');
  if(!card.issuance||!allowExpired&&card.issuance.expireAt<=new Date())fail('ISSUE_EXPIRED');
  return card;
}
async function expire(cardId,actorId){const card=await Card.findOne({cardId:cardId.toUpperCase(),issuedBy:actorId,status:'issuing'}).select('+issuance').lean();if(card&&(!card.issuance||card.issuance.expireAt<=new Date())){await transaction(session=>cleanup(card.cardId,actorId,session));fail('ISSUE_EXPIRED');}}
function profile(owner){const data={};for(const key of ['fullName','dob','gender','phone','idNumber','emergencyName','emergencyPhone','bloodType','allergies'])if(owner[key])data[key]=key==='dob'?new Date(owner[key]).toISOString().slice(0,10).replace(/-/g,''):owner[key];return Buffer.from(S.encodeProfile(data)).toString('hex').toUpperCase();}
function replacementPermission(req){
  requirePermission(req,'card-issue');requirePermission(req,'card-revoke');
  if(!adminToken.stepUp.isFresh(req))fail('STEP_UP_REQUIRED',403);
}
// Nghĩa vụ còn cản thu hồi/cấp lại: chờ cổng, đã gửi, debit chờ thẻ, hoặc mọi giao dịch đã ký chưa done.
// Credit pending-card chưa ký thì không cản: cấp lại chuyển sang thẻ mới, thu hồi hoàn tiền cùng số dư (Ruling 13).
const liabilityFilter=cardId=>({cardId,status:{$ne:'done'},$or:[{status:{$in:['awaiting-payment','sent','reconciliation']}},{status:'pending-card',type:'debit'},{signedOpId:{$exists:true}}]});
const unsignedCreditFilter=cardId=>({cardId,type:'credit',status:'pending-card',signedOpId:{$exists:false}});
// Debit chưa ký chắc chắn chưa tới chip: huỷ trong cùng transaction kiểm nghĩa vụ; đã ký/đã gửi luôn giữ để khôi phục biên nhận.
async function voidUnsigned(cardId,session,req,actorId){
  const voided=await E.voidUnsignedDebits({cardId},session);
  if(voided.length)await cardLog.write({action:'card-debit-void',cardId,actorType:'admin',actorId,result:'success',detail:{reason:'card-close',txRefs:voided.map(tx=>tx.txRef),orderIds:voided.map(tx=>tx.orderId)},req},{session});
}
async function obligations(cardId,session,req,actorId,message='Thẻ còn giao dịch hoặc lệnh đã ký cần đối soát. Không được cấp lại khi chưa xác nhận kết quả.'){
  await E.expireStaleTopups(cardId,session);
  await voidUnsigned(cardId,session,req,actorId);
  const liability=await Tx.exists(liabilityFilter(cardId)).session(session);
  // Sync công khai có thể tạo set-state; lệnh này không được dùng để cản thu hồi/cấp lại.
  const prepared=await Op.exists({cardId,status:'prepared',type:{$ne:'set-state'}}).session(session);
  const card = await Card.findOne({ cardId, cardType:'customer' }).select('ownerId').session(session).lean();
  // Dấu check-in còn hiệu lực đối soát sau khi lệnh đã lỗi hoặc hết hạn.
  const ticketPending = card && await Order.exists({ customerId:card.ownerId, deleted:false, 'items.checkinOpId':{ $exists:true } }).session(session);
  if(liability||prepared||ticketPending)fail('RECONCILIATION_REQUIRED',409,message);
}
async function replacement(body,ownerId,session,actorId){
  const stale=await Card.find({ownerId,cardType:body.ownerType,status:'issuing',isCurrent:true}).select('+issuance').session(session).lean();
  for(const card of stale)if(!card.issuance||!(card.issuance.expireAt>new Date()))await cleanup(card.cardId,card.issuedBy,session);
  if(await Card.exists({ownerId,cardType:body.ownerType,isCurrent:true}).session(session))fail('CURRENT_CARD',409,'Người này đã có thẻ đang hoạt động');
  const previous=await Card.find({ownerId,cardType:body.ownerType,status:'revoked',isCurrent:false}).session(session).lean();
  if(body.replaceOf){
    const source=previous.find(card=>card.cardId===body.replaceOf.toUpperCase());
    if(!source?.replacement||source.revokedReason!=='replaced'||source.replacement.completedAt)fail('INVALID_REPLACEMENT');
    if(source.replacement.actorId!==actorId)fail('OP_FORBIDDEN',403);
    if(source.replacement.targetCardId){
      const target=await Card.findOne({cardId:source.replacement.targetCardId}).session(session).lean();
      if(target&&target.status!=='failed')fail('CURRENT_CARD');
    }
    await obligations(source.cardId,session,null,actorId);
    return source;
  }
  if(previous.some(card=>card.replacement&&!card.replacement.completedAt)||previous.length&&(previous.some(card=>card.balance>0)||await Tx.exists({cardId:{$in:previous.map(card=>card.cardId)},status:{$ne:'done'},$nor:[{status:'failed',signedOpId:{$exists:false}}]}).session(session)||body.ownerType==='customer'&&await Order.exists({customerId:ownerId,deleted:false,items:{$elemMatch:{ticketStatus:{$in:['pending','written','used','pending-delete']}}}}).session(session)))fail('REPLACEMENT_DEFERRED',409,'Thẻ cũ còn tài sản hoặc yêu cầu cấp lại; hãy dùng Cấp lại từ thẻ nguồn.');
}
async function replacementSource(card,actorId,session){
  const source=await Card.findOne({cardId:card.replaceOf,ownerId:card.ownerId,cardType:card.cardType,status:'revoked',isCurrent:false,revokedReason:'replaced','replacement.actorId':actorId,'replacement.targetCardId':card.cardId,'replacement.completedAt':{$exists:false}}).session(session).lean();
  if(!source)fail('INVALID_REPLACEMENT');
  return source;
}
async function transferReplacement(card,actorId,session,req){
  const moved=[];
  const source=await replacementSource(card,actorId,session);
  await obligations(source.cardId,session,req,actorId);
  const won=await Card.updateOne({_id:source._id,__v:source.__v,balance:source.balance,'replacement.targetCardId':card.cardId,'replacement.completedAt':{$exists:false}},{$set:{balance:0,'replacement.completedAt':new Date()},$inc:{__v:1}},{session});
  if(won.modifiedCount!==1)fail('INVALID_REPLACEMENT');
  if(card.cardType==='customer'){
    if(source.balance>0)await Tx.create([{cardId:source.cardId,txRef:C.randomHex(8),type:'debit',source:'transfer',amount:source.balance,status:'done',balanceAfter:0,createdBy:actorId},{cardId:card.cardId,txRef:C.randomHex(8),type:'credit',source:'transfer',amount:source.balance,status:'pending-card',createdBy:actorId}],{session,ordered:true});
    // Credit chưa ký (chưa từng tới chip cũ) chuyển nguyên số tiền/nguồn sang thẻ mới; không mang createdBy/cashRequestId
    // để không tính lại vào hạn mức tiền mặt trong ngày, movedFrom giữ liên kết đối soát.
    for(const credit of await Tx.find(unsignedCreditFilter(source.cardId)).session(session).lean()){
      const closed=await Tx.updateOne({_id:credit._id,status:'pending-card',signedOpId:{$exists:false}},{$set:{status:'failed',failReason:'moved'}},{session});
      if(closed.modifiedCount!==1)fail('RECONCILIATION_REQUIRED',409,'Thẻ còn giao dịch hoặc lệnh đã ký cần đối soát. Không được cấp lại khi chưa xác nhận kết quả.');
      const [next]=await Tx.create([{cardId:card.cardId,txRef:C.randomHex(8),type:'credit',source:credit.source,amount:credit.amount,status:'pending-card',movedFrom:credit.txRef}],{session});
      moved.push({from:credit.txRef,to:next.txRef,amount:credit.amount,source:credit.source});
    }
    const orders=await Order.find({customerId:card.ownerId,deleted:false,paymentStatus:'paid',status:{$nin:['cancel','cancelled']},'items.ticketStatus':'written'}).session(session).lean();
    const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
    const tickets=require('../../helpers/ticket.helper');
    for(const order of orders){const changes={};for(let i=0;i<order.items.length;i++){
      const item=order.items[i];if(item.ticketStatus!=='written'||item.checkedInAt||item.checkedInBy||item.used===true||item.cancelled===true||['cancel','cancelled','used'].includes(item.status))continue;
      try{const data=tickets.ticketData(order,i);A.encodeTicket(data);if(new Date(new Date(data.departureDate).getTime()+7*3600000).toISOString().slice(0,10)<today)continue;}catch{continue;}
      changes['items.'+i+'.ticketStatus']='pending';
    }if(Object.keys(changes).length)await Order.updateOne({_id:order._id},{$set:changes},{session});}
  }
  await cardLog.write({action:'replace-finish',cardId:card.cardId,actorType:'admin',actorId,result:'success',detail:{replaceOf:source.cardId,amount:card.cardType==='customer'?source.balance:0,...(moved.length?{moved}:{})},req},{session});
}
function requestDigest(body,bytes){
  const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
  const {requestId,photoBase64,...input}=body;
  return crypto.createHash('sha256').update(JSON.stringify(canonical(input))).update(bytes).digest('hex');
}
async function requestCustomer(request,session){return request.ownerType==='customer'&&request.ownerId&&await Customer.exists({_id:request.ownerId,deleted:false}).session(session)?request.ownerId:undefined;}
async function recoverPrepare(request,actorId,digest){
  if(request.actorId!==actorId)fail('OP_FORBIDDEN',403);
  if(['cancelled','finished'].includes(request.state))fail('ISSUE_CLOSED');
  if(request.digest!==digest)fail('REQUEST_MISMATCH');
  if(!(request.expireAt>new Date())){await cancelRequest(request.requestId,actorId);fail('ISSUE_EXPIRED');}
  if(request.state!=='ready')fail('ISSUE_PREPARING',409,'Yêu cầu đang chuẩn bị; hãy hủy yêu cầu trước khi thử lại.');
  const card=await Card.findOne({cardId:request.cardId,issuedBy:actorId,status:'issuing',isCurrent:true}).select('+issuance').lean();
  if(!card||card.publicKeyModulus||!card.issuance||!(card.issuance.expireAt>new Date()))fail('ISSUE_STARTED');
  if(card.replaceOf)await replacementSource(card,actorId,null);
  const profileOp=await Op.findOne({_id:card.issuance.profileOpId,cardId:card.cardId,status:'draft',actorType:'admin',actorId,type:'commit-write','params.target':1}).lean();
  const photoOp=await Op.findOne({_id:card.issuance.photoOpId,cardId:card.cardId,status:'draft',actorType:'admin',actorId,type:'commit-write','params.target':2}).lean();
  if(!profileOp||!photoOp)fail('ISSUE_INCOMPLETE');
  const initialPin=decryptPin(card.cardId,card.issuance.pinCipher);
  const initApdu=S.apdu(S.INS.INIT,0,0,A.buildInitData({cardIdHex:card.cardId,cardType:card.cardType==='customer'?1:2,pin:initialPin,kEscrow:C.deriveEscrowKey(card.cardId)}));
  return {code:'success',cardId:card.cardId,initApdu,initialPin,profileOpId:String(profileOp._id),profileHex:profileOp.params.dataHex,photoOpId:String(photoOp._id)};
}
async function cancelRequest(requestId,actorId){
  requestId=requestId.toUpperCase();
  // Upsert tạo tombstone kể cả khi prepare chưa kịp ghi claim.
  await Request.updateOne({requestId},{$setOnInsert:{actorId,state:'cancelled',expireAt:new Date(Date.now()+300000)}},{upsert:true});
  return transaction(async session=>{
    const request=await Request.findOne({requestId}).session(session).lean();
    if(request.actorId!==actorId)fail('OP_FORBIDDEN',403);
    if(request.state==='finished')fail('CARD_STATE');
    if(request.cardId){const card=await Card.findOne({cardId:request.cardId}).session(session).lean();if(card?.status==='active')fail('CARD_STATE');if(card?.status==='issuing')await cleanup(card.cardId,actorId,session);}
    await Request.updateOne({_id:request._id,state:{$ne:'finished'}},{$set:{state:'cancelled'},$inc:{__v:1}},{session});
    return {customerId:await requestCustomer(request,session)};
  });
}
module.exports.issue=async(req,res)=>{
  try{
    requirePermission(req,'card-issue');
    let replaceSource,sourceOwner;
    if(req.query.replaceOf!==undefined){
      requirePermission(req,'card-revoke');
      if(typeof req.query.replaceOf!=='string'||! /^[a-fA-F0-9]{32}$/.test(req.query.replaceOf))fail('INVALID_INPUT',400);
      replaceSource=await Card.findOne({cardId:req.query.replaceOf.toUpperCase(),status:'revoked',revokedReason:'replaced','replacement.actorId':req.cardActor.id,'replacement.completedAt':{$exists:false}}).lean();
      if(!replaceSource)fail('INVALID_REPLACEMENT');
      if(!adminToken.stepUp.isFresh(req)&&req.accepts(['html','json'])==='html'){
        return res.status(403).render('admin/pages/card-replacement-resume',{pageTitle:'Tiếp tục cấp lại thẻ',requiresStepUp:true});
      }
      replacementPermission(req);
      sourceOwner=await (replaceSource.cardType==='customer'?Customer:Account).findOne({_id:replaceSource.ownerId,deleted:false,status:'active'}).select('_id fullName email phone').lean();
      if(!sourceOwner)fail('OWNER_STATE');
    }
    const [customers,accounts]=await Promise.all([Customer.find({deleted:false,status:'active',customerKind:{$ne:'guest'}}).select('_id fullName email phone').sort({fullName:1}).limit(500).lean(),Account.find({deleted:false,status:'active'}).select('_id fullName email').sort({fullName:1}).limit(500).lean()]);
    const selectedCustomerId=objectId(req.query.customerId)?req.query.customerId.toLowerCase():null;
    if(selectedCustomerId&&!customers.some(owner=>String(owner._id)===selectedCustomerId)){
      const selected=await Customer.findOne({_id:selectedCustomerId,deleted:false,status:'active',customerKind:{$ne:'guest'}}).select('_id fullName email phone').lean();
      if(selected)customers.push(selected);
    }
    if(sourceOwner){const list=replaceSource.cardType==='customer'?customers:accounts;if(!list.some(owner=>String(owner._id)===replaceSource.ownerId))list.push(sourceOwner);}
    res.render('admin/pages/card-issue',{pageTitle:'Phát hành thẻ',customers,accounts,replaceSource,selectedCustomerId});
  }catch(error){
    if(req.query.replaceOf!==undefined&&req.accepts(['html','json'])==='html'&&!error.permissionDenied){
      return res.status(error.status||500).render('admin/pages/card-replacement-resume',{pageTitle:'Tiếp tục cấp lại thẻ',issueError:error.status?error.message:'Không thể mở yêu cầu cấp lại thẻ.'});
    }
    pageProblem(res,error,'Phát hành thẻ');
  }
};
module.exports.issuePrepare=endpoint('prepare',async(req,res,body)=>{
  if(body.replaceOf)replacementPermission(req);
  let bytes;try{bytes=V.decodePhoto(body.photoBase64);}catch{fail('INVALID_PHOTO',400,'Ảnh phải là JPEG hợp lệ và không quá 10 080 byte.');}
  const actorId=req.cardActor.id;
  const requestId=(body.requestId||C.randomHex(16)).toUpperCase(),digest=requestDigest(body,bytes);
  let request=await Request.findOne({requestId}).lean();
  if(request)return res.json(await recoverPrepare(request,actorId,digest));
  let owner;
  if(body.ownerType==='staff')owner=await Account.findOne({_id:body.accountId,status:'active',deleted:false}).select('_id fullName email phone dob gender idNumber emergencyName emergencyPhone bloodType allergies avatar').lean();
  else if(body.customerId)owner=await Customer.findOne({_id:body.customerId,status:'active',deleted:false}).lean();
  else owner={...body.customer,_id:new mongoose.Types.ObjectId()};
  if(!owner||!owner.email)fail('OWNER_STATE');
  if(body.ownerType==='customer'&&owner.customerKind==='guest')fail('CUSTOMER_VERIFICATION_REQUIRED',409,'Hồ sơ vãng lai cần xác minh đăng ký thành viên trước khi phát hành thẻ.');
  const newCustomer=body.ownerType==='customer'&&!body.customerId;
  const matchingEmail=newCustomer?{email:customerEmail.match(owner.email),deleted:{$ne:true},customerKind:{$ne:'guest'}}:null;
  const checkEmail=async session=>{
    if(matchingEmail&&await Customer.exists(matchingEmail).session(session))
      fail('CUSTOMER_EMAIL_EXISTS',409,'Email đã thuộc hồ sơ khách hàng. Hãy chọn khách có sẵn.');
  };
  await checkEmail(null);
  const ownerId=String(owner._id);
  await replacement(body,ownerId,null,actorId);
  let profileHex;try{profileHex=profile(owner);}catch{fail('INVALID_PROFILE',400);}
  const cardId=await generateCardId(body.ownerType==='customer'?'customer':'staff'),initialPin=C.generatePin(owner.dob),pinCipher=encryptPin(cardId,initialPin);
  const initApdu=S.apdu(S.INS.INIT,0,0,A.buildInitData({cardIdHex:cardId,cardType:body.ownerType==='customer'?1:2,pin:initialPin,kEscrow:C.deriveEscrowKey(cardId)}));
  try{request=await Request.create({requestId,actorId,digest,ownerId,ownerType:body.ownerType,state:'preparing',expireAt:new Date(Date.now()+300000)});}
  catch(error){if(error.code!==11000)throw error;return res.json(await recoverPrepare(await Request.findOne({requestId}).lean(),actorId,digest));}
  try{
    const upload=await cloud.uploadPhoto(bytes);
    if(!upload?.secure_url||!/^https:\/\//.test(upload.secure_url))fail('PHOTO_UPLOAD',502,'Không thể lưu ảnh; chưa phát hành thẻ.');
    await transaction(async session=>{
      const claim=await Request.findOne({requestId,actorId,state:'preparing',expireAt:{$gt:new Date()}}).session(session).lean();
      if(!claim)fail('ISSUE_CLOSED');
      const staff=body.ownerType==='staff'?await lockAccount(ownerId,session):null;
      if(body.customerId&&!await Customer.findOneAndUpdate({_id:ownerId,status:'active',deleted:false,customerKind:{$ne:'guest'}},{$inc:{__v:1}},{session,new:true})||body.ownerType==='staff'&&(!staff||staff.deleted||staff.status!=='active'))fail('OWNER_STATE');
      const source=await replacement(body,ownerId,session,actorId);
      if(source){const claimed=await Card.updateOne({_id:source._id,__v:source.__v,'replacement.completedAt':{$exists:false}},{$set:{'replacement.targetCardId':cardId},$inc:{__v:1}},{session});if(claimed.modifiedCount!==1)fail('INVALID_REPLACEMENT');}
      if(newCustomer){
        await customerEmail.lock(body.customer.email,session);
        await checkEmail(session);
        await Customer.create([{...body.customer,_id:owner._id,createdBy:actorId}],{session});
      }
      await Card.create([{cardId,cardType:body.ownerType,ownerId,issuedBy:actorId,status:'issuing',isCurrent:true,replaceOf:body.replaceOf,issuance:{pinCipher,expireAt:claim.expireAt,requestId,avatar:body.ownerType==='customer'?upload.secure_url:undefined}}],{session});
      const updated=await Request.updateOne({_id:claim._id,state:'preparing',expireAt:{$gt:new Date()}},{$set:{cardId},$inc:{__v:1}},{session});if(updated.modifiedCount!==1)fail('ISSUE_CLOSED');
    });
    const profileOp=await E.createOp({cardId,type:'commit-write',params:{target:1,dataHex:profileHex},actorType:'admin',actorId});
    const photoOp=await E.createOp({cardId,type:'commit-write',params:{target:2,dataHex:bytes.toString('hex').toUpperCase()},actorType:'admin',actorId});
    await transaction(async session=>{
      const update=await Card.updateOne({cardId,status:'issuing',issuedBy:actorId,'issuance.expireAt':{$gt:new Date()}},{$set:{'issuance.profileOpId':profileOp.id,'issuance.photoOpId':photoOp.id}},{session});
      if(update.modifiedCount!==1)fail('CARD_STATE');
      const claimed=await Request.updateOne({requestId,actorId,cardId,state:'preparing',expireAt:{$gt:new Date()}},{$set:{state:'ready'},$inc:{__v:1}},{session});if(claimed.modifiedCount!==1)fail('ISSUE_CLOSED');
    });
    res.json({code:'success',cardId,initApdu,initialPin,profileOpId:profileOp.id,profileHex,photoOpId:photoOp.id});
  }catch(error){await cancelRequest(requestId,actorId);throw error;}
});
module.exports.issueInitConfirm=endpoint('init',async(req,res,body)=>{
  await expire(body.cardId,req.cardActor.id);
  const modulus=Buffer.from(body.response,'hex');
  if(body.sw.toUpperCase()!=='9000'||!(modulus[0]&128)||!(modulus[127]&1))fail('INVALID_INIT');
  await transaction(async session=>{const card=await load(body.cardId,req.cardActor.id,session);if(!card.issuance.profileOpId||!card.issuance.photoOpId)fail('CARD_STATE');if(card.publicKeyModulus&&card.publicKeyModulus!==body.response.toUpperCase())fail('INVALID_INIT');card.publicKeyModulus=body.response;await card.save({session});});
  res.json({code:'success'});
});
module.exports.issueFinish=endpoint('card',async(req,res,body)=>{
  await expire(body.cardId,req.cardActor.id);
  let notification;
  const result=await transaction(async session=>{
    notification=undefined;
    const existing=await Card.findOne({cardId:body.cardId.toUpperCase()}).session(session).lean();
    if(existing?.issuedBy!==req.cardActor.id)fail('OP_FORBIDDEN',403);
    if(existing?.replaceOf)replacementPermission(req);
    if(existing.status==='active')return {alreadyFinished:true,emailStatus:'already-claimed'};
    const card=await load(body.cardId,req.cardActor.id,session);
    if(!/^[A-F0-9]{256}$/.test(card.publicKeyModulus||''))fail('INVALID_INIT');
    const meta=card.issuance;
    if(!objectId(meta.profileOpId)||!objectId(meta.photoOpId)||meta.profileOpId===meta.photoOpId)fail('ISSUE_INCOMPLETE');
    for(const [id,target]of [[meta.profileOpId,1],[meta.photoOpId,2]])if(!await Op.exists({_id:id,cardId:card.cardId,type:'commit-write',actorType:'admin',actorId:req.cardActor.id,status:'done','params.target':target}).session(session))fail('ISSUE_INCOMPLETE');
    const Owner=card.cardType==='customer'?Customer:Account;
    const owner=card.cardType==='staff'?await lockAccount(card.ownerId,session):await Owner.findOne({_id:card.ownerId,status:'active',deleted:false}).session(session).lean();if(!owner?.email||owner.deleted||owner.status!=='active')fail('OWNER_STATE');
    if(card.replaceOf)await transferReplacement(card,req.cardActor.id,session,req);
    if(card.cardType==='customer'&&meta.avatar){
      const portrait=await Customer.updateOne({_id:owner._id,deleted:false,status:'active'},{$set:{avatar:meta.avatar,updatedBy:req.cardActor.id}},{session});
      if(portrait.matchedCount!==1)fail('OWNER_STATE');
    }
    notification={email:owner.email,pin:decryptPin(card.cardId,meta.pinCipher)};
    const updated=await Card.updateOne({_id:card._id,status:'issuing',isCurrent:true,'issuance.expireAt':{$gt:new Date()}},{$set:{status:'active',issuedAt:new Date(),activatedAt:new Date()},$unset:{issuance:1}},{session});if(updated.modifiedCount!==1)fail('CARD_STATE');
    if(meta.requestId){const claimed=await Request.updateOne({requestId:meta.requestId,actorId:req.cardActor.id,cardId:card.cardId,state:'ready'},{$set:{state:'finished'},$inc:{__v:1}},{session});if(claimed.modifiedCount!==1)fail('CARD_STATE');}
    if(card.cardType==='staff'){const staff=await Account.updateOne({_id:owner._id,status:'active',deleted:false},{$set:{cardRequired:true}},{session});if(staff.matchedCount!==1)fail('OWNER_STATE');}
    await Log.create([{action:'issue',cardId:card.cardId,actorType:'admin',actorId:req.cardActor.id,result:'success'}],{session});
    return {alreadyFinished:false,...(card.cardType==='staff'&&String(owner._id)===req.cardActor.id&&!adminToken.context(req)?.decoded.cardId?{reloginRequired:true}:{})};
  });
  if(notification){try{const outcome=await mail.sendMail(notification.email,'Thẻ thành viên của bạn',`PIN ban đầu: <strong>${notification.pin}</strong>. Hãy đổi PIN ngay khi đăng nhập lần đầu và không chia sẻ mã PIN.`);result.emailStatus=outcome?.sent===false?'failed':'sent';}catch{result.emailStatus='failed';}finally{notification.pin='';}}
  res.json({code:'success',...result});
});
module.exports.issueCancel=endpoint('cancel',async(req,res,body)=>{
  if(body.requestId)return res.json({code:'success',...await cancelRequest(body.requestId,req.cardActor.id)});
  await transaction(async session=>{const card=await Card.findOne({cardId:body.cardId.toUpperCase()}).session(session).lean();if(!card)fail('CARD_NOT_FOUND',404);if(card.issuedBy!==req.cardActor.id)fail('OP_FORBIDDEN',403);if(card.status==='failed')return;if(card.status!=='issuing')fail('CARD_STATE');await cleanup(card.cardId,req.cardActor.id,session);});
  res.json({code:'success'});
});
module.exports.issueStatus=endpoint('issueStatus',async(req,res,body)=>{
  const request=await Request.findOne({requestId:body.requestId.toUpperCase(),actorId:req.cardActor.id}).lean();
  if(!request)fail('ISSUE_NOT_FOUND',404,'Không tìm thấy yêu cầu phát hành của phiên này.');
  const card=request.cardId&&await Card.findOne({cardId:request.cardId,issuedBy:req.cardActor.id}).select('+issuance').lean();
  if(card?.replaceOf)requirePermission(req,'card-revoke');
  const state=['finished','cancelled'].includes(request.state)||request.expireAt>new Date()?request.state:'expired';
  let canFinish=false;
  if(state==='ready'&&card?.status==='issuing'&&card.isCurrent&&card.publicKeyModulus&&card.issuance?.expireAt>new Date()){
    const meta=card.issuance;
    if(objectId(meta.profileOpId)&&objectId(meta.photoOpId))
      canFinish=await Op.countDocuments({cardId:card.cardId,type:'commit-write',actorType:'admin',actorId:req.cardActor.id,status:'done',
        $or:[{_id:meta.profileOpId,'params.target':1},{_id:meta.photoOpId,'params.target':2}]})===2;
  }
  res.json({code:'success',state,cardId:request.cardId,canFinish,customerId:state==='cancelled'?await requestCustomer(request,null):undefined});
});
async function forward(handler,req,res){
  try{
    const opId=req.body?.opId;
    if(objectId(opId)){
      const op=await Op.findById(opId).lean();
      if(op){const card=await Card.findOne({cardId:op.cardId}).select('+issuance').lean();if(card?.status==='issuing'){
        if(card.issuedBy!==req.cardActor.id||op.actorId!==req.cardActor.id||op.actorType!=='admin'||op.type!=='commit-write'||![card.issuance?.profileOpId,card.issuance?.photoOpId].includes(opId))fail('OP_FORBIDDEN',403);
        await expire(card.cardId,req.cardActor.id);
      }}
    }
    return handler(req,res);
  }catch(error){return problem(res,error);}
}
module.exports.opSign=(req,res)=>forward(api.sign,req,res);
module.exports.opConfirm=(req,res)=>forward(api.confirm,req,res);

const STAFF_CARD_REQUIRED_MESSAGE='Tài khoản của bạn chưa có thẻ nhân viên đang hoạt động. Hãy phát hành thẻ nhân viên cho tài khoản này (Phát hành thẻ → Nhân viên) rồi đăng nhập lại bằng thẻ.';
const STAFF_CARD_CHANGED_MESSAGE='Phiên đăng nhập gắn với thẻ nhân viên cũ, không phải thẻ nhân viên đang hoạt động (có thể thẻ đã được thay). Hãy đăng xuất và đăng nhập lại bằng thẻ nhân viên mới.';
const STAFF_CARD_MISMATCH_MESSAGE='Thẻ đang cắm không phải thẻ nhân viên của phiên đăng nhập này. Hãy cắm đúng thẻ đã dùng để đăng nhập, hoặc đăng nhập lại bằng thẻ này.';
module.exports.stepUpChallenge=async(req,res)=>{
  try{const ctx=adminToken.context(req);if(!ctx)fail('AUTH_REQUIRED',401);const staffCard=await Card.findOne({ownerId:ctx.account.id,cardType:'staff',status:'active',isCurrent:true}).select('cardId').lean();if(!staffCard)fail('STAFF_CARD_REQUIRED',403,STAFF_CARD_REQUIRED_MESSAGE);if(ctx.decoded.cardId&&ctx.decoded.cardId!==staffCard.cardId)fail('STAFF_CARD_CHANGED',403,STAFF_CARD_CHANGED_MESSAGE);res.json({code:'success',nonce:await cardAuth.issueNonce({purpose:'step-up',accountId:ctx.account.id})});}catch(error){problem(res,error);}
};
module.exports.stepUpVerify=async(req,res)=>{
  try{
    const ctx=adminToken.context(req);if(!ctx||!Number.isFinite(ctx.decoded.exp))fail('AUTH_REQUIRED',401);
    if(ctx.decoded.cardId&&ctx.decoded.cardId!==req.body.cardId.toUpperCase())fail('STAFF_CARD_MISMATCH',403,STAFF_CARD_MISMATCH_MESSAGE);
    const result=await cardAuth.verify({...req.body,purpose:'step-up',accountId:ctx.account.id});
    if(result.error)fail('OP_FORBIDDEN',403);
    const current=await adminToken.resolve({...ctx.decoded,cardId:result.card.cardId});if(!current)fail('OP_FORBIDDEN',403);
    adminToken.issue(res,{account:current.account,cardId:result.card.cardId,stepUpAt:Date.now(),expiresAt:ctx.decoded.exp});res.json({code:'success'});
  }catch(error){problem(res,error);}
};

const NOT_ALLOWED='Bạn không có quyền sử dụng tính năng này!';
function requirePermission(req,permission){
  if(!req.cardActor?.permissions.includes(permission)){const error=new Error(NOT_ALLOWED);Object.assign(error,{code:'OP_FORBIDDEN',status:403,permissionDenied:true});throw error;}
}
// Trang GET thiếu quyền: vẫn hiển thị trong layout quản trị (như các trang quản trị khác ẩn nội dung), không trả JSON thô.
function pageProblem(res,error,pageTitle){
  if(error.permissionDenied && isPageRequest(res.req)) return res.status(403).render('admin/pages/no-permission',{pageTitle,message:NOT_ALLOWED});
  problem(res,error);
}
async function requireStepUp(req,res,action){
  if(adminToken.stepUp.isFresh(req))return true;
  await auditTask11Failure(action,req,{code:'STEP_UP_REQUIRED'});
  res.status(403).json({code:'step-up-required',message:'Hãy xác thực lại thẻ nhân viên trước khi thực hiện thao tác.'});return false;
}
// Ghi CardLog thất bại cho mọi yêu cầu thẻ bị từ chối (quyền, dữ liệu, Step-up, trạng thái, hạn mức).
async function auditTask11Failure(action,req,error){
  // Không lưu body, dữ liệu hồ sơ, ảnh hoặc lý do từ request bị từ chối.
  const rawId=req.body?.cardId;
  const cardId=typeof rawId==='string'&&/^[a-fA-F0-9]{32}$/.test(rawId)?rawId.toUpperCase():undefined;
  const errorCode=typeof error.code==='string'&&/^[A-Z_]{1,64}$/.test(error.code)?error.code:'INTERNAL';
  await cardLog.write({action,cardId,actorType:'admin',actorId:req.cardActor?.id,result:'fail',detail:{errorCode},req});
}
module.exports.profileBuildPost=async(req,res)=>{
  try{
    requirePermission(req,'card-edit');
    const {error,value:body}=V.schemas.profile.validate(req.body,{convert:false});if(error)fail('INVALID_INPUT',400,'Thông tin hồ sơ không hợp lệ.');
    const card=await Card.findOne({cardId:body.cardId.toUpperCase(),cardType:'customer',status:'active',isCurrent:true}).lean();
    if(!card)fail('CARD_STATE',409,'Chỉ sửa hồ sơ thẻ khách đang hoạt động.');
    const customer=await Customer.findOne({_id:card.ownerId,status:'active',deleted:false}).lean();if(!customer)fail('OWNER_STATE');
    const fields={...body.fields};
    if(fields.dob){const value=fields.dob,day=value.slice(0,4)+'-'+value.slice(4,6)+'-'+value.slice(6);const date=new Date(day+'T00:00:00Z');if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day)fail('INVALID_INPUT',400);fields.dob=date;}
    let profileHex,bytes;
    try{if(body.fields)profileHex=profile({...customer,...fields});}catch{fail('INVALID_PROFILE',400,'Hồ sơ vượt giới hạn 448 byte hoặc chứa trường không hợp lệ.');}
    try{if(body.photoBase64)bytes=V.decodePhoto(body.photoBase64);}catch{fail('INVALID_PHOTO',400,'Ảnh phải là JPEG hợp lệ và không quá 10 080 byte.');}
    let avatar;if(bytes){const uploaded=await cloud.uploadPhoto(bytes);if(!uploaded?.secure_url||!/^https:\/\/[^\s]+$/.test(uploaded.secure_url))fail('PHOTO_UPLOAD',502);avatar=uploaded.secure_url;}
    const result={code:'success',message:'Đã chuẩn bị lệnh ghi; hồ sơ và ảnh chỉ cập nhật sau khi từng lệnh được xác nhận.'};
    if(body.fields){const op=await E.createOp({cardId:card.cardId,type:'commit-write',params:{target:1,dataHex:profileHex,customerUpdate:fields},actorType:'admin',actorId:req.cardActor.id});Object.assign(result,{profileOpId:op.id,profileHex});}
    if(bytes){const op=await E.createOp({cardId:card.cardId,type:'commit-write',params:{target:2,dataHex:bytes.toString('hex').toUpperCase(),customerUpdate:{avatar}},actorType:'admin',actorId:req.cardActor.id});result.photoOpId=op.id;}
    await cardLog.write({action:'profile-build',cardId:card.cardId,actorType:'admin',actorId:req.cardActor.id,result:'success',detail:{...(result.profileOpId?{profileOpId:result.profileOpId}:{}),...(result.photoOpId?{photoOpId:result.photoOpId}:{}),targets:[...(result.profileOpId?[1]:[]),...(result.photoOpId?[2]:[])]},req});
    res.json(result);
  }catch(error){await auditTask11Failure('profile-build',req,error);problem(res,error);}
};
module.exports.replacePost=async(req,res)=>{
  try{
    replacementPermission(req);
    const {error,value:body}=V.schemas.replace.validate(req.body,{convert:false});if(error)fail('INVALID_INPUT',400,'Cấp lại thẻ cần mã thẻ và lý do.');
    const result=await transaction(async session=>{
      const card=await Card.findOne({cardId:body.cardId.toUpperCase()}).session(session).lean();if(!card)fail('CARD_NOT_FOUND',404);
      if(card.replacement){if(card.replacement.actorId!==req.cardActor.id)fail('OP_FORBIDDEN',403);if(card.replacement.reason!==body.reason||card.replacement.completedAt)fail('INVALID_REPLACEMENT');return {cardId:card.cardId};}
      if(!['active','locked'].includes(card.status)||!card.isCurrent)fail('CARD_STATE');
      const owner=await (card.cardType==='customer'?Customer:Account).exists({_id:card.ownerId,status:'active',deleted:false}).session(session);if(!owner)fail('OWNER_STATE');
      const changed=await Card.updateOne({_id:card._id,status:card.status,__v:card.__v},{$set:{status:'revoked',isCurrent:false,revokedReason:'replaced',revokedBy:req.cardActor.id,revokedAt:new Date(),replacement:{actorId:req.cardActor.id,reason:body.reason}},$inc:{__v:1}},{session});if(changed.modifiedCount!==1)fail('CARD_STATE');
      await obligations(card.cardId,session,req,req.cardActor.id);
      await cardLog.write({action:'replace',cardId:card.cardId,actorType:'admin',actorId:req.cardActor.id,result:'success',detail:{reason:body.reason,balanceHeld:card.balance},req},{session});
      return {cardId:card.cardId};
    });
    res.json({code:'success',redirect:'/admin/card/issue?replaceOf='+result.cardId,message:'Thẻ cũ đã thu hồi; số dư được giữ đến khi phát hành thẻ mới hoàn tất.'});
  }catch(error){await auditTask11Failure('replace',req,error);problem(res,error);}
};
module.exports.resetPinPost=async(req,res)=>{
  try{
    requirePermission(req,'card-reset-pin');
    const {error,value:body}=V.schemas.card.validate(req.body,{convert:false});if(error)fail('INVALID_INPUT',400,'Mã thẻ không hợp lệ.');
    if(!await requireStepUp(req,res,'reset-pin'))return;
    const card=await Card.findOne({cardId:body.cardId.toUpperCase(),isCurrent:true,$or:[{status:'active'},{status:'locked',lockSource:'pin'}]}).lean();
    if(!card)fail('CARD_STATE',409,'Chỉ reset PIN thẻ đang hoạt động hoặc bị khoá do nhập sai PIN.');
    const owner=await (card.cardType==='customer'?Customer:Account).findOne({_id:card.ownerId,deleted:false}).lean();
    if(!owner)fail('CARD_STATE',409,'Không tìm thấy chủ thẻ hiện tại.');
    // generatePin tự chuẩn hoá Date/ISO thành YYYYMMDD (giờ Việt Nam và UTC) để loại PIN trùng DDMMYY ngày sinh.
    const op=await E.createOp({cardId:card.cardId,type:'reset-pin',params:{newPin:C.generatePin(owner.dob)},actorType:'admin',actorId:req.cardActor.id});
    res.json({code:'success',opId:op.id,message:'Đã chuẩn bị reset PIN; giữ đúng thẻ trong đầu đọc.'});
  }catch(error){await auditTask11Failure('reset-pin',req,error);problem(res,error);}
};
function cashReplay(tx,body,actorId){
  if(tx.createdBy!==actorId||tx.cardId!==body.cardId.toUpperCase()||tx.amount!==body.amount||tx.type!=='credit'||tx.source!=='cash')fail('REQUEST_MISMATCH',409,'Mã yêu cầu đã được dùng cho một khoản thu khác.');
  return {txRef:tx.txRef,status:tx.status};
}
module.exports.topupCashPost=async(req,res)=>{
  try{
    requirePermission(req,'card-topup');
    const {error,value:body}=V.schemas.cash.validate(req.body,{convert:false});
    const rawKey=req.get('Idempotency-Key');if(error||typeof rawKey!=='string'||!/^[a-fA-F0-9]{32}$/.test(rawKey))fail('INVALID_INPUT',400,'Số tiền hoặc mã yêu cầu nạp không hợp lệ.');
    if(!await requireStepUp(req,res,'topup-cash'))return;
    const cashRequestId=rawKey.toUpperCase(),actorId=req.cardActor.id;
    let result;
    try{result=await transaction(async session=>{
      // Một khóa chung theo nhân viên bảo vệ hạn mức qua nhiều thẻ; khóa Card bảo vệ ví.
      const staff=await Account.updateOne({_id:actorId,status:'active',deleted:false},{$inc:{__v:1}},{session});
      if(staff.modifiedCount!==1)fail('OP_FORBIDDEN',403);
      const previous=await Tx.findOne({cashRequestId}).session(session).lean();
      if(previous)return cashReplay(previous,body,actorId);
      const card=await Card.findOne({cardId:body.cardId.toUpperCase(),cardType:'customer',status:'active',isCurrent:true}).session(session).lean();
      if(!card)fail('CARD_STATE',409,'Chỉ nạp tiền cho thẻ khách đang hoạt động.');
      await Card.updateOne({_id:card._id},{$inc:{__v:1}},{session});
      const now=Date.now(),from=new Date(Math.floor((now+7*3600000)/86400000)*86400000-7*3600000),to=new Date(from.getTime()+86400000);
      const daily=await Tx.aggregate([{$match:{type:'credit',source:'cash',createdBy:actorId,createdAt:{$gte:from,$lt:to}}},{$group:{_id:null,total:{$sum:'$amount'}}}]).session(session);
      const pending=await Tx.aggregate([{$match:{cardId:card.cardId,type:'credit',$or:[{status:{$in:['pending-card','sent']}},{status:'failed',signedOpId:{$exists:true}}]}},{$group:{_id:null,total:{$sum:'$amount'}}}]).session(session);
      const denied=walletRules.checkCashTopup({amount:body.amount,staffTodaySum:daily[0]?.total||0})||walletRules.checkOnlineTopup({balance:card.balance,pendingSum:pending[0]?.total||0,amount:body.amount});
      if(denied)fail('TOPUP_LIMIT',409,denied);
      const [tx]=await Tx.create([{cashRequestId,cardId:card.cardId,txRef:C.randomHex(8),type:'credit',source:'cash',amount:body.amount,status:'pending-card',createdBy:actorId}],{session});
      await cardLog.write({action:'topup-cash',cardId:card.cardId,actorType:'admin',actorId,result:'success',detail:{txRef:tx.txRef,amount:body.amount},req},{session});
      return {txRef:tx.txRef,status:tx.status};
    });}catch(error){
      // Hai nhân viên dùng trùng khóa có thể đụng unique index, vẫn đối chiếu binding.
      if(error.code!==11000)throw error;
      const previous=await Tx.findOne({cashRequestId}).lean();if(!previous)throw error;result=cashReplay(previous,body,actorId);
    }
    res.json({code:'success',...result,message:result.status==='done'?'Giao dịch đã hoàn tất.':'Đã ghi nhận tiền mặt. Cắm đúng thẻ để đồng bộ; không thu tiền lần nữa.'});
  }catch(error){await auditTask11Failure('topup-cash',req,error);problem(res,error);}
};
module.exports.statusPost=async(req,res)=>{
  // Nhật ký thất bại ghi đúng thao tác được yêu cầu; body hỏng thì ghi chung là 'status'.
  const requested=['lock','unlock','revoke'].includes(req.body?.action)?req.body.action:'status';
  try{
    const {error,value:body}=V.schemas.status.validate(req.body,{convert:false});
    if(error)fail('INVALID_INPUT',400,'Thông tin trạng thái thẻ không hợp lệ; thu hồi cần có lý do.');
    requirePermission(req,body.action==='revoke'?'card-revoke':'card-lock');
    if(body.action==='revoke'&&!adminToken.stepUp.isFresh(req)){
      await auditTask11Failure(requested,req,{code:'STEP_UP_REQUIRED'});
      return res.status(403).json({code:'step-up-required',message:'Hãy xác thực lại thẻ nhân viên trước khi thu hồi.'});
    }
    const result=await transaction(async session=>{
      const card=await Card.findOne({cardId:body.cardId.toUpperCase()}).select('+issuance').session(session);
      if(!card)fail('CARD_NOT_FOUND',404,'Không tìm thấy thẻ.');
      const status=E.cardStatus.nextStatus(card.status,body.action);
      const previousStatus=card.status,previousBalance=card.balance;
      let refundedCredits=[];
      if(body.action==='unlock'&&card.lockSource==='pin')fail('CARD_STATE',409,'Thẻ bị khoá do nhập sai PIN. Hãy dùng Reset PIN để mở khoá.');
      if(!status)fail('CARD_STATE',409,card.status==='revoked'?'Thẻ đã bị thu hồi.':'Không thể chuyển trạng thái thẻ này.');
      // Cùng ghi Card với sign/confirm để snapshot cũ không lọt qua kiểm tra nghĩa vụ.
      const lock=await Card.updateOne({_id:card._id,status:card.status,__v:card.__v},{$inc:{__v:1}},{session});
      if(lock.modifiedCount!==1)fail('CARD_STATE',409,'Trạng thái thẻ đã thay đổi; hãy tải lại trang.');
      if(body.action==='revoke'){
        await obligations(card.cardId,session,req,req.cardActor.id,
          'Thẻ còn giao dịch, vé hoặc lệnh đã ký cần đối soát. Hãy xác nhận kết quả trước khi thu hồi. Có thể khóa thẻ ngay.');
        // Credit chờ ghi chưa ký là tiền khách đã nộp nhưng chưa tới chip: hoàn cùng số dư khi "đã hoàn tiền mặt".
        const credits=await Tx.find(unsignedCreditFilter(card.cardId)).session(session).lean();
        if((card.balance>0||credits.length)&&body.refunded!==true)fail('REFUND_REQUIRED',409,'Thẻ còn số dư, hãy xác nhận đã hoàn tiền hoặc dùng Cấp lại thẻ');
        if(card.balance>0)await Tx.create([{cardId:card.cardId,txRef:C.randomHex(8),type:'debit',source:'refund',amount:card.balance,status:'done',balanceAfter:0,createdBy:req.cardActor.id}],{session});
        for(const credit of credits){
          const closed=await Tx.updateOne({_id:credit._id,status:'pending-card',signedOpId:{$exists:false}},{$set:{status:'failed',failReason:'refunded'}},{session});
          if(closed.modifiedCount!==1)fail('RECONCILIATION_REQUIRED',409,'Thẻ còn giao dịch hoặc lệnh đã ký cần đối soát. Hãy đồng bộ và xác nhận kết quả trước khi thu hồi; có thể khóa thẻ ngay.');
          // Mỗi credit một bút toán hoàn riêng (luôn trong giới hạn số tiền một giao dịch), chỉ ở server.
          await Tx.create([{cardId:card.cardId,txRef:C.randomHex(8),type:'debit',source:'refund',amount:credit.amount,status:'done',createdBy:req.cardActor.id,movedFrom:credit.txRef}],{session});
        }
        refundedCredits=credits.map(credit=>credit.txRef);
        if(card.issuance?.requestId){
          await Request.updateOne({requestId:card.issuance.requestId,cardId:card.cardId,state:{$in:['preparing','ready']}},{$set:{state:'cancelled'},$inc:{__v:1}},{session});
        }
        // Chỉ đóng bản nháp chưa ký; giao dịch tiền và lệnh đã gửi luôn được giữ để đối soát.
        await Op.updateMany({cardId:card.cardId,status:'draft'},{$set:{status:'failed'},$unset:{'params.encryptedPin':1,'params.newPin':1}},{session});
      }
      const reason=(body.reason||'').trim();
      const update={status,isCurrent:status!=='revoked'};
      if(body.action==='lock'){update.lockedReason=reason;update.lockSource='admin';}
      if(body.action==='unlock'){update.lockedReason='';update.lockSource=undefined;}
      if(body.action==='revoke')Object.assign(update,{balance:0,revokedBy:req.cardActor.id,revokedAt:new Date(),revokedReason:reason});
      card.set(update);
      if(body.action==='revoke')card.set('issuance',undefined);
      // Validator isCurrent cần document có status, không dùng query validator thiếu ngữ cảnh.
      await card.save({session});
      await cardLog.write({action:body.action,cardId:card.cardId,actorType:'admin',actorId:req.cardActor.id,result:'success',detail:{reason,from:previousStatus,to:status,refunded:body.action==='revoke'&&(previousBalance>0||refundedCredits.length>0),...(refundedCredits.length?{refundedCredits}:{})},req},{session});
      return {cardId:card.cardId,status};
    });
    res.json({code:'success',...result,message:'Đã cập nhật trạng thái trên server. Cắm thẻ để đồng bộ.'});
  }catch(error){await auditTask11Failure(requested,req,error);problem(res,error);}
};

const statusNames={issuing:'Đang phát hành',active:'Đang hoạt động',locked:'Đã khóa',revoked:'Đã thu hồi',failed:'Phát hành thất bại'};
function queryText(query,key,max=120){
  if(query[key]===undefined)return '';
  if(typeof query[key]!=='string'||query[key].length>max)fail('INVALID_INPUT',400,'Bộ lọc không hợp lệ.');
  return query[key].trim();
}
async function owners(cards,includeWebProfile=false){
  const ids=cards.map(card=>card.ownerId).filter(objectId);
  const fields='_id fullName email phone dob gender idNumber emergencyName emergencyPhone bloodType allergies avatar';
  const [customers,accounts]=await Promise.all([
    Customer.find({_id:{$in:ids},deleted:false}).select(includeWebProfile ? fields+' address webAvatar' : fields).lean(),
    Account.find({_id:{$in:ids},deleted:false}).select(fields).lean()
  ]);
  const map=new Map([...customers.map(owner=>['customer:'+owner._id,owner]),...accounts.map(owner=>['staff:'+owner._id,owner])]);
  return cards.map(card=>({...card,owner:map.get(card.cardType+':'+card.ownerId)}));
}
function listParams(query){
  const params=new URLSearchParams();
  const status=queryText(query,'status'),cardType=queryText(query,'cardType'),keyword=queryText(query,'keyword');
  if(status&&!Object.hasOwn(statusNames,status)||cardType&&!['customer','staff'].includes(cardType))
    fail('INVALID_INPUT',400,'Bộ lọc không hợp lệ.');
  for(const [key,value]of Object.entries({status,cardType,keyword,page:requestedPage(query.page),pageSize:queryText(query,'pageSize',3)}))
    if(value)params.set(key,value);
  return params;
}
function listReturn(value){
  if(typeof value!=='string'||value.length>1500)return '';
  try{return listParams(Object.fromEntries(new URLSearchParams(value))).toString();}catch{return '';}
}
async function detailRows(Model,filter,projection,query,key,size,anchor){
  const sizeKey=key+'Size';
  const paging=paginate({page:query[key],pageSize:query[sizeKey]},await Model.countDocuments(filter),size);
  const rows=await Model.find(filter).select(projection).sort({createdAt:-1,_id:-1}).skip(paging.skip).limit(paging.limit).lean();
  const params=new URLSearchParams();
  for(const field of ['txPage','logPage','pendingPage']){
    if(field!==key && query[field]!==undefined)params.set(field,requestedPage(query[field]));
    const requested=query[field+'Size'];
    if(typeof requested==='string' && paging.pageSizes.includes(Number(requested)))params.set(field+'Size',Number(requested));
  }
  const back=listReturn(query.list);
  if(back)params.set('list',back);
  return {rows,...paginationLinks(paging,params,{pageKey:key,sizeKey,anchor})};
}
async function auditRows(logs) {
  const actorIds = [...new Set(logs.filter(entry => entry.actorType === 'admin').map(entry => entry.actorId).filter(objectId))];
  const accounts = actorIds.length ? await Account.find({ _id: { $in: actorIds } }).select('_id fullName role').lean() : [];
  const roleIds = [...new Set(accounts.map(account => account.role).filter(objectId))];
  const roles = roleIds.length ? await Role.find({ _id: { $in: roleIds } }).select('_id name').lean() : [];
  const names = new Map(roles.map(role => [String(role._id), role.name]));
  const actorProfiles = new Map(accounts.map(account => [
    String(account._id), { name: account.fullName, role: names.get(account.role) }
  ]));
  return logs.map(entry => ({ cardId: entry.cardId, createdAt: entry.createdAt, ...formatCardAudit(entry, actorProfiles) }));
}
module.exports.list=async(req,res)=>{
  try{
    requirePermission(req,'card-view');
    const params=listParams(req.query);
    const {status='',cardType='',keyword=''}=Object.fromEntries(params);
    const query={...(status?{status}:{}),...(cardType?{cardType}:{})};
    if(keyword){
      const regex=new RegExp(escapeRegex(keyword),'i'),digits=S.cardIdSearchDigits(keyword);
      const owner={fullName:nameSearch(keyword),deleted:false};
      const [customers,accounts]=await Promise.all([Customer.distinct('_id',owner),Account.distinct('_id',owner)]);
      query.$or=[{cardId:regex},...(digits?[{cardId:new RegExp('^'+digits)}]:[]),{cardType:'customer',ownerId:{$in:customers.map(String)}},{cardType:'staff',ownerId:{$in:accounts.map(String)}}];
    }
    const paging=paginate({page:params.get('page'),pageSize:params.get('pageSize')},await Card.countDocuments(query),20);
    const cards=await Card.find(query).select('cardId cardType ownerId status lockSource isCurrent balance createdAt').sort({createdAt:-1,_id:-1}).skip(paging.skip).limit(paging.limit).lean();
    params.set('page',paging.page);params.set('pageSize',paging.limit);
    res.render('admin/pages/card-list',{pageTitle:'Quản lý thẻ',cards:await owners(cards),statusNames,filters:{status,cardType,keyword},pagination:paginationLinks(paging,params),listQuery:params.toString()});
  }catch(error){pageProblem(res,error,'Quản lý thẻ');}
};
module.exports.detail=async(req,res)=>{
  try{
    requirePermission(req,'card-view');
    if(!/^[a-fA-F0-9]{32}$/.test(req.params.cardId))fail('INVALID_INPUT',400,'Mã thẻ không hợp lệ.');
    const card=await Card.findOne({cardId:req.params.cardId.toUpperCase()})
      .select('cardId cardType ownerId status isCurrent balance lockedReason lockSource revokedReason replaceOf replacement issuedAt activatedAt revokedAt').lean();
    if(!card)fail('CARD_NOT_FOUND',404,'Không tìm thấy thẻ.');
    const txProjection='cardId txRef type source amount status signedOpId failReason paymentReceivedAt createdAt';
    const txFilter={cardId:card.cardId};
    const [transactions,pendingCredits,orders,logs,observations,replacements]=await Promise.all([
      detailRows(Tx,txFilter,txProjection,req.query,'txPage',20,'card-transactions'),
      detailRows(Tx,{...txFilter,type:'credit',$or:[{status:{$in:['awaiting-payment','pending-card','sent','reconciliation']}},{status:'failed',signedOpId:{$exists:true}}]},txProjection,req.query,'pendingPage',10,'card-pending'),
      card.cardType==='customer'?Order.find({customerId:card.ownerId,deleted:false,'items.ticketStatus':{$in:['pending','written','used','pending-delete','deleted']}}).select('orderCode items createdAt').sort({createdAt:-1,_id:-1}).lean():[],
      req.cardActor.permissions.includes('card-log-view')?detailRows(Log,txFilter,'action actorType actorId result detail createdAt',req.query,'logPage',50,'card-logs'):null,
      Tx.aggregate([{$match:{...txFilter,$expr:{$and:[acceptedReceipt(),mongoDate('$completedAt')]}}},
        {$sort:{completedAt:-1,_id:-1}},{$limit:1},{$project:{_id:0,balanceAfter:1,completedAt:1}}]),
      Card.find({cardId:{$in:[card.replaceOf,card.replacement?.targetCardId].filter(Boolean)},ownerId:card.ownerId,cardType:card.cardType})
        .select('cardId status').lean()
    ]);
    const canSeeWebProfile=card.cardType==='customer' && req.cardActor.permissions.includes('card-edit');
    const back=listReturn(req.query.list);
    const entry=tx=>walletEntry(tx,{cardId:card.cardId,room:walletRules.MAX_BALANCE-card.balance});
    res.render('admin/pages/card-detail',{pageTitle:'Chi tiết thẻ',card:(await owners([card],canSeeWebProfile))[0],statusNames,
      transactions:{...transactions,rows:transactions.rows.map(entry)},pendingCredits:{...pendingCredits,rows:pendingCredits.rows.map(entry)},
      orders,logs:logs?{...logs,rows:await auditRows(logs.rows)}:null,chipBalance:observations[0],replacements,
      listHref:'/'+req.app.locals.pathAdmin+'/card/list'+(back?'?'+back:''),ticketStatusLabel,cardTxType});
  }catch(error){pageProblem(res,error,'Chi tiết thẻ');}
};
function dateFilter(query,key,end=false){
  const value=queryText(query,key,10);
  if(!value)return undefined;
  const day=dayInVietnam(value);
  if(!day)fail('INVALID_INPUT',400,'Ngày lọc không hợp lệ.');
  return new Date(day.valueOf()+(end?86400000:0));
}
module.exports.log=async(req,res)=>{
  try{
    requirePermission(req,'card-log-view');
    const cardId=queryText(req.query,'cardId',32).toUpperCase(),action=queryText(req.query,'action',80),from=dateFilter(req.query,'from'),to=dateFilter(req.query,'to',true);
    const actorId = queryText(req.query, 'actorId', 24);
    const result = queryText(req.query, 'result', 12);
    const keyword=queryText(req.query,'keyword',80);
    if (cardId&&!/^[A-F0-9]{32}$/.test(cardId) || from&&to&&from>=to ||
        actorId&&!objectId(actorId) || result&&!['success','fail'].includes(result)) fail('INVALID_INPUT',400,'Bộ lọc không hợp lệ.');
    const query={...(cardId?{cardId}:{}),...(action?{action}:{}),...(actorId?{actorId}:{}),...(result?{result}:{}),...(from||to?{createdAt:{...(from?{$gte:from}:{}),...(to?{$lt:to}:{})}}:{})};
    if(keyword){
      const literal=new RegExp(escapeRegex(keyword),'i');
      query.$or=[{action:literal},{cardId:literal},{actorId:literal}];
    }
    const paging = paginate(req.query, await Log.countDocuments(query));
    const logs = await Log.find(query).select('cardId action actorType actorId result detail createdAt')
      .sort({createdAt:-1,_id:-1}).skip(paging.skip).limit(paging.limit).lean();
    const filters={cardId,action,actorId,result,keyword,from:req.query.from||'',to:req.query.to||''};
    const params=new URLSearchParams(Object.entries({...filters,pageSize:paging.limit}).filter(([,value])=>value));
    res.render('admin/pages/card-log',{pageTitle:'Nhật ký thẻ',logs:await auditRows(logs),filters,pagination:paginationLinks(paging,params),auditActions});
  }catch(error){pageProblem(res,error,'Nhật ký thẻ');}
};
