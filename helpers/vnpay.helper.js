const crypto = require('node:crypto');
const moment = require('moment');
const qs = require('qs');
const sortHelper = require('./sort.helper');
const axios = require('axios').default;
const config = require('./payment-config.helper');

const text = value => typeof value === 'string' && value.trim().length > 0;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value));
const serialize = params => qs.stringify(sortHelper.sortObject(params),{encode:false});

module.exports.buildPaymentUrl = ({txnRef,amount,orderInfo,returnPath,ipAddr,expireMinutes,createDate} = {}) => {
  const {VNPAY_CODE:code,VNPAY_SECRET:secret,VNPAY_URL:url,DOMAIN_WEBSITE:website} = process.env;
  if (![code,secret,url,website,txnRef,orderInfo,returnPath,ipAddr].every(text) || !returnPath.startsWith('/') || !Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(amount*100) || (expireMinutes !== undefined && !(Number.isSafeInteger(expireMinutes) && expireMinutes > 0))) throw new Error('Cấu hình hoặc dữ liệu VNPay không hợp lệ.');
  // Lưu đúng vnp_CreateDate GMT+7 để QueryDr dùng cùng ngày giao dịch.
  const now = createDate ? moment.utc(createDate,'YYYYMMDDHHmmss',true) : moment().utcOffset(7);
  if (!now.isValid()) throw new Error('Invalid payment date.');
  const params = {
    vnp_Version:'2.1.0',vnp_Command:'pay',vnp_TmnCode:code,vnp_Locale:'vn',vnp_CurrCode:'VND',
    vnp_TxnRef:txnRef,vnp_OrderInfo:orderInfo,vnp_OrderType:'other',vnp_Amount:amount*100,
    vnp_ReturnUrl:`${config.origin('DOMAIN_WEBSITE')}${returnPath}`,vnp_IpAddr:ipAddr,vnp_CreateDate:now.format('YYYYMMDDHHmmss')
  };
  if (expireMinutes !== undefined) params.vnp_ExpireDate = now.clone().add(expireMinutes,'minutes').format('YYYYMMDDHHmmss');
  const signed = serialize(params);
  const hash = crypto.createHmac('sha512',secret).update(signed,'utf8').digest('hex');
  return `${url}?${signed}&vnp_SecureHash=${hash}`;
};

module.exports.queryTransaction = async ({reference,amount,createDate} = {}) => {
  const unknown = {state:'unknown'};
  const {VNPAY_CODE:code,VNPAY_SECRET:secret} = process.env;
  if (![code,secret,reference,createDate].every(text) || !/^\d{14}$/.test(createDate) || !Number.isSafeInteger(amount) || amount <= 0) return unknown;
  try {
    // Cùng môi trường với URL pay; merchant có thể ghi đè endpoint do VNPay cấp.
    const endpoint = process.env.VNPAY_QUERY_URL || new URL('/merchant_webapi/api/transaction', process.env.VNPAY_URL).href;
    const p = {vnp_RequestId:crypto.randomBytes(16).toString('hex'),vnp_Version:'2.1.0',vnp_Command:'querydr',vnp_TmnCode:code,
      vnp_TxnRef:reference,vnp_TransactionDate:createDate,vnp_CreateDate:moment().utcOffset(7).format('YYYYMMDDHHmmss'),
      vnp_IpAddr:'127.0.0.1',vnp_OrderInfo:'Query payment ' + reference};
    const input = ['vnp_RequestId','vnp_Version','vnp_Command','vnp_TmnCode','vnp_TxnRef','vnp_TransactionDate','vnp_CreateDate','vnp_IpAddr','vnp_OrderInfo'];
    p.vnp_SecureHash = crypto.createHmac('sha512',secret).update(input.map(k=>p[k]).join('|')).digest('hex');
    const {data:d} = await axios.post(endpoint,p,{timeout:10000,maxRedirects:0});
    const output = ['vnp_ResponseId','vnp_Command','vnp_ResponseCode','vnp_Message','vnp_TmnCode','vnp_TxnRef','vnp_Amount','vnp_BankCode','vnp_PayDate','vnp_TransactionNo','vnp_TransactionType','vnp_TransactionStatus','vnp_OrderInfo','vnp_PromotionCode','vnp_PromotionAmount'];
    if (!record(d) || typeof d.vnp_SecureHash !== 'string' || !/^[a-fA-F0-9]{128}$/.test(d.vnp_SecureHash) || output.some(k=>d[k] !== undefined && typeof d[k] !== 'string')) return unknown;
    const expected = crypto.createHmac('sha512',secret).update(output.map(k=>d[k] || '').join('|')).digest();
    if (!crypto.timingSafeEqual(Buffer.from(d.vnp_SecureHash,'hex'),expected) || d.vnp_Command !== 'querydr' || d.vnp_TmnCode !== code || d.vnp_TxnRef !== reference || d.vnp_ResponseCode !== '00' || d.vnp_TransactionType !== '01' || d.vnp_Amount !== String(amount*100)) return unknown;
    return {state:d.vnp_TransactionStatus === '00' ? 'paid' : ['01','05','06'].includes(d.vnp_TransactionStatus) ? 'pending' : d.vnp_TransactionStatus === '02' ? 'failed' : 'unknown'};
  } catch { return unknown; }
};

module.exports.verifyReturn = query => {
  const invalid = {valid:false,txnRef:null,success:false};
  const secret = process.env.VNPAY_SECRET;
  if (!text(secret) || !record(query) || typeof query.vnp_SecureHash !== 'string' || !/^[a-fA-F0-9]{128}$/.test(query.vnp_SecureHash)) return invalid;
  // Từ chối mảng/object do query trùng tham số; không stringify hoặc ép kiểu chúng.
  if (Object.entries(query).some(([key,value])=> !/^vnp_[A-Za-z0-9_]+$/.test(key) || typeof value !== 'string')) return invalid;
  const params = {...query};
  delete params.vnp_SecureHash;
  delete params.vnp_SecureHashType;
  try {
    const expected = crypto.createHmac('sha512',secret).update(serialize(params),'utf8').digest();
    if (!crypto.timingSafeEqual(Buffer.from(query.vnp_SecureHash,'hex'),expected) || !text(params.vnp_TxnRef)) return invalid;
    return {valid:true,txnRef:params.vnp_TxnRef,success:params.vnp_ResponseCode === '00' && params.vnp_TransactionStatus === '00'};
  } catch {
    return invalid;
  }
};
