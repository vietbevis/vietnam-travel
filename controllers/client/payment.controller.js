const gateway = require('../../helpers/gateway-payment.helper');
module.exports.vnpIpn = async (req,res) => {
  res.set('Cache-Control','no-store');
  try {
    const result=await gateway.vnpIpn(req.query,req);
    if(!['00','02'].includes(result.RspCode))await rejection(req,'vnpay',result.RspCode);
    return res.json(result);
  }
  catch {return res.json({RspCode:'99',Message:'Processing failed; retry'});}
};
module.exports.zalo = purpose => async (req,res) => {
  res.set('Cache-Control','no-store');
  try {
    const result=await gateway.zaloCallback(req.body,req,purpose);
    if(purpose==='topup' && result.return_code!==1)await rejection(req,'zalopay',String(result.return_code));
    return res.json(result);
  }
  catch {return res.json({return_code:0,return_message:'processing failed'});}
};
async function rejection(req,source,reason) {
  await require('../../helpers/card-log.helper').write({action:'card-topup-callback',actorType:'system',result:'fail',detail:{source,reason},req});
}
