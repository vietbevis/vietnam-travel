const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  gateway:{type:String,enum:['vnpay','zalopay'],required:true},
  purpose:{type:String,enum:['order','topup'],required:true},
  targetId:{type:String,match:/^[a-fA-F0-9]{24}$/,required:true},
  reference:{type:String,required:true,maxlength:100},
  amount:{type:Number,min:1,validate:Number.isSafeInteger,required:true},
  appUser:String,
  merchantAppId:{type:String,match:/^\d+$/},
  callbackUrl:{type:String,maxlength:2048},
  createDate:{type:String,match:/^\d{14}$/},
  state:{type:String,enum:['pending','paid','failed','reconciliation'],default:'pending'},
  paymentUrl:{type:String,select:false},
  receivedAt:Date,
  reason:String,
  lastQueryAt:Date,
  lastQueryState:{type:String,enum:['paid','failed','pending','unknown']},
  lastQueryDetails:{
    type:new mongoose.Schema({merchantAppId:String,httpStatus:Number,returnCode:Number,subReturnCode:Number,
      returnMessage:{type:String,maxlength:300},subReturnMessage:{type:String,maxlength:300},processing:Boolean,
      amount:Number,providerTransactionId:String,serverTime:Number,reason:String,errorCode:{type:String,maxlength:64}},{_id:false}),
    default:undefined
  },
  nextQueryAt:{type:Date,default:()=>new Date(Date.now()+120000)},
  reviewRequired:{type:Boolean,default:false}
},{timestamps:true});
schema.index({gateway:1,reference:1},{unique:true});
schema.index({purpose:1,targetId:1,state:1});
schema.index({state:1,nextQueryAt:1});
// Không TTL: mã giao dịch và nghĩa vụ đối soát phải sống lâu hơn callback/retry.
module.exports = mongoose.model('PaymentAttempt',schema,'payment-attempts');
