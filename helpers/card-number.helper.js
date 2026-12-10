const Counter=require('../models/counter.model');
const S=require('../public/assets/js/card/card-shared');
const KEY='card-pan',MAX_SEQUENCE=99999999,TYPE_DIGIT={customer:1,staff:2};
const issuerIdentification=()=>{
  const iin=process.env.CARD_IIN||'990001';
  if(!/^\d{6}$/.test(iin))throw new Error('CARD_IIN phải gồm đúng 6 chữ số.');
  return iin;
};
// Số thẻ ISO/IEC 7812: IIN(6) + loại(1) + số thứ tự(8) + Luhn(1), lưu dạng EMV cn (đệm F) thành 32 hex.
async function generateCardId(cardType,{session}={}){
  const type=TYPE_DIGIT[cardType];
  if(!type)throw new Error('Loại thẻ không hợp lệ.');
  const iin=issuerIdentification();
  const counter=await Counter.findOneAndUpdate({_id:KEY},{$inc:{seq:1}},{upsert:true,new:true,...(session?{session}:{})}).lean();
  if(counter.seq>MAX_SEQUENCE)throw new Error('Đã hết dải số thẻ.');
  const body=iin+type+String(counter.seq).padStart(8,'0');
  return S.cardIdFromPan(body+S.luhnDigit(body));
}
module.exports={generateCardId,issuerIdentification};
