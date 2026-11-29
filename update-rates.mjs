// update-rates.mjs — TOMCO
// يجلب الأسعار من المصادر الموازية الحقيقية، يختار الأعلى، ويكتب rates.json
// يشغّل كل 30 ثانية عبر GitHub Actions (انظر .github/workflows/update-rates.yml)
// لا يستخدم السعر الرسمي لبنك الخرطوم أبداً لحساب الموازي — الرسمي يُحفظ للمقارنة فقط.

import fs from 'node:fs';

const OUT = 'rates.json';
const TIMEOUT = 25000;

function nowISO(){ return new Date().toISOString(); }
function dateSD(){ const d=new Date(); return d.getDate()+'/'+(d.getMonth()+1)+'/'+d.getFullYear(); }
function timeHM(){ const d=new Date(); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }

async function fetchText(url){
  const ctrl = new AbortController();
  const to = setTimeout(()=>ctrl.abort(), TIMEOUT);
  try{
    const r = await fetch(url, { signal: ctrl.signal, headers:{ 'User-Agent':'Mozilla/5.0 TOMCO-rates-bot' } });
    if(!r.ok) throw new Error('HTTP '+r.status+' '+url);
    return await r.text();
  } finally { clearTimeout(to); }
}
async function fetchJSON(url){
  const t = await fetchText(url);
  return JSON.parse(t);
}

// ---------- helpers ----------
function nums(txt){
  // كل الأرقام بصيغة 12,148 أو 12148 أو 12,093.01
  const out=[];
  const re=/(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{4,}(?:\.\d+)?)/g;
  let m; while((m=re.exec(txt))!==null){ const v=parseFloat(m[1].replace(/,/g,'')); if(v>100 && v<100000) out.push(v); }
  return out;
}
function pickHighest(arr){ return arr.length? Math.max(...arr): null; }
function pickInRange(v, lo=5000, hi=30000){ return (v && v>=lo && v<=hi)? v : null; }

// ---------- 1) OpenRate — Binance + OKX P2P USDT/SDG ----------
async function fromOpenRate(){
  // https://openrate.live/p2p/markets/sdg — فيه جدول ALL | buy | sell لكل منصة
  const html = await fetchText('https://openrate.live/p2p/markets/sdg');
  const out = { binance:{buy:null,sell:null}, okx:{buy:null,sell:null} };
  // قسم Binance: أول جدول ALL بعد كلمة Binance
  const bi = html.indexOf('Binance');
  const oi = html.indexOf('OKX');
  if(bi!==-1){
    const seg = html.slice(bi, oi!==-1? oi : bi+4000);
    const m = seg.match(/ALL[\s\S]{0,300}?([\d,]+\.?\d*)\s*\|\s*([\d,]+\.?\d*)/) || seg.match(/([\d,]{4,})[^0-9]{0,20}([\d,]{4,})/);
    if(m){ out.binance.buy=parseFloat(m[1].replace(/,/g,'')); out.binance.sell=parseFloat(m[2].replace(/,/g,'')); }
  }
  if(oi!==-1){
    const seg = html.slice(oi, oi+4000);
    const m = seg.match(/ALL[\s\S]{0,300}?([\d,]+\.?\d*)\s*\|\s*([\d,]+\.?\d*)/) || seg.match(/([\d,]{4,})[^0-9]{0,20}([\d,]{4,})/);
    if(m){ out.okx.buy=parseFloat(m[1].replace(/,/g,'')); out.okx.sell=parseFloat(m[2].replace(/,/g,'')); }
  }
  return out;
}

// ---------- 2) ETCurrency — USD موازي + رسمي ----------
async function fromETCurrency(){
  const html = await fetchText('https://etcurrency.com/usd-to-sdg-black-market');
  let buy=null, sell=null, official=null;
  // "Buy Rate, 12,093.01, SDG/USD, Sell Rate, 12,176"
  let m = html.match(/Buy Rate[^0-9]{0,10}([\d,]+\.?\d*)[^0-9]{0,40}Sell Rate[^0-9]{0,10}([\d,]+\.?\d*)/i);
  if(m){ buy=parseFloat(m[1].replace(/,/g,'')); sell=parseFloat(m[2].replace(/,/g,'')); }
  if(!buy){
    m = html.match(/([\d,]{4,}\.?\d*)\s*SDG to buy[^0-9]{0,80}([\d,]{4,}\.?\d*)\s*SDG to sell/i)
      || html.match(/([\d,]{4,})[^0-9]{0,30}to buy[^0-9]{0,80}([\d,]{4,})/i);
    if(m){ buy=parseFloat(m[1].replace(/,/g,'')); sell=parseFloat(m[2].replace(/,/g,'')); }
  }
  const om = html.match(/Official[^0-9]{0,20}([\d,]+\.?\d*)/i) || html.match(/Central Bank[^0-9]{0,40}([\d,]{3,}\.?\d*)/i);
  if(om) official=parseFloat(om[1].replace(/,/g,''));
  return { buy, sell, official };
}

