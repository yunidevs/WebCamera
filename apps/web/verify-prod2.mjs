import { chromium } from '@playwright/test';
const WEB='http://localhost:3100', API='http://localhost:4000/api/v1';
const OUT='C:/Users/Yunier/AppData/Local/Temp/promeethub-perf';
import fs from 'node:fs'; fs.mkdirSync(OUT,{recursive:true});
const browser = await chromium.launch();
const PROFILES=[
  {name:'none',latency:0,down:-1,up:-1},
  {name:'10Mbps',latency:50,down:10*125000,up:5*125000},
  {name:'2Mbps',latency:80,down:2*125000,up:1*125000},
  {name:'512Kbps',latency:150,down:512*125,up:256*125},
  {name:'256Kbps',latency:250,down:256*125,up:128*125},
  {name:'128Kbps',latency:400,down:128*125,up:64*125},
];
for(const p of PROFILES){
  const ctx = await browser.newContext({viewport:{width:390,height:844}});
  const page = await ctx.newPage();
  const c = await ctx.newCDPSession(page);
  await c.send('Network.enable');
  if(p.down>0) await c.send('Network.emulateNetworkConditions',{offline:false,latency:p.latency,downloadThroughput:p.down,uploadThroughput:p.up});
  await page.goto(WEB,{waitUntil:'domcontentloaded'});
  await page.evaluate(async(API)=>{await fetch(`${API}/auth/login`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'mike@promeethub.dev',password:'demo1234'})});},API);
  const t0=Date.now();
  await page.goto(`${WEB}/social`,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('.grid-cols-2',{timeout:120000}).catch(()=>{});
  const m = await page.evaluate(()=>{const nav=performance.getEntriesByType('navigation')[0];const res=performance.getEntriesByType('resource');let b=0;res.forEach(r=>b+=r.transferSize||0);return{dcl:Math.round(nav?.domContentLoadedEventEnd??0),load:Math.round(nav?.loadEventEnd??0),bytes:b,reqs:res.length+1,mode:document.documentElement.dataset.netMode||'unset'};});
  console.log(`/social @ ${p.name}: DCL=${m.dcl}ms load=${m.load}ms bytes=${(m.bytes/1024).toFixed(0)}KB reqs=${m.reqs} netMode=${m.mode} wall=${Date.now()-t0}ms`);
  await page.screenshot({path:`${OUT}/prod-social-${p.name}.png`}).catch(()=>{});
  await ctx.close();
}
// SW registration on prod
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(WEB,{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(4000);
  console.log('SW regs:', await page.evaluate(async()=>(await navigator.serviceWorker?.getRegistrations())?.length ?? -1));
  await ctx.close();
}
await browser.close();
console.log('DONE');
