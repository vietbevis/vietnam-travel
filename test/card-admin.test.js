const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
let admin;
try { admin=require('../public/admin/assets/js/card-admin'); } catch {}

test('card read checks identity around PIN and reads portrait, PIN info and balance without sync or writes',async()=>{
  const cardId='AB'.repeat(16),calls=[];
  const info={cardId,state:2,cardType:1,triesRemaining:5,mustChangePin:false};
  const client={
    openSession:async settings=>{calls.push(['open',settings]);return info;},
    askVerifyPin:async function(title,o){const p=await this.askPin(title,o);await o?.beforeVerify?.();await this.verifyPin(p);return p;},askPin:async()=>{calls.push(['ask']);return '715043';},
    assertCard:async id=>{calls.push(['identity',id]);return info;},
    verifyPin:async pin=>{assert.equal(pin,'715043');calls.push(['verify']);},
    readPhotoUrl:async()=>{calls.push(['photo']);return 'blob:chip-portrait';},
    readBalance:async()=>{calls.push(['balance']);return {balance:123000,counter:2};}
  };
  assert.deepEqual(await admin.readCardFlow(cardId,{client}),{info,photoUrl:'blob:chip-portrait',wallet:{balance:123000,counter:2}});
  assert.deepEqual(calls,[['open',{expectedCardId:cardId,sync:false}],['ask'],['identity',cardId],['verify'],['photo'],['balance'],['identity',cardId]]);
  const swapped={...client,assertCard:async()=>{throw new Error('Thẻ khác');},verifyPin:async()=>assert.fail('Wrong card must not receive PIN')};
  await assert.rejects(admin.readCardFlow(cardId,{client:swapped}),/Thẻ khác/);
  await assert.rejects(admin.readCardFlow(cardId,{client:{...client,askPin:async()=>{throw new Error('Hủy PIN');},readPhotoUrl:async()=>assert.fail('Canceled read')}}),/Hủy PIN/);
  let observed;
  await assert.rejects(admin.readCardFlow(cardId,{client:{...client,openSession:async()=>({...info,triesRemaining:0})},onInfo:value=>{observed=value;}}),/PIN.*kho[áa]/);
  assert.equal(observed.triesRemaining,0);
  const afterWrongPin={...info,triesRemaining:4};
  await assert.rejects(admin.readCardFlow(cardId,{client:{...client,
    assertCard:async()=>afterWrongPin,verifyPin:async()=>{throw new Error('Sai PIN');}
  },onInfo:value=>{observed=value;}}),/Sai PIN/);
  assert.equal(observed.triesRemaining,4);
});

