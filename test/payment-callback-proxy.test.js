const {test} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createCallbackProxy}=require('../scripts/payment-callback-proxy');
test('oversized streamed callback responds once and ignores later chunks',()=> {
  const {EventEmitter}=require('node:events');const proxy=createCallbackProxy();
  const req=Object.assign(new EventEmitter(),{url:'/order/payment-zalopay-result',method:'POST',headers:{'content-type':'application/json'},resume(){}});
  let replies=0;
  const res={setHeader(){},writeHead(code){if(replies)throw new Error('headers already sent');assert.equal(code,413);replies++;},end(){}};
  proxy.emit('request',req,res);
  assert.doesNotThrow(()=>{req.emit('data',Buffer.alloc(65537));req.emit('data',Buffer.from('late'));req.emit('end');});
  assert.equal(replies,1);proxy.close();
});
test('public callback proxy exposes only three exact routes, preserves raw signatures, and strips browser credentials',async()=> {
  let received;
  const upstream=http.createServer((req,res)=>{const chunks=[];req.on('data',x=>chunks.push(x));req.on('end',()=>{received={url:req.url,headers:req.headers,body:Buffer.concat(chunks).toString()};res.writeHead(200,{'Content-Type':'application/json','Set-Cookie':'secret=must-not-propagate'});res.end('{"ok":true}');});});
  upstream.listen(0,'127.0.0.1');await new Promise(r=>upstream.once('listening',r));
  const proxy=createCallbackProxy(upstream.address().port);proxy.listen(0,'127.0.0.1');await new Promise(r=>proxy.once('listening',r));const base='http://127.0.0.1:'+proxy.address().port;
  try {
    for(const path of ['/','/admin','/order/create','/account/login','/card-api/topup','/socket.io','//payment/vnpay/ipn'])assert.equal((await fetch(base+path)).status,404);
    assert.equal((await fetch(base+'/payment/vnpay/ipn',{method:'POST'})).status,405);
    assert.equal((await fetch(base+'/order/payment-zalopay-result',{method:'POST',body:'x'})).status,415);
    const r=await fetch(base+'/payment/vnpay/ipn?vnp_OrderInfo=Test+%2B+%C4%91&vnp_SecureHash=abc',{headers:{Cookie:'token=private',Authorization:'Bearer private',Origin:'https://foreign.invalid'}});
    assert.deepEqual(await r.json(),{ok:true});assert.equal(r.headers.get('set-cookie'),null);
    assert.equal(received.url,'/payment/vnpay/ipn?vnp_OrderInfo=Test+%2B+%C4%91&vnp_SecureHash=abc');
    for(const k of ['cookie','authorization','origin'])assert.equal(received.headers[k],undefined);
    const body='{"data":"{\\"amount\\":10000}","mac":"raw"}';
    assert.equal((await fetch(base+'/card-api/topup-zalopay-result',{method:'POST',headers:{'Content-Type':'application/json'},body})).status,200);assert.equal(received.body,body);
    assert.equal((await fetch(base+'/order/payment-zalopay-result',{method:'POST',headers:{'Content-Type':'application/json'},body:'x'.repeat(65537)})).status,413);
  } finally {for(const server of [proxy,upstream]){server.closeAllConnections();await new Promise(r=>server.close(r));}}
});
