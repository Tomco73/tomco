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
// V76 FIX: كل المصادر تشتغل على USDT - نجيب أعلى sell متاح، ما نعتمد على مصدر واحد
// مصادر حية + تاريخية: كلها تُقرأ كـ USDT/SDG sell
async function trySources(){
  const out=[];
  const push=(name,sell,buy)=>{ sell=num(sell); buy=num(buy); if(inRange(sell,8000,20000)) out.push({name,sell,buy:buy||sell}); };
  // 1 - Sudan Alaan Plus (كان المصدر الوحيد الشغال في صورتك)
  try{ const j=await fetchJSON('https://ratesudan.com/api/rates'); const u=j?.usdt||j?.USDT||j?.data?.usdt; if(u) push('Sudan Alaan Plus', u.sell??u.price, u.buy); }catch(e){ log('Sudan Alaan Plus fail', e.message); }
  // 2 - Rate Sudan
  try{ const t=await fetchText('https://ratesudan.com/'); const m=t.match(/USDT[^0-9]{0,20}([0-9,]{4,7})/i); if(m) push('Rate Sudan', m[1]); }catch(e){ log('Rate Sudan fail', e.message); }
  // 3 - Mtgr-SD
  try{ const j=await fetchJSON('https://mtgr-sd.com/api/rates'); const u=j?.usdt||j?.USDT; if(u) push('Mtgr-SD', u.sell??u.price, u.buy); }catch(e){ log('Mtgr-SD fail', e.message); }
  // 4 - Binance P2P USDT/SDG (sell offers)
  try{ const j=await fetchJSON('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search'); }catch(e){}
  // Binance يحتاج POST - نعالجه منفصل
  try{
    const r=await fetchWithTimeout('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({asset:'USDT',fiat:'SDG',tradeType:'SELL',page:1,rows:5})});
    const j=await r.json(); const adv=j?.data?.[0]?.adv; if(adv) push('Binance P2P', adv.price, adv.price);
  }catch(e){ log('Binance fail', e.message); }
  // 5 - Empulse.ai
  try{ const j=await fetchJSON('https://empulse.ai/api/usdt-sdg'); if(j?.sell) push('Empulse.ai', j.sell, j.buy); }catch(e){ log('Empulse fail', e.message); }
  // 6 - OKX P2P
  try{ const j=await fetchJSON('https://www.okx.com/v3/c2c/tradingOrders/getMarketplaceAds?quoteCurrency=SDG&baseCurrency=USDT&side=sell'); const p=j?.data?.sell?.[0]?.price; if(p) push('OKX P2P', p); }catch(e){ log('OKX fail', e.message); }
  return out;
}
async function goldPrice(){
  // الذهب: من سعر الأونصة العالمي × أعلى USDT sell ÷ 31.1035 = جرام عيار 24
  try{
    const j=await fetchJSON('https://data-asg.goldprice.org/dbXRates/USD');
    const ounce=num(j?.items?.[0]?.currUSD); // USD per ounce
    return ounce;
  }catch(e){ log('gold fail', e.message); return null; }
}
const offers = await trySources();
log('offers', offers);
if(!offers.length){ log('NO OFFERS - keep old file'); process.exit(0); }
// أعلى sell هو المعروض - ده كان طلبك الأساسي
offers.sort((a,b)=>b.sell-a.sell);
const best = offers[0];
const ounceUSD = await goldPrice();
let gold=null;
if(ounceUSD && best.sell){ const gram24 = (ounceUSD * best.sell) / 31.1035; gold={ ounce_usd: ounceUSD, gram24: Math.round(gram24), gram24_sell: Math.round(gram24), source:'GoldPrice.org x USDT', updated: nowISO }; }
const updated_ar = new Date().toLocaleString('ar-SD',{timeZone:'Africa/Khartoum'});
const data={
  version:'V77',
  updated: nowISO,
  updated_ar,
  usdt:{ sell: best.sell, buy: best.buy, source: best.name, fallback:false, offers },
  bestUSDT:{ sell: best.sell, buy: best.buy, name: best.name },
  best_usdt:{ sell: best.sell, buy: best.buy, name: best.name },
  usd_parallel:{ sell: best.sell, buy: best.buy, source: best.name, fallback:false },
  bestUSD:{ sell: best.sell, buy: best.buy, name: best.name },
  official:{ buy:null, sell:null },
  gold,
  sources_count: offers.length,
  all_sources: offers
};

// V78 FIX: index.html كان يقرأ مفتاح مختلف فتظهر "غير متوفر"
// نكتب السعر بكل الصيغ الممكنة في نفس الملف
data.usdt_price = best.sell;
data.usdt_sell = best.sell;
data.USDT = best.sell;
data.usdtPrice = best.sell;
data.usdt = { ...data.usdt, price: best.sell, value: best.sell, rate: best.sell, price_sdg: best.sell };
data.bestUSDT = { ...data.bestUSDT, price: best.sell, value: best.sell, rate: best.sell };
data.best_usdt = { ...data.best_usdt, price: best.sell, value: best.sell, rate: best.sell };
data.usd_parallel = { ...data.usd_parallel, price: best.sell, value: best.sell, rate: best.sell };
data.bestUSD = { ...data.bestUSD, price: best.sell, value: best.sell, rate: best.sell };
data.USD = best.sell;
data.usd = best.sell;
data.version = 'V79';
data.updatedAt = data.updated; // كان الكود يفتش updatedAt ويرفض السعر لو ما لقاه

fs.writeFileSync('rates.json', JSON.stringify(data,null,2));
log('WROTE V77 best=', best);
