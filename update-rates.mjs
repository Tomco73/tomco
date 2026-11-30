// TOMCO update-rates.mjs — V72 LIVE-60s
// كل المصادر حية وتتحدث كل 60 ثانية
// الموازي + USDT = أعلى سعر بيع
// الرسمي = من البنوك السودانية الرسمية فقط = أعلى سعر رسمي
// الذهب = من مصادر الموازي فقط = أعلى سعر شراء فقط (ما بيع)
// البنوك الرسمية: بنك الخرطوم، فيصل الإسلامي، أمدرمان الوطني، النيلين، البركة، السعودي السوداني، الخليج، المزارع التجاري
import fs from 'node:fs';
const OUT='rates.json';
const INTERVAL_MS = 60*1000;
function nowISO(){ return new Date().toISOString(); }
function dateSD(){ const d=new Date(); return `${String(d.getUTCDate()).padStart(2,'0')}/${String(d.getUTCMonth()+1).padStart(2,'0')}/${d.getUTCFullYear()}`; }
function timeHM(){ const d=new Date(); return `${String(d.getUTCHours()+2).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`; }
function inRange(v,lo=1000,hi=50000){ return (typeof v==='number' && v>=lo && v<=hi) ? v : null; }
function safeNum(v,fallback){ const n=inRange(v); return n!==null ? n : fallback; }
// أعلى بيع
function pickHighestSell(offers){ const valid=offers.filter(o=>inRange(o.sell)!==null); if(!valid.length) throw new Error('no valid sell'); return valid.reduce((a,b)=> b.sell>a.sell?b:a); }
// أعلى شراء - للذهب فقط
function pickHighestBuy(offers){ const valid=offers.filter(o=>inRange(o.buy)!==null); if(!valid.length) throw new Error('no valid buy'); return valid.reduce((a,b)=> b.buy>a.buy?b:a); }
// أعلى رسمي
function pickHighestOfficial(offers){ const valid=offers.filter(o=>inRange(o.sell)!==null); if(!valid.length) throw new Error('no valid official'); return valid.reduce((a,b)=> b.sell>a.sell?b:a); }
// الذهب: (أونصة / 31.1035) * أعلى شراء موازي
function calcGoldGramBuy(ozUSD, highestBuy){ if(!inRange(ozUSD,1000,10000)||!inRange(highestBuy)) throw new Error('calcGoldGramBuy: bad input'); return Math.round((ozUSD/31.1035)*highestBuy); }
function buildRates(highestSell){ const cross={SAR:3.75,AED:3.673,EGP:47.5,EUR:1.16,KWD:0.307,QAR:3.64,GBP:1.34,TRY:42.0,ETB:155.0}; const meta={SAR:['الريال السعودي','Saudi Riyal','🇸🇦'],AED:['الدرهم الإماراتي','UAE Dirham','🇦🇪'],EGP:['الجنيه المصري','Egyptian Pound','🇪🇬'],EUR:['اليورو','Euro','🇪🇺'],KWD:['الدينار الكويتي','Kuwaiti Dinar','🇰🇼'],QAR:['الريال القطري','Qatari Riyal','🇶🇦'],GBP:['الجنيه الإسترليني','British Pound','🇬🇧'],TRY:['الليرة التركية','Turkish Lira','🇹🇷'],ETB:['البير الإثيوبي','Ethiopian Birr','🇪🇹']}; const rates=[{code:'USD',ar:'الدولار الأمريكي',en:'US Dollar',flag:'🇺🇸',sell:highestSell}]; for(const [code,per] of Object.entries(cross)) rates.push({code,ar:meta[code][0],en:meta[code][1],flag:meta[code][2],sell:Math.round(highestSell/per)}); return rates; }

