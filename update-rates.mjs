// ============================================================
// update-rates.mjs - TOMCO - V75 FULL - ALL SOURCES = USDT, HIGHEST SELL
// USDT + USD Parallel + Gold + Official
// LIVE-60s | Historical + Live Sources | Anti-Null Fallback
// ============================================================
// القاعدة:
// *** قاعدة V75 الجديدة ***
// - كل المصادر (حية + تاريخية) تشتغل على USDT فقط
// - USDT المعروض = أعلى سعر بيع متاح من كل المصادر مجتمعة
// - بدون الرسمي نهائياً
// - USD الموازي = نفس أعلى سعر USDT (لأن كل المصادر موازية) - للتوافق مع التطبيق والذهب
// - الرسمي: سعر البنك المركزي / بنك الخرطوم فقط
// - الذهب: من أقل سعر شراء موازي (عيار 24 / جرام)
// - لو كل مصادر USDT وقعت: نرجع لآخر سعر صحيح محفوظ، ما نعرض null أبداً
// ============================================================

import fs from 'node:fs';

const TIMEOUT = 12000;
const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 Chrome/120 Safari/537.36 TomcoBot/75';

const log = (...a) => console.log('[rates]', ...a);
const nowISO = new Date().toISOString();

// ---------- helpers ----------
async function fetchWithTimeout(url, opts = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { ...opts, signal: c.signal, headers: { 'User-Agent': UA, Accept: 'application/json,text/html,*/*', ...(opts.headers||{}) } });
    return r;
  } finally { clearTimeout(t); }
}
async function fetchJSON(url) {
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error('HTTP '+r.status+' '+url);
  return await r.json();
}
async function fetchText(url) {
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error('HTTP '+r.status+' '+url);
  return await r.text();
}
function num(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[^0-9.\-]/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}
function inRange(v, lo, hi) { return v !== null && v >= lo && v <= hi; }
// V75 RULE: السحب القديم كان بياخد أصغر وأكبر رقم في الصفحة كلها
// (مثلا 1000 و 46873) ودي أرقام إعلانات وعدادات، ما سعر.
// الجديد: لازم buy و sell يكونوا قريبين من بعض (فرق أقل من 5%)
// ولازم يتكرروا قريب من كلمة USDT / دولار / بيع / شراء
function extractBuySell(text, lo = 1000, hi = 50000) {
  if (!text) return null;
  // 1) دور على أنماط صريحة أولاً: بيع: 12,900 - شراء: 12,800
  const patterns = [
    /(بيع|sell|مبيع)[^0-9]{0,20}(\d{1,3}(?:[,\s]\d{3})+(?:\.\d+)?)/gi,
    /(شراء|buy|مشترى)[^0-9]{0,20}(\d{1,3}(?:[,\s]\d{3})+(?:\.\d+)?)/gi,
    /USDT[^0-9]{0,40}(\d{1,3}(?:[,\s]\d{3})+(?:\.\d+)?)/gi,
    /(دولار|USD)[^0-9]{0,40}(\d{1,3}(?:[,\s]\d{3})+(?:\.\d+)?)/gi,
  ];
  // جرّب نمط "بيع X شراء Y" في نفس السطر
  const pairRe = /(\d{1,3}(?:[,\s]\d{3})+)\D{0,30}(\d{1,3}(?:[,\s]\d{3})+)/g;
  let best = null;
  let m;
  while ((m = pairRe.exec(text)) !== null) {
    const a = num(m[1]), b = num(m[2]);
    if (!inRange(a, lo, hi) || !inRange(b, lo, hi)) continue;
    const loV = Math.min(a,b), hiV = Math.max(a,b);
    const spread = (hiV - loV) / loV;
    // الفرق بين البيع والشراء في السوق الموازي صغير جداً (أقل من 5%)
    // لو الفرق أكبر من كده، دي أرقام ما ليها علاقة ببعض - ارفضها
    if (spread > 0.05) continue;
    // لازم يكون في سياق سعر قريب (200 حرف قبلها)
    const ctx = text.slice(Math.max(0, m.index-200), m.index+50).toLowerCase();
    if (!/(usdt|دولار|usd|بيع|شراء|sell|buy|جنيه|سعر|price|rate)/.test(ctx)) continue;
    // خذ الزوج اللي فرقه أصغر (الأكثر منطقية)
    if (!best || spread < best.spread) best = { buy: loV, sell: hiV, spread };
  }
  if (best) return { buy: best.buy, sell: best.sell };
  // 2) لو ما لقينا زوج، دور على رقم واحد متكرر في سياق سعر
  for (const re of patterns) {
    const vals = [];
    let mm;
    while ((mm = re.exec(text)) !== null) {
      const v = num(mm[2] || mm[1]);
      if (inRange(v, lo, hi)) vals.push(v);
    }
    if (vals.length) {
      // الوسيط - بيرفض القيم الشاذة زي 1000 و 46873
      vals.sort((a,b)=>a-b);
      const med = vals[Math.floor(vals.length/2)];
      return { buy: med, sell: med };
    }
  }
  return null;
}

