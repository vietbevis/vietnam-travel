const crypto = require('node:crypto');
const axios = require('axios').default;
const moment = require('moment');
const config = require('./payment-config.helper');

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value));
const text = value => typeof value === 'string' && value.trim().length > 0;
const amountValid = value => Number.isSafeInteger(value) && value > 0;
// Helper dùng chung cho order/topup; từng controller kiểm identity nghiệp vụ riêng.
const appUserValid = value => typeof value === 'string' && /^[A-Za-z0-9+_-]{1,50}$/.test(value);
function merchants() {
  return [
    {appId:process.env.ZALOPAY_APPID,key1:process.env.ZALOPAY_KEY1,key2:process.env.ZALOPAY_KEY2},
    {appId:process.env.ZALOPAY_PREVIOUS_APPID,key1:process.env.ZALOPAY_PREVIOUS_KEY1,key2:process.env.ZALOPAY_PREVIOUS_KEY2}
  ].filter(m=>text(m.appId)&&/^\d+$/.test(m.appId));
}
function queryMessage(value) {
  if(typeof value!=='string')return undefined;
  let result=value;
  for(const merchant of merchants())for(const key of [merchant.key1,merchant.key2])if(text(key))result=result.split(key).join('[redacted]');
  return result.replace(/\b[a-f0-9]{64}\b/gi,'[redacted]').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,300);
}
function queryDetails(appId,response,reason) {
  const d=record(response?.data)?response.data:{};
  const details={merchantAppId:appId,reason};
  if(Number.isInteger(response?.status))details.httpStatus=response.status;
  if(Number.isInteger(d.return_code))details.returnCode=d.return_code;
  if(Number.isInteger(d.sub_return_code))details.subReturnCode=d.sub_return_code;
  if(typeof d.return_message==='string')details.returnMessage=queryMessage(d.return_message);
  if(typeof d.sub_return_message==='string')details.subReturnMessage=queryMessage(d.sub_return_message);
  if(typeof d.is_processing==='boolean')details.processing=d.is_processing;
  if(Number.isSafeInteger(d.amount)&&d.amount>=0)details.amount=d.amount;
  if(Number.isSafeInteger(d.server_time)&&d.server_time>=0)details.serverTime=d.server_time;
  if(Number.isSafeInteger(d.zp_trans_id)&&d.zp_trans_id>=0 || typeof d.zp_trans_id==='string'&&/^\d{1,30}$/.test(d.zp_trans_id))details.providerTransactionId=String(d.zp_trans_id);
  return details;
}
// Số điện thoại nhập tự do: bỏ khoảng trắng, dấu chấm, gạch ngang và ngoặc trước khi dựng/so khớp app_user.
module.exports.normalizePhone = value => typeof value === 'string' ? value.replace(/[\s.()-]/g, '') : '';

module.exports.createOrder = async ({appUser,amount,description,redirectUrl,callbackPath,expireSeconds,appTransId} = {}) => {
  // Đọc cấu hình lúc gọi, không chụp secret khi require module.
  const {ZALOPAY_APPID:appId,ZALOPAY_KEY1:key,ZALOPAY_DOMAIN:domain,DOMAIN_WEBSITE:website} = process.env;
  if (![appId,key,domain,website,description,redirectUrl,callbackPath].every(text) || !/^\d+$/.test(appId) || !appUserValid(appUser) || !amountValid(amount) || !callbackPath.startsWith('/') || (expireSeconds !== undefined && !(Number.isSafeInteger(expireSeconds) && expireSeconds > 0))) return null;
  try {
    const order = {
      app_id:appId,
      app_trans_id:appTransId || `${moment().utcOffset(7).format('YYMMDD')}_${crypto.randomBytes(12).toString('hex')}`,
      app_user:appUser,
      app_time:Date.now(),
      item:JSON.stringify([{}]),
      // Mảng rỗng yêu cầu cổng liệt kê mọi phương thức được merchant hỗ trợ.
      embed_data:JSON.stringify({redirecturl:redirectUrl,preferred_payment_method:[]}),
      amount,
      description,
      bank_code:'',
      callback_url:`${config.origin('DOMAIN_CALLBACK','DOMAIN_WEBSITE')}${callbackPath}`
    };
    // Caller đặt hạn 15 phút cho cả thanh toán tour và nạp ví.
    if (expireSeconds !== undefined) order.expire_duration_seconds = expireSeconds;
    const data = [order.app_id,order.app_trans_id,order.app_user,order.amount,order.app_time,order.embed_data,order.item].join('|');
    order.mac = crypto.createHmac('sha256',key).update(data).digest('hex');
    if (!/^\d{6}_[A-Za-z0-9_-]{1,33}$/.test(order.app_trans_id)) return null;
    const response = await axios.post(`${domain.replace(/\/$/,'')}/v2/create`,null,{params:order,timeout:10000,maxRedirects:0});
    return response.data?.return_code == 1 && text(response.data.order_url) ? response.data.order_url : null;
  } catch {
    return null;
  }
};

