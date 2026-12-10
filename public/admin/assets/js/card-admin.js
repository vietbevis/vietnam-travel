(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(root,require('../../../assets/js/card/card-shared'));
  else {root.CardAdmin=factory(root,root.CardShared);root.addEventListener('DOMContentLoaded',()=>root.CardAdmin.bind());}
}(typeof window!=='undefined'?window:globalThis,function(root,S){
  'use strict';
  async function preparePhoto(file,environment=root){
    let image;
    try{
      image=await environment.createImageBitmap(file);
      if(!image.width||!image.height)throw new Error('Ảnh không hợp lệ.');
      const canvas=environment.document.createElement('canvas');canvas.width=160;canvas.height=200;
      const width=Math.min(image.width,image.height*0.8),height=width/0.8;
      canvas.getContext('2d').drawImage(image,(image.width-width)/2,(image.height-height)/2,width,height,0,0,160,200);
      for(let quality=8;quality>=3;quality--){
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality/10));
        if(!blob)throw new Error('Ảnh không thể chuyển sang JPEG.');
        const bytes=new Uint8Array(await blob.arrayBuffer());
        if(bytes.length&&bytes.length<=10080)return bytes;
      }
      throw new Error('Ảnh vẫn quá 10 080 byte; hãy chọn ảnh khác.');
    }catch(error){if(error.message?.startsWith('Ảnh'))throw error;throw new Error('Ảnh không thể đọc; hãy chọn ảnh khác.');}
    finally{if(image?.close)image.close();}
  }
  // Bảng thông báo tiếng Việt cho mọi errorCode server / card-client / card-shared có thể trả về.
  const ERROR_MESSAGES={
    PROFILE_CHANGED:'Hồ sơ đã thay đổi. Hãy tải lại trang trước khi ghi.',
    PIN_CANCELLED:'Đã hủy nhập PIN; thao tác chưa được thực hiện.',PIN_BUSY:'Đang có hộp nhập PIN khác mở. Hãy hoàn tất hoặc đóng hộp đó rồi thử lại.',PIN_FORMAT:'PIN phải gồm đúng 6 chữ số.',PIN_MODAL_UNAVAILABLE:'Không mở được hộp nhập PIN. Hãy tải lại trang rồi thử lại.',
    PROOF_INVALID:'Bằng chứng trạng thái thẻ không hợp lệ hoặc đã hết hạn. Hãy cắm lại thẻ và đồng bộ lại.',INVALID_CARD_ID:'Mã thẻ không hợp lệ.',
    SAME_PIN:'PIN mới phải khác PIN hiện tại.',
    WEAK_PIN:'PIN quá yếu (không dùng 6 số giống nhau, dãy số liên tiếp hoặc ngày sinh DDMMYY). Vui lòng nhập mã khác.',INVALID_PIN:'PIN không hợp lệ. PIN phải gồm đúng 6 chữ số.',
    AUTH_REQUIRED:'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',CARD_AUTH_INVALID:'Không thể xác thực thẻ. Hãy kiểm tra thẻ trong đầu đọc và thử lại.',
    OP_FORBIDDEN:'Bạn không có quyền thực hiện thao tác này, hoặc thẻ đang cắm không phải thẻ của tài khoản hiện tại.',OP_STATE:'Thao tác đã hết hạn hoặc đã thay đổi trạng thái. Hãy tải lại trang và thử lại.',OP_NOT_FOUND:'Không tìm thấy thao tác thẻ này (có thể đã hết hạn). Hãy bắt đầu lại.',
    STEP_UP_REQUIRED:'Cần xác thực lại bằng thẻ nhân viên của tài khoản hiện tại.',
    STAFF_CARD_REQUIRED:'Tài khoản của bạn chưa có thẻ nhân viên đang hoạt động. Hãy phát hành thẻ nhân viên cho tài khoản này (Phát hành thẻ → Nhân viên) rồi đăng nhập lại bằng thẻ.',
    STAFF_CARD_CHANGED:'Phiên đăng nhập gắn với thẻ nhân viên khác thẻ đang hoạt động (có thể thẻ đã được thay). Hãy đăng xuất và đăng nhập lại bằng thẻ nhân viên mới.',
    STAFF_CARD_MISMATCH:'Thẻ đang cắm không phải thẻ nhân viên của phiên đăng nhập này. Hãy cắm đúng thẻ đã dùng để đăng nhập, hoặc đăng nhập lại bằng thẻ này.',
    RATE_LIMITED:'Bạn thao tác quá nhanh. Hãy đợi giây lát rồi thử lại.',
    CARD_RELOGIN_REQUIRED:'Tài khoản đã được yêu cầu đăng nhập bằng thẻ nhân viên. Vui lòng đăng nhập lại bằng mật khẩu và thẻ.',
    CARD_NOT_FOUND:'Không tìm thấy thẻ này trên hệ thống.',CARD_STATE:'Trạng thái thẻ hiện không cho phép thao tác này.',CURRENT_CARD:'Đây không phải thẻ hiện hành của chủ thẻ. Hãy dùng thẻ mới nhất.',OWNER_STATE:'Chủ thẻ hiện không ở trạng thái cho phép thao tác này.',
    INVALID_INPUT:'Dữ liệu nhập không hợp lệ. Hãy kiểm tra lại các trường rồi thử lại.',INVALID_BODY:'Dữ liệu gửi lên không hợp lệ.',INVALID_AMOUNT:'Số tiền không hợp lệ.',INVALID_PHOTO:'Ảnh không hợp lệ. Hãy chọn ảnh khác.',PHOTO_UPLOAD:'Không tải được ảnh lên. Hãy chọn ảnh khác và thử lại.',PROFILE_TOO_LARGE:'Hồ sơ quá lớn để ghi vào thẻ. Hãy rút gọn thông tin.',INVALID_PROFILE:'Hồ sơ thẻ không hợp lệ.',INVALID_PROFILE_TLV:'Hồ sơ trên thẻ bị lỗi định dạng.',INVALID_REPLACEMENT:'Yêu cầu cấp lại thẻ không hợp lệ hoặc đã khác với yêu cầu trước đó.',INVALID_TARGET:'Vùng dữ liệu thẻ không hợp lệ.',INVALID_CARD_TYPE:'Loại thẻ không đúng. Hãy cắm đúng loại thẻ.',INVALID_OP_ID:'Mã thao tác không hợp lệ.',INVALID_INIT:'Dữ liệu khởi tạo thẻ không hợp lệ.',INVALID_PAYLOAD:'Dữ liệu thao tác không hợp lệ.',INVALID_AUTH_PURPOSE:'Mục đích xác thực không hợp lệ.',INVALID_ORDER_CODE:'Mã đơn hàng không hợp lệ.',INVALID_DEPARTURE_DATE:'Ngày khởi hành không hợp lệ.',INVALID_ESCROW_KEY:'Khóa ký quỹ không hợp lệ. Hãy liên hệ quản trị.',INVALID_SERVER_KEY:'Khóa máy chủ thẻ không hợp lệ. Hãy liên hệ quản trị.',CARD_SERVER_KEY_PATH_REQUIRED:'Máy chủ chưa cấu hình khóa thẻ. Hãy liên hệ quản trị.',
    INVALID_APDU:'Lệnh gửi thẻ không hợp lệ.',INVALID_APDU_DATA:'Dữ liệu lệnh gửi thẻ không hợp lệ.',INVALID_APDU_HEADER:'Tiêu đề lệnh gửi thẻ không hợp lệ.',INVALID_BYTE:'Dữ liệu thẻ không hợp lệ.',INVALID_BYTES:'Dữ liệu thẻ không hợp lệ.',INVALID_HEX:'Dữ liệu thẻ không hợp lệ.',INVALID_HEX_LENGTH:'Độ dài dữ liệu thẻ không hợp lệ.',INVALID_RANDOM_LENGTH:'Độ dài dữ liệu ngẫu nhiên không hợp lệ.',INVALID_UINT32:'Dữ liệu thẻ không hợp lệ.',TARGET_LENGTH:'Độ dài dữ liệu thẻ không hợp lệ.',
    TOPUP_LIMIT:'Khoản nạp vượt hạn mức cho phép (tối đa 20.000.000 VNĐ mỗi lần và mỗi nhân viên mỗi ngày; số dư thẻ tối đa 50.000.000 VNĐ).',INSUFFICIENT_BALANCE:'Số dư ví khả dụng không đủ cho giao dịch này.',
    REQUEST_MISMATCH:'Yêu cầu trùng mã nhưng khác nội dung. Hãy tải lại trang và tạo yêu cầu mới.',REQUEST_TIMEOUT:'Yêu cầu quá thời gian. Hãy kiểm tra kết nối rồi thử lại; nếu đang thu tiền, hãy đối chiếu giao dịch, không thu lần nữa.',
    ISSUE_CLOSED:'Yêu cầu phát hành đã đóng. Hãy bắt đầu phát hành mới.',ISSUE_EXPIRED:'Yêu cầu phát hành đã hết hạn. Hãy bắt đầu phát hành mới.',ISSUE_INCOMPLETE:'Phát hành chưa hoàn tất. Hãy kiểm tra trạng thái thẻ trước khi thử lại.',ISSUE_PREPARING:'Yêu cầu phát hành đang được chuẩn bị. Vui lòng đợi giây lát rồi thử lại.',ISSUE_STARTED:'Yêu cầu phát hành đã bắt đầu ghi thẻ. Hãy kiểm tra trạng thái thẻ trước khi thử lại.',
    ISSUE_NOT_FOUND:'Không tìm thấy yêu cầu phát hành của phiên này.',
    CUSTOMER_EMAIL_EXISTS:'Email đã thuộc hồ sơ khách hàng. Hãy chọn khách có sẵn.',
    CUSTOMER_VERIFICATION_REQUIRED:'Hồ sơ vãng lai cần xác minh đăng ký thành viên trước khi phát hành thẻ.',
    REPLACEMENT_DEFERRED:'Việc cấp lại thẻ đang chờ xử lý. Hãy hoàn tất từ thẻ nguồn.',REFUND_REQUIRED:'Thẻ còn số dư; cần xác nhận đã hoàn tiền cho khách trước khi thu hồi.',RECONCILIATION_REQUIRED:'Cần đối soát giao dịch trước khi tiếp tục. Không thu tiền lại.',SYNC_LOOP:'Đồng bộ thẻ lặp quá nhiều lần. Hãy rút thẻ, cắm lại và thử lại.',
    CHECKIN:'Không thể check-in cho vé này.',CHECKIN_WINDOW:'Chưa đến hoặc đã quá thời gian check-in của tour này.',ITEM_NOT_FOUND:'Không tìm thấy vé trong đơn hàng.',ORDER_STATE:'Trạng thái đơn hàng không cho phép thao tác này.',TICKET_GONE:'Vé không còn hiệu lực.',TICKET_NOT_WRITTEN:'Vé chưa được ghi lên thẻ. Hãy để khách đăng nhập để đồng bộ trước.',TICKET_USED:'Vé đã được sử dụng.',
    AGENT_HTTP:'Card Agent chưa sẵn sàng hoặc khe đọc không có thẻ.',AGENT_RESPONSE:'Card Agent trả về dữ liệu không hợp lệ. Hãy kiểm tra Card Agent.',AGENT_URL:'Địa chỉ Card Agent không hợp lệ.',CARD_RESPONSE:'Không đọc được thẻ. Hãy kiểm tra thẻ trong khe đọc.',
    SERVER_HTTP:'Máy chủ từ chối yêu cầu. Hãy thử lại sau.',SERVER_REJECTED:'Máy chủ từ chối thao tác thẻ. Hãy thử lại hoặc liên hệ quản trị.',SERVER_RESPONSE:'Máy chủ trả về dữ liệu không hợp lệ. Hãy thử lại sau.',SERVER_UNAVAILABLE:'Không kết nối được máy chủ. Hãy kiểm tra mạng và thử lại.',SERVER_URL:'Địa chỉ máy chủ không hợp lệ.',
    CLIENT_STALE:'Trang đã thay đổi. Hãy tải lại trang và thử lại.',CLIENT_SUSPENDED:'Trang đã tạm dừng. Hãy tải lại trang và thử lại.',CLIENT_DISPOSED:'Trang đã đóng. Hãy tải lại trang và thử lại.',INTERNAL:'Máy chủ gặp lỗi nội bộ. Hãy thử lại sau.'
  };
  const GENERIC_ERROR='Không thể hoàn tất thao tác thẻ. Hãy kiểm tra Card Agent, thẻ trong đầu đọc rồi thử lại.';
  const VIET=/[À-ỹ]/;
  // Luôn trả về thông báo tiếng Việt; không bao giờ trả mã lỗi thô.
  function errorMessage(error,fallback){
    if(error==null)return fallback||GENERIC_ERROR;
    if(error.sw)return S.swMessage(error.sw);
    const code=typeof error.code==='string'?error.code:'',text=typeof error.message==='string'?error.message:'';
    // Thông báo tiếng Việt đã có (từ server hoặc client) thì giữ nguyên.
    if(text&&text!==code&&VIET.test(text))return text;
    if(code&&ERROR_MESSAGES[code])return ERROR_MESSAGES[code];
    if(text&&ERROR_MESSAGES[text])return ERROR_MESSAGES[text];
    if(error.name==='AbortError')return 'Yêu cầu đã bị hủy hoặc quá thời gian. Hãy kiểm tra kết nối rồi thử lại.';
    if(error instanceof TypeError)return 'Không thể kết nối. Hãy kiểm tra mạng và Card Agent rồi thử lại.';
    const raw=code||(/^[A-Z][A-Z0-9_]{2,}$/.test(text)?text:'');
    if(raw)return (fallback||GENERIC_ERROR)+' ('+raw+')';
    return text&&VIET.test(text)?text:(fallback||GENERIC_ERROR);
  }
  function base64(bytes){let value='';for(const byte of bytes)value+=String.fromCharCode(byte);return root.btoa(value);}
  async function issueFlow(formData,options={}){
    const client=options.client||root.cardClient;
    const fetcher=options.fetch||root.fetch.bind(root),base=options.base||'/admin/card';
    const requestId=formData.requestId||root.crypto.randomUUID().replace(/-/g,'');
    let prepared,finishStarted=false,prepareSent=false;
    async function post(path,body,cleanup=false){
      const controller=new AbortController();
      const signal=cleanup?undefined:options.signal;
      const abort=()=>controller.abort();if(signal?.aborted)controller.abort();signal?.addEventListener('abort',abort,{once:true});
      const timeout=setTimeout(abort,15000);
      try{
        const response=await fetcher(base+path,{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
        const json=await response.json();
        if(!response.ok||json.code!=='success'){const error=new Error(json.message||'Yêu cầu phát hành bị từ chối.');error.status=response.status;error.code=json.code==='step-up-required'?'STEP_UP_REQUIRED':json.errorCode;throw error;}
        return json;
      }finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort);controller.abort();}
    }
    try{
      const session=await client.openSession({sync:false});
      if(session.state!==S.STATE.CREATED)throw new Error('Thẻ phải ở trạng thái CREATED trước khi phát hành.');
      const photo=formData.photo instanceof Uint8Array?formData.photo:await preparePhoto(formData.photo);
      const {photo:discard,...body}=formData;
      const payload={...body,requestId,photoBase64:base64(photo)};
      prepareSent=true;
      try{prepared=await post('/issue/prepare',payload);}
      catch(error){if(error.status||options.signal?.aborted)throw error;prepared=await post('/issue/prepare',payload);}
      const [init]=await client.transmit([prepared.initApdu]);
      await post('/issue/init-confirm',{cardId:prepared.cardId,response:init.data,sw:init.sw});
      await client.verifyPin(prepared.initialPin);
      await client.writeTarget(1,S.fromHex(prepared.profileHex));
      await client.runSignedOp({opId:prepared.profileOpId,signUrl:base+'/op/sign',confirmUrl:base+'/op/confirm',expectedCardId:prepared.cardId,retryConfirmation:true});
      await client.writeTarget(2,photo);
      await client.runSignedOp({opId:prepared.photoOpId,signUrl:base+'/op/sign',confirmUrl:base+'/op/confirm',expectedCardId:prepared.cardId,retryConfirmation:true});
      finishStarted=true;
      options.onFinishStart?.(requestId);
      const cardId=prepared.cardId;
      let initialPin=prepared.initialPin;
      const finish=async()=>{
        let finished;
        try{finished=await post('/issue/finish',{cardId});}
        catch(error){if(error.status)throw error;finished=await post('/issue/finish',{cardId});}
        const result={cardId,initialPin,emailStatus:finished.emailStatus,reloginRequired:finished.reloginRequired===true};
        initialPin='';
        return result;
      };
      try{return await finish();}
      catch(error){
        if(error.code==='STEP_UP_REQUIRED'&&formData.replaceOf){
          // INIT, hồ sơ và ảnh đã được xác nhận. Chỉ tiếp tục finish cùng thẻ sau Step-up, không hủy hoặc phát hành lại.
          error.resumeFinish=finish;
          error.clearFinish=()=>{initialPin='';};
          throw error;
        }
        if(error.code!=='CARD_RELOGIN_REQUIRED'&&!options.signal?.aborted){
          const inquiry=await post('/issue/status',{requestId}).catch(()=>null);
          if(inquiry?.state==='finished'&&inquiry.cardId===cardId)
            return {cardId,initialPin,emailStatus:'already-claimed'};
        }
        initialPin='';
        throw error;
      }
    }catch(error){
      if(error.code==='STEP_UP_REQUIRED')throw error;
      if(finishStarted){
        if(error.code==='CARD_RELOGIN_REQUIRED')throw error;
        const pending=new Error('Chưa xác nhận được kết quả phát hành. Hãy kiểm tra yêu cầu đang dở.');
        pending.pendingFinishId=requestId;
        throw pending;
      }
      if(prepareSent){
        let cancelled;
        try{cancelled=await post('/issue/cancel',{requestId},true);}
        catch{const pending=new Error('Phát hành bị gián đoạn; chưa xác nhận được việc hủy trên server. Hãy thử lại để đối chiếu yêu cầu trước khi bắt đầu phát hành mới.');pending.pendingRequestId=requestId;throw pending;}
        const failure=new Error(!prepared?(error.status?errorMessage(error):'Đã hủy yêu cầu chuẩn bị chưa rõ kết quả; thẻ chưa được gửi INIT. Có thể thử lại với cùng khách hàng.'):'Phát hành chưa hoàn tất và đã hủy trên server. Hãy cài lại applet trên thẻ thật hoặc reset thẻ ảo trước khi thử lại.');
        failure.recoveryCustomerId=cancelled.customerId;throw failure;
      }
      throw error;
    }finally{if(prepared){prepared.initialPin='';prepared.initApdu='';}}
  }
  async function resetSim(options={}){
    const info=await (options.client||root.cardClient).status();
    if(info?.mode!=='sim'||!Number.isInteger(info.slot)||info.slot<0||info.slot>3)throw new Error('Chỉ reset được thẻ ảo.');
    const url=new URL(options.agentUrl||root.CARD_AGENT_URL||'http://127.0.0.1:31999');
    if(!['http:','https:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('Cấu hình Agent không hợp lệ.');
    const response=await (options.fetch||root.fetch.bind(root))(url.origin+'/v1/sim/reset',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({slot:info.slot})}),json=await response.json();
    if(!response.ok||json.slot!==info.slot)throw new Error('Agent chưa xác nhận reset.');
    return true;
  }
  async function statusFlow(body,options={}){
    const client=options.client||root.cardClient,fetcher=options.fetch||root.fetch.bind(root),base=options.base||'/admin/card';
    // Chụp payload một lần để yêu cầu gửi lại không thay đổi ý định ban đầu.
    const payload=JSON.stringify(body);
    async function send(){
      const controller=new AbortController(),signal=options.signal;
      const abort=()=>controller.abort();if(signal?.aborted)controller.abort();signal?.addEventListener('abort',abort,{once:true});
      const timeout=setTimeout(abort,15000);
      try{
        const response=await fetcher(base+'/status',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json'},body:payload,signal:controller.signal});
        const result=await response.json();
        if(controller.signal.aborted)throw new Error('Yêu cầu đã bị hủy. Hãy kiểm tra trạng thái thẻ trước khi thử lại.');
        return {response,result};
      }finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort);controller.abort();}
    }
    let output=await send();
    if(output.result.code==='step-up-required'){
      options.onStepUp?.();
      const info=await client.openSession();
      if(info.state!==S.STATE.ACTIVE||info.cardType!==2)throw new Error('Hãy cắm thẻ nhân viên đang hoạt động của tài khoản hiện tại để xác thực lại.');
      let pin;
      try{pin=await client.askPin('Nhập PIN thẻ nhân viên để xác thực thao tác');await client.verifyPin(pin);}finally{pin='';}
      const proof=await client.authenticate({challengeUrl:base+'/step-up/challenge',verifyUrl:base+'/step-up/verify'});
      if(proof.code!=='success')throw new Error('Không thể xác thực thẻ nhân viên.');
      if(options.signal?.aborted)throw new Error('Yêu cầu đã bị hủy.');
      output=await send();
    }
    if(!output.response.ok||output.result.code!=='success')throw new Error(output.result.message||'Không thể cập nhật trạng thái thẻ.');
    return output.result;
  }
  async function operationPost(path,body,options={},requestId){
    const controller=new AbortController(),signal=options.signal,abort=()=>controller.abort();
    if(signal?.aborted)controller.abort();signal?.addEventListener('abort',abort,{once:true});
    let timeout;
    try{
      return await Promise.race([(async()=>{
        if(controller.signal.aborted)throw new Error('Yêu cầu đã bị hủy.');
        const response=await (options.fetch||root.fetch.bind(root))((options.base||'/admin/card')+path,{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json',...(requestId?{'Idempotency-Key':requestId}:{})},body:JSON.stringify(body),signal:controller.signal});
        const result=await response.json();
        if(controller.signal.aborted)throw new Error('Yêu cầu đã bị hủy; cần đối chiếu kết quả trên server.');
        if(result.code==='step-up-required'){
          const error=new Error('Cần xác thực lại thẻ nhân viên.');error.code='STEP_UP_REQUIRED';error.status=response.status;throw error;
        }
        if(!response.ok||result.code!=='success'){const error=new Error(result.message||'Yêu cầu thẻ bị từ chối.');error.status=response.status;if(typeof result.errorCode==='string')error.code=result.errorCode;throw error;}
        return result;
      })(),new Promise((resolve,reject)=>{timeout=setTimeout(()=>{abort();reject(new Error(options.timeoutMessage || 'Hết thời gian chờ; hãy đối chiếu cùng yêu cầu, không thu tiền lần nữa.'));},15000);})]);
    }finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort);controller.abort();}
  }
  async function renewOperationStepUp(client,options){
    await authenticateStaff(client,options);
    const error=new Error('Đã xác thực nhân viên. Hãy cắm lại đúng thẻ đang xem rồi bấm lại thao tác; giữ nguyên yêu cầu tiền mặt cũ nếu có.');error.code='SWITCH_TARGET_CARD';throw error;
  }
  async function authenticateStaff(client,options){
    await options.onStepUp?.();
    const base=options.base||'/admin/card',info=await client.openSession({sync:false});
    if(info.state!==S.STATE.ACTIVE||info.cardType!==2)throw new Error('Hãy cắm thẻ nhân viên đang hoạt động của tài khoản hiện tại để xác thực lại.');
    let pin;try{pin=await client.askPin('Nhập PIN thẻ nhân viên để xác thực thao tác');await client.verifyPin(pin);}finally{pin='';}
    const proof=await client.authenticate({challengeUrl:base+'/step-up/challenge',verifyUrl:base+'/step-up/verify'});
    if(proof.code!=='success')throw new Error('Không thể xác thực thẻ nhân viên.');
  }
  async function replaceFlow(body,options={}){
    const payload={cardId:body.cardId,reason:body.reason};
    try{return await operationPost('/replace',payload,options);}
    catch(error){if(error.code!=='STEP_UP_REQUIRED')throw error;await authenticateStaff(options.client||root.cardClient,options);return operationPost('/replace',payload,options);}
  }
  const confirmAction=(title,message,confirmText)=>root.confirmTravelAction?.({title,message,confirmText})??Promise.resolve(false);
  async function profileFlow(body,options={}){
    const client=options.client||root.cardClient,base=options.base||'/admin/card';
    const card=await client.openSession({expectedCardId:body.cardId,sync:false});
    if(card.state!==S.STATE.ACTIVE||card.cardType!==1||card.cardId!==body.cardId.toUpperCase())throw new Error('Hãy cắm đúng thẻ khách đang hoạt động.');
    let pin;try{pin=await client.askPin('Khách nhập PIN để sửa hồ sơ / ảnh');await client.verifyPin(pin);}finally{pin='';}
    const bytes=body.photo?(body.photo instanceof Uint8Array?body.photo:await preparePhoto(body.photo)):undefined;
    const prepared=await operationPost('/profile/build',{cardId:body.cardId,...(body.fields?{fields:body.fields}:{}),...(bytes?{photoBase64:base64(bytes)}:{})},options);
    const result={profile:'not-requested',photo:'not-requested'};
    for(const [key,target,id,data]of [['profile',1,prepared.profileOpId,prepared.profileHex&&S.fromHex(prepared.profileHex)],['photo',2,prepared.photoOpId,bytes]]){
      if(!id)continue;
      try{await client.writeTarget(target,data);const confirmed=await client.runSignedOp({opId:id,signUrl:base+'/op/sign',confirmUrl:base+'/op/confirm',expectedCardId:body.cardId,retryConfirmation:true});result[key]=confirmed.ok?'done':'failed';}
      catch(error){result[key]='unknown';result[key+'Message']=errorMessage(error);}
    }
    return result;
  }
  async function readCardFlow(cardId,options={}) {
    const client=options.client||root.cardClient;
    options.signal?.throwIfAborted();
    const info=await client.openSession({expectedCardId:cardId,sync:false});
    if(info.state===S.STATE.LOCKED&&info.cardType===1&&info.cardId===cardId.toUpperCase())throw new Error(S.lockMessage(info));
    if(info.cardId!==cardId.toUpperCase()||info.state!==S.STATE.ACTIVE||info.cardType!==1)
      throw new Error('Hãy cắm đúng thẻ khách hàng đang hoạt động.');
    options.signal?.throwIfAborted();
    options.onInfo?.(info);
    if(info.triesRemaining===0)throw new Error(S.PIN_LOCKED_MESSAGE);
    if(info.mustChangePin)throw new Error('Cần đổi PIN lần đầu trước khi đọc thẻ.');
    let pin;
    try {
      options.signal?.throwIfAborted();
      pin=await client.askPin('Khách nhập PIN để đọc thẻ');
      options.signal?.throwIfAborted();
      await client.assertCard(cardId);
      try { await client.verifyPin(pin); }
      catch(error) {
        try {
          const current=await client.assertCard(cardId);
          options.signal?.throwIfAborted();
          options.onInfo?.(current);
        } catch { /* Thẻ đã thay đổi thì giữ trạng thái đọc mới ở lần tiếp theo. */ }
        throw error;
      }
    } finally { pin=''; }
    options.signal?.throwIfAborted();
    const photoUrl=await client.readPhotoUrl();
    const wallet=await client.readBalance();
    const current=await client.assertCard(cardId);
    options.signal?.throwIfAborted();
    options.onInfo?.(current);
    return {photoUrl,wallet,info:current};
  }
  function bindCardRead() {
    const panel=root.document.querySelector('[data-card-reader]');
    if(!panel)return;
    const image=panel.querySelector('[data-card-portrait-image]');
    const empty=panel.querySelector('[data-card-portrait-empty]');
    const message=panel.querySelector('[data-card-read-message]');
    const button=panel.querySelector('[data-card-read]');
    const pinStatus=panel.querySelector('[data-card-chip-pin]');
    const balance=root.document.querySelector('[data-card-read-balance]');
    let request;
    function clear(text) {
      image.hidden=true;
      image.removeAttribute('src');
      empty.textContent=text;
      empty.hidden=false;
    }
    function clearChipInfo() {
      clear('Cần đọc thẻ');
      pinStatus.textContent='Chưa xác định';
      balance.hidden=true;
      balance.textContent='';
    }
    function showPin(info) {
      pinStatus.textContent=info.triesRemaining===0 ? 'Đã khóa PIN' : info.mustChangePin ?
        'Cần đổi PIN lần đầu' : 'Còn '+info.triesRemaining+' lần thử';
    }
    root.addEventListener('pagehide',()=>{
      request?.abort();
      root.cardClient.clearPhoto();
      clearChipInfo();
      if(message)message.textContent='';
    });
    root.addEventListener('pageshow',()=>{if(button&&!request)button.disabled=false;});
    button?.addEventListener('click',async()=>{
      if(request)return;
      request=new AbortController();
      const signal=request.signal;
      button.disabled=true;
      root.cardClient.clearPhoto();
      clearChipInfo();
      message.textContent='Giữ nguyên thẻ trong đầu đọc.';
      try {
        const result=await readCardFlow(panel.dataset.cardId,{signal,onInfo:showPin});
        signal.throwIfAborted();
        image.src=result.photoUrl;
        await image.decode();
        signal.throwIfAborted();
        empty.hidden=true;
        image.hidden=false;
        balance.textContent='Số dư vừa đọc từ chip: '+result.wallet.balance.toLocaleString('vi-VN')+' đ';
        balance.hidden=false;
        message.textContent='Đã đọc thẻ.';
      } catch(error) {
        root.cardClient.clearPhoto();
        clear('Cần đọc thẻ');
        if(!signal.aborted)message.textContent=errorMessage(error,'Không thể đọc thẻ.');
      } finally {
        request=null;
        button.disabled=false;
      }
    });
  }
  function bindProfileReplacement(){
    const document=root.document,profile=document.querySelector('[data-card-profile-form]'),replace=document.querySelector('[data-card-replace-form]');
    let busy=false,aborter,previewUrl;
    const controls=()=>Array.from(document.querySelectorAll('[card-actions] button,[card-actions] input,[card-actions] select'));
    const setBusy=value=>{busy=value;for(const element of controls())element.disabled=value;};
    root.addEventListener('pagehide',()=>{aborter?.abort();if(previewUrl)root.URL.revokeObjectURL(previewUrl);});
    profile?.elements.photo.addEventListener('change',()=>{if(previewUrl)root.URL.revokeObjectURL(previewUrl);previewUrl=null;const preview=document.querySelector('[data-card-profile-preview]');preview.removeAttribute('src');if(profile.elements.photo.files[0]){previewUrl=root.URL.createObjectURL(profile.elements.photo.files[0]);preview.src=previewUrl;}});
    profile?.addEventListener('submit',async event=>{
      event.preventDefault();if(busy||!profile.reportValidity())return;setBusy(true);aborter=new AbortController();const message=document.querySelector('[data-card-profile-message]');message.textContent='Đang ghi hồ sơ / ảnh; giữ nguyên thẻ khách…';
      const fields={};for(const element of profile.querySelectorAll('[data-profile-field]'))if(element.value!==element.defaultValue)fields[element.name]=element.name==='dob'?element.value.replace(/-/g,''):element.value;
      try{
        const result=await profileFlow({cardId:profile.dataset.cardId,...(Object.keys(fields).length?{fields}:{}),photo:profile.elements.photo.files[0]},{base:profile.dataset.cardBase,signal:aborter.signal});
        const names={done:'đã xác nhận',failed:'thẻ báo lỗi',unknown:'chưa rõ kết quả', 'not-requested':'không yêu cầu'};
        message.textContent='Hồ sơ: '+names[result.profile]+'. Ảnh: '+names[result.photo]+'. Tải lại dữ liệu server trước khi sửa tiếp. Kết quả chưa rõ cần đối chiếu và ghi lại từ hồ sơ chuẩn; không tự áp thay đổi.';
        profile.querySelector('[data-card-profile-reload]').hidden=false;
        // Không gửi lại form chứa dữ liệu trước khi biết kết quả từng operation.
        profile.querySelector('button[type="submit"]').dataset.finished='true';
      }catch(error){message.textContent=errorMessage(error);}
      finally{setBusy(false);if(profile.querySelector('button[type="submit"]').dataset.finished)profile.querySelector('button[type="submit"]').disabled=true;}
    });
    profile?.querySelector('[data-card-profile-reload]').addEventListener('click',()=>root.location.reload());
    replace?.addEventListener('submit',async event=>{
      event.preventDefault();if(busy||!replace.reportValidity())return;
      setBusy(true);aborter=new AbortController();const message=document.querySelector('[data-card-replace-message]');
      try{
        if(!await confirmAction('Cấp lại thẻ','Thẻ cũ sẽ bị thu hồi vĩnh viễn. Số dư được giữ đến khi thẻ mới hoàn tất.','Tiếp tục cấp lại')||aborter.signal.aborted)return;
        const result=await replaceFlow({cardId:replace.dataset.cardId,reason:replace.elements.replacementReason.value.trim()},{base:replace.dataset.cardBase,signal:aborter.signal,onStepUp:async()=>{if(!await confirmAction('Xác thực cấp lại','Cắm thẻ nhân viên của tài khoản hiện tại rồi xác nhận để nhập PIN.','Xác thực'))throw new Error('Đã hủy xác thực.');}});
        root.location.assign(result.redirect);
      }
      catch(error){message.textContent=errorMessage(error)+' Nếu mất phản hồi, tải lại trang để tiếp tục từ thẻ nguồn; không hoàn tiền thủ công.';}
      finally{setBusy(false);}
    });
  }
  async function resetPinFlow(body,options={}){
    const client=options.client||root.cardClient,base=options.base||'/admin/card';
    const target=await client.openSession({expectedCardId:body.cardId,sync:false});
    if(target.cardId!==body.cardId.toUpperCase()||target.state!==S.STATE.ACTIVE&&!(target.state===S.STATE.LOCKED&&target.triesRemaining===0))throw new Error('Hãy cắm đúng thẻ đang hoạt động hoặc bị khóa do nhập sai PIN được xem trước khi reset PIN.');
    let prepared;
    try{prepared=await operationPost('/reset-pin',{cardId:body.cardId},options);}
    catch(error){if(error.code==='STEP_UP_REQUIRED')await renewOperationStepUp(client,options);throw error;}
    options.onPrepared?.(prepared.opId);
    const confirmed=await client.runSignedOp({opId:prepared.opId,signUrl:base+'/op/sign',confirmUrl:base+'/op/confirm'});
    if(!confirmed.ok||!S.isPinFormat(confirmed.result?.newPin))throw new Error('Chưa nhận được PIN mới. Không tự gửi lại RESET_PIN; hãy kiểm tra trạng thái thẻ.');
    const result={newPin:confirmed.result.newPin,emailStatus:confirmed.result.emailStatus};confirmed.result.newPin='';return result;
  }
  async function cashTopupFlow(intent,options={}){
    const client=options.client||root.cardClient;
    const body={cardId:intent.cardId,amount:intent.amount},requestId=intent.requestId;
    if(!/^[a-fA-F0-9]{32}$/.test(requestId||'')||!Number.isSafeInteger(body.amount)||body.amount<10000)throw new Error('Số tiền hoặc mã yêu cầu nạp không hợp lệ.');
    const target=await client.openSession({expectedCardId:body.cardId,sync:false});
    if(target.state!==S.STATE.ACTIVE||target.cardId!==body.cardId.toUpperCase())throw new Error('Hãy cắm đúng thẻ khách đang hoạt động được xem trước khi nạp tiền.');
    let accepted;
    try{
      try{accepted=await operationPost('/topup-cash',body,options,requestId);}
      catch(error){if(error.status||options.signal?.aborted)throw error;accepted=await operationPost('/topup-cash',body,options,requestId);}
    }catch(error){if(error.code==='STEP_UP_REQUIRED')await renewOperationStepUp(client,options);throw error;}
    options.onAccepted?.(accepted);
    if(accepted.status==='done')return accepted;
    try{
      await client.openSession({expectedCardId:body.cardId});
      return await operationPost('/topup-cash',body,options,requestId);
    }catch(error){error.txRef=accepted.txRef;throw error;}
  }
  function bindOperations(){
    const document=root.document,resetForm=document.querySelector('[data-card-reset-pin-form]'),cashForm=document.querySelector('[data-card-topup-cash-form]');
    if(!resetForm&&!cashForm)return;
    const section=document.querySelector('[card-actions]'),message=document.querySelector('[data-card-ops-message]'),dialog=document.querySelector('[data-card-new-pin-dialog]'),pin=document.querySelector('[data-card-new-pin]'),recover=document.querySelector('[data-card-cash-recover]'),newPayment=document.querySelector('[data-card-new-cash-payment]');
    let busy=false,aborter,intent=null,completed=false,resetUncertain=false;
    const controls=Array.from(section.querySelectorAll('button,input'));
    const clearPin=()=>{if(pin)pin.textContent='';if(dialog?.open)dialog.close();};
    dialog?.addEventListener('close',clearPin);document.querySelector('[data-card-new-pin-dismiss]')?.addEventListener('click',clearPin);
    function setBusy(value){busy=value;for(const control of controls)control.disabled=value;if(cashForm){cashForm.elements.amount.disabled=value||!!intent;cashForm.querySelector('button[type="submit"]').disabled=value||completed;}if(resetForm)resetForm.querySelector('button').disabled=value||resetUncertain;}
    root.addEventListener('pagehide',()=>{aborter?.abort();clearPin();});
    const options=form=>({base:form.dataset.cardBase,signal:aborter.signal,onStepUp:async()=>{
      message.textContent='Yêu cầu chưa được tạo mới. Hãy cắm thẻ nhân viên của tài khoản hiện tại để xác thực; sau đó cắm lại thẻ đang xem và gửi lại cùng yêu cầu.';
      if(!await confirmAction('Xác thực thẻ nhân viên','Cắm thẻ của tài khoản hiện tại, sau đó xác nhận để nhập PIN. Hãy giữ nguyên yêu cầu đang mở.','Xác thực'))throw new Error('Đã hủy xác thực; giữ nguyên yêu cầu để đối chiếu.');
    }});
    resetForm?.addEventListener('submit',async event=>{
      event.preventDefault();if(busy||resetUncertain)return;clearPin();setBusy(true);aborter=new AbortController();message.textContent='Đang reset PIN; giữ đúng thẻ trong đầu đọc…';
      try{
        if(!await confirmAction('Đặt lại PIN','PIN hiện tại sẽ mất hiệu lực. Chủ thẻ phải đổi PIN mới để sử dụng.','Đặt lại PIN')||aborter.signal.aborted){message.textContent='Đã hủy yêu cầu đặt lại PIN.';return;}
        const result=await resetPinFlow({cardId:resetForm.dataset.cardId},{...options(resetForm),onPrepared:()=>{resetUncertain=true;}});
        try{
          if(aborter.signal.aborted)return;
          message.textContent=result.emailStatus==='failed'?'Đã reset PIN. Gửi email thất bại; PIN mới chỉ hiện một lần. Khách cần đổi PIN trước khi sử dụng.':result.emailStatus==='not-applicable'?'Đã reset PIN. Chủ thẻ chưa có email; PIN mới chỉ hiện một lần.':'Đã reset PIN và gửi email. PIN mới chỉ hiện một lần; khách cần đổi PIN.';
          pin.textContent=result.newPin;dialog.showModal();
        }finally{result.newPin='';}
      }catch(error){if(!aborter.signal.aborted)message.textContent=errorMessage(error)+(resetUncertain?' Kết quả reset cần kiểm tra; không tự gửi lệnh reset lần nữa.':'');}
      finally{setBusy(false);}
    });
    async function cashRun(){
      if(busy||completed)return;setBusy(true);aborter=new AbortController();message.textContent='Đang đối chiếu khoản tiền mặt; không thu tiền lần nữa…';
      try{
        const result=await cashTopupFlow(intent,{...options(cashForm),onAccepted:accepted=>{intent.txRef=accepted.txRef;}});
        if(aborter.signal.aborted)return;
        completed=result.status==='done';
        message.textContent=completed?`Giao dịch ${result.txRef} đã hoàn tất. Chỉ bắt đầu khoản nạp mới khi nhận một khoản tiền khác.`:`Giao dịch ${result.txRef}: ${result.status}. Chưa xác nhận nạp xong; giữ nguyên yêu cầu và đồng bộ/đối soát, không thu tiền lại.`;
        recover.hidden=completed;newPayment.hidden=!completed;
      }catch(error){if(error.txRef)intent.txRef=error.txRef;if(!aborter.signal.aborted)message.textContent=errorMessage(error)+(intent.txRef?` Giao dịch ${intent.txRef} cần đối soát; không thu tiền lại.`:' Giữ nguyên yêu cầu để đối chiếu; chưa xác nhận đã tạo khoản nạp.');recover.hidden=false;}
      finally{setBusy(false);}
    }
    cashForm?.addEventListener('submit',async event=>{
      event.preventDefault();if(busy||completed||!cashForm.reportValidity())return;
      if(!intent){
        const amount=root.TravelMoney.value(cashForm.elements.amount);
        if(!Number.isSafeInteger(amount))return;
        setBusy(true);aborter=new AbortController();
        try{
          if(!await confirmAction('Nạp ví bằng tiền mặt',`Xác nhận đã nhận ${root.TravelMoney.label(amount)} từ ${cashForm.dataset.ownerName || 'chủ thẻ'}. Nếu đang đối soát khoản cũ, hãy dùng nút đồng bộ.`, 'Xác nhận đã nhận tiền')||aborter.signal.aborted)return;
          intent={cardId:cashForm.dataset.cardId,amount,requestId:root.crypto.randomUUID().replace(/-/g,'')};
        }finally{setBusy(false);}
      }
      cashRun();
    });
    recover?.addEventListener('click',()=>{if(intent)cashRun();});
    newPayment?.addEventListener('click',()=>{if(busy||!completed)return;intent=null;completed=false;cashForm.reset();recover.hidden=true;newPayment.hidden=true;message.textContent='Có thể nhập một khoản tiền mặt mới.';setBusy(false);});
  }
  function bindStatus(){
    const document=root.document,form=document.querySelector('[data-card-status-form]');if(!form)return;
    const message=document.querySelector('[data-card-status-message]'),sync=document.querySelector('[data-card-sync]'),controls=Array.from(form.querySelectorAll('button,input'));
    let busy=false,aborter;
    const setBusy=value=>{busy=value;for(const control of controls)control.disabled=value;if(sync)sync.disabled=value;};
    root.addEventListener('pagehide',()=>aborter?.abort());
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(busy)return;
      const action=event.submitter?.value;if(!['lock','unlock','revoke'].includes(action))return;
      const reason=form.elements.reason.value.trim(),refunded=form.elements.refunded?.checked===true;
      if(action==='revoke'&&!reason){message.textContent='Vui lòng nhập lý do thu hồi.';form.elements.reason.focus();return;}
      setBusy(true);aborter=new AbortController();message.textContent='Đang cập nhật trạng thái thẻ…';
      try{
        if(action==='revoke'&&(!await confirmAction('Thu hồi thẻ vĩnh viễn','Thẻ không thể kích hoạt lại. Nếu chọn hoàn tiền, hãy bảo đảm đã hoàn tiền mặt cho chủ thẻ.','Thu hồi vĩnh viễn')||aborter.signal.aborted)){message.textContent='Đã hủy yêu cầu thu hồi.';return;}
        const result=await statusFlow({cardId:form.dataset.cardId,action,reason,...(action==='revoke'?{refunded}:{})},{base:form.dataset.cardBase,signal:aborter.signal,onStepUp:()=>{message.textContent='Hãy cắm thẻ nhân viên của tài khoản hiện tại, sau đó nhập PIN trong hộp thoại để xác thực lại.';}});
        if(aborter.signal.aborted)return;
        document.querySelector('[data-card-current-status]').className='badge '+({active:'badge-green',locked:'badge-orange',revoked:'badge-red'})[result.status];document.querySelector('[data-card-current-status]').textContent=({active:'Đang hoạt động',locked:'Đã khóa',revoked:'Đã thu hồi'})[result.status]||result.status;
        message.textContent=result.message+' Nếu vừa xác thực lại, hãy cắm thẻ đang xem trước khi bấm Đồng bộ ngay.';
        for(const button of form.querySelectorAll('button[name="action"]'))button.hidden=result.status==='revoked'||button.value==='lock'&&result.status!=='active'||button.value==='unlock'&&result.status!=='locked';
      }catch(error){if(!aborter.signal.aborted)message.textContent=error.code==='PIN_CANCELLED'?'Đã hủy xác thực; trạng thái chưa được gửi lại.':errorMessage(error,'Không thể cập nhật trạng thái thẻ.');}
      finally{setBusy(false);}
    });
    if(sync)sync.addEventListener('click',async()=>{
      if(busy)return;setBusy(true);message.textContent='Đang đồng bộ; giữ nguyên thẻ đang xem trong đầu đọc…';
      try{
        const info=await root.cardClient.openSession({expectedCardId:form.dataset.cardId});
        message.textContent=info.state===S.STATE.TERMINATED?'Thẻ đã bị thu hồi. Đã đồng bộ trạng thái 7F.':info.state===S.STATE.LOCKED?'Đã đồng bộ trạng thái khóa (03). '+S.lockMessage(info):info.state===S.STATE.ACTIVE?'Đã đồng bộ trạng thái hoạt động (02).':'Thẻ chưa được phát hành hoàn tất; chưa thể đồng bộ trạng thái.';
      }catch(error){message.textContent=errorMessage(error,'Không thể đồng bộ thẻ. Hãy kiểm tra Card Agent.');}finally{setBusy(false);}
    });
  }
  // Check-in: quét thẻ khách (PIN do khách nhập), đọc ảnh/hồ sơ/vé, tra cứu vé theo tour trên server.
  async function checkinScan(intent,options={}){
    const client=options.client||root.cardClient;
    if(!/^[a-fA-F0-9]{24}$/.test(intent.tourId||''))throw new Error('Hãy chọn tour cần check-in.');
    const info=await client.openSession({sync:false});
    if(info.state!==S.STATE.ACTIVE||info.cardType!==1)throw new Error('Hãy cắm thẻ khách hàng đang hoạt động.');
    let pin;
    try {
      options.signal?.throwIfAborted();
      pin=await client.askPin('Khách nhập PIN thẻ để check-in');
      options.signal?.throwIfAborted();
      await client.assertCard(info.cardId);
      await client.verifyPin(pin);
    } finally { pin=''; }
    // Giữ bước đồng bộ hiện tại, sau khi khách đã nhập PIN. SELECT lại sẽ đóng phiên PIN.
    options.signal?.throwIfAborted();
    const synced=await client.openSession({expectedCardId:info.cardId,resumeSelected:true});
    const photoUrl=await client.readPhotoUrl(),profile=await client.readProfile(),tickets=await client.readTickets();
    await client.assertCard(info.cardId);
    const {tourId, departureDate} = intent;
    const lookup=await operationPost('/checkin/lookup',{cardId:info.cardId,tourId,departureDate},options);
    await client.assertCard(info.cardId);
    // Vé hiển thị chỉ dùng được khi cả server (written) lẫn thẻ (VALID) cùng xác nhận.
    const counts = new Map();
    for (const item of lookup.items) counts.set(item.orderCode, (counts.get(item.orderCode) || 0) + 1);
    const items = lookup.items.map(item => {
      const match = !item.ambiguous && counts.get(item.orderCode) === 1 && tickets.find(ticket =>
        ticket.orderCode === item.orderCode &&
        String(ticket.tourId).toLowerCase() === intent.tourId.toLowerCase() &&
        ticket.departure === item.departure && ticket.pax === item.pax);
      return { ...item, onCard: match?.status === 1, chipUsed: match?.status === 2 };
    });
    return {cardId:info.cardId,photoUrl,profile,tickets,customer:lookup.customer,items,...(synced.requiresAuth?{syncNotice:'Thẻ còn thao tác cần đồng bộ ở quầy hoặc tài khoản khách.'}:{})};
  }
  async function checkinUse(intent,options={}){
    const client=options.client||root.cardClient,base=options.base||'/admin/card';
    const {cardId, orderId, itemIndex, tourId, departureDate} = intent;
    const prepared=await operationPost('/checkin/use',{cardId,orderId,itemIndex,tourId,departureDate},options);
    options.onPrepared?.(prepared.opId);
    const confirmed=await client.runSignedOp({
      opId:prepared.opId,signUrl:base+'/op/sign',confirmUrl:base+'/op/confirm',
      expectedCardId:intent.cardId,retryConfirmation:true
    });
    if(!confirmed.ok)throw new Error(errorMessage({message:confirmed.message},'Thẻ không xác nhận check-in; hãy kiểm tra lại vé.'));
    return confirmed;
  }
  function bindCheckin() {
    const document = root.document;
    const section = document.querySelector('[data-card-checkin]');
    if (!section) return;
    const get = name => section.querySelector('[data-checkin-' + name + ']');
    const message = get('message'), scan = get('scan'), trip = get('trip'), result = get('result'), photo = get('photo');
    const button = get('confirm'), confirmationLabel = get('confirm-label'), list = get('items');
    const allLabel = get('select-all'), all = allLabel.querySelector('input'), count = get('selection');
    const labels = ['name', 'blood', 'allergies'].map(get);
    const options = { base: section.dataset.cardBase, timeoutMessage: 'Hết thời gian chờ. Hãy quét lại để đối chiếu trạng thái vé.' };
    let busy = false, current = null, choices = [], generation = 0;
    let scanRequest;

    function updateSelection() {
      const picked = choices.filter(choice => choice.input.checked);
      all.checked = picked.length > 0 && picked.length === choices.length;
      all.indeterminate = picked.length > 0 && picked.length < choices.length;
      const passengers = picked.reduce((sum, choice) => sum + choice.item.pax, 0);
      count.textContent = choices.length ? 'Đã chọn ' + picked.length + '/' + choices.length + ' vé · ' + passengers + ' khách' : '';
      confirmationLabel.textContent = 'Xác nhận check-in ' + picked.length + ' vé';
      button.hidden = allLabel.hidden = choices.length === 0;
      button.disabled = busy || picked.length === 0;
    }
    function setBusy(value) {
      busy = value;
      scan.disabled = value || !trip.value;
      all.disabled = value;
      for (const choice of choices) choice.input.disabled = value;
      updateSelection();
    }
    function clearResult() {
      current = null;
      choices = [];
      result.hidden = photo.hidden = true;
      photo.removeAttribute('src');
      root.cardClient.clearPhoto();
      labels.forEach(label => { label.textContent = ''; });
      list.replaceChildren();
      updateSelection();
    }
    async function refreshBookings(run) {
      try {
        const response = await root.fetch(root.location.href, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error('Check-in list unavailable');
        const html = new root.DOMParser().parseFromString(await response.text(), 'text/html');
        if (run !== generation) return;
        const selectors = ['[data-checkin-metrics]', '[data-checkin-bookings]'];
        const updates = selectors.map(selector => html.querySelector(selector));
        if (updates.some(update => !update)) throw new Error('Check-in list unavailable');
        selectors.forEach((selector, index) => document.querySelector(selector).replaceWith(updates[index]));
      } catch {
        if (run === generation) message.textContent += ' Tải lại trang để cập nhật danh sách vé.';
      }
    }
    root.addEventListener('pagehide', () => {
      generation++;
      scanRequest?.abort();
      clearResult();
      message.textContent = '';
    });
    trip.addEventListener('change', () => {
      generation++;
      scanRequest?.abort();
      clearResult();
      setBusy(busy);
      message.textContent = trip.value ? 'Hãy quét thẻ cho chuyến vừa chọn.' : '';
    });
    all.addEventListener('change', () => {
      for (const choice of choices) choice.input.checked = all.checked;
      updateSelection();
    });
    scan.addEventListener('click', async () => {
      if (busy || !trip.value) return;
      const run = ++generation;
      const [tourId, departureDate] = trip.value.split(':');
      scanRequest = new AbortController();
      clearResult();
      setBusy(true);
      message.textContent = 'Đang đọc thẻ, giữ nguyên thẻ trong đầu đọc…';
      try {
        const scanned = await checkinScan({ tourId, departureDate }, { ...options, signal: scanRequest.signal });
        if (run !== generation) return;
        current = { ...scanned, tourId, departureDate };
        photo.hidden = !current.photoUrl;
        if (current.photoUrl) photo.src = current.photoUrl;
        ['fullName', 'bloodType', 'allergies'].forEach((field, index) => {
          labels[index].textContent = current.customer[field] || current.profile[field] || 'Chưa cập nhật';
        });
        const statuses = { used: 'Đã check-in', pending: 'Chờ ghi thẻ', none: 'Chưa phát hành vé', deleted: 'Đã xóa vé', 'pending-delete': 'Vé đã hủy' };
        for (const item of current.items) {
          const row = document.createElement('li');
          const valid = item.ticketStatus === 'written' && item.onCard && !item.checkinPending;
          row.className = item.ticketStatus === 'used' ? 'ca-used' : valid ? 'ca-valid' : 'ca-invalid';
          const departure = item.departure?.replace(/^(\d{4})(\d{2})(\d{2})$/, '$3/$2/$1') || 'Chưa cập nhật';
          const needsReconcile = item.checkinPending || (item.ticketStatus === 'written' && item.chipUsed);
          const status = needsReconcile ? 'Cần đối soát kết quả check-in' : item.ambiguous ? 'Cần đối soát mục vé trùng mã' :
            statuses[item.ticketStatus] || (valid ? 'Đã ghi thẻ · chưa check-in' : 'Không tìm thấy vé khớp trên thẻ');
          const description = item.orderCode + ' · ' + departure + ' · ' + item.pax + ' khách · ' + status;
          if (valid) {
            const label = document.createElement('label');
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.name = 'checkin-ticket';
            input.addEventListener('change', updateSelection);
            label.append(input, document.createTextNode(description));
            row.append(label);
            choices.push({ input, item, row });
          } else row.textContent = description;
          list.append(row);
        }
        if (!current.items.length) {
          const empty = document.createElement('li');
          empty.textContent = 'Không tìm thấy vé cho chuyến đã chọn.';
          list.append(empty);
        }
        const pending = current.items.filter(item => item.checkinPending).length;
        const confirmed = current.items.filter(item => item.ticketStatus === 'used').length;
        const reconciliation = pending ?
          'Hệ thống đã xác nhận ' + confirmed + ' vé, còn ' + pending + ' vé chờ đối soát. ' +
          'Ghi lại mã đơn và chuyển nhân viên phụ trách. Giữ nguyên các vé đang chờ đối soát.' : '';
        message.textContent = [current.syncNotice, reconciliation, choices.length ?
          'Chọn các vé cần check-in.' : 'Không có vé đủ điều kiện check-in.'].filter(Boolean).join(' ');
        result.hidden = false;
      } catch (error) {
        root.cardClient.clearPhoto();
        if (run === generation) message.textContent = errorMessage(error, 'Không thể đọc thẻ.');
      } finally {
        scanRequest = null;
        if (run !== generation) root.cardClient.clearPhoto();
        setBusy(false);
      }
    });
    button.addEventListener('click', async () => {
      if (busy || !current) return;
      const picked = choices.filter(choice => choice.input.checked);
      if (!picked.length) return;
      const run = generation;
      const {cardId, tourId, departureDate} = current;
      const passengers = picked.reduce((sum, {item}) => sum + item.pax, 0);
      setBusy(true);
      trip.disabled = true;
      let completed = 0;
      try {
        if (!await root.confirmTravelAction?.({
          title: 'Xác nhận check-in', message: 'Check-in ' + picked.length + ' vé đã chọn cho ' + passengers + ' khách?',
          confirmText: 'Check-in vé', destructive: false
        }) || run !== generation) return;
        for (const { item, row } of picked) {
          if (run !== generation) return;
          message.textContent = 'Đang check-in ' + (completed + 1) + '/' + picked.length + ' vé. Giữ nguyên thẻ.';
          let prepared = false;
          try {
            await checkinUse({ cardId, orderId: item.orderId, itemIndex: item.itemIndex, tourId, departureDate }, { ...options, onPrepared: () => { prepared = true; } });
          } catch (error) {
            if (run !== generation) return;
            const detail = errorMessage(error, 'Không thể check-in vé.');
            row.className = 'ca-invalid';
            row.textContent = item.orderCode + ' · ' + (prepared ? 'Chưa rõ kết quả, cần đối soát. ' : '') + detail;
            for (const choice of choices) {
              if (choice.input.isConnected) choice.input.remove();
            }
            choices = [];
            current = null;
            updateSelection();
            message.textContent = 'Đã xác nhận ' + completed + '/' + picked.length + ' vé. Đã dừng các vé còn lại. Quét lại để xem trạng thái.';
            await refreshBookings(run);
            return;
          }
          if (run !== generation) return;
          completed++;
          row.className = 'ca-used';
          row.textContent = item.orderCode + ' · Đã check-in';
        }
        clearResult();
        message.textContent = 'Đã check-in ' + completed + ' vé. Có thể quét thẻ tiếp theo.';
        await refreshBookings(run);
      } finally {
        trip.disabled = false;
        setBusy(false);
        if (run === generation) {
          if (!current) scan.focus();
        }
      }
    });
  }
  function bind(){
    bindCardRead();
    bindCheckin();
    bindStatus();
    bindOperations();
    bindProfileReplacement();
    const document=root.document,form=document.querySelector('[data-card-issue]');
    const status=document.querySelector('[data-card-status]'),reauth=document.querySelector('[data-issue-step-up]'),reauthPanel=document.querySelector('[data-issue-renew-panel]');
    const preview=document.querySelector('[data-card-preview]'),pinDialog=document.querySelector('[data-card-pin-dialog]'),pin=document.querySelector('[data-card-pin]'),reset=document.querySelector('[data-card-reset]'),submit=form?.querySelector('button[type="submit"]');
    let previewUrl=null,busy=false,aborter,pendingRequestId=null,resumeFinish,clearFinish;
    const inquiry=document.querySelector('[data-issue-inquiry]'),storageKey='travel-card-issue-finish';
    let finishId;
    try{finishId=root.sessionStorage.getItem(storageKey);}catch{}
    function rememberFinish(id){
      finishId=id;
      try{if(id)root.sessionStorage.setItem(storageKey,id);else root.sessionStorage.removeItem(storageKey);}catch{}
      if(inquiry)inquiry.hidden=!id;
      if(reset)reset.disabled=Boolean(id);
    }
    function issued(result){
      clearFinish?.();clearFinish=null;resumeFinish=null;
      rememberFinish(null);
      status.textContent=result.emailStatus==='failed'?'Thẻ đã hoạt động. Gửi email chưa thành công; PIN chỉ hiển thị một lần bên dưới.':'Thẻ đã hoạt động. PIN ban đầu chỉ hiển thị một lần; hãy đổi PIN khi đăng nhập.';
      if(!result.initialPin)status.textContent='Đã xác nhận thẻ được phát hành. Kiểm tra hộp thư của chủ thẻ. Nếu chủ thẻ chưa nhận mã, dùng quy trình đặt lại PIN.';
      if(result.reloginRequired){
        status.textContent+=' Thẻ nhân viên của chính bạn đã được kích hoạt: sau khi đóng hộp PIN, bạn sẽ được đăng xuất để đăng nhập lại bằng mật khẩu và thẻ.';
        pinDialog.addEventListener('close',()=>{const base=String(form.dataset.cardBase||'/admin/card').replace(/\/card$/,'');root.fetch(base+'/account/logout',{method:'POST',credentials:'same-origin',cache:'no-store'}).catch(()=>{}).finally(()=>{root.location.href=base+'/account/login?notice=card-required';});},{once:true});
      }
      try{if(!aborter?.signal.aborted&&result.initialPin){pin.textContent=result.initialPin;pinDialog.showModal();}}finally{result.initialPin='';}
    }
    reauth?.addEventListener('click',async()=>{
      if(busy)return;
      busy=true;reauth.disabled=true;if(submit)submit.disabled=true;
      try{
        await authenticateStaff(root.cardClient,{base:reauth.dataset.cardBase});
        if(!form){root.location.reload();return;}
        if(resumeFinish){
          const result=await resumeFinish();
          resumeFinish=null;clearFinish?.();clearFinish=null;
          issued(result);
        }else status.textContent='Xác thực thành công. Đổi sang thẻ trắng ở trạng thái CREATED rồi bấm Phát hành thẻ.';
        reauthPanel.hidden=true;
      }catch(error){status.textContent=errorMessage(error);}
      finally{busy=false;reauth.disabled=false;if(submit)submit.disabled=Boolean(finishId||resumeFinish);}
    });
    if(!form)return;
    if(/^[0-9a-f]{32}$/i.test(finishId||'')){
      rememberFinish(finishId);
      submit.disabled=true;
      status.textContent='Có yêu cầu phát hành đang dở. Hãy kiểm tra trước khi bắt đầu yêu cầu mới.';
    }else finishId=null;
    inquiry?.addEventListener('click',async()=>{
      if(busy||!finishId)return;
      busy=true;inquiry.disabled=true;
      const options={base:form.dataset.cardBase};
      try{
        const previous=await operationPost('/issue/status',{requestId:finishId},options);
        if(previous.state==='finished')issued({});
        else if(previous.canFinish){
          if(!await confirmAction('Hoàn tất phát hành','Cắm đúng thẻ đang phát hành trước khi xác nhận.','Hoàn tất'))return;
          const card=await root.cardClient.openSession({expectedCardId:previous.cardId,sync:false});
          if(card.cardId!==previous.cardId||card.state!==S.STATE.ACTIVE)
            throw new Error('Hãy cắm đúng thẻ đang phát hành ở trạng thái hoạt động.');
          const result=await operationPost('/issue/finish',{cardId:previous.cardId},options);
          issued(result);
          if(result.reloginRequired)root.location.href=form.dataset.cardBase.replace(/\/card$/,'')+'/account/login?notice=card-required';
        }else if(['expired','cancelled'].includes(previous.state)){
          rememberFinish(null);recoverCustomer(previous.customerId);
          status.textContent='Yêu cầu trước đã đóng. Kiểm tra thẻ đang cắm trước khi tiếp tục.';
        }else status.textContent='Yêu cầu trước chưa đủ xác nhận. Hãy kiểm tra lại trước khi phát hành mới.';
      }catch(error){
        if(error.code==='ISSUE_NOT_FOUND')rememberFinish(null);
        if(error.code==='STEP_UP_REQUIRED'&&reauthPanel)reauthPanel.hidden=false;
        status.textContent=errorMessage(error);
      }finally{busy=false;inquiry.disabled=false;submit.disabled=Boolean(finishId||resumeFinish);}
    });
    function recoverCustomer(customerId){
      if(!customerId)return;
      let option=Array.from(form.elements.customerId.options).find(item=>item.value===customerId);
      if(!option){option=document.createElement('option');option.value=customerId;option.textContent=form.elements.fullName.value||form.elements.email.value||'Khách hàng vừa tạo';form.elements.customerId.append(option);}
      form.elements.ownerType.value='customer';form.elements.customerId.value=customerId;choice();
    }
    const clearPin=()=>{pin.textContent='';if(pinDialog.open)pinDialog.close();};
    pinDialog.addEventListener('close',()=>{pin.textContent='';});
    document.querySelector('[data-card-pin-dismiss]').addEventListener('click',clearPin);
    function choice(){const staff=form.elements.ownerType.value==='staff',existing=!!form.elements.customerId.value;document.querySelector('[data-card-customer]').hidden=staff;document.querySelector('[data-card-staff]').hidden=!staff;document.querySelector('[data-card-new-customer]').hidden=staff||existing;form.elements.accountId.required=staff;for(const name of ['fullName','email'])form.elements[name].required=!staff&&!existing;}
    form.elements.ownerType.addEventListener('change',choice);form.elements.customerId.addEventListener('change',choice);choice();
    form.elements.photo.addEventListener('change',()=>{if(previewUrl)root.URL.revokeObjectURL(previewUrl);previewUrl=null;preview.removeAttribute('src');if(form.elements.photo.files[0]){previewUrl=root.URL.createObjectURL(form.elements.photo.files[0]);preview.src=previewUrl;}});
    const cleanup=()=>{clearPin();clearFinish?.();resumeFinish=null;aborter?.abort();if(previewUrl)root.URL.revokeObjectURL(previewUrl);previewUrl=null;};
    root.addEventListener('pagehide',cleanup);
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(busy||resumeFinish||finishId||!form.reportValidity())return;
      clearPin();busy=true;aborter=new AbortController();submit.disabled=true;status.textContent='Đang phát hành, giữ nguyên thẻ trong đầu đọc…';
      try{
        if(pendingRequestId){
          const response=await root.fetch(form.dataset.cardBase+'/issue/cancel',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:pendingRequestId})}),cancelled=await response.json();
          if(!response.ok||cancelled.code!=='success')throw new Error('Chưa đối chiếu được yêu cầu trước; hãy kiểm tra trạng thái thẻ.');
          pendingRequestId=null;recoverCustomer(cancelled.customerId);
        }
        const body={ownerType:form.elements.ownerType.value,photo:form.elements.photo.files[0]};
        if(form.dataset.replaceOf)body.replaceOf=form.dataset.replaceOf;
        if(body.ownerType==='staff')body.accountId=form.elements.accountId.value;
        else if(form.elements.customerId.value)body.customerId=form.elements.customerId.value;
        else{body.customer={};for(const key of ['fullName','email','phone','dob','gender','idNumber','emergencyName','emergencyPhone','bloodType','allergies'])if(form.elements[key].value)body.customer[key]=form.elements[key].value;}
        const result=await issueFlow(body,{base:form.dataset.cardBase,signal:aborter.signal,onFinishStart:rememberFinish});
        issued(result);
      }catch(error){
        if(error.pendingRequestId)pendingRequestId=error.pendingRequestId;
        if(error.pendingFinishId)rememberFinish(error.pendingFinishId);
        recoverCustomer(error.recoveryCustomerId);
        if(error.code==='CARD_RELOGIN_REQUIRED'){
          root.location.href=form.dataset.cardBase.replace(/\/card$/,'')+'/account/login?notice=card-required';
          return;
        }
        if(error.code==='STEP_UP_REQUIRED'&&reauthPanel){
          resumeFinish=error.resumeFinish;clearFinish=error.clearFinish;reauthPanel.hidden=false;
          status.textContent=resumeFinish?'Hồ sơ và ảnh đã ghi. Cắm thẻ nhân viên để xác thực và hoàn tất chính yêu cầu này.':'Xác thực thao tác đã hết hạn. Cắm thẻ nhân viên để tiếp tục.';
        }else{
          status.textContent=errorMessage(error,'Không thể phát hành thẻ.');
        }
      }finally{busy=false;submit.disabled=Boolean(finishId||resumeFinish);}
    });
    if(reset)root.cardClient.status().then(info=>{reset.hidden=info?.mode!=='sim';});
    reset?.addEventListener('click',async()=>{
      if(busy||finishId)return;
      busy=true;reset.disabled=true;submit.disabled=true;
      try{
        if(!await confirmAction('Đặt lại thẻ mô phỏng','Thao tác xóa toàn bộ dữ liệu trong slot hiện tại. Hãy kiểm tra slot trong Card Agent trước khi thực hiện.','Đặt lại slot'))return;
        await resetSim();
        status.textContent='Đã reset thẻ ảo; có thể bắt đầu phát hành lại.';
      }catch{status.textContent='Chưa xác nhận được reset thẻ ảo. Hãy kiểm tra Card Agent.';}
      finally{busy=false;reset.disabled=false;submit.disabled=Boolean(finishId||resumeFinish);}
    });
  }
  return {errorMessage,ERROR_MESSAGES,checkinScan,checkinUse,preparePhoto,issueFlow,resetSim,statusFlow,resetPinFlow,cashTopupFlow,profileFlow,readCardFlow,replaceFlow,bind};
}));