// V75: فلتر أمان - أي عرض فرق بيعه وشراه أكتر من 5% يترفض
function isSaneOffer(v) {
  if (!v || !inRange(v.sell, 3000, 30000)) return false;
  if (!inRange(v.buy, 3000, 30000)) return false;
  const spread = Math.abs(v.sell - v.buy) / v.buy;
  if (spread > 0.05) return false; // مثال المرفوض: بيع 46873 وشراء 1000 = فرق 4587%
  return true;
}

// ---------- prev / fallback ----------
let prev = {};
try { prev = JSON.parse(fs.readFileSync('rates.json','utf8')); } catch {}
const prevOffers = Array.isArray(prev.offers) ? prev.offers : [];
const prevById = new Map(prevOffers.map(o => [o.id, o]));
const prevByName = new Map(prevOffers.map(o => [o.name, o]));

// آخر سعر USDT صحيح محفوظ - الحل ضد null الدائم
const _lgU = num(prev.bestUSDT?.sell)
const lastGoodUSDT = (_lgU && _lgU >= 3000 && _lgU <= 30000) ? _lgU : null; // V75: لو القيمة القديمة نفسها كانت خربانة (46873) ارفضها || num(prev.usdt?.sell) || num(prev.best_usdt?.sell) || null;
const _lgD = num(prev.bestUSD?.sell)
const lastGoodUSD  = (_lgD && _lgD >= 3000 && _lgD <= 30000) ? _lgD : null; || num(prev.usd_parallel?.sell) || null;
const lastGoodGold = num(prev.gold?.price_per_gram_24) || num(prev.gold_24?.sell) || null;

// fb: fallback - لو المصدر الحي فشل، رجع آخر قيمة محفوظة لنفس المصدر
const fb = (id, name) => {
  const p = prevById.get(id) || prevByName.get(name);
  if (!p) return null;
  const s = num(p.sell), b = num(p.buy);
  if (s) return { buy: b || s, sell: s };
  return null;
};

// ---------- LIVE SOURCES ----------
// 1) OpenRate - Binance + OKX + KuCoin (مصدر حي مجمع)
async function fromOpenRate() {
  try {
    const j = await fetchJSON('https://api.openrate.io/rates?base=USDT&quote=SDG');
    // نحاول كل أشكال الاستجابة المحتملة
    const arr = j?.data || j?.rates || j?.result || [];
    const out = {};
    const list = Array.isArray(arr) ? arr : Object.entries(arr).map(([k,v])=>({source:k, ...v}));
    for (const it of list) {
      const src = String(it.source || it.exchange || it.provider || '').toLowerCase();
      const sell = num(it.sell ?? it.ask ?? it.price ?? it.rate);
      const buy  = num(it.buy ?? it.bid ?? it.price ?? it.rate);
      if (!sell) continue;
      if (src.includes('binance')) out.binance = { buy: buy||sell, sell };
      if (src.includes('okx')) out.okx = { buy: buy||sell, sell };
      if (src.includes('kucoin') || src.includes('ku coin')) out.kucoin = { buy: buy||sell, sell };
    }
    return out;
  } catch(e) { log('OpenRate fail', e.message); return {}; }
}

