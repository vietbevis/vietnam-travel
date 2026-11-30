const Card=require('../../models/card.model');
const Customer=require('../../models/customer.model');
const Order=require('../../models/order.model');
const E=require('../../helpers/card-op.helper');
const ticket=require('../../helpers/ticket.helper');
const cardLog=require('../../helpers/card-log.helper');
const V=require('../../validates/admin/card.validate');
const { ticketStatusLabel } = require('../../helpers/card-presentation.helper');
const { paginate, paginationLinks } = require('../../helpers/admin-pagination.helper');
const { Types } = require('mongoose');
const MSG={
  forbidden:'Bạn không có quyền sử dụng tính năng này!',
  input:'Dữ liệu check-in không hợp lệ.',
  card:'Thẻ không hoạt động hoặc không phải thẻ khách hàng.',
  window:'Chưa tới hoặc đã qua ngày check-in',
  used:'Vé đã sử dụng',
  notWritten:'Vé chưa được ghi lên thẻ, hãy đồng bộ trước',
  gone:'Vé không còn hiệu lực trên thẻ.',
  order:'Đơn hàng chưa thanh toán, đã huỷ hoặc không thuộc chủ thẻ.',
  item:'Không tìm thấy vé trong đơn hàng.'
};
function fail(status,message,errorCode='CHECKIN') {
  throw Object.assign(new Error(message),{status,errorCode});
}
function reply(res,error) {
  const known=error.status&&error.errorCode;
  // CardOpError từ engine mang code OP_*; không lộ chi tiết nội bộ.
  res.status(known?error.status:error.code?.startsWith?.('OP_')?409:500).json({code:'error',message:known?error.message:'Không thể xử lý check-in.'});
}
function requireCheckin(req) {
  if(!req.cardActor?.permissions.includes('card-checkin'))
    fail(403,MSG.forbidden,'FORBIDDEN');
}
const pax=item=>['quantityAdult','quantityChildren','quantityBaby'].reduce((sum,k)=>sum+(Number(item[k])||0),0);
const ticketDay = date => new Date(new Date(date).getTime() + 7 * 3600000).toISOString().slice(0, 10).replaceAll('-', '');
async function activeCustomerCard(cardId) {
  const card=await Card.findOne({cardId:cardId.toUpperCase(),cardType:'customer',status:'active',isCurrent:true}).lean();
  if(!card)
    fail(409,MSG.card,'CARD_STATE');
  return card;
}
async function audit(action,req,cardId,result,detail) {
  await cardLog.write({action,cardId,actorType:'admin',actorId:req.cardActor?.id,result,detail,req});
}
const dayMs=86400000;
const localMidnight=day=>new Date(day+'T00:00:00+07:00');
const validDay=day=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(+localMidnight(day))&&ticketDay(localMidnight(day))===day.replaceAll('-','');
const stringFilter=value=>typeof value==='string'?value.trim().slice(0,120):'';
const literalSearch=value=>({$regex:value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),$options:'i'});
const quantity=field=>({$convert:{input:'$items.'+field,to:'double',onError:0,onNull:0}});
function checkinFilters(query){
  const tourId=stringFilter(query.tourId).toLowerCase();
  const day=stringFilter(query.departureDate);
  return {
    tourId:/^[a-f0-9]{24}$/.test(tourId)?tourId:'',
    departureDate:validDay(day)?day:'',
    orderCode:stringFilter(query.orderCode),
    customer:stringFilter(query.customer),
    keyword:stringFilter(query.keyword)
  };
}
function checkinRows(now){
  const today=localMidnight(ticketDay(now).replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'));
  // Chỉ ngày khởi hành hôm nay và ngày mai đang trong cửa sổ check-in.
  const dates={$gte:today,$lt:new Date(today.getTime()+2*dayMs)};
  return [
    {$match:{...ticket.paidOrderFilter,'items.departureDate':dates}},
    {$unwind:{path:'$items',includeArrayIndex:'itemIndex'}},
    {$match:{...ticket.activeItemFilter,'items.departureDate':dates,'items.ticketStatus':{$nin:['pending-delete','deleted']}}},
    {$project:{
      tourId:{$toLower:{$convert:{input:'$items.tourId',to:'string',onError:'',onNull:''}}},
      name:'$items.name',departureDate:'$items.departureDate',ticketStatus:{$ifNull:['$items.ticketStatus','none']},
      checkedInAt:'$items.checkedInAt',checkinPending:{$ne:[{$ifNull:['$items.checkinOpId','']},'']},
      pax:{$add:['quantityAdult','quantityChildren','quantityBaby'].map(quantity)},
      createdAt:1,itemIndex:1,orderCode:1,fullName:1,phone:1
    }},
    {$match:{tourId:/^[a-f0-9]{24}$/}}
  ];
}
function matchingRows(filters){
  const criteria=[];
  if(filters.tourId)criteria.push({tourId:filters.tourId});
  if(filters.departureDate){
    const start=localMidnight(filters.departureDate);
    criteria.push({departureDate:{$gte:start,$lt:new Date(start.getTime()+dayMs)}});
  }
  if(filters.orderCode)criteria.push({orderCode:literalSearch(filters.orderCode)});
  for(const [keyword,fields] of [[filters.customer,['fullName','phone']],[filters.keyword,['orderCode','fullName','phone']]]){
    if(keyword)criteria.push({$or:fields.map(field=>({[field]:literalSearch(keyword)}))});
  }
  return criteria.length?[{$match:{$and:criteria}}]:[];
}
module.exports.page=async(req,res)=>{
  try{
    requireCheckin(req);
    const now=new Date();
    const filters=checkinFilters(req.query);
    const rows=checkinRows(now);
    const matching=matchingRows(filters);
    const [{trips,totals}]=await Order.aggregate([...rows,{$facet:{
      trips:[{$group:{_id:{tourId:'$tourId',day:{$dateToString:{date:'$departureDate',format:'%Y-%m-%d',timezone:'Asia/Ho_Chi_Minh'}}},name:{$max:'$name'}}},
        {$sort:{name:1,'_id.tourId':1,'_id.day':1}},{$project:{_id:0,tourId:'$_id.tourId',day:'$_id.day',name:1}}],
      totals:[...matching,{$group:{_id:null,tickets:{$sum:1},passengers:{$sum:'$pax'},checkedIn:{$sum:{$cond:[{$eq:['$ticketStatus','used']},1,0]}}}}]
    }}]);
    const summary=totals[0]||{tickets:0,passengers:0,checkedIn:0};
    const pagination=paginate(req.query,summary.tickets);
    const bookings=summary.tickets?await Order.aggregate([
      ...rows,...matching,{$sort:{createdAt:1,_id:1,itemIndex:1}},{$skip:pagination.skip},{$limit:pagination.limit}
    ]):[];
    const tours=[...new Map(trips.map(trip=>[trip.tourId,trip.name])).entries()].map(([value,name])=>({value,label:name||value}));
    if(filters.tourId&&!tours.some(tour=>tour.value===filters.tourId))tours.push({value:filters.tourId,label:'Tour hiện không có vé trong cửa sổ check-in'});
    const matchingTrips=trips.filter(trip=>trip.tourId===filters.tourId&&(!filters.departureDate||trip.day===filters.departureDate));
    const initialTrip=matchingTrips.length===1?matchingTrips[0]:null;
    const params=new URLSearchParams(Object.entries({...filters,pageSize:pagination.limit}).filter(([,value])=>value));
    res.render('admin/pages/card-checkin',{
      pageTitle:'Check-in tour',tours,trips,initialTrip,bookings,summary,filters,pagination:paginationLinks(pagination,params),ticketStatusLabel
    });
  }catch(error){
    // Trang GET thiếu quyền hiển thị trong layout quản trị, không trả JSON thô.
    if(error.errorCode==='FORBIDDEN' && req.accepts(['html','json']) === 'html')return res.status(403).render('admin/pages/no-permission',{pageTitle:'Không có quyền truy cập',message:MSG.forbidden});
    reply(res,error);
  }
};
module.exports.lookupPost=async(req,res)=>{
  let cardId;
  try{
    requireCheckin(req);
    const {error,value:body}=V.schemas.checkinLookup.validate(req.body,{convert:false});
    if(error)fail(400,MSG.input,'INVALID_INPUT');
    cardId=body.cardId.toUpperCase();
    const now=new Date();
    if(body.departureDate&&(!validDay(body.departureDate)||!ticket.isWithinCheckinWindow(localMidnight(body.departureDate),now)))
      fail(409,MSG.window,'CHECKIN_WINDOW');
    const card=await activeCustomerCard(body.cardId);
    const customer=await Customer.findOne({_id:card.ownerId,deleted:false}).lean();
    if(!customer)fail(409,MSG.card,'OWNER_STATE');
    const tourId=body.tourId.toLowerCase();
    const tourKeys=[new RegExp('^'+tourId+'$','i'),new Types.ObjectId(tourId)];
    const start=body.departureDate&&localMidnight(body.departureDate);
    const trip=start?{items:{$elemMatch:{tourId:{$in:tourKeys},departureDate:{$gte:start,$lt:new Date(+start+dayMs)}}}}
      :{'items.tourId':{$in:tourKeys}};
    const orders=await Order.find({customerId:card.ownerId,...ticket.paidOrderFilter,...trip})
      .select('orderCode items').sort({createdAt:1,_id:1}).lean();
    const found=[];
    orders.forEach(order=>order.items.forEach((item,itemIndex)=>{
      if(String(item.tourId).toLowerCase()===tourId)found.push({order,item,itemIndex});
    }));
    const eligible=found.filter(({item})=>ticket.isActiveItem(item));
    const selectedDay=body.departureDate?.replaceAll('-','');
    const inWindow=eligible.filter(({item})=>ticket.isWithinCheckinWindow(item.departureDate,now)&&(!selectedDay||ticketDay(item.departureDate)===selectedDay));
    if(!selectedDay&&eligible.length&&!inWindow.length)fail(409,MSG.window,'CHECKIN_WINDOW');
    const counts = new Map();
    for (const {order} of found) counts.set(order.orderCode, (counts.get(order.orderCode) || 0) + 1);
    const items=inWindow.map(({order,item,itemIndex})=>({orderId:String(order._id),itemIndex,orderCode:order.orderCode,pax:pax(item),ticketStatus:item.ticketStatus||'none',departure:ticketDay(item.departureDate),ambiguous:counts.get(order.orderCode)>1,checkinPending:Boolean(item.checkinOpId)}));
    await audit('checkin-lookup',req,cardId,'success',{tourId:body.tourId,items:items.length});
    res.json({code:'success',customer:{fullName:customer.fullName,phone:customer.phone,bloodType:customer.bloodType,allergies:customer.allergies},items});
  }catch(error){
    await audit('checkin-lookup',req,cardId,'fail',{errorCode:error.errorCode||'INTERNAL'});
    reply(res,error);
  }
};
module.exports.usePost=async(req,res)=>{
  let cardId;
  try{
    requireCheckin(req);
    const {error,value:body}=V.schemas.checkinUse.validate(req.body,{convert:false});
    if(error)fail(400,MSG.input,'INVALID_INPUT');
    cardId=body.cardId.toUpperCase();
    const card=await activeCustomerCard(body.cardId);
    const order=await Order.findOne({_id:body.orderId,customerId:card.ownerId,...ticket.paidOrderFilter}).lean();
    if(!order)fail(409,MSG.order,'ORDER_STATE');
    const item=order.items[body.itemIndex];
    if(!item)fail(404,MSG.item,'ITEM_NOT_FOUND');
    if(body.departureDate&&(!validDay(body.departureDate)||!ticket.isWithinCheckinWindow(item.departureDate,new Date())||
      String(item.tourId).toLowerCase()!==body.tourId.toLowerCase()||ticketDay(item.departureDate)!==body.departureDate.replaceAll('-','')))
      fail(409,'Vé không thuộc chuyến đã chọn.','CHECKIN_TRIP');
    if (item.checkinOpId) fail(409, 'Vé đang chờ đối soát kết quả check-in.', 'CHECKIN_PENDING');
    if(!ticket.isActiveItem(item))fail(409,MSG.gone,'TICKET_GONE');
    if (order.items.filter(candidate => String(candidate.tourId).toLowerCase() === String(item.tourId).toLowerCase()).length > 1) {
      fail(409, 'Có nhiều mục cùng mã vé trên một đơn. Nhân viên cần đối soát trước khi check-in.', 'AMBIGUOUS_TICKET');
    }
    if(item.ticketStatus==='used')fail(409,MSG.used,'TICKET_USED');
    if(['none','pending'].includes(item.ticketStatus||'none'))fail(409,MSG.notWritten,'TICKET_NOT_WRITTEN');
    if(item.ticketStatus!=='written')fail(409,MSG.gone,'TICKET_GONE');
    if(!ticket.isWithinCheckinWindow(item.departureDate,new Date()))fail(409,MSG.window,'CHECKIN_WINDOW');
    const op=await E.createOp({cardId:card.cardId,type:'use-ticket',params:{orderId:body.orderId,itemIndex:body.itemIndex},actorType:'admin',actorId:req.cardActor.id});
    await audit('checkin-use',req,card.cardId,'success',{opId:String(op.id),orderCode:order.orderCode,itemIndex:body.itemIndex});
    res.json({code:'success',opId:String(op.id)});
  }catch(error){
    await audit('checkin-use',req,cardId,'fail',{errorCode:error.errorCode||error.code||'INTERNAL'});
    reply(res,error);
  }
};
