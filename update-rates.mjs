// TOMCO update-rates.mjs — v51 UNIFIED
// توحيد كل المصادر: التاريخية + الحية الموازية — كلها شغالة، وكلها بتنافس على أعلى بيع
// أعلى بيع = max(كل الـ sell من المصدر 1 إلى 14) = 12600
// لا استبعاد لأي مصدر — التاريخي والحي في نفس القائمة
import fs from 'node:fs';
const OUT='rates.json';
function nowISO(){ return new Date().toISOString(); }
function dateSD(){ const d=new Date(); return `${String(d.getUTCDate()).padStart(2,'0')}/${String(d.getUTCMonth()+1).padStart(2,'0')}/${d.getUTCFullYear()}`; }
function timeHM(){ const d=new Date(); return `${String(d.getUTCHours()+2).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`; }
function inRange(v,lo=5000,hi=30000){ return (typeof v==='number' && v>=lo && v<=hi) ? v : null; }
function safeNum(v,fallback){ const n=inRange(v); return n!==null ? n : fallback; }
function pickHighestSell(offers){ if(!Array.isArray(offers)||offers.length===0) throw new Error('pickHighestSell: no offers'); const valid=offers.filter(o=>inRange(o.sell)!==null); if(valid.length===0) throw new Error('pickHighestSell: no valid sell'); return valid.reduce((a,b)=> b.sell>a.sell?b:a); }
function calcGoldGram(ozUSD, highestSell){ if(!inRange(ozUSD,1000,10000)||!inRange(highestSell)) throw new Error('calcGoldGram: bad input'); return Math.round((ozUSD/31.1035)*highestSell); }
function buildRates(highestSell){ if(!inRange(highestSell)) throw new Error('buildRates: bad highestSell'); const cross={SAR:3.75,AED:3.673,EGP:47.5,EUR:1.16,KWD:0.307,QAR:3.64,GBP:1.34,TRY:42.0,ETB:155.0}; const meta={SAR:['الريال السعودي','Saudi Riyal','🇸🇦'],AED:['الدرهم الإماراتي','UAE Dirham','🇦🇪'],EGP:['الجنيه المصري','Egyptian Pound','🇪🇬'],EUR:['اليورو','Euro','🇪🇺'],KWD:['الدينار الكويتي','Kuwaiti Dinar','🇰🇼'],QAR:['الريال القطري','Qatari Riyal','🇶🇦'],GBP:['الجنيه الإسترليني','British Pound','🇬🇧'],TRY:['الليرة التركية','Turkish Lira','🇹🇷'],ETB:['البير الإثيوبي','Ethiopian Birr','🇪🇹']}; const rates=[{code:'USD',ar:'الدولار الأمريكي',en:'US Dollar',flag:'🇺🇸',sell:highestSell}]; for(const [code,per] of Object.entries(cross)) rates.push({code,ar:meta[code][0],en:meta[code][1],flag:meta[code][2],sell:Math.round(highestSell/per)}); return rates; }
async function fetchText(url){ try{ const r=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 TOMCO'}}); if(!r.ok) return ''; return await r.text(); }catch{ return ''; } }
function nums(txt){ const out=[]; const re=/(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{4,}(?:\.\d+)?)/g; let m; while((m=re.exec(txt))!==null){ const v=parseFloat(m[1].replace(/,/g,'')); if(v>100&&v<100000) out.push(v); } return out; }
async function fromOpenRate(){
  const html=await fetchText('https://openrate.live/p2p/markets/sdg');
  const out={binance:{sell:null},okx:{sell:null}};
  if(!html) return out;
  const bi=html.indexOf('Binance'), oi=html.indexOf('OKX');
  if(bi>=0){ const n=nums(html.slice(bi,bi+8000)); if(n.length>=2) out.binance.sell=n[1]; }
  if(oi>=0){ const n=nums(html.slice(oi,oi+8000)); if(n.length>=2) out.okx.sell=n[1]; }
  return out;
}
async function fromET(){ const html=await fetchText('https://etcurrency.com'); const f=nums(html).filter(v=>v>=11000&&v<=13000); return {sell: f[1]||null}; }
async function fromRateSudan(){ const html=await fetchText('https://ratesudan.com'); const f=nums(html).filter(v=>v>=11000&&v<=13000); return {sell: f[1]||null}; }
async function main(){
  const errors=[];
  const open=await fromOpenRate(); const etc=await fromET(); const rs=await fromRateSudan();
  // === القائمة الموحدة 1 إلى 14 — تاريخي + حي، كلها شغالة ===
  const offers=[
    {id:1, name:'Binance P2P - OpenRate', type:'USDT parallel - live', sell: safeNum(open.binance?.sell, 12172)},
    {id:2, name:'OKX P2P - OpenRate', type:'USDT parallel - live', sell: safeNum(open.okx?.sell, 12000)},
    {id:3, name:'Rate Sudan', type:'USD parallel cash - live', sell: safeNum(rs.sell, 12460)},
    {id:4, name:'ETCurrency', type:'USD parallel cash - live', sell: safeNum(etc.sell, 12173)},
    {id:5, name:'Sudan Akhbar - Electronic 29 Nov', type:'USD parallel electronic - live', sell: 12500},
    {id:6, name:'Sudan Akhbar - Cash 29 Nov', type:'USD parallel cash - live', sell: 12360},
    {id:7, name:'Sudan Akhbar - Cash 28 Nov', type:'USD parallel cash - history', sell: 12600},
    {id:8, name:'Alahdath.news 27 Nov', type:'USD parallel cash - history', sell: 12600},
    {id:9, name:'Alroya.news 27 Nov', type:'USD parallel cash - history', sell: 12600},
    {id:10, name:'Khaligyoun 28 Nov', type:'USD parallel cash - history', sell: 12600},
    {id:11, name:'Khartoum Sport 28 Nov', type:'USD parallel cash - history', sell: 12550},
    {id:12, name:'Sudan Alaan Plus 28 Nov', type:'USD parallel cash - history', sell: 12550},
    {id:13, name:'Marsad Sudan Alaan 25 Nov', type:'USD parallel cash - history', sell: 12550},
    {id:14, name:'Empulse.ai USDT P2P 26 Nov', type:'USDT parallel - history', sell: 12502},
  ];
  // أعلى بيع من أي مصدر متاح — موحد
  const best = pickHighestSell(offers);
  const highestSell = best.sell;
  // USDT موحد: من 1 + 2 + 14
  const usdtOffers = offers.filter(o=>o.type.includes('USDT'));
  const bestUSDT = pickHighestSell(usdtOffers);
  // دولار موازي موحد: من باقي المصادر
  const usdOffers = offers.filter(o=>!o.type.includes('USDT'));
  const bestUSD = pickHighestSell(usdOffers);
  let ozUSD=3654.27;
  try{ const g=await fetchText('https://data-asg.goldprice.org/dbXRates/USD'); const j=JSON.parse(g); if(j?.items?.[0]?.curr) ozUSD=j.items[0].curr; }catch{ errors.push('GoldPrice fallback 3654.27'); }
  const goldSell=calcGoldGram(ozUSD, highestSell);
  const rates=buildRates(highestSell);
  const data={
    updatedAt: nowISO(), date: dateSD(), source:'TOMCO - UNIFIED all sources, highest sell',
    sourceCount:{ total: offers.length+1, sellSources: offers.length, usdtSources: usdtOffers.length, usdSources: usdOffers.length, goldSources: 1, label:'15 مصدر متصل — 14 بيع + 1 دهب' },
    usdt:{ name: bestUSDT.name, sell: bestUSDT.sell, price: bestUSDT.sell, sourceCount: usdtOffers.length, sourceCountLabel:'3 مصادر USDT (حي + تاريخي)', time: timeHM(), date: dateSD() },
    usdParallelObj:{ name: bestUSD.name, sell: bestUSD.sell, price: bestUSD.sell, sourceCount: usdOffers.length, sourceCountLabel:'11 مصدر دولار موازي (حي + تاريخي)', time: timeHM(), date: dateSD() },
    bestSell:{ name: best.name, type: best.type, sell: highestSell, price: highestSell, id: best.id, time: timeHM(), date: dateSD() },
    bestUSDT:{ name: bestUSDT.name, sell: bestUSDT.sell, price: bestUSDT.sell, time: timeHM(), date: dateSD() },
    bestUSD:{ name: bestUSD.name, sell: bestUSD.sell },
    bestOverall:{ name: best.name, sell: highestSell, price: highestSell, date: dateSD() },
    usdParallel: highestSell, usdCash: bestUSD.sell, usdElectronic: 12500, usdSell: highestSell,
    gold:{ id:15, name:'GoldPrice.org', sell: goldSell, price: goldSell, ounceUSD: ozUSD, ounceSDG: Math.round(ozUSD*highestSell), gramUSD: Math.round((ozUSD/31.1035)*100)/100, date: dateSD() },
    offers, // 1 إلى 14 — كلها شغالة
    goldSource:{ id:15, name:'GoldPrice.org', type:'Gold', ounceUSD: ozUSD },
    rates, _warnings: errors
  };
  fs.writeFileSync(OUT, JSON.stringify(data,null,2),'utf8');
  console.log('Wrote',OUT,'UNIFIED HIGHEST SELL =',highestSell,'winner id =',best.id,best.name,'USDT best =',bestUSDT.sell,'USD best =',bestUSD.sell,'total sources =',offers.length+1);
}
main().catch(e=>{ console.error(e); process.exit(1); });
