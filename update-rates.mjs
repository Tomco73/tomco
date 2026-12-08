import fs from 'node:fs';
const TIMEOUT = 12000;
const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile)';
const log = (...a) => console.log('[rates]', ...a);
const nowISO = new Date().toISOString();
async function fetchWithTimeout(url, opts={}) {
  const c = new AbortController();
  const t = setTimeout(()=>c.abort(), TIMEOUT);
  try { const r = await fetch(url, {...opts, signal: c.signal, headers:{'User-Agent':UA, ...(opts.headers||{})}}); return r; } finally { clearTimeout(t); }
}
async function fetchJSON(url){ const r=await fetchWithTimeout(url); if(!r.ok) throw new Error('HTTP '+r.status); return await r.json(); }
async function fetchText(url){ const r=await fetchWithTimeout(url); if(!r.ok) throw new Error('HTTP '+r.status); return await r.text(); }
function num(v){ if(v==null) return null; if(typeof v==='number') return Number.isFinite(v)?v:null; const s=String(v).replace(/[^0-9.\-]/g,''); const n=parseFloat(s); return Number.isFinite(n)?n:null; }
function inRange(v,lo,hi){ return v!=null && v>=lo && v<=hi; }
// V194 - القاعدتان الجديدتان:
// 1) الأساس = أعلى سعر شراء للدولار النقدي - السوق الموازي (من صفحة Rate Sudan)
//    وكل العملات + عروض المنتجات تُحسب منه: سعر العملة = شراء الدولار النقدي ÷ وحداتها في الدولار
// 2) USDT = متوسط سعر البيع (متوسط كل عروض البيع من كل المصادر) - ما أعلى سعر بيع
async function trySources(){
  const out=[];
  const sellPrices=[]; // كل عروض بيع USDT الفردية
  const buyPrices=[];  // كل أسعار شراء USDT (لمتوسط الشراء)
  let cashBuy=null;    // أعلى شراء للدولار النقدي
  const push=(name,sell,buy)=>{ sell=num(sell); buy=num(buy); if(inRange(sell,8000,20000)) out.push({name,sell,buy:buy||sell}); };
  const pushSell=(p)=>{ p=num(p); if(inRange(p,8000,20000)) sellPrices.push(p); };
  const pushBuy=(p)=>{ p=num(p); if(inRange(p,8000,20000)) buyPrices.push(p); };
  // 1 - Sudan Alaan Plus
  try{ const j=await fetchJSON('https://ratesudan.com/api/rates'); const u=j?.usdt||j?.USDT||j?.data?.usdt; if(u){ push('Sudan Alaan Plus', u.sell??u.price, u.buy); if(u.sell!=null) pushSell(u.sell??u.price); if(u.buy!=null) pushBuy(u.buy); } }catch(e){ log('Sudan Alaan Plus fail', e.message); }
  // 2 - Rate Sudan (صفحة): رقم USDT + شراء الدولار النقدي من قسم السوق الموازي
  try{
    const tRaw=await fetchText('https://ratesudan.com/');
    const t=tRaw.replace(/[٠-٩]/g, function(d){ return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
    const m=t.match(/USDT[^0-9]{0,20}([0-9,]{4,7})/i);
    if(m){ push('Rate Sudan', m[1]); pushSell(m[1]); }
    const sec=t.match(/السوق الموازي[\s\S]{0,2000}/);
    const seg=sec?sec[0]:t;
    let bm=seg.match(/([0-9,]{4,7}(?:\.[0-9]+)?)\s*جنيه/);
    if(!bm) bm=seg.match(/شراء[^0-9]{0,30}([0-9,]{4,7}(?:\.[0-9]+)?)/);
    if(bm){ const c=num(bm[1]); if(inRange(c,8000,20000)) cashBuy=c; }
  }catch(e){ log('Rate Sudan fail', e.message); }
  // 3 - Mtgr-SD
  try{ const j=await fetchJSON('https://mtgr-sd.com/api/rates'); const u=j?.usdt||j?.USDT; if(u){ push('Mtgr-SD', u.sell??u.price, u.buy); if(u.sell!=null) pushSell(u.sell??u.price); if(u.buy!=null) pushBuy(u.buy); } }catch(e){ log('Mtgr-SD fail', e.message); }
  // 4 - Binance P2P: متوسط كل عروض البيع (SELL)
  try{
    const r=await fetchWithTimeout('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({asset:'USDT',fiat:'SDG',tradeType:'SELL',page:1,rows:10})});
    const j=await r.json(); const arr=j?.data||[];
    let sum=0, n=0;
    for(const a of arr){ const p=num(a?.adv?.price); if(inRange(p,8000,20000)){ sum+=p; n++; pushSell(p); } }
    if(n) push('Binance P2P', sum/n, sum/n);
  }catch(e){ log('Binance fail', e.message); }
  // 5 - Empulse.ai
  try{ const j=await fetchJSON('https://empulse.ai/api/usdt-sdg'); if(j?.sell){ push('Empulse.ai', j.sell, j.buy); pushSell(j.sell); if(j.buy!=null) pushBuy(j.buy); } }catch(e){ log('Empulse fail', e.message); }
  // 6 - OKX P2P: متوسط كل إعلانات البيع
  try{
    const j=await fetchJSON('https://www.okx.com/v3/c2c/tradingOrders/getMarketplaceAds?quoteCurrency=SDG&baseCurrency=USDT&side=sell');
    const arr=j?.data?.sell||[];
    let sum=0, n=0;
    for(const a of arr){ const p=num(a?.price); if(inRange(p,8000,20000)){ sum+=p; n++; pushSell(p); } }
    if(n) push('OKX P2P', sum/n);
  }catch(e){ log('OKX fail', e.message); }
  if(cashBuy==null && buyPrices.length){ cashBuy=Math.max.apply(null, buyPrices); log('cashBuy fallback = max USDT buy', cashBuy); }
  return { out, sellPrices, buyPrices, cashBuy };
}
async function goldPrice(){
  // الذهب: من سعر الأونصة العالمي × متوسط بيع USDT ÷ 31.1035 = جرام عيار 24
  try{
    const j=await fetchJSON('https://data-asg.goldprice.org/dbXRates/USD');
    const ounce=num(j?.items?.[0]?.currUSD); // USD per ounce
    return ounce;
  }catch(e){ log('gold fail', e.message); return null; }
}
const { out: offers, sellPrices, buyPrices, cashBuy } = await trySources();
log('offers', offers);
log('cashBuy', cashBuy, 'usdt sell offers', sellPrices.length);
const usdtAvg = sellPrices.length ? sellPrices.reduce((a,b)=>a+b,0)/sellPrices.length : null;
const usdtBuyAvg = buyPrices.length ? buyPrices.reduce((a,b)=>a+b,0)/buyPrices.length : null;
if(usdtAvg==null && cashBuy==null){ log('NO OFFERS - keep old file'); process.exit(0); }
const ounceUSD = await goldPrice();
let gold=null;
if(ounceUSD && usdtAvg){ const gram24 = (ounceUSD * usdtAvg) / 31.1035; gold={ ounce_usd: ounceUSD, gram24: Math.round(gram24), gram24_sell: Math.round(gram24), source:'GoldPrice.org x USDT متوسط', updated: nowISO }; }
const updated_ar = new Date().toLocaleString('ar-SD',{timeZone:'Africa/Khartoum'});
const data={
  version:'V82',
  updated: nowISO,
  updated_ar,
  // القاعدة 1: الدولار النقدي - أعلى شراء (الأساس لكل العملات والعروض)
  cashUSD:{ buy: cashBuy, source:'Rate Sudan - السوق الموازي', fallback:false },
  usd_parallel:{ buy: cashBuy, sell: null, source:'الدولار النقدي - شراء', fallback:false },
  bestUSD:{ buy: cashBuy, sell: null, name:'الدولار النقدي', price: cashBuy },
  // القاعدة 2: USDT - متوسط البيع
  usdt:{ sell: usdtAvg, buy: usdtBuyAvg, source:'متوسط البيع', fallback:false, offers },
  bestUSDT:{ sell: usdtAvg, buy: usdtBuyAvg, name:'متوسط البيع' },
  best_usdt:{ sell: usdtAvg, buy: usdtBuyAvg, name:'متوسط البيع' },
  official:{ buy:null, sell:null },
  gold,
  sources_count: offers.length,
  all_sources: offers,
  cash_buy: cashBuy,
  usdt_avg_sell: usdtAvg,
};

// مفاتيح التوافق: التطبيق يقرأ مفاتيح USDT أولاً (bestUSDT.price ثم usdt.sell ثم usdt_price)
// لذلك مفاتيح USDT = المتوسط، ومفاتيح USD = الشراء النقدي
data.usdt_price = usdtAvg;
data.usdt_sell = usdtAvg;
data.USDT = usdtAvg;
data.usdtPrice = usdtAvg;
data.usdt = { ...data.usdt, price: usdtAvg, value: usdtAvg, rate: usdtAvg, price_sdg: usdtAvg };
data.bestUSDT = { ...data.bestUSDT, price: usdtAvg, value: usdtAvg, rate: usdtAvg };
data.best_usdt = { ...data.best_usdt, price: usdtAvg, value: usdtAvg, rate: usdtAvg };
data.usd_parallel = { ...data.usd_parallel, price: cashBuy, value: cashBuy, rate: cashBuy };
data.bestUSD = { ...data.bestUSD, price: cashBuy, value: cashBuy, rate: cashBuy };
data.USD = cashBuy;
data.usd = cashBuy;
data.updatedAt = data.updated; // كان الكود يفتش updatedAt ويرفض السعر لو ما لقاه

fs.writeFileSync('rates.json', JSON.stringify(data,null,2));
log('WROTE V82 cashBuy=', cashBuy, 'usdtAvg=', usdtAvg);