test('crop photo preserves a centered 4:5 frame and compresses before accepting bytes',async()=>{
  assert.ok(admin,'card admin browser workflow must exist');
  const calls=[];
  const env={createImageBitmap:async()=>({width:1000,height:500,close(){}}),document:{createElement:()=>({getContext:()=>({drawImage:(...args)=>calls.push(args)}),toBlob:(cb,type,q)=>cb({arrayBuffer:async()=>new ArrayBuffer(q>0.4?11000:9000)})})}};
  const bytes=await admin.preparePhoto({},env);
  assert.equal(bytes.length,9000);
  assert.deepEqual(calls[0].slice(1),[300,0,400,500,0,0,160,200]);
});
test('photo compression refuses output exceeding card capacity at minimum quality',async()=>{
  assert.ok(admin,'card admin browser workflow must exist');
  await assert.rejects(admin.preparePhoto({},{createImageBitmap:async()=>({width:160,height:200,close(){}}),document:{createElement:()=>({getContext:()=>({drawImage(){}}),toBlob:cb=>cb({arrayBuffer:async()=>new ArrayBuffer(10081)})})}}),/Ảnh/);
});
test('workflow cancels a prepared issuance after ambiguous transport failure',async()=>{
  assert.ok(admin,'card admin browser workflow must exist');
  const calls=[];
  const fetch=async(url,options)=>{calls.push(url);return {ok:true,json:async()=>url.endsWith('prepare')?{code:'success',cardId:'11'.repeat(16),initApdu:'00010000',initialPin:'582046'}:{code:'success'}};};
  await assert.rejects(admin.issueFlow({photo:new Uint8Array([1])},{fetch,client:{openSession:async()=>({state:0}),transmit:async()=>{throw new Error('disconnect');}}}),/reset|cài lại/i);
  assert.deepEqual(calls,['/admin/card/issue/prepare','/admin/card/issue/cancel']);
});
test('workflow never cancels a card after finish response is lost without reporting ambiguity',async()=>{
  assert.ok(admin,'card admin browser workflow must exist');
  const calls=[];
  const fetch=async(url)=>{calls.push(url);if(url.endsWith('finish'))throw new Error('network');return {ok:true,json:async()=>url.endsWith('prepare')?{code:'success',cardId:'11'.repeat(16),initApdu:'00010000',initialPin:'582046',profileHex:'010141',profileOpId:'1',photoOpId:'2'}:{code:'success'}};};
  const client={openSession:async()=>({state:0}),transmit:async()=>[{data:'AA'.repeat(128),sw:'9000'}],verifyPin:async()=>{},writeTarget:async()=>{},runSignedOp:async()=>{}};
  await assert.rejects(admin.issueFlow({photo:new Uint8Array([1])},{fetch,client}),/kiểm tra|xác nhận/i);
  assert.equal(calls.some(url=>url.endsWith('/cancel')),false);
  assert.equal(calls.at(-1),'/admin/card/issue/status');
});
test('lost finish can recover finished issuance from server evidence without repeating INIT',async()=>{
  const cardId='11'.repeat(16);
  let init=0,statusRequest;
  const client={openSession:async()=>({state:0}),transmit:async()=>{init++;return [{data:'AA'.repeat(128),sw:'9000'}];},verifyPin:async()=>{},writeTarget:async()=>{},runSignedOp:async()=>{}};
  const fetch=async(url,options)=>{
    const ok=data=>({ok:true,json:async()=>({code:'success',...data})});
    if(url.endsWith('/prepare'))return ok({cardId,initApdu:'00010000',initialPin:'582046',profileHex:'010141',profileOpId:'1',photoOpId:'2'});
    if(url.endsWith('/finish'))throw new TypeError('response missing');
    if(url.endsWith('/status')){
      statusRequest=JSON.parse(options.body);
      return ok({state:'finished',cardId});
    }
    return ok({});
  };
  const result=await admin.issueFlow({photo:new Uint8Array([1])},{fetch,client});
  assert.equal(init,1);
  assert.match(statusRequest.requestId,/^[a-f0-9]{32}$/i);
  assert.equal(result.cardId,cardId);
});
test('replacement finish resumes the same card after step-up without reinvoking INIT or cancellation',async()=>{
  const requests=[];
  let renewed=false;
  const cardId='11'.repeat(16);
  const client={openSession:async options=>{assert.deepEqual(options,{sync:false});return{state:0};},transmit:async()=>[{data:'AA'.repeat(128),sw:'9000'}],verifyPin:async()=>{},writeTarget:async()=>{},runSignedOp:async()=>{}};
  const fetch=async(url,options)=>{
    const path=url.slice('/admin/card'.length),body=JSON.parse(options.body);
    requests.push({path,body});
    if(path==='/issue/prepare')return{ok:true,json:async()=>({code:'success',cardId,initApdu:'00010000',initialPin:'582046',profileHex:'010141',profileOpId:'1',photoOpId:'2'})};
    if(path==='/issue/finish'&&!renewed)return{ok:false,status:403,json:async()=>({code:'step-up-required'})};
    return{ok:true,json:async()=>({code:'success',emailStatus:'sent'})};
  };
  let continuation;
  await assert.rejects(admin.issueFlow({photo:new Uint8Array([1]),replaceOf:'22'.repeat(16)},{fetch,client}),error=>{
    assert.equal(error.code,'STEP_UP_REQUIRED');
    continuation=error.resumeFinish;
    return true;
  });
  renewed=true;
  assert.equal((await continuation()).cardId,cardId);
  assert.deepEqual(requests.map(request=>request.path),['/issue/prepare','/issue/init-confirm','/issue/finish','/issue/finish']);
  assert.deepEqual(requests.at(-1).body,requests.at(-2).body);
});
test('sim reset targets the selected slot and requires Agent acknowledgement',async()=>{
  assert.equal(typeof admin.resetSim,'function');
  const result=await admin.resetSim({client:{status:async()=>({mode:'sim',slot:2})},fetch:async(url,request)=>{
    assert.equal(url,'http://127.0.0.1:31999/v1/sim/reset');
    assert.deepEqual(JSON.parse(request.body),{slot:2});
    return {ok:true,json:async()=>({slot:2})};
  }});
  assert.equal(result,true);
  await assert.rejects(admin.resetSim({client:{status:async()=>({mode:'pcsc',slot:null})}}),/thẻ ảo/);
});
test('prepare response loss retries the same client request identity before INIT',async()=>{
  const identities=[];
  let attempts=0;
  const fetch=async(url,options)=>{
    if(url.endsWith('prepare')){
      identities.push(JSON.parse(options.body).requestId);
      if(attempts++===0)throw new Error('response lost after commit');
      return {ok:true,json:async()=>({code:'success',cardId:'11'.repeat(16),initApdu:'00010000',initialPin:'582046'})};
    }
    return {ok:true,json:async()=>({code:'success'})};
  };
  await assert.rejects(admin.issueFlow({photo:new Uint8Array([1])},{fetch,client:{openSession:async()=>({state:0}),transmit:async()=>{throw new Error('Agent stopped');}}}));
  assert.equal(identities.length,2);
  assert.match(identities[0],/^[a-f0-9]{32}$/i);
  assert.equal(identities[0],identities[1]);
});
test('ambiguous prepare cancels by the identity known before receiving cardId',async()=>{
  const calls=[];
  await assert.rejects(admin.issueFlow({photo:new Uint8Array([1])},{client:{openSession:async()=>({state:0})},fetch:async(url,options)=>{
    const body=JSON.parse(options.body);calls.push({url,body});
    if(url.endsWith('prepare'))throw new Error('server response unavailable');
    return {ok:true,json:async()=>({code:'success',customerId:'0123456789abcdef01234567'})};
  }}));
  assert.equal(calls.at(-1).url,'/admin/card/issue/cancel');
  assert.deepEqual(calls.at(-1).body,{requestId:calls[0].body.requestId});
});
test('a definitive duplicate-owner prepare refusal keeps the actionable server message',async()=>{
  await assert.rejects(admin.issueFlow({photo:new Uint8Array([1])},{client:{openSession:async()=>({state:0})},fetch:async url=>url.endsWith('/prepare')?{ok:false,status:409,json:async()=>({code:'error',message:'Người này đã có thẻ đang hoạt động'})}:{ok:true,json:async()=>({code:'success'})}}),/đã có thẻ/);
});

