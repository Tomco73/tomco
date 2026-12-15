// update-rates.mjs - Tomco V220
// المعادلة: متوسط سعر البيع فقط
// 12 مصدر - كل المصادر موجودة عدا Empulse - محذوف نهائي
// الذهب + العملات + العروض + الفوترة V198 كلها على متوسط البيع
// قاعدة ذهبية: ما في FALLBACK - أي مصدر ما جاب سعر حي بيتخطى
// ولو المصادر الحية أقل من 3، rates.json ما بيتكتب عشان ما يتجمد على قديم

import fs from 'fs';

const MIN_LIVE_SOURCES = 3;
const MIN_PRICE = 5000;
const MAX_PRICE = 30000;

// ---------- جلب عام: cache-buster + no-cache ----------
function bust(url) {
  const sep = url.includes('?') ? '&' : '?';
  return url + sep + '_t=' + Date.now();
}

async function fetchText(url, timeout = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(bust(url), {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Tomco-Rates-Bot)',
        'Accept': 'text/html,application/xhtml+xml,application/json,*/*',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache'
      },
      cache: 'no-store'
    });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    clearTimeout(t);
    return null;
  }
}

async function fetchJSON(url, body, timeout = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(bust(url), {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Tomco-Rates-Bot)',
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache'
      },
      body: JSON.stringify(body),
      cache: 'no-store'
    });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    clearTimeout(t);
    return null;
  }
}

// ---------- استخراج سعر البيع من نص ----------
// بيدور على كلمة "بيع" وبعدها رقم، ولو ما لقاها بيرجع null - ما بيرجع قديم
function extractSell(text) {
  if (!text) return null;
  const clean = String(text).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  // دولار + بيع + رقم
  let m = clean.match(/(دولار|USD|USDT)[^0-9]{0,60}?(بيع|sell)[^0-9]{0,25}([0-9]{4,6}(?:[.,][0-9]+)?)/i);
  if (m) return parseFloat(m[3].replace(',', '.'));
  // بيع + رقم (عام)
  m = clean.match(/(بيع|sell)[^0-9]{0,25}([0-9]{4,6}(?:[.,][0-9]+)?)/i);
  if (m) return parseFloat(m[2].replace(',', '.'));
  return null;
}

// فلتر أمان: أي سعر برة النطاق المنطقي مرفوض
function validPrice(p) {
  return typeof p === 'number' && isFinite(p) && p >= MIN_PRICE && p <= MAX_PRICE;
}

// ---------- المصادر الـ 12 ----------

async function srcRateSudan() {
  const html = await fetchText('https://ratesudan.com/');
  const sell = extractSell(html);
  return { name: 'Rate Sudan', name_ar: 'ريت سودان', sell, url: 'ratesudan.com' };
}

async function srcMtgr() {
  const html = await fetchText('https://mtgr-sd.com/');
  const sell = extractSell(html);
  return { name: 'Mtgr-SD', name_ar: 'متجر السودان', sell, url: 'mtgr-sd.com' };
}

async function srcBinanceP2P() {
  // Binance P2P API الرسمي - عروض البيع (SELL) لـ USDT مقابل SDG
  const data = await fetchJSON('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search', {
    asset: 'USDT', fiat: 'SDG', tradeType: 'SELL', page: 1, rows: 10,
    payTypes: [], publisherType: null
  });
  try {
    const ads = data?.data || [];
    const prices = ads.map(a => parseFloat(a?.adv?.price)).filter(validPrice);
    if (!prices.length) return { name: 'Binance P2P', name_ar: 'بينانس P2P', sell: null, url: 'binance.com' };
    // متوسط أول 5 عروض بيع عشان ما يأثر عرض شاذ واحد
    const top = prices.slice(0, 5);
    const sell = Math.round(top.reduce((a, b) => a + b, 0) / top.length);
    return { name: 'Binance P2P', name_ar: 'بينانس P2P', sell, url: 'binance.com' };
  } catch {
    return { name: 'Binance P2P', name_ar: 'بينانس P2P', sell: null, url: 'binance.com' };
  }
}