// 2) Generic HTML scraper - لأي موقع يعرض السعر في النص
async function fromGeneric(url, label) {
  try {
    const html = await fetchText(url);
    const clean = html.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ');
    // ركز على المنطقة القريبة من كلمة USDT أو دولار أو جنيه
    const idx = Math.max(clean.search(/USDT|تيثر|دولار|USD/i), 0);
    const slice = clean.slice(Math.max(0, idx-2000), idx+4000);
    const r = extractBuySell(slice || clean, 1000, 50000);
    if (r) log(label, 'OK', r);
    else log(label, 'no price found');
    return r;
  } catch(e) { log(label, 'fail', e.message); return null; }
}

// 3) Empulse.ai - USDT P2P حي
async function fromEmpulse() {
  // نحاول API ثم صفحة HTML
  const urls = ['https://empulse.ai/api/usdt-sdg', 'https://empulse.ai/usdt-sdg', 'https://empulse.ai/'];
  for (const u of urls) {
    try {
      const t = await fetchText(u);
      const r = extractBuySell(t, 1000, 50000);
      if (r) { log('Empulse OK', r); return r; }
    } catch(e) { log('Empulse try fail', u, e.message); }
  }
  return null;
}

// 4) Binance P2P مباشر (احتياطي لو OpenRate وقع)
async function fromBinanceDirect() {
  try {
    const j = await fetchJSON('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search');
    return null;
  } catch { return null; }
}