test('checkin scan reads photo profile tickets then looks up and flags tickets present on the card',async()=>{
  const calls=[],tourId='0123456789abcdef01234567',forbidden=false;
  const client={
    openSession:async s=>{calls.push(['open',s.sync]);return {state:2,cardType:1,cardId:'11'.repeat(16).toUpperCase(),...(forbidden?{requiresAuth:true}:{})};},
    askVerifyPin:async function(title,o){const p=await this.askPin(title,o);await o?.beforeVerify?.();await this.verifyPin(p);return p;},askPin:async()=>'715043',verifyPin:async()=>calls.push(['pin']),assertCard:async()=>calls.push(['identity']),
    readPhotoUrl:async()=>{calls.push(['photo']);return 'blob:x';},readProfile:async()=>({fullName:'A'}),
    readTickets:async()=>[{status:1,orderCode:'OD0000000001',tourId:tourId.toUpperCase(),departure:'20261215',pax:3},{status:2,orderCode:'OD0000000002',tourId:tourId.toUpperCase(),departure:'20261215',pax:1}]
  };
  const fetch=async(url,request)=>{calls.push([url,JSON.parse(request.body)]);return {ok:true,json:async()=>({code:'success',customer:{fullName:'A'},items:[{orderId:'o1',itemIndex:0,orderCode:'OD0000000001',departure:'20261215',pax:3,ticketStatus:'written'},{orderId:'o2',itemIndex:0,orderCode:'OD0000000002',departure:'20261215',pax:1,ticketStatus:'written'}]})};};
  const result=await admin.checkinScan({tourId},{client,fetch});
  assert.deepEqual(calls.map(c=>c[0]),['open','identity','pin','open','photo','identity','/admin/card/checkin/lookup','identity']);
  assert.equal(calls[0][1],false,'Không đồng bộ trước khi khách nhập PIN');
  assert.notEqual(calls[3][1],false,'scan vẫn đồng bộ theo spec A9 sau PIN');
  assert.equal(result.syncNotice,undefined);
  assert.deepEqual(result.items.map(i=>i.onCard),[true,false]);
  await assert.rejects(admin.checkinScan({tourId:'x'},{client,fetch}),/tour/);
  await assert.rejects(admin.checkinScan({tourId},{client:{...client,openSession:async()=>({state:2,cardType:2})},fetch}),/thẻ khách/);
});
test('checkin use posts then runs the signed op against the admin op endpoints and rejects an unconfirmed card',async()=>{
  const seen=[];
  const fetch=async(url)=>{seen.push(url);return {ok:true,json:async()=>({code:'success',opId:'ab'.repeat(12)})};};
  const client={runSignedOp:async a=>{seen.push(a);return {ok:true};}};
  await admin.checkinUse({cardId:'11'.repeat(16),orderId:'0123456789abcdef01234567',itemIndex:0},{client,fetch});
  assert.equal(seen[0],'/admin/card/checkin/use');
  assert.deepEqual(seen[1],{
    opId:'ab'.repeat(12),signUrl:'/admin/card/op/sign',confirmUrl:'/admin/card/op/confirm',
    expectedCardId:'11'.repeat(16),retryConfirmation:true
  });
  await assert.rejects(admin.checkinUse({cardId:'11'.repeat(16),orderId:'0123456789abcdef01234567',itemIndex:0},{client:{runSignedOp:async()=>({ok:false,message:'Thẻ báo lỗi'})},fetch}),/Thẻ báo lỗi/);
});
test('checkin scan keeps going and shows a notice when sync stops at a step the admin may not sign',async()=>{
  const tourId='0123456789abcdef01234567';
  const client={openSession:async()=>({state:2,cardType:1,cardId:'11'.repeat(16).toUpperCase(),requiresAuth:true}),askVerifyPin:async function(title,o){const p=await this.askPin(title,o);await o?.beforeVerify?.();await this.verifyPin(p);return p;},askPin:async()=>'715043',verifyPin:async()=>{},assertCard:async()=>{},readPhotoUrl:async()=>'blob:x',readProfile:async()=>({}),readTickets:async()=>[]};
  const fetch=async()=>({ok:true,json:async()=>({code:'success',customer:{},items:[]})});
  const result=await admin.checkinScan({tourId},{client,fetch});
  assert.match(result.syncNotice,/đồng bộ ở quầy/);
});

test('checkin avoids sync and PIN submission if the PIN modal was canceled or the card changed',async()=>{
  const calls=[];
  const client={
    openSession:async settings=>{calls.push(settings);return {state:2,cardType:1,cardId:'11'.repeat(16)};},
    askVerifyPin:async function(title,o){const p=await this.askPin(title,o);await o?.beforeVerify?.();await this.verifyPin(p);return p;},
    verifyPin:async()=>assert.fail('PIN must not go to another card'),
    assertCard:async()=>{throw new Error('Thẻ khác');}
  };
  const tourId='0123456789abcdef01234567';
  await assert.rejects(admin.checkinScan({tourId},{client:{...client,askPin:async()=>{throw new Error('Hủy PIN');}}}),/Hủy PIN/);
  await assert.rejects(admin.checkinScan({tourId},{client:{...client,askPin:async()=>'715043'}}),/Thẻ khác/);
  assert.deepEqual(calls,[{sync:false},{sync:false}]);
});