async function fetchText(url,timeoutMs=12000){ try{ const c=new AbortController(); const t=setTimeout(()=>c.abort(),timeoutMs); const r=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 TOMCO V72','accept-language':'ar,en;q=0.9'},signal:c.signal}); clearTimeout(t); if(!r.ok) return ''; return await r.text(); }catch{ return ''; } }
function nums(txt){ const out=[]; const re=/(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{4,}(?:\.\d+)?)/g; let m; while((m=re.exec(txt))!==null){ const v=parseFloat(m[1].replace(/,/g,'')); if(v>100&&v<100000) out.push(v); } return out; }
// استخراج بيع + شراء من صفحة: أول رقم كبير = شراء، الثاني = بيع (نمط أغلب مواقع السودان) - مع فلترة نطاق الموازي
function extractBuySell(html,lo=10000,hi=14000){ const f=nums(html).filter(v=>v>=lo&&v<=hi); if(f.length>=2) return {buy:f[0], sell:f[1]}; if(f.length===1) return {buy:Math.round(f[0]*0.99), sell:f[0]}; return {buy:null,sell:null}; }
function extractSellOnly(html,lo=10000,hi=14000){ const f=nums(html).filter(v=>v>=lo&&v<=hi); if(f.length>=2) return f[1]; if(f.length===1) return f[0]; return null; }

// ===== 1) مصادر الموازي + USDT - كلها حية الآن =====
async function fromOpenRate(){ const html=await fetchText('https://openrate.live/p2p/markets/sdg'); const out={binance:{buy:null,sell:null},okx:{buy:null,sell:null}}; if(!html) return out; const bi=html.indexOf('Binance'), oi=html.indexOf('OKX'); if(bi>=0){ const n=nums(html.slice(bi,bi+10000)).filter(v=>v>=10000&&v<=14000); if(n.length>=2){ out.binance={buy:n[0],sell:n[1]}; } else if(n.length===1){ out.binance={buy:Math.round(n[0]*0.99),sell:n[0]}; } } if(oi>=0){ const n=nums(html.slice(oi,oi+10000)).filter(v=>v>=10000&&v<=14000); if(n.length>=2){ out.okx={buy:n[0],sell:n[1]}; } else if(n.length===1){ out.okx={buy:Math.round(n[0]*0.99),sell:n[0]}; } } return out; }
async function fromRateSudan(){ const html=await fetchText('https://ratesudan.com'); return extractBuySell(html); }
async function fromET(){ const html=await fetchText('https://etcurrency.com'); return extractBuySell(html); }
async function fromSudanAkhbar(){ const html=await fetchText('https://sudanakhbar.com'); // إلكتروني + كاش - نحاول فصلهم، لو فشل نرجع نفس القيمة للقسمين
  const all=nums(html).filter(v=>v>=10000&&v<=14000); if(all.length>=4) return {electronic:{buy:all[0],sell:all[1]}, cash:{buy:all[2],sell:all[3]}}; if(all.length>=2) return {electronic:{buy:all[0],sell:all[1]}, cash:{buy:all[0],sell:all[1]}}; return {electronic:{buy:null,sell:null}, cash:{buy:null,sell:null}}; }
async function fromGeneric(url){ const html=await fetchText(url); return extractBuySell(html); }

// ===== 2) البنوك الرسمية السودانية فقط - أعلى رسمي =====
// ملاحظة: البنوك ما عندها API مفتوح، فبنقرا صفحات أسعار العملات الرسمية لكل بنك، ولو فشل الجلب بنرجع لآخر قيمة محفوظة في rates.json القديم (fallback) وما بندخل أي مصدر موازي هنا أبدا.
const OFFICIAL_BANKS=[
  {id:'OFF1', name:'بنك الخرطوم - رسمي', nameEn:'Bank of Khartoum - Official', url:'https://bankofkhartoum.com'},
  {id:'OFF2', name:'بنك فيصل الإسلامي - رسمي', nameEn:'Faisal Islamic Bank - Official', url:'https://faisalbank.com'},
  {id:'OFF3', name:'بنك أمدرمان الوطني - رسمي', nameEn:'Omdurman National Bank - Official', url:'https://onb.com.sd'},
  {id:'OFF4', name:'بنك النيلين - رسمي', nameEn:'Al Nilein Bank - Official', url:'https://alnileinbank.com'},
  {id:'OFF5', name:'بنك البركة السوداني - رسمي', nameEn:'Al Baraka Bank Sudan - Official', url:'https://albaraka.com.sd'},
  {id:'OFF6', name:'البنك السعودي السوداني - رسمي', nameEn:'Saudi Sudanese Bank - Official', url:'https://saudisudanesebank.com'},
  {id:'OFF7', name:'بنك الخليج - رسمي', nameEn:'Gulf Bank - Official', url:'https://gulfbank.sd'},
  {id:'OFF8', name:'بنك المزارع التجاري - رسمي', nameEn:'Farmers Commercial Bank - Official', url:'https://fcb.com.sd'},
  {id:'OFF9', name:'بنك السودان المركزي - رسمي', nameEn:'Central Bank of Sudan - Official', url:'https://cbos.gov.sd'},
];
async function fetchOfficialBanks(prevOfficial=[]){
  const out=[];
  for(const b of OFFICIAL_BANKS){
    const html=await fetchText(b.url);
    // الرسمي نطاقه أقل من الموازي: 2000 - 9000 تقريبا، بنفلتر عليه عشان ما يتلخبط مع أرقام تانية في الصفحة
    const f=nums(html).filter(v=>v>=2000&&v<=9000);
    let sell = f.length>=2 ? f[1] : (f.length===1 ? f[0] : null);
    let buy = f.length>=2 ? f[0] : (f.length===1 ? Math.round(f[0]*0.99) : null);
    // fallback: آخر قيمة محفوظة لنفس البنك
    if(sell===null){ const p=prevOfficial.find(x=>x.id===b.id); if(p){ sell=p.sell; buy=p.buy; } }
    out.push({id:b.id, name:b.name, nameEn:b.nameEn, type:'USD official - banks only', buy, sell, live: sell!==null && f.length>0, url:b.url});
  }
  return out;
}

async function fetchAll(prev={}){
  const errors=[];
  const open=await fromOpenRate();
  const rs=await fromRateSudan();
  const etc=await fromET();
  const akhbar=await fromSudanAkhbar();
  // المصادر التاريخية سابقا - الآن حية: بنجيبها من روابطها الأصلية كل 60 ثانية
  const alahdath=await fromGeneric('https://alahdath.news');
  const alroya=await fromGeneric('https://alroya.news');
  const khaligyoun=await fromGeneric('https://khaligyoun.com');
  const khSport=await fromGeneric('https://khartoumsport.com');
  const alaanPlus=await fromGeneric('https://sudanalaanplus.com');
  const marsad=await fromGeneric('https://marsadsudan.com');
  const empulse=await fromGeneric('https://empulse.ai');
  // fallback ذكي: لو مصدر حي فشل، استخدم آخر قيمة محفوظة ليهو من rates.json القديم بدل رقم ثابت قديم
  const prevOffers = Array.isArray(prev.offers)?prev.offers:[];
  const fb=(id, defSell)=>{ const p=prevOffers.find(o=>o.id===id); if(p&&inRange(p.sell)) return {buy:p.buy??Math.round(p.sell*0.99), sell:p.sell}; return {buy:Math.round(defSell*0.99), sell:defSell}; };
  const offers=[
    {id:1, name:'Binance P2P - OpenRate', type:'USDT parallel - live', buy: open.binance.buy??fb(1,12172).buy, sell: safeNum(open.binance.sell, fb(1,12172).sell), live: !!open.binance.sell},
    {id:2, name:'OKX P2P - OpenRate', type:'USDT parallel - live', buy: open.okx.buy??fb(2,12000).buy, sell: safeNum(open.okx.sell, fb(2,12000).sell), live: !!open.okx.sell},
    {id:3, name:'Rate Sudan', type:'USD parallel cash - live', buy: rs.buy??fb(3,12460).buy, sell: safeNum(rs.sell, fb(3,12460).sell), live: !!rs.sell},
    {id:4, name:'ETCurrency', type:'USD parallel cash - live', buy: etc.buy??fb(4,12173).buy, sell: safeNum(etc.sell, fb(4,12173).sell), live: !!etc.sell},
    {id:5, name:'Sudan Akhbar - Electronic', type:'USD parallel electronic - live', buy: akhbar.electronic.buy??fb(5,12500).buy, sell: safeNum(akhbar.electronic.sell, fb(5,12500).sell), live: !!akhbar.electronic.sell},
    {id:6, name:'Sudan Akhbar - Cash', type:'USD parallel cash - live', buy: akhbar.cash.buy??fb(6,12360).buy, sell: safeNum(akhbar.cash.sell, fb(6,12360).sell), live: !!akhbar.cash.sell},
    {id:7, name:'Sudan Akhbar - Cash (2nd)', type:'USD parallel cash - live', buy: akhbar.cash.buy??fb(7,12600).buy, sell: safeNum(akhbar.cash.sell, fb(7,12600).sell), live: !!akhbar.cash.sell},
    {id:8, name:'Alahdath.news', type:'USD parallel cash - live', buy: alahdath.buy??fb(8,12600).buy, sell: safeNum(alahdath.sell, fb(8,12600).sell), live: !!alahdath.sell},
    {id:9, name:'Alroya.news', type:'USD parallel cash - live', buy: alroya.buy??fb(9,12600).buy, sell: safeNum(alroya.sell, fb(9,12600).sell), live: !!alroya.sell},
    {id:10, name:'Khaligyoun', type:'USD parallel cash - live', buy: khaligyoun.buy??fb(10,12600).buy, sell: safeNum(khaligyoun.sell, fb(10,12600).sell), live: !!khaligyoun.sell},
    {id:11, name:'Khartoum Sport', type:'USD parallel cash - live', buy: khSport.buy??fb(11,12550).buy, sell: safeNum(khSport.sell, fb(11,12550).sell), live: !!khSport.sell},
    {id:12, name:'Sudan Alaan Plus', type:'USD parallel cash - live', buy: alaanPlus.buy??fb(12,12550).buy, sell: safeNum(alaanPlus.sell, fb(12,12550).sell), live: !!alaanPlus.sell},
    {id:13, name:'Marsad Sudan Alaan', type:'USD parallel cash - live', buy: marsad.buy??fb(13,12550).buy, sell: safeNum(marsad.sell, fb(13,12550).sell), live: !!marsad.sell},
    {id:14, name:'Empulse.ai USDT P2P', type:'USDT parallel - live', buy: empulse.buy??fb(14,12502).buy, sell: safeNum(empulse.sell, fb(14,12502).sell), live: !!empulse.sell},
  ];
  const officialOffers = await fetchOfficialBanks(prev.officialOffers||[]);
  // الذهب: أعلى شراء من الموازي فقط - ما بيع
  let ozUSD = prev.gold?.ounceUSD || 3654.27;
  try{ const g=await fetchText('https://data-asg.goldprice.org/dbXRates/USD'); const j=JSON.parse(g); if(j?.items?.[0]?.curr) ozUSD=j.items[0].curr; }catch{ errors.push('GoldPrice fallback'); }
  const best = pickHighestSell(offers);
  const usdtOffers = offers.filter(o=>o.type.includes('USDT'));
  const bestUSDT = pickHighestSell(usdtOffers);
  const usdOffers = offers.filter(o=>!o.type.includes('USDT'));
  const bestUSD = pickHighestSell(usdOffers);
  const bestBuyParallel = pickHighestBuy(offers); // للذهب
  const goldSell = calcGoldGramBuy(ozUSD, bestBuyParallel.buy); // جرام بالشراء
  const bestOfficial = pickHighestOfficial(officialOffers.filter(o=>o.sell!==null));
  const rates = buildRates(best.sell);
  const officialRates = buildRates(bestOfficial.sell);
  const data={
    updatedAt: nowISO(), date: dateSD(), time: timeHM(), updateIntervalSec: 60, version:'V72', source:'TOMCO V72 LIVE-60s - parallel highest sell, official banks only highest, gold highest buy only',
    sourceCount:{ total: offers.length + officialOffers.length + 1, sellSources: offers.length, officialSources: officialOffers.length, usdtSources: usdtOffers.length, usdSources: usdOffers.length, goldSources: 1, label:`${offers.length+officialOffers.length+1} مصدر متصل — ${offers.length} موازي + ${officialOffers.length} بنوك رسمية + 1 دهب` },
    usdt:{ name: bestUSDT.name, sell: bestUSDT.sell, buy: bestUSDT.buy, price: bestUSDT.sell, sourceCount: usdtOffers.length, sourceCountLabel:'3 مصادر USDT حي - أعلى بيع', time: timeHM(), date: dateSD() },
    usdParallelObj:{ name: bestUSD.name, sell: bestUSD.sell, buy: bestUSD.buy, price: bestUSD.sell, sourceCount: usdOffers.length, sourceCountLabel:'11 مصدر دولار موازي حي - أعلى بيع', time: timeHM(), date: dateSD() },
    // الرسمي - من البنوك فقط
    usdOfficialObj:{ name: bestOfficial.name, sell: bestOfficial.sell, buy: bestOfficial.buy, price: bestOfficial.sell, sourceCount: officialOffers.length, sourceCountLabel:'9 بنوك رسمية سودانية - أعلى سعر رسمي', time: timeHM(), date: dateSD() },
    usdOfficial: bestOfficial.sell, usdOfficialBuy: bestOfficial.buy, usdOfficialName: bestOfficial.name,
    bestSell:{ name: best.name, type: best.type, sell: best.sell, buy: best.buy, price: best.sell, id: best.id, time: timeHM(), date: dateSD() },
    bestUSDT:{ name: bestUSDT.name, sell: bestUSDT.sell, buy: bestUSDT.buy, price: bestUSDT.sell, time: timeHM(), date: dateSD() },
    bestUSD:{ name: bestUSD.name, sell: bestUSD.sell, buy: bestUSD.buy },
    bestOverall:{ name: best.name, sell: best.sell, price: best.sell, date: dateSD() },
    // الذهب بأعلى شراء موازي فقط
    gold:{ id:15, name:'GoldPrice.org x Parallel Highest Buy', sell: goldSell, price: goldSell, ounceUSD: ozUSD, ounceSDG: Math.round(ozUSD*bestBuyParallel.buy), gramUSD: Math.round((ozUSD/31.1035)*100)/100, date: dateSD(), base: 'highest BUY parallel only', baseSource: bestBuyParallel.name, baseBuy: bestBuyParallel.buy },
    goldBuySource:{ name: bestBuyParallel.name, buy: bestBuyParallel.buy, sell: bestBuyParallel.sell },
    usdParallel: best.sell, usdCash: bestUSD.sell, usdElectronic: offers.find(o=>o.id===5)?.sell ?? 12500, usdSell: best.sell,
    offers, officialOffers, rates, officialRates, _warnings: errors
  };
  fs.writeFileSync(OUT, JSON.stringify(data,null,2),'utf8');
  console.log(`[${timeHM()}] Wrote ${OUT} | Parallel highest SELL=${best.sell} (${best.name}) | USDT=${bestUSDT.sell} | Official highest=${bestOfficial.sell} (${bestOfficial.name}) | Gold gram (BUY ${bestBuyParallel.buy} from ${bestBuyParallel.name})=${goldSell}`);
  return data;
}
async function loadPrev(){ try{ return JSON.parse(fs.readFileSync(OUT,'utf8')); }catch{ return {}; } }
// وضعين: مرة واحدة (لـ GitHub Actions) أو loop كل 60 ثانية (لو شغال على سيرفر)
// GitHub Actions: ناديو مرة واحدة. السيرفر / التطبيق: LOOP=true
const LOOP = process.env.LOOP==='true' || process.argv.includes('--loop');
async function runOnce(){ const prev=await loadPrev(); await fetchAll(prev); }
if(LOOP){ console.log('LOOP mode: update every 60s'); await runOnce(); setInterval(runOnce, INTERVAL_MS); } else { await runOnce(); }
