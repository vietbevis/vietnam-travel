// Không mở DB, không tạo đơn, không thanh toán; chỉ kiểm tra cấu hình/kết nối công khai.
require('dotenv').config({quiet:true});
const config=require('../helpers/payment-config.helper');
const axios=require('axios').default;
async function probe(name,url,method='get') {
  try {
    const r=await axios.request({url,method,timeout:10000,maxRedirects:0,validateStatus:()=>true,headers:{'ngrok-skip-browser-warning':'payment-connectivity-check'}});
    console.log(JSON.stringify({name,status:r.status,allowed:r.headers.allow||undefined,ngrokError:r.headers['ngrok-error-code']||undefined}));
  }catch{console.log(JSON.stringify({name,state:'unreachable'}));}
}
async function main() {
  const website=config.origin('DOMAIN_WEBSITE'),callback=config.origin('DOMAIN_CALLBACK','DOMAIN_WEBSITE');
  const pay=new URL(process.env.VNPAY_URL),zalo=new URL(process.env.ZALOPAY_DOMAIN);
  if(pay.username||pay.password||zalo.username||zalo.password)throw new Error('Invalid endpoint');
  console.log(JSON.stringify({website,callback,vnpay:pay.origin,zalopay:zalo.origin,configured:Object.fromEntries(['VNPAY_CODE','VNPAY_SECRET','ZALOPAY_APPID','ZALOPAY_KEY1','ZALOPAY_KEY2'].map(k=>[k,!!process.env[k]]))}));
  await Promise.all([
    probe('website',website),
    probe('VNPay IPN route',callback+'/payment/vnpay/ipn','options'),
    probe('Zalo tour callback route',callback+'/order/payment-zalopay-result','options'),
    probe('Zalo topup callback route',callback+'/card-api/topup-zalopay-result','options'),
    probe('VNPay public endpoint',pay.href),
    probe('Zalo public endpoint',zalo.origin)
  ]);
  console.log('Connectivity only. Successful payment, registered merchant endpoints and key validity still require Sandbox checkout.');
}
main().catch(()=>{console.error('Invalid or incomplete payment configuration. No secrets were printed.');process.exitCode=1;});
