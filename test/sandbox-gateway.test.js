const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const axios = require('axios').default;
const vnp = require('../helpers/vnpay.helper');
const zalo = require('../helpers/zalopay.helper');
const saved = { ...process.env }, post = axios.post;
const hmac = (value, key, algo = 'sha512') => crypto.createHmac(algo, key).update(value).digest('hex');
function config() {
  Object.assign(process.env, { DOMAIN_WEBSITE:'http://localhost:3002', DOMAIN_CALLBACK:'https://callback.example.invalid/',
    VNPAY_CODE:'FIXTURE', VNPAY_SECRET:'fixture-vnp', VNPAY_URL:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
    ZALOPAY_APPID:'1234', ZALOPAY_KEY1:'fixture-key1', ZALOPAY_KEY2:'fixture-key2', ZALOPAY_DOMAIN:'https://zalo.example.invalid' });
}
afterEach(() => { axios.post = post; for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); });
test('callback ngrok and browser localhost stay separate; Zalo reference is supplied before sending', async () => {
  config(); let request;
  axios.post = async (url, body, options) => { request = options.params; return {data:{return_code:1,order_url:'https://zalo.example.invalid/pay'}}; };
  await zalo.createOrder({appUser:'topup-123',amount:10000,description:'Test',redirectUrl:'http://localhost:3002/account/card/return',callbackPath:'/card-api/topup-zalopay-result',appTransId:'261130_12345678901234567890'});
  assert.equal(request.callback_url,'https://callback.example.invalid/card-api/topup-zalopay-result');
  assert.equal(request.app_trans_id,'261130_12345678901234567890');
  assert.equal(JSON.parse(request.embed_data).redirecturl,'http://localhost:3002/account/card/return');
  const query = new URL(vnp.buildPaymentUrl({txnRef:'TEST',amount:10000,orderInfo:'Test',returnPath:'/order/payment-vnpay-result',ipAddr:'127.0.0.1',createDate:'20261130123000',expireMinutes:15})).searchParams;
  assert.equal(query.get('vnp_ReturnUrl'),'http://localhost:3002/order/payment-vnpay-result');
  assert.equal(query.get('vnp_CreateDate'),'20261130123000'); assert.equal(query.get('vnp_ExpireDate'),'20261130124500');
});
test('VNPay query signs exact pipe fields and verifies response signature, merchant, reference and amount', async () => {
  config(); let request;
  const data = {vnp_ResponseId:'fixture-response',vnp_Command:'querydr',vnp_ResponseCode:'00',vnp_Message:'Success',vnp_TmnCode:'FIXTURE',vnp_TxnRef:'REF',vnp_Amount:'1000000',vnp_BankCode:'NCB',vnp_PayDate:'20261130123500',vnp_TransactionNo:'12345',vnp_TransactionType:'01',vnp_TransactionStatus:'00',vnp_OrderInfo:'Test'};
  const fields=['vnp_ResponseId','vnp_Command','vnp_ResponseCode','vnp_Message','vnp_TmnCode','vnp_TxnRef','vnp_Amount','vnp_BankCode','vnp_PayDate','vnp_TransactionNo','vnp_TransactionType','vnp_TransactionStatus','vnp_OrderInfo','vnp_PromotionCode','vnp_PromotionAmount'];
  data.vnp_SecureHash=hmac(fields.map(k=>data[k]||'').join('|'),'fixture-vnp');
  axios.post=async(url,body,options)=> { request={url,body,options}; return {data}; };
  const result=await vnp.queryTransaction({reference:'REF',amount:10000,createDate:'20261130123000'});
  assert.equal(result.state,'paid'); assert.equal(request.url,'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction');
  const p=request.body;
  assert.equal(p.vnp_SecureHash,hmac([p.vnp_RequestId,'2.1.0','querydr','FIXTURE','REF','20261130123000',p.vnp_CreateDate,'127.0.0.1',p.vnp_OrderInfo].join('|'),'fixture-vnp'));
  assert.ok(request.options.timeout>0); assert.equal(request.options.maxRedirects,0);
  data.vnp_TransactionType='02';data.vnp_SecureHash=hmac(fields.map(k=>data[k]||'').join('|'),'fixture-vnp');
  assert.equal((await vnp.queryTransaction({reference:'REF',amount:10000,createDate:'20261130123000'})).state,'unknown');
  data.vnp_TransactionType='01';data.vnp_Amount='2000000';data.vnp_SecureHash=hmac(fields.map(k=>data[k]||'').join('|'),'fixture-vnp');
  assert.equal((await vnp.queryTransaction({reference:'REF',amount:10000,createDate:'20261130123000'})).state,'unknown');
});
test('Zalo query API errors cannot close a payable transaction',async()=>{
  config();
  for(const code of [-53,-54,-101,-401,-402,-403,-429,-500,-503,-999]) {
    axios.post=async()=>({data:{return_code:2,sub_return_code:code,is_processing:false}});
    assert.equal((await zalo.queryTransaction({reference:'261130_123',amount:10000})).state,'unknown',String(code));
  }
  axios.post=async()=>({data:{return_code:2,sub_return_code:-63,is_processing:false}});
  assert.equal((await zalo.queryTransaction({reference:'261130_123',amount:10000})).state,'failed');
});
test('Zalo query uses an integer app_id in JSON and recovers the real Visa response instead of invalid-data -401',async()=>{
  config();process.env.ZALOPAY_APPID='2554';
  axios.post=async(url,body)=>({status:200,data:typeof body.app_id==='number'
    ?{return_code:1,return_message:'Giao dịch thành công',sub_return_code:1,is_processing:false,amount:1590000,zp_trans_id:261130000004146,server_time:1796030347098,discount_amount:0}
    :{return_code:2,return_message:'Giao dịch thất bại',sub_return_code:-401,sub_return_message:'Dữ liệu yêu cầu không hợp lệ'}});
  const result=await zalo.queryTransaction({reference:'261130_5702adcaaf8e7a3d9a26b929',amount:1590000,merchantAppId:'2554'});
  assert.equal(result.state,'paid');assert.equal(result.diagnostics.httpStatus,200);assert.equal(result.diagnostics.returnCode,1);assert.equal(result.diagnostics.providerTransactionId,'261130000004146');
});
test('Zalo query keeps actionable response diagnostics while retaining pending bank errors and redacting secrets',async()=>{
  config();let data={return_code:2,return_message:'Query rejected',sub_return_code:-401,sub_return_message:'Invalid data fixture-key1',is_processing:false};
  axios.post=async()=>({status:200,data});
  const rejected=await zalo.queryTransaction({reference:'261130_test',amount:10000});
  assert.equal(rejected.state,'unknown');assert.equal(rejected.diagnostics.subReturnCode,-401);assert.equal(rejected.diagnostics.httpStatus,200);assert.ok(!JSON.stringify(rejected).includes('fixture-key1'));
  data={return_code:2,return_message:'[UserAndSystem] Thanh toán thất bại',sub_return_code:-217,is_processing:true,amount:0,zp_trans_id:0};
  const bank=await zalo.queryTransaction({reference:'261130_test',amount:10000});assert.equal(bank.state,'pending');assert.equal(bank.diagnostics.subReturnCode,-217);assert.equal(bank.diagnostics.processing,true);
  axios.post=async()=>{throw Object.assign(new Error('hidden transport details'),{code:'ERR_BAD_RESPONSE',response:{status:503,data:{return_code:2,sub_return_code:-500,return_message:'Service unavailable'}}});};
  const unavailable=await zalo.queryTransaction({reference:'261130_test',amount:10000});assert.equal(unavailable.state,'unknown');assert.equal(unavailable.diagnostics.httpStatus,503);assert.equal(unavailable.diagnostics.subReturnCode,-500);
});
test('Zalo reconciliation signs with the merchant stored on each attempt after an AppID switch',async()=>{
  config();Object.assign(process.env,{ZALOPAY_PREVIOUS_APPID:'554',ZALOPAY_PREVIOUS_KEY1:'previous-request',ZALOPAY_PREVIOUS_KEY2:'previous-callback'});
  let last;
  axios.post=async(url,body)=>{last=body;return {data:{return_code:1,is_processing:false,amount:10000,zp_trans_id:12345}};};
  assert.equal((await zalo.queryTransaction({reference:'261130_old',amount:10000,merchantAppId:'554'})).state,'paid');
  assert.equal(last.app_id,554);assert.equal(last.mac,hmac('554|261130_old|previous-request','previous-request','sha256'));
  assert.equal((await zalo.queryTransaction({reference:'261130_new',amount:10000,merchantAppId:'1234'})).state,'paid');
  assert.equal(last.app_id,1234);
  last=null;assert.equal((await zalo.queryTransaction({reference:'261130_unknown',amount:10000,merchantAppId:'9999'})).state,'unknown');assert.equal(last,null);
});
test('Zalo query uses key1, bounds timeout and never interprets processing or mismatched amount as paid', async () => {
  config(); let body,options,data={return_code:1,is_processing:false,amount:10000,zp_trans_id:12345};
  axios.post=async(url,b,o)=> { assert.equal(url,'https://zalo.example.invalid/v2/query');body=b;options=o;return {data}; };
  assert.equal((await zalo.queryTransaction({reference:'261130_123456',amount:10000})).state,'paid');
  assert.equal(body.mac,hmac('1234|261130_123456|fixture-key1','fixture-key1','sha256')); assert.ok(options.timeout>0);
  for(const extra of [{amount:9999},{is_processing:true},{return_code:3},{return_code:2}]) {
    data={return_code:1,is_processing:false,amount:10000,...extra};
    assert.notEqual((await zalo.queryTransaction({reference:'261130_123456',amount:10000})).state,'paid');
  }
  axios.post=async()=> {throw new Error('timeout');};
  assert.equal((await zalo.queryTransaction({reference:'261130_123456',amount:10000})).state,'unknown');
});
