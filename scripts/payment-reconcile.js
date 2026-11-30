// Thao tác vận hành: chỉ dùng cấu hình hiện tại, không in token, MAC hoặc URL thanh toán.
require('dotenv').config({quiet:true});
const mongoose = require('mongoose');
const Attempt = require('../models/payment-attempt.model');
const gateway = require('../helpers/gateway-payment.helper');
async function main() {
  const args=process.argv.slice(2);
  if(args.length===1&&args[0]==='--help') {
    console.log('node scripts/payment-reconcile.js --list\nnode scripts/payment-reconcile.js --gateway vnpay|zalopay --reference REF [--query-only]');return;
  }
  const list=args.length===1&&args[0]==='--list';
  const match=!list&&args.length>=4&&args[0]==='--gateway'&&['vnpay','zalopay'].includes(args[1])&&args[2]==='--reference'&&/^[A-Za-z0-9_-]{1,100}$/.test(args[3])&& (args.length===4||args.length===5&&args[4]==='--query-only');
  if(!list&&!match)throw new Error('Tham số không hợp lệ; dùng --help.');
  if(!process.env.DATABASE)throw new Error('Thiếu DATABASE.');
  await mongoose.connect(process.env.DATABASE,{serverSelectionTimeoutMS:10000});
  try {
    if(list) {
      const rows=await Attempt.find({state:{$in:['pending','failed','reconciliation']}}).sort({createdAt:-1}).limit(50).select('gateway purpose reference amount state reason createdAt receivedAt lastQueryAt lastQueryState lastQueryDetails merchantAppId callbackUrl reviewRequired').lean();
      console.log(JSON.stringify(rows,null,2));return;
    }
    const row=await Attempt.findOne({gateway:args[1],reference:args[3]}).lean();
    if(!row)throw new Error('Không tìm thấy mã giao dịch đã lưu.');
    const result=args[4]==='--query-only'
      ? await require('../helpers/'+row.gateway+'.helper').queryTransaction({reference:row.reference,amount:row.amount,createDate:row.createDate,...(row.gateway==='zalopay'?{merchantAppId:row.merchantAppId}:{})})
      : await gateway.reconcile(row);
    const current=await Attempt.findById(row._id).lean();
    console.log(JSON.stringify({gateway:row.gateway,reference:row.reference,providerState:result.state,state:current.state,reason:current.reason,receivedAt:current.receivedAt,queryOnly:args[4]==='--query-only',...(row.gateway==='zalopay'?{merchantAppId:row.merchantAppId,diagnostics:result.diagnostics}:{})}));
  }finally{await mongoose.disconnect();}
}
main().catch(()=>{console.error('Không thể tra cứu/ghi nhận. Kiểm tra tham số, DATABASE, cấu hình cổng và kết nối; không tự đánh dấu đã trả tiền.');process.exitCode=1;});
