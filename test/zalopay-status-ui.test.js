const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const script='public/assets/js/zalopay-status.js',orderId='123456789012345678901234';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function browser(fetch,enabled=true){
  const timers=new Map(),events={},calls=[],navigation=[];let timerId=0;
  const hint={textContent:''},panel={dataset:{zalopayStatus:'/order/payment-status?orderId='+orderId,orderId},querySelector:()=>hint};
  const document={hidden:false,querySelector:()=>enabled?panel:null,addEventListener:(event,fn)=>{events[event]=fn;}};
  const window={location:{origin:'http://localhost:3002',replace:url=>navigation.push(url)},addEventListener:(event,fn)=>{events[event]=fn;},fetch:async(...args)=>{calls.push(args);return fetch(...args);}};
  vm.runInNewContext(fs.existsSync(script)?fs.readFileSync(script,'utf8'):'',{window,document,URL,AbortController,Date,setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id)});
  return{calls,navigation,timers,events,hint,document,async next(){const fn=timers.values().next().value;timers.clear();if(fn)await fn();await tick();}};
}
const answer=(paymentStatus='unpaid',extra={})=>({ok:true,status:200,json:async()=>({code:'success',orderId,paymentStatus,orderStatus:'initial',...extra})});
test('an open ZaloPay result updates after worker settlement without resubmitting payment',async()=>{
  let paid=false;const b=browser(async()=>answer(paid?'paid':'unpaid'));await tick();assert.equal(b.navigation.length,0);paid=true;await b.next();
  assert.deepEqual(b.navigation,['/order/success?orderId='+orderId]);assert.equal(b.timers.size,0);
  assert.ok(b.calls.length>=2);for(const [url,options]of b.calls){assert.equal(new URL(url).pathname,'/order/payment-status');assert.equal(options.method,'GET');assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');}
});
test('polling does not run on VNPay or unrelated pages',async()=>{const b=browser(async()=>answer('paid'),false);await tick();assert.equal(b.calls.length,0);assert.equal(b.timers.size,0);});
test('expired ownership stops polling and never treats a different order response as payment',async()=>{
  for(const response of [{ok:false,status:404,json:async()=>({code:'error'})},answer('paid',{orderId:'f'.repeat(24)})]){const b=browser(async()=>response);await tick();assert.deepEqual(b.navigation,[]);if(response.status===404)assert.equal(b.timers.size,0);}
});
test('a payment response arriving after pagehide cannot redirect the abandoned page',async()=>{
  let resolve;const b=browser(()=>new Promise(r=>{resolve=r;}));await tick();assert.equal(typeof b.events.pagehide,'function');b.events.pagehide();resolve(answer('paid'));await tick();assert.deepEqual(b.navigation,[]);assert.equal(b.timers.size,0);
});
test('network failure retries but a cancelled order stops with no navigation',async()=>{
  let offline=true;const b=browser(async()=>{if(offline)throw new Error('offline');return answer('unpaid',{orderStatus:'cancel'});});await tick();assert.equal(b.timers.size,1);offline=false;await b.next();assert.deepEqual(b.navigation,[]);assert.equal(b.timers.size,0);
});