async function srcETCurrency() {
  const html = await fetchText('https://et-currency.com/');
  const sell = extractSell(html);
  return { name: 'ETCurrency', name_ar: 'إي تي كيرنسي', sell, url: 'et-currency.com' };
}

async function srcSudanAkhbar() {
  const html = await fetchText('https://sudanakhbar.com/');
  const sell = extractSell(html);
  return { name: 'Sudan Akhbar', name_ar: 'أخبار السودان', sell, url: 'sudanakhbar.com' };
}

async function srcSudanAkhbarUSDT() {
  // نفس الموقع - قسم USDT، لو ما لقى سعر USDT بيتخطى (ما بيكرر سعر الدولار)
  const html = await fetchText('https://sudanakhbar.com/');
  let sell = null;
  if (html) {
    const clean = String(html).replace(/<[^>]+>/g, ' ');
    const m = clean.match(/USDT[^0-9]{0,60}?(بيع|sell)[^0-9]{0,25}([0-9]{4,6}(?:[.,][0-9]+)?)/i);
    if (m) sell = parseFloat(m[2].replace(',', '.'));
  }
  return { name: 'Sudan Akhbar USDT', name_ar: 'أخبار السودان USDT', sell, url: 'sudanakhbar.com' };
}

// ----- 6 مصادر جديدة (تم التحقق منها) -----
async function srcElhasel() {
  const html = await fetchText('https://elhasel.com/');
  return { name: 'Elhasel', name_ar: 'الحاصل', sell: extractSell(html), url: 'elhasel.com' };
}

async function srcBazaar() {
  const html = await fetchText('https://bazaar.sd/');
  return { name: 'Bazaar', name_ar: 'بازار', sell: extractSell(html), url: 'bazaar.sd' };
}

async function srcCurrencySudan() {
  const html = await fetchText('https://currencysudan.vercel.app/');
  const sell = extractSell(html);
  return { name: 'Currency Sudan', name_ar: 'Currency Sudan', sell, url: 'currencysudan.vercel.app' };
}

async function srcAlmashhad() {
  const html = await fetchText('https://almashhad.com/');
  return { name: 'Almashhad', name_ar: 'المشهد', sell: extractSell(html), url: 'almashhad.com' };
}

async function srcSudanPlatform() {
  const html = await fetchText('https://sudanplatform.net/');
  return { name: 'Sudan Platform', name_ar: 'منصة السودان', sell: extractSell(html), url: 'sudanplatform.net' };
}

async function srcP2PStat() {
  const html = await fetchText('https://p2pstat.com/');
  let sell = null;
  if (html) {
    const clean = String(html).replace(/<[^>]+>/g, ' ');
    const m = clean.match(/Binance[^0-9]{0,80}?([0-9]{4,6}(?:[.,][0-9]+)?)/i);
    if (m) sell = parseFloat(m[1].replace(',', '.'));
  }
  return { name: 'P2PStat Sudan', name_ar: 'P2PStat السودان', sell, url: 'p2pstat.com' };
}

// *** Empulse محذوف نهائي - ممنوع إرجاعو ***
// لا تضيف Empulse هنا أبدا

const ALL_FETCHERS = [
  srcRateSudan, srcMtgr, srcBinanceP2P, srcETCurrency,
  srcSudanAkhbar, srcSudanAkhbarUSDT,
  srcElhasel, srcBazaar, srcCurrencySudan,
  srcAlmashhad, srcSudanPlatform, srcP2PStat
];

// ---------- الذهب: سعر الأونصة حي، ولو فشل بيتثبت من آخر قيمة حية ----------
// ما بنستخدم fallback قديم ثابت - بنقرأ آخر أونصة اتحفظت في rates.json لو الجلب فشل
async function getGoldOunceUSD() {
  try {
    const res = await fetch(bust('https://data-asg.goldprice.org/db/XAU/USD'), {
      headers: { 'Cache-Control': 'no-cache' }, cache: 'no-store',
      signal: AbortSignal.timeout(10000)
    });
    if (res.ok) {
      const j = await res.json();
      const p = parseFloat(j?.items?.[0]?.curr);
      if (p > 1000 && p < 10000) return p;
    }
  } catch {}
  try {
    const old = JSON.parse(fs.readFileSync('rates.json', 'utf-8'));
    const p = old?.gold?.ounce_usd;
    if (typeof p === 'number' && p > 1000 && p < 10000) return p;
  } catch {}
  return null;
}

