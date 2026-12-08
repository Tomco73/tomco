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
// V85 - المعادلة الجديدة: كل شي على متوسط البيع فقط (ذهب + عملات + عروض)
//      حذف Empulse نهائياً + إضافة جنيهنا
//      مفاتيح الشراء/النقدي في rates.json = متوسط البيع (للتوافق مع التطبيق)
// V84 - إضافة مصدرين: ETCurrency + أخبار السودان (سحب حي)
// V83 - الاستخراج يقرا الشراء الحقيقي من صفحة تفاصيل الدولار (rate/usd)
// V194 - القاعدتان الجديدتان:
// 1) الأساس = أعلى سعر شراء للدولار النقدي - السوق الموازي (من صفحة Rate Sudan)
//    وكل العملات + عروض المنتجات تُحسب منه: سعر العملة = شراء الدولار النقدي ÷ وحداتها في الدولار
// 2) USDT = متوسط سعر البيع (متوسط كل عروض البيع من كل المصادر) - ما أعلى سعر بيع
async function trySources(){
  const out=[];
  const sellPrices=[]; // كل عروض بيع USDT الفردية
  const buyPrices=[];  // كل أسعار شراء USDT (لمتوسط الشراء)
  const push=(name,sell,buy)=>{ sell=num(sell); buy=num(buy); if(inRange(sell,8000,20000)) out.push({name,sell,buy:buy||sell}); };
  const pushSell=(p)=>{ p=num(p); if(inRange(p,8000,20000)) sellPrices.push(p); };
  const pushBuy=(p)=>{ p=num(p); if(inRange(p,8000,20000)) buyPrices.push(p); };
  // 1 - Sudan Alaan Plus
  try{ const j=await fetchJSON('https://ratesudan.com/api/rates'); const u=j?.usdt||j?.USDT||j?.data?.usdt; if(u){ push('Sudan Alaan Plus', u.sell??u.price, u.buy); if(u.sell!=null) pushSell(u.sell??u.price); if(u.buy!=null) pushBuy(u.buy); } }catch(e){ log('Sudan Alaan Plus fail', e.message); }
  // 2 - Rate Sudan: رقم USDT من الرئيسية + شراء الدولار النقدي من صفحة التفاصيل
  //    تنبيه: الصفحة الرئيسية بتعرض سعر البيع (12,071.7) مش الشراء،
  //    فالشراء الحقيقي لازم يتقرا من صفحة التفاصيل ratesudan.com/rate/usd
  //    الفيها "شراء 11,551.19" و "بيع 12,071.7" منفصلين.
  try{
    const t=await fetchText('https://ratesudan.com/');
    const m=t.match(/USDT[^0-9]{0,20}([0-9,]{4,7})/i);
    if(m){ push('Rate Sudan', m[1]); pushSell(m[1]); }
  }catch(e){ log('Rate Sudan home fail', e.message); }
  // صفحة تفاصيل Rate Sudan (الشراء النقدي) محذوفة - المعادلة الجديدة ما بتستعمل الشراء النقدي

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
  // 5 - Empulse.ai: محذوف نهائياً (V85) - مؤشره العام بعيد عن السوق (10,000 مقابل ~12,300)
  // 6 - OKX P2P: متوسط كل إعلانات البيع
  try{
    const j=await fetchJSON('https://www.okx.com/v3/c2c/tradingOrders/getMarketplaceAds?quoteCurrency=SDG&baseCurrency=USDT&side=sell');
    const arr=j?.data?.sell||[];
    let sum=0, n=0;
    for(const a of arr){ const p=num(a?.price); if(inRange(p,8000,20000)){ sum+=p; n++; pushSell(p); } }
    if(n) push('OKX P2P', sum/n);
  }catch(e){ log('OKX fail', e.message); }
  // 7 - ETCurrency: سعر P2P (يتحدث كل ساعة) - بيع وشراء الدولار من عروض USDT P2P
  try{
    const t=await fetchText('https://etcurrency.com/ar/usd-to-sdg-black-market');
    const norm=t.replace(/<[^>]*>/g,' ').replace(/[٠-٩]/g, d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    const sm=norm.match(/بيع[^0-9]{0,40}([0-9,]{4,7}(?:\.[0-9]+)?)/);
    const bm=norm.match(/شراء[^0-9]{0,40}([0-9,]{4,7}(?:\.[0-9]+)?)/);
    const s=sm?num(sm[1]):null, b=bm?num(bm[1]):null;
    if(inRange(s,8000,20000) && inRange(b,8000,20000) && s>b){ push('ETCurrency', s, b); pushSell(s); pushBuy(b); }
    else log('ETCurrency rejected', b, s);
  }catch(e){ log('ETCurrency fail', e.message); }
  // 8 - أخبار السودان: سعر USDT من أحدث مقال عن أسعار الدولار
  //    تنبيه: ما فيهو رابط ثابت لسعر اليوم - المقالات بتتغير كل يوم،
  //    فالكود بيجيب أحدث مقالات الرئيسية وبيقرا سعر USDT من أول مقال يلقا فيهو.
  try{
    const home=await fetchText('https://www.sudanakhbar.com/');
    const links=[...new Set([...home.matchAll(/href=["'](\/\d{6,}[^"']*)["']/g)].map(m=>m[1]))].slice(0,5);
    let done=false;
    for(const l of links){
      if(done) break;
      try{
        const t=await fetchText('https://www.sudanakhbar.com'+l);
        const norm=t.replace(/<[^>]*>/g,' ').replace(/[٠-٩]/g, d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
        const sm=norm.match(/USDT[\s\S]{0,300}مقابل\s*([0-9,]{4,7}(?:\.[0-9]+)?)[^0-9]{0,50}للبيع/);
        const bm=norm.match(/USDT[\s\S]{0,300}نحو\s*([0-9,]{4,7}(?:\.[0-9]+)?)[^0-9]{0,40}للشراء/);
        const s=sm?num(sm[1]):null, b=bm?num(bm[1]):null;
        if(inRange(s,8000,20000) && inRange(b,8000,20000) && s>b){ push('أخبار السودان', s, b); pushSell(s); pushBuy(b); done=true; }
      }catch(e){ /* جرّب المقال البعدو */ }
    }
    if(!done) log('Sudan Akhbar: no USDT price in latest articles');
  }catch(e){ log('Sudan Akhbar fail', e.message); }
  // 9 - جنيهنا: سعر USDT - بيع وشراء (صفحة ثابتة)
  try{
    const t=await fetchText('https://jinehna.vercel.app/currency/USDT');
    const norm=t.replace(/<[^>]*>/g,' ').replace(/[٠-٩]/g, d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    const sm=norm.match(/سعر البيع[^0-9]{0,30}([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]+)?)/);
    const bm=norm.match(/سعر الشراء[^0-9]{0,30}([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]+)?)/);
    const s=sm?num(sm[1]):null, b=bm?num(bm[1]):null;
    if(inRange(s,8000,20000) && inRange(b,8000,20000) && s>b){ push('جنيهنا', s, b); pushSell(s); pushBuy(b); }
    else log('Jinehna rejected', b, s);
  }catch(e){ log('Jinehna fail', e.message); }
  return { out, sellPrices, buyPrices };
}
async function goldPrice(){
  // الذهب: من سعر الأونصة العالمي × متوسط بيع USDT ÷ 31.1035 = جرام عيار 24
  try{
    const j=await fetchJSON('https://data-asg.goldprice.org/dbXRates/USD');
    const ounce=num(j?.items?.[0]?.currUSD); // USD per ounce
    return ounce;
  }catch(e){ log('gold fail', e.message); return null; }
}
const { out: offers, sellPrices, buyPrices } = await trySources();
log('offers', offers);
log('usdt sell offers', sellPrices.length);
const usdtAvg = sellPrices.length ? sellPrices.reduce((a,b)=>a+b,0)/sellPrices.length : null;
const usdtBuyAvg = buyPrices.length ? buyPrices.reduce((a,b)=>a+b,0)/buyPrices.length : null;
if(usdtAvg==null){ log('NO OFFERS - keep old file'); process.exit(0); }
const ounceUSD = await goldPrice();
let gold=null;
if(ounceUSD && usdtAvg){ const gram24 = (ounceUSD * usdtAvg) / 31.1035; gold={ ounce_usd: ounceUSD, gram24: Math.round(gram24), gram24_sell: Math.round(gram24), source:'GoldPrice.org x متوسط البيع', updated: nowISO }; }
const updated_ar = new Date().toLocaleString('ar-SD',{timeZone:'Africa/Khartoum'});
const data={
  version:'V85',
  updated: nowISO,
  updated_ar,
  // المعادلة الجديدة (V85): كل شي على متوسط البيع فقط - الذهب + العملات + العروض
  // حتى مفاتيح الشراء/النقدي = متوسط البيع، عشان ما في حتة في التطبيق تسحب سعر شراء قديم
  cashUSD:{ buy: usdtAvg, source:'متوسط البيع - كل المصادر', fallback:false },
  usd_parallel:{ buy: usdtAvg, sell: usdtAvg, source:'متوسط البيع', fallback:false },
  bestUSD:{ buy: usdtAvg, sell: usdtAvg, name:'متوسط البيع', price: usdtAvg },
  // القاعدة 2: USDT - متوسط البيع
  usdt:{ sell: usdtAvg, buy: usdtAvg, source:'متوسط البيع', fallback:false, offers },
  bestUSDT:{ sell: usdtAvg, buy: usdtAvg, name:'متوسط البيع' },
  best_usdt:{ sell: usdtAvg, buy: usdtAvg, name:'متوسط البيع' },
  official:{ buy:null, sell:null },
  gold,
  sources_count: offers.length,
  all_sources: offers,
  cash_buy: usdtAvg, // = متوسط البيع (الاسم قديم للتوافق - القيمة جديدة)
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
data.usd_parallel = { ...data.usd_parallel, price: usdtAvg, value: usdtAvg, rate: usdtAvg };
data.bestUSD = { ...data.bestUSD, price: usdtAvg, value: usdtAvg, rate: usdtAvg };
data.USD = usdtAvg;
data.usd = usdtAvg;
data.updatedAt = data.updated; // كان الكود يفتش updatedAt ويرفض السعر لو ما لقاه

fs.writeFileSync('rates.json', JSON.stringify(data,null,2));
log('WROTE V85 avgSell=', usdtAvg);
