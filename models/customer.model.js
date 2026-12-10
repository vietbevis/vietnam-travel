const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  fullName:String,
  email:{type:String,required:function(){
    // Update validators receive the Query; only a canonical exact guest scope may omit email.
    const kind=this instanceof mongoose.Query?this.getFilter().customerKind:this.customerKind;
    return kind!=='guest';
  }},
  customerKind:{type:String,enum:['guest','member'],default:'member'},
  source:{type:String,enum:['checkout','admin','card-issue'],default:'card-issue'},
  guestScopeHash:{type:String,match:/^[a-f0-9]{64}$/,select:false},
  membershipVerifiedAt:Date,
  membershipVerifiedBy:String,
  authEpoch:{type:Number,default:0,min:0,validate:Number.isSafeInteger},
  phone:String,
  dob:Date,
  gender:{type:String,enum:['male','female','other']},
  idNumber:String,
  emergencyName:String,
  emergencyPhone:String,
  bloodType:String,
  allergies:String,
  avatar:String,
  address:String,
  webAvatar:String,
  totalSpent:{type:Number,default:0,min:0,validate:Number.isSafeInteger},
  status:{type:String,required:true,default:'active',enum:['active']},
  createdBy:String,
  updatedBy:String,
  deleted:{type:Boolean,default:false},
  deletedBy:String,
  deletedAt:Date
},{timestamps:true});
schema.index({guestScopeHash:1},{unique:true,name:'unique_guest_scope',partialFilterExpression:{guestScopeHash:{$type:'string'}}});
module.exports=mongoose.model('Customer',schema,'customers');