// ---------- 3) Rate Sudan — USD موازي ----------
async function fromRateSudan(){
  const html = await fetchText('https://www.ratesudan.com/en/guides');
  // "Dollar today Buy 11,750 Sell 12,460"
  const m = html.match(/Dollar today[^0-9]{0,20}Buy[^0-9]{0,10}([\d,]+)[^0-9]{0,20}Sell[^0-9]{0,10}([\d,]+)/i)
    || html.match(/Buy[^0-9]{0,10}([\d,]{4,})[^0-9]{0,20}Sell[^0-9]{0,10}([\d,]{4,})/i);
  if(!m) return { buy:null, sell:null };
  return { buy: parseFloat(m[1].replace(/,/g,'')), sell: parseFloat(m[2].replace(/,/g,'')) };
}

// ---------- 4) الذهب — GoldPrice.org + GoldPrice.com ----------
async function fromGold(){
  let ozUSD=null;
  try{
    const j = await fetchJSON('https://data-asg.goldprice.org/dbXRates/USD');
    const it = j?.items?.[0];
    ozUSD = it?.xauPrice || it?.currUSD || null;
  }catch(e){}
  if(!ozUSD){
    try{
      const html = await fetchText('https://www.goldprice.com/');
      const m = html.match(/\$([\d,]+\.\d{2})\s*per troy ounce/i) || html.match(/gold is \$([\d,]+\.\d{2})/i);
      if(m) ozUSD = parseFloat(m[1].replace(/,/g,''));
    }catch(e){}
  }
  return ozUSD;
}