// ---------- MAIN ----------
async function main() {
  log('START V73', nowISO);

  const open = await fromOpenRate();

  // --- مصادر حية متوازية (كلها مع بعض، واحد ما يوقف الباقي) ---
  const [
    rateSudan, mtgr, etCurr, sudanAkhbar, alahdath, alroya,
    khaligyoun, khSport, alaanPlus, marsad, empulse
  ] = await Promise.allSettled([
    fromGeneric('https://ratesudan.com/', 'Rate Sudan'),
    fromGeneric('https://mtgr-sd.com/', 'Mtgr-SD'),
    fromGeneric('https://etcurrency.com/', 'ETCurrency'),
    fromGeneric('https://sudanakhbar.com/', 'Sudan Akhbar'),
    fromGeneric('https://alahdath.net/', 'Alahdath'),
    fromGeneric('https://alroya.com/', 'Alroya'),
    fromGeneric('https://khaligyoun.com/', 'Khaligyoun'),
    fromGeneric('https://khartoumsport.com/', 'Khartoum Sport'),
    fromGeneric('https://sudanaalanplus.com/', 'Sudan Alaan Plus'),
    fromGeneric('https://marsad.com/', 'Marsad'),
    fromEmpulse(),
  ]).then(rs => rs.map(r => r.status === 'fulfilled' ? r.value : null));

  const pick = (live, id, name) => live || fb(id, name) || null;
  const mk = (id, name, type, v, isHistorical=false) => {
    if (!v || !isSaneOffer(v)) { if (v) log('REJECTED insane offer', name, v); return null; }
    return { id, name, type, buy: v.buy || v.sell, sell: v.sell, live: !isHistorical, updated: nowISO };
  };

  const offers = [];

  // ===== USDT - السوق الموازي فقط - أعلى سعر بيع =====
  // مصادر حية
  offers.push(mk(1,  'Binance P2P - OpenRate', 'USDT', open.binance || pick(null, 1, 'Binance P2P - OpenRate')));
  offers.push(mk(2,  'OKX P2P - OpenRate', 'USDT', open.okx || pick(null, 2, 'OKX P2P - OpenRate')));
  offers.push(mk(3,  'KuCoin P2P - OpenRate', 'USDT', open.kucoin || pick(null, 3, 'KuCoin P2P - OpenRate')));
  offers.push(mk(4,  'Empulse.ai USDT P2P', 'USDT', pick(empulse, 4, 'Empulse.ai USDT P2P')));
  // مصادر إضافية من السوق الموازي كمصدر USDT بديل (نفس سعر الموازي)
  // دي بتضمن إنو USDT ما يقع لو OpenRate وقع
  offers.push(mk(5,  'Rate Sudan - USDT', 'USDT', pick(rateSudan, 20, 'Rate Sudan')));
  offers.push(mk(6,  'Mtgr-SD - USDT', 'USDT', pick(mtgr, 21, 'Mtgr-SD')));
  offers.push(mk(7,  'ETCurrency - USDT', 'USDT', pick(etCurr, 22, 'ETCurrency')));

  // ===== USD موازي - أعلى سعر بيع =====
  offers.push(mk(20, 'Rate Sudan', 'USDT', pick(rateSudan, 20, 'Rate Sudan')));
  offers.push(mk(21, 'Mtgr-SD', 'USDT', pick(mtgr, 21, 'Mtgr-SD')));
  offers.push(mk(22, 'ETCurrency', 'USDT', pick(etCurr, 22, 'ETCurrency')));
  offers.push(mk(23, 'Sudan Akhbar', 'USDT', pick(sudanAkhbar, 23, 'Sudan Akhbar')));
  offers.push(mk(24, 'Alahdath', 'USDT', pick(alahdath, 24, 'Alahdath')));
  offers.push(mk(25, 'Alroya', 'USDT', pick(alroya, 25, 'Alroya')));
  offers.push(mk(26, 'Khaligyoun', 'USDT', pick(khaligyoun, 26, 'Khaligyoun')));
  offers.push(mk(27, 'Khartoum Sport', 'USDT', pick(khSport, 27, 'Khartoum Sport')));
  offers.push(mk(28, 'Sudan Alaan Plus', 'USDT', pick(alaanPlus, 28, 'Sudan Alaan Plus')));
  offers.push(mk(29, 'Marsad', 'USDT', pick(marsad, 29, 'Marsad')));

  // ===== مصادر تاريخية - تستعمل كـ fallback فقط، ما بتغلب على الحي =====
  // لو كل المصادر الحية وقعت، دي بتحفظ آخر سعر صحيح
  const hist = [
    { id: 40, name: 'Binance P2P (تاريخي)', type: 'USDT' },
    { id: 41, name: 'OKX P2P (تاريخي)', type: 'USDT' },
    { id: 42, name: 'Rate Sudan (تاريخي)', type: 'USDT' },
    { id: 43, name: 'Mtgr-SD (تاريخي)', type: 'USDT' },
  ];
  for (const h of hist) {
    const v = fb(h.id, h.name) || fb(h.id, h.name.replace(' (تاريخي)',''));
    const o = mk(h.id, h.name, h.type, v, true);
    if (o) offers.push(o);
  }

  const valid = offers.filter(Boolean);
  log('valid offers', valid.length, '/', offers.length);

  // ===== اختيار الأعلى =====
  const pickHighestSell = (list) => {
    const f = list.filter(o => o && inRange(o.sell, 1000, 50000));
    if (!f.length) return null;
    return f.reduce((a,b) => b.sell > a.sell ? b : a);
  };

  const usdtOffers = valid.filter(o => o.type.includes('USDT'));
  const usdOffers  = usdtOffers; // V75: كل المصادر USDT

  let bestUSDT = pickHighestSell(usdtOffers);
  // V75: كل المصادر USDT، فالدولار الموازي = نفس أعلى USDT
  let bestUSD  = bestUSDT;

  // --- حماية Anti-Null: لو USDT فشل، ارجع لآخر سعر صحيح ---
  let usdtFallbackUsed = false;
  if (!bestUSDT && lastGoodUSDT) {
    bestUSDT = { name: prev.bestUSDT?.name || 'آخر سعر USDT محفوظ', sell: lastGoodUSDT, buy: lastGoodUSDT };
    usdtFallbackUsed = true;
    log('USDT fallback to lastGood', lastGoodUSDT);
  }
  let usdFallbackUsed = false;
  if (!bestUSD && lastGoodUSD) {
    bestUSD = { name: 'آخر سعر دولار محفوظ', sell: lastGoodUSD, buy: lastGoodUSD };
    usdFallbackUsed = true;
  }

  // --- الرسمي (بنك الخرطوم / المركزي) - ثابت من prev أو 0، ما يدخل في الموازي أبداً ---
  const official = prev.official || prev.bank_khartoum || { buy: null, sell: null };

  // --- الذهب: من أقل سعر شراء موازي × سعر الأونصة العالمي ---
  // سعر الجرام عيار 24 = (أقل سعر شراء موازي / 31.1035) × سعر الأونصة بالدولار
  // لو فشل جلب الأونصة، استعمل آخر سعر ذهب محفوظ
  let goldPerGram24 = lastGoodGold;
  try {
    const g = await fetchJSON('https://data-asg.goldprice.org/dbXRates/USD');
    const ounce = num(g?.items?.[0]?.curr ?? g?.items?.[0]?.price);
    const baseUSD = bestUSD?.buy || bestUSD?.sell || lastGoodUSD;
    if (ounce && baseUSD) {
      goldPerGram24 = Math.round((baseUSD / 31.1035) * ounce);
      log('gold calc', { ounce, baseUSD, goldPerGram24 });
    }
  } catch(e) { log('gold fail', e.message); }

  const out = {
    version: 'V75',
    updated: nowISO,
    updated_ar: new Date().toLocaleString('ar-SD', { timeZone: 'Africa/Khartoum' }),
    usdt: bestUSDT ? { sell: bestUSDT.sell, buy: bestUSDT.buy, source: bestUSDT.name, fallback: usdtFallbackUsed } : null,
    bestUSDT: bestUSDT ? { sell: bestUSDT.sell, buy: bestUSDT.buy, name: bestUSDT.name } : null,
    best_usdt: bestUSDT ? { sell: bestUSDT.sell, buy: bestUSDT.buy, name: bestUSDT.name } : null,
    usd_parallel: bestUSD ? { sell: bestUSD.sell, buy: bestUSD.buy, source: bestUSD.name, fallback: usdFallbackUsed } : null,
    bestUSD: bestUSD ? { sell: bestUSD.sell, buy: bestUSD.buy, name: bestUSD.name } : null,
    official,
    gold: goldPerGram24 ? { price_per_gram_24: goldPerGram24, carat: 24, currency: 'SDG' } : null,
    gold_24: goldPerGram24 ? { sell: goldPerGram24, buy: goldPerGram24 } : null,
    offers: valid,
    sources_count: valid.length,
    usdt_sources: usdtOffers.length,
    usd_sources: usdOffers.length,
    // كل المصادر: حية + تاريخية
    sources: [
      'Binance P2P - OpenRate (حي - USDT)', 'OKX P2P - OpenRate (حي - USDT)', 'KuCoin P2P - OpenRate (حي - USDT)',
      'Empulse.ai USDT P2P (حي - USDT)', 'Rate Sudan (حي - USDT)', 'Mtgr-SD (حي - USDT)', 'ETCurrency (حي - USDT)',
      'Sudan Akhbar (حي - USDT)', 'Alahdath (حي - USDT)', 'Alroya (حي - USDT)', 'Khaligyoun (حي - USDT)',
      'Khartoum Sport (حي - USDT)', 'Sudan Alaan Plus (حي - USDT)', 'Marsad (حي - USDT)',
      'Binance P2P (تاريخي - USDT)', 'OKX P2P (تاريخي - USDT)', 'Rate Sudan (تاريخي - USDT)', 'Mtgr-SD (تاريخي - USDT)'
    ],
    rule: 'V75: ALL SOURCES = USDT, HIGHEST SELL WINS',
  };

  fs.writeFileSync('rates.json', JSON.stringify(out, null, 2));
  log('DONE', JSON.stringify({ usdt: out.usdt, usd: out.usd_parallel, gold: out.gold, offers: valid.length }));
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
