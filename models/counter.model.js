const mongoose = require('mongoose');
const schema = new mongoose.Schema({_id:{type:String,required:true},seq:{type:Number,required:true,default:0}},{versionKey:false});
module.exports = mongoose.model('Counter', schema, 'counters');