// ---------- Main ----------
async function main(){
  const results = await Promise.allSettled([fromOpenRate(), fromETCurrency(), fromRateSudan(), fromGold()]);
  const open = results[0].status==='fulfilled'? results[0].value : { binance:{}, okx:{} };
  const etc  = results[1].status==='fulfilled'? results[1].value : {};
  const rs   = results[2].status==='fulfilled'? results[2].value : {};
  const ozUSD= results[3].status==='fulfilled'? results[3].value : null;

  const errors = results.map((r,i)=> r.status==='rejected'? ['OpenRate','ETCurrency','RateSudan','Gold'][i]+': '+String(r.reason?.message||r.reason) : null).filter(Boolean);
  console.log('OpenRate:', JSON.stringify(open));
  console.log('ETCurrency:', JSON.stringify(etc));
  console.log('RateSudan:', JSON.stringify(rs));
  console.log('Gold oz USD:', ozUSD);
  if(errors.length) console.log('Warnings:', errors.join(' | '));

  // --- USDT: الأعلى من كل بيع موازي حقيقي (تجاهل شراء OKX الرسمي ~600) ---
  const usdtSells = [open.binance?.sell, open.okx?.sell].map(pickInRange).filter(Boolean);
  const usdtBuys  = [open.binance?.buy].map(pickInRange).filter(Boolean); // Binance buy فقط — OKX buy رسمي
  const bestUSDT = pickHighest(usdtSells);
  if(!bestUSDT){
    console.error('FATAL: no valid USDT parallel sell found — not overwriting rates.json');
    process.exit(1);
  }
  const bestUSDTBuy = usdtBuys.length? Math.max(...usdtBuys) : bestUSDT;

  // --- USD موازي: الأعلى من بيع ETCurrency + Rate Sudan (للمعلومة، التطبيق يوحد على bestUSDT) ---
  const usdSells = [etc.sell, rs.sell].map(pickInRange).filter(Boolean);
  const usdBuys  = [etc.buy, rs.buy].map(pickInRange).filter(Boolean);
  const bestUSDSell = usdSells.length? Math.max(...usdSells) : null;
  const bestUSDBuy  = usdBuys.length? Math.max(...usdBuys) : null;
  const officialUSD = pickInRange(etc.official, 100, 2000) || 509.07;

  // --- ذهب ---
  const goldOzUSD = (ozUSD && ozUSD>1000 && ozUSD<10000)? ozUSD : 3654.27; // fallback آخر قيمة معروفة لو فشل الجلب
  const goldGramParallel = Math.round((goldOzUSD/31.1035)*bestUSDT);

  // --- باقي العملات: من bestUSDT ÷ سعر العملة مقابل الدولار ---
  const cross = { SAR:3.75, AED:3.673, EGP:47.5, EUR:1.16, KWD:0.307, QAR:3.64, GBP:1.34, TRY:42.0, ETB:155.0 };
  const meta = {
    SAR:['الريال السعودي','Saudi Riyal','🇸🇦'], AED:['الدرهم الإماراتي','UAE Dirham','🇦🇪'],
    EGP:['الجنيه المصري','Egyptian Pound','🇪🇬'], EUR:['اليورو','Euro','🇪🇺'],
    KWD:['الدينار الكويتي','Kuwaiti Dinar','🇰🇼'], QAR:['الريال القطري','Qatari Riyal','🇶🇦'],
    GBP:['الجنيه الإسترليني','British Pound','🇬🇧'], TRY:['الليرة التركية','Turkish Lira','🇹🇷'],
    ETB:['البير الإثيوبي','Ethiopian Birr','🇪🇹'],
  };
  const rates = [{ code:'USD', ar:'الدولار الأمريكي', en:'US Dollar', flag:'🇺🇸', parallel:bestUSDT, official:officialUSD }];
  for(const [code, perUSD] of Object.entries(cross)){
    rates.push({ code, ar:meta[code][0], en:meta[code][1], flag:meta[code][2], parallel: Math.round(bestUSDT/perUSD), official: Math.round(officialUSD/perUSD) });
  }

  const data = {
    updatedAt: nowISO(),
    date: dateSD(),
    source: 'TOMCO server - highest parallel',
    bestUSDT: { name:'Binance P2P - OpenRate', price:bestUSDT, buy:bestUSDTBuy, sell:bestUSDT, time:timeHM(), date:dateSD() },
    bestUSD: { name:'Rate Sudan - sell', buy:bestUSDBuy, sell:bestUSDSell, etCurrency_buy:etc.buy||null, etCurrency_sell:etc.sell||null },
    usdParallel: bestUSDT,
    usdOfficial: officialUSD,
    gold: {
      price: goldGramParallel,
      ounceUSD: goldOzUSD,
      ounceSDG: Math.round(goldOzUSD*bestUSDT),
      gramUSD: Math.round((goldOzUSD/31.1035)*100)/100,
      date: dateSD(),
      gramLocalSDG: 70588, ounceLocalSDG: 2197743,
      note: 'price = parallel-based for app (oz USD /31.1035 * bestUSDT). gramLocalSDG = Sudan local market (MeltValue) using ~600 rate.'
    },
    sources: [
      { name:'Binance P2P - OpenRate', type:'USDT', buy:open.binance?.buy||null, sell:open.binance?.sell||null },
      { name:'OKX P2P - OpenRate', type:'USDT', buy:open.okx?.buy||null, sell:open.okx?.sell||null, note:'buy is official, sell is parallel' },
      { name:'ETCurrency', type:'USD parallel', buy:etc.buy||null, sell:etc.sell||null },
      { name:'Rate Sudan', type:'USD parallel', buy:rs.buy||null, sell:rs.sell||null },
      { name:'Central Bank of Sudan - via ETCurrency', type:'USD official', price:officialUSD },
      { name:'GoldPrice.org / GoldPrice.com', type:'Gold ounce', priceUSD:goldOzUSD },
    ],
    rates,
    _warnings: errors,
  };

  fs.writeFileSync(OUT, JSON.stringify(data, null, 2), 'utf8');
  console.log('Wrote', OUT, 'bestUSDT=', bestUSDT, 'bestUSD sell=', bestUSDSell, 'gold gram=', goldGramParallel);
}

main().catch(e=>{ console.error(e); process.exit(1); });