module.exports.verifyCallback = body => {
  const invalid = {valid:false,data:null};
  if (!record(body) || typeof body.data !== 'string' || typeof body.mac !== 'string' || !/^[a-fA-F0-9]{64}$/.test(body.mac)) return invalid;
  try {
    // Giữ Merchant trước để callback của giao dịch đang chờ không mất hiệu lực khi đổi AppID.
    // Chỉ parse dữ liệu sau khi MAC khớp; AppID phải đúng với chính key đã xác minh.
    const matches=merchants().filter(m=>text(m.key2)&&crypto.timingSafeEqual(Buffer.from(body.mac,'hex'),crypto.createHmac('sha256',m.key2).update(body.data).digest()));
    if (!matches.length) return invalid;
    // Chỉ giải mã JSON sau MAC; callback Order type 1 vốn chỉ báo thanh toán thành công.
    const data = JSON.parse(body.data);
    if (!record(data) || !['string','number'].includes(typeof data.app_id) || !matches.some(m=>m.appId===String(data.app_id)) || !amountValid(data.amount) || !appUserValid(data.app_user) || typeof data.app_trans_id !== 'string' || !/^\d{6}_[A-Za-z0-9_-]{1,33}$/.test(data.app_trans_id)) return invalid;
    if (body.type !== undefined && body.type !== 1 && body.type !== '1') return invalid;
    if (data.return_code !== undefined && data.return_code !== 1 && data.return_code !== '1') return invalid;
    if (data.status !== undefined && ![1,'1','00','success','paid'].includes(data.status)) return invalid;
    if (data.success !== undefined && data.success !== true) return invalid;
    return {valid:true,data};
  } catch {
    return invalid;
  }
};

module.exports.queryTransaction = async ({reference,amount,merchantAppId} = {}) => {
  const unknown = {state:'unknown',diagnostics:{reason:'configuration-error'}};
  const merchant=merchants().find(m=>m.appId===(merchantAppId===undefined?process.env.ZALOPAY_APPID:merchantAppId));
  if(!merchant)return unknown;
  const {appId:app_id,key1:key}=merchant;
  const domain=process.env.ZALOPAY_DOMAIN;
  const numericAppId=Number(app_id);
  if (![app_id,key,domain,reference].every(text) || !amountValid(amount) || !Number.isSafeInteger(numericAppId) || numericAppId<=0) return unknown;
  try {
    const mac = crypto.createHmac('sha256',key).update([numericAppId,reference,key].join('|')).digest('hex');
    // JSON app_id phải là số. Chuỗi đọc từ .env khiến API thật trả -401 dù MAC đúng.
    const response = await axios.post(`${domain.replace(/\/$/,'')}/v2/query`,{app_id:numericAppId,app_trans_id:reference,mac},{timeout:10000,maxRedirects:0,headers:{'Content-Type':'application/json'}});
    const data=response.data,diagnostics=queryDetails(app_id,response,'provider-response');
    const result=(state,reason)=>({state,diagnostics:{...diagnostics,reason}});
    // API query dùng HTTPS đã xác thực; ZaloPay không định nghĩa MAC response cho API này.
    if (response.status!==undefined && (response.status<200 || response.status>=300))return result('unknown','http-error');
    if (!record(data)) return result('unknown','invalid-response');
    if (data.is_processing === true) return result('pending','provider-processing');
    const transactionId=diagnostics.providerTransactionId;
    if (data.return_code === 1 && data.amount === amount && transactionId && !/^0+$/.test(transactionId)) return result('paid','paid-confirmed');
    if (data.return_code === 1) return result('unknown',data.amount!==amount?'amount-mismatch':'invalid-response');
    // FAIL của API query có thể là lỗi chữ ký/tham số/hệ thống, chưa phải thất bại thanh toán.
    const paymentFailures=[-63,-217,-332,-333,-1330,-1331,-1332,-1333,-1340,-1341,-1342,-1343];
    const state=data.return_code === 2 && paymentFailures.includes(data.sub_return_code) ? 'failed' : data.return_code === 3 ? 'pending' : 'unknown';
    return result(state,state==='unknown'?'query-rejected':state==='pending'?'provider-processing':'payment-failed');
  } catch(error) {
    const diagnostics=queryDetails(app_id,error.response,'transport-error');
    diagnostics.errorCode=queryMessage(String(error.code||error.name||'REQUEST_FAILED')).slice(0,64);
    return {state:'unknown',diagnostics};
  }
};
