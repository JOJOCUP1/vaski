
'use strict';

const Q='0x3d4e44eb1374240ce5f1b871ab261cd16335b76a',U='833589fcd6edb6e08f4c7c32d4f71b54bda02913',W='4200000000000000000000000000000000000006';
const word=n=>BigInt(n).toString(16).padStart(64,'0');
function callData(a,b,n,fee){return '0xc6a5026a'+a.padStart(64,'0')+b.padStart(64,'0')+word(n)+word(fee)+word(0)}
let seq=0;
async function request(method,params=[]){
 if(!['eth_chainId','eth_getBlockByNumber','eth_call'].includes(method))throw Error('RPC');
 const id=++seq,r=await fetch(endpoint,{method:'POST',credentials:'omit',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',method,params,id}),signal:AbortSignal.timeout(7000)});
 if(!r.ok)throw Error('HTTP '+r.status);
 const v=await r.json();if(v.id!==id||v.error||!v.result)throw Error('RPC '+(v.error?.code||'მიუწვდომელია')+' '+(v.error?.message||'').slice(0,90));return v.result
}

const endpoint=typeof window==='undefined'?(process.env.BASE_RPC_URL||'https://mainnet.base.org'):'https://mainnet.base.org';
const B='cbb7c0000ab88b473b1f5afd9ef808440eed33bf',A='cf77a3ba9a5ca399b7c97c74d54e5b1beb874e43',F='420dd381b31aef6683db6b902084cb0ffece40da',M='0xca11bde05977b3631167028862be2a173976ca11',G='420000000000000000000000000000000000000f';
const pause=ms=>new Promise(r=>setTimeout(r,ms)),hex=n=>'0x'+n.toString(16),pad=x=>x.padStart(64,'0');
async function rpc(...args){try{return await request(...args)}catch{await pause(900);return request(...args)}}
function swap(a,b,n,f){
 return f===0?[A,'5509a1ac'+word(n)+word(64)+word(1)+pad(a)+pad(b)+word(0)+pad(F)]:[Q.slice(2),callData(a,b,n,f).slice(2)]
}
function read(x,i){if(i+64>x.length)throw Error('ABI');return BigInt('0x'+x.slice(i,i+64))}
async function multi(calls,block){
 const chunks=calls.map(([t,d])=>pad(t)+word(1)+word(96)+word(d.length/2)+d.padEnd(Math.ceil(d.length/64)*64,'0'));
 let off=32*calls.length;
 const data='0x82ad56cb'+word(32)+word(calls.length)+chunks.map(v=>{let a=word(off);off+=v.length/2;return a}).join('')+chunks.join('');
 const x=(await rpc('eth_call',[{to:M,data},hex(block)])).slice(2);
 if(read(x,0)!==32n||Number(read(x,64))!==calls.length)throw Error('Multicall');
 return calls.map(([t],i)=>{
 const j=128+2*Number(read(x,128+i*64));
 if(read(x,j)!==1n)return null;
 const k=j+Number(read(x,j+64))*2,len=Number(read(x,k)),z=k+64;
 if(len!==(t===G?32:128))return null;
 if(t===A&&(read(x,z)!==32n||read(x,z+64)!==2n))return null;
 return {out:read(x,z+(t===A?192:0)),gas:t===Q.slice(2)?Number(read(x,z+192)):t===A?105000:0}
 })
}
const names=['W UNI5 → AERO','W AERO → UNI5','BTC UNI5 → AERO','BTC AERO → UNI5','W UNI5 → UNI30','W UNI30 → UNI5','UNI W → BTC','UNI BTC → W','AERO W → UNI BTC','AERO BTC → UNI W'];
async function header(tag='latest'){const b=await rpc('eth_getBlockByNumber',[tag,false]);return {n:Number(b.number),ts:Number(b.timestamp),base:Number(b.baseFeePerGas)}}
async function scan(h){
 const {n,ts,base}=h,N=100000000n;
 const first=await multi([swap(U,W,N,500),swap(U,W,N,0),swap(U,B,N,500),swap(U,B,N,0),swap(U,W,N,3000),[G,'f1c7a58b'+word(640)]],n);
 if(!first[0]?.out||!first[5]||!(base>0))throw Error('WETH / L1 oracle');
 const l1=Number(first[5].out),eth=1e20/Number(first[0].out);
 const legs=[[0,W,U,0],[1,W,U,500],[2,B,U,0],[3,B,U,500],[0,W,U,3000],[4,W,U,500],[0,W,B,500],[2,B,W,500],[1,W,B,500],[3,B,W,500]];
 async function next(spec,prev){
 const valid=spec.filter(([i])=>prev[i]?.out>0n);
 if(!valid.length)return spec.map(()=>null);
 const batch=await multi(valid.map(([i,a,b,f])=>swap(a,b,prev[i].out,f)),n);
 return spec.map(([i])=>{if(!prev[i]?.out)return null;const item=batch.shift();return item?.out?{out:item.out,gas:prev[i].gas+item.gas}:null})
 }
 const mid=await next(legs,first);
 const end=await next([[6,B,U,500],[7,W,U,500],[8,B,U,500],[9,W,U,500]],mid);
 const quotes=[...mid.slice(0,6),...end].map(v=>{
 if(!v)return null;
 const out=Number(v.out)/1e6,gas=((v.gas+110000)*(base+1000000)+l1)*eth/1e18;
 if(!(out>0&&out<200&&gas>=0&&Number.isFinite(gas)))return null;
 return {gross:out-100,gas,net:out*.999-100-gas}
 });
 if(!quotes.some(Boolean))throw Error('No routes');
 return {n,ts,eth,base,l1,quotes}
}
function fresh(){return {cash:1000,peak:1000,dd:0,count:0,loss:0,wins:0,signals:0,unfilled:0,pending:null,last:0,gaps:0,missed:0,errors:0,totals:names.map(()=>({count:0,sum:0,best:null,positive:0}))}}
function record(s,r,live){
 if(r.n<=s.last)throw Error('Old block');
 if(live&&s.last)s.gaps+=r.n-s.last-1;s.last=r.n;s.count++;
 let best=-1;
 r.quotes.forEach((v,i)=>{if(!v){s.missed++;return}const t=s.totals[i];t.count++;t.sum+=v.net;t.best=t.best===null?v.net:Math.max(t.best,v.net);if(v.net>0)t.positive++;if(best<0||v.net>r.quotes[best].net)best=i});
 r.best=best;r.pnl=null;r.route=null;
 if(s.pending){const p=s.pending;s.pending=null;const q=r.quotes[p.i];
 if(q&&r.ts-p.ts<=35){r.pnl=q.net;r.route=p.i;s.cash+=q.net;if(q.net>0)s.wins++;else s.loss++;s.peak=Math.max(s.peak,s.cash);s.dd=Math.max(s.dd,1-s.cash/s.peak)}else s.unfilled++
 }else if(r.quotes[best].net>0&&s.dd<.05&&s.cash>=101){s.pending={i:best,ts:r.ts};s.signals++}
 r.balance=s.cash;return r
}
async function head(){if(Number(await rpc('eth_chainId'))!==8453)throw Error('Wrong chain');const h=await header();if(!(Math.abs(Date.now()/1000-h.ts)<60))throw Error('Stale block');return h}
async function historical(h,age,rate){
 const b=await header(hex(h.n-Math.round(age*rate)));if(Math.abs(h.ts-b.ts-age)>45)throw Error('Block time');return scan(b)
}

const fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'records');fs.mkdirSync(dir,{recursive:true});
const file=path.join(dir,'state.json'),tmp=file+'.tmp';
let s=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):fresh();
const interval=Number(process.env.POLL_MS||5000);
if(!Number.isFinite(interval)||interval<0||(!process.env.BASE_RPC_URL&&interval<1500))throw Error('Use a dedicated Base endpoint for fast polling');
function checkpoint(){fs.writeFileSync(tmp,JSON.stringify(s,null,2));fs.renameSync(tmp,file)}
function append(r){const day=new Date(r.ts*1000).toISOString().slice(0,10);fs.appendFileSync(path.join(dir,day+'.jsonl'),JSON.stringify(r)+'\n')}
let quit=false;
process.on('SIGINT',()=>{quit=true});
async function monitor(){
 let previous=0;
 while(!quit){
 let r;
 try{
 const h=await head();
 if(!s.start)s.start=h.ts;
 if(h.ts-s.start>=30*86400){console.log('30 day window ended. Review records.');break}
 if(h.n<=s.last){await pause(1000);continue}
 let b=h;
 if(interval===0&&s.last&&h.n>s.last+1&&h.n-s.last<=40)b=await header(hex(s.last+1));
 r=await scan(b);
 if(Date.now()/1000-r.ts>35)throw Error('stale result');
 previous=0
 }catch(e){s.errors++;if(s.pending){s.pending=null;s.unfilled++}checkpoint();console.warn(new Date().toISOString(),e.message);await pause(Math.min(60000,3000*2**Math.min(previous++,5)));continue}
 record(s,r,true);append(r);checkpoint();
 console.log(new Date(r.ts*1000).toISOString(),r.n,names[r.best],r.quotes[r.best].net.toFixed(5),'USDC | cash',s.cash.toFixed(5),'| signals',s.signals,'| gaps',s.gaps);
 if(s.dd>=.05)break;
 await pause(interval)
 }
}
if(process.argv.includes('--test')){
 const assert=require('node:assert/strict');
 const sample=(n,ts,net)=>({n,ts,quotes:names.map((_,i)=>({net:i===0?net:-1}))});
 let t=fresh();record(t,sample(1,1,-1),true);assert.equal(t.cash,1000);record(t,sample(2,2,1),true);assert.equal(t.cash,1000);
 record(t,sample(3,3,-.25),true);assert.equal(t.cash,999.75);record(t,sample(4,4,.2),true);record(t,sample(7,60,1),true);assert.equal(t.unfilled,1);assert.equal(t.gaps,2);assert.throws(()=>record(t,sample(7,60,0),true));console.log('Tests passed')
}else if(process.argv.includes('--once'))head().then(scan).then(console.log).catch(e=>{console.error(e.message,e.cause?.code);process.exitCode=1});
else monitor().catch(e=>{console.error(e);process.exitCode=1})