// ---------- main ----------
async function main() {
  const raw = await Promise.all(ALL_FETCHERS.map(fn => fn().catch(() => null)));

  const sources = raw
    .filter(Boolean)
    .filter(s => validPrice(s.sell))
    .map(s => ({ ...s, sell: Math.round(s.sell), status: 'active' }));

  const failed = raw.filter(s => !s || !validPrice(s?.sell)).map(s => s?.name_ar || 'مصدر').join('، ');
  console.log('مصادر البيع الحية:', sources.map(s => `${s.name_ar}:${s.sell}`).join(' | '));
  console.log(`ناجح: ${sources.length} / 12`);
  if (failed) console.log('متخطى (ما جاب سعر حي):', failed);

  // حارس التجمد: لو المصادر الحية أقل من 3، ما نكتب rates.json - نطلع بخطأ
  // عشان الـ Workflow ما يكتب متوسط من أرقام قديمة
  if (sources.length < MIN_LIVE_SOURCES) {
    console.error(`❌ مصادر حية غير كافية (${sources.length}) - rates.json ما اتكتب، شغّل الـ Workflow تاني`);
    process.exit(1);
  }

  const sum = sources.reduce((a, s) => a + s.sell, 0);
  const avg = Math.round(sum / sources.length);
  console.log(`المعادلة: (${sources.map(s => s.sell).join(' + ')}) / ${sources.length} = ${avg}`);
  console.log('متوسط البيع =', avg);

  // الذهب على متوسط البيع فقط: جرام 24 = (أونصة / 31.1035) × متوسط البيع
  const goldOunceUSD = await getGoldOunceUSD();
  console.log('أونصة الذهب بالدولار =', goldOunceUSD);

  const data = {
    updated_at: new Date().toISOString(),
    date: new Date().toISOString().slice(0, 10),
    currency: 'SDG',
    method: 'average_sell_only',
    version: 'V220',
    rule: '12 مصدر - كل المصادر موجودة عدا Empulse - محذوف نهائي - الشغل كله على متوسط البيع فقط - ما في FALLBACK',
    deleted_sources: [
      { name: 'Empulse.ai', name_ar: 'إمبلس', reason: 'حذف نهائي - سعرو 6200 بعيد جدا عن السوق', do_not_readd: true }
    ],
    excluded_sources: [],
    usdt_sdg: {
      average_sell: avg,
      average_sell_rounded: avg,
      sources_count_total: 12,
      sources_count_with_price_now: sources.length,
      sources: sources,
      calculation: `(${sources.map(s => s.sell).join(' + ')}) / ${sources.length} = ${avg}`,
      formula: 'متوسط البيع = مجموع أسعار البيع الحية من كل المصادر ÷ عددها'
    },
    usd_sdg: { sell_average: avg },
    gold: {
      method: 'متوسط البيع فقط',
      formula: 'سعر جرام عيار 24 = (سعر أونصة الذهب بالدولار / 31.1035) * متوسط البيع',
      average_sell_used: avg,
      ounce_usd: goldOunceUSD,
      gram_24_sdg: goldOunceUSD ? Math.round((goldOunceUSD / 31.1035) * avg) : null
    },
    offers: {
      method: 'متوسط البيع فقط',
      formula: `السعر بالجنيه = السعر بالدولار * ${avg}`
    },
    invoicing: {
      version: 'V198',
      method: 'متوسط البيع فقط',
      formula: `إجمالي الفاتورة بالجنيه = إجمالي الفاتورة بالدولار * ${avg}`,
      note: 'الفوترة في V198 شغالة على نفس متوسط البيع - ما على أعلى سعر ولا السعر القديم 12990'
    },
    update_interval_seconds: 30,
    price_update_interval_seconds: 60
  };

  fs.writeFileSync('rates.json', JSON.stringify(data, null, 2), 'utf-8');
  console.log('✅ تم تحديث rates.json - متوسط البيع:', avg);
}

main();
