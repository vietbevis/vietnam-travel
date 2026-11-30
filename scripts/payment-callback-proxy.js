const http = require('node:http');
const paths = new Map([
  ['/payment/vnpay/ipn','GET'],
  ['/order/payment-zalopay-result','POST'],
  ['/card-api/topup-zalopay-result','POST']
]);
function createCallbackProxy(upstreamPort=3002) {
  if(!Number.isInteger(upstreamPort)||upstreamPort<1||upstreamPort>65535)throw new Error('Invalid upstream port.');
  return http.createServer((req,res)=> {
    const path=req.url.split('?')[0],method=paths.get(path);
    res.setHeader('Cache-Control','no-store');
    if(!method){res.writeHead(404);res.end();req.resume();return;}
    if(req.method==='OPTIONS'){res.writeHead(204,{Allow:method});res.end();req.resume();return;}
    if(req.method!==method){res.writeHead(405,{Allow:method});res.end();req.resume();return;}
    if(method==='POST'&&!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')){res.writeHead(415);res.end();req.resume();return;}
    const chunks=[];let length=0,finished=false;
    req.on('data',chunk=> {
      if(finished)return;
      length+=chunk.length;
      if(length>65536){finished=true;res.writeHead(413);res.end();return;}
      if(!finished)chunks.push(chunk);
    });
    req.on('end',()=> {
      if(finished)return;
      const body=Buffer.concat(chunks);
      // Fixed loopback upstream; no browser credentials, Origin, forwarded IP or response cookies cross this boundary.
      const call=http.request({hostname:'127.0.0.1',port:upstreamPort,path:req.url,method,
        headers:{Accept:'application/json',...(method==='POST'?{'Content-Type':'application/json','Content-Length':body.length}:{})},timeout:12000},up=> {
        const output=[];let size=0;
        up.on('data',chunk=>{size+=chunk.length;if(size>131072){call.destroy();return;}output.push(chunk);});
        up.on('end',()=>{if(finished)return;finished=true;res.writeHead(up.statusCode,{'Content-Type':'application/json; charset=utf-8'});res.end(Buffer.concat(output));});
        up.on('error',()=>call.destroy());
      });
      call.on('timeout',()=>call.destroy());
      call.on('error',()=> {
        if(finished)return;finished=true;res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify(method==='GET'?{RspCode:'99',Message:'Upstream unavailable; retry'}:{return_code:0,return_message:'upstream unavailable'}));
      });
      req.on('aborted',()=>call.destroy());res.on('close',()=>{if(!finished)call.destroy();});
      call.end(body);
    });
  });
}
if(require.main===module) {
  require('dotenv').config({quiet:true});
  const port=Number(process.env.PAYMENT_CALLBACK_PORT||3004);
  const server=createCallbackProxy(Number(process.env.PORT||3002));
  server.listen(port,'127.0.0.1',()=>console.log('Callback proxy: http://127.0.0.1:'+port+' (3 payment routes only)'));
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>server.close());
}
module.exports={createCallbackProxy};
