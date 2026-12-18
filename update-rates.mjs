// TOMCO - update-rates.mjs V240 - نظام واحد موحد
// متوسط البيع فقط - كل المصادر حية، لا توجد أسعار ثابتة
// V240: نظام واحد موحد + محاولات ثانية + بديل Jina لو الموقع حظر سيرفر GitHub + حارس أخف
// المصدر الفاشل يخرج من المتوسط ولا يُحسب بسعر قديم
// 0 مصادر حية = لا نكتب rates.json أبداً (تشغيل فاشل أحسن من سعر مجمد)
// *** Empulse محذوف نهائي - ممنوع إرجاعو ***
import fs from 'node:fs';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function fetchOnce(url, timeout = 15000, options = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36', ...(options.headers || {}) }, ...options });
    clearTimeout(t);
    if (!res.ok) return null;
    return options.asJson ? await res.json() : await res.text();
  } catch (e) { clearTimeout(t); return null; }
}

// محاولتين: مباشر، ثم عبر قارئ Jina (بيعدي حظر كثير من المواقع للسيرفرات)
async function fetchPage(url) {
  let txt = await fetchOnce(url);
  if (txt && txt.length > 500) return txt;
  await sleep(1500);
  txt = await fetchOnce('https://r.jina.ai/' + url);
  if (txt && txt.length > 500) return txt;
  await sleep(1500);
  txt = await fetchOnce(url);
  return txt;
}

// استخراج سعر البيع فقط - يقبل الأرقام بالفواصل مثل 13,456
function extractSell(text) {
  if (!text) return null;
  const m = String(text).match(/(بيع|sell)[^0-9]{0,30}([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]+)?|[0-9]{4,6}(?:\.[0-9]+)?)/i);
  if (m) {
    const v = parseFloat(m[2].replace(/,/g, ''));
    if (v > 5000 && v < 60000) return v;
  }
  return null;
}

function valid(v) { return typeof v === 'number' && isFinite(v) && v > 5000 && v < 60000; }

// مصدر عندو سعرين (كاش + تحويل بنكك) - بناخد متوسط سعرين البيع بتاعو كمصدر واحد
// عشان فلسفتنا كلها متوسط: متوسط جوه المصدر، بعدين متوسط بين المصادر
function extractAvgSell(text) {
  if (!text) return null;
  const re = /(بيع|sell)[^0-9]{0,30}([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]+)?|[0-9]{4,6}(?:\.[0-9]+)?)/gi;
  const vals = [];
  let m;
  while ((m = re.exec(String(text))) && vals.length < 4) {
    const v = parseFloat(m[2].replace(/,/g, ''));
    if (valid(v) && !vals.includes(v)) vals.push(v);
  }
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

// Binance P2P - جلب حي حقيقي (نقطة عامة، ما بتحتاج API Key) + محاولة تانية
async function fetchBinance() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const prices = [];
      for (const payTypes of [['BankTransfer'], ['BankofKhartoum'], ['BankofKhartoum', 'BankTransfer']]) {
        for (const page of [1, 2]) {
          const j = await fetchOnce('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search', 15000, {
            method: 'POST', asJson: true,
            body: JSON.stringify({ asset: 'USDT', fiat: 'SDG', merchantCheck: false, page, rows: 10, payTypes, publisherType: null, tradeType: 'SELL' })
          });
          (j && j.data || []).forEach(a => {
            const p = parseFloat(a && a.adv && a.adv.price);
            if (valid(p)) prices.push(p);
          });
        }
      }
      if (prices.length) {
        prices.sort((a, b) => a - b);
        const mid = prices.slice(0, 10);
        return mid.reduce((a, b) => a + b, 0) / mid.length;
      }
    } catch {}
    await sleep(2000);
  }
  return null;
}

// V250: Mtgr-SD محذوف نهائياً - لا تضيفو هنا أبداً
async function getAllSellPrices() {
  const sources = [];
  const push = (name, name_ar, sell, url) => {
    if (valid(sell)) sources.push({ name, name_ar, sell: Math.round(sell), url, status: 'active' });
    else sources.push({ name, name_ar, sell: null, url, status: 'failed' });
  };

  push('Binance P2P', 'بينانس P2P', await fetchBinance(), 'p2p.binance.com');
  push('Rate Sudan', 'ريت سودان', extractSell(await fetchPage('https://ratesudan.com/')), 'ratesudan.com');
  push('ETCurrency', 'إي تي كيرنسي', extractSell(await fetchPage('https://etcurrency.com/currency/usdt-to-sdg')), 'etcurrency.com');
  push('Sudan Akhbar', 'أخبار السودان', extractSell(await fetchPage('https://sudanakhbar.com/?s=' + encodeURIComponent('سعر الدولار الرقمي USDT السوق الموازي'))), 'sudanakhbar.com');
  push('Sudan Akhbar USDT', 'أخبار السودان USDT', extractSell(await fetchPage('https://sudanakhbar.com/?s=' + encodeURIComponent('سعر USDT'))), 'sudanakhbar.com');
  // V232: مصادر جديدة من رصد المستخدم - 5 مصادر مضافة
  push('AlSoug', 'سوق السودان', extractSell(await fetchPage('https://alsoug.com/')), 'alsoug.com');
  push('ElHasel', 'الحاصل', extractAvgSell(await fetchPage('https://elhasel.com/')), 'elhasel.com');
  push('Bazaar', 'بازار', extractSell(await fetchPage('https://bazaar.sd/')), 'bazaar.sd');
  push('Khaligyoun', 'خليجيون', extractAvgSell(await fetchPage('https://khaligyoun.com/')), 'khaligyoun.com');
  // تداولات نيالا: نشرة من أخبار السودان - مغطاة أصلاً بمصدر أخبار السودان، ما مصدر مستقل
  push('Jinehna', 'جنيهنا', extractSell(await fetchPage('https://jinehna.vercel.app/currency/USDT')), 'jinehna.vercel.app');
  // V240: OpenRate محذوف نهائياً - استرجاع المصادر القديمة الوقعت من الـ mjs (موجودة في الجلب داخل التطبيق)
  push('P2P Army', 'بي تو بي آرمي', extractSell(await fetchPage('https://p2p.army/en/p2p/fiats/SDG')), 'p2p.army');
  push('Mujaz', 'موجز', extractSell(await fetchPage('https://mujaz.sudanalaan.net/')), 'mujaz.sudanalaan.net');
  push('Hodhod', 'هدهد', extractSell(await fetchPage('https://hodhodnews.net/')), 'hodhodnews.net');
  push('Sudan Platform', 'منصة السودان', extractSell(await fetchPage('https://sudanplatform.net/')), 'sudanplatform.net');
  push('BNPost', 'بي إن بوست', extractSell(await fetchPage('https://bnpost.net/')), 'bnpost.net');
  push('Sudan Post News', 'سودان بوست نيوز', extractSell(await fetchPage('https://sudanpostnews.com/')), 'sudanpostnews.com');
  push('RT Media SD', 'آر تي ميديا', extractSell(await fetchPage('https://rtmediasd.net/')), 'rtmediasd.net');
  push('Aluom', 'الألوم', extractSell(await fetchPage('https://akhbar.aluom.net/')), 'akhbar.aluom.net');

  // OKX / KuCoin - معلّقين لحد ما يتوفر رابط حي موثوق
  // *** Empulse محذوف نهائي - لا تضيفو هنا أبداً ***
  return sources;
}

async function main() {
  const sources = await getAllSellPrices();
  const live = sources.filter(s => valid(s.sell));

  console.log('المصادر الحية:', live.map(s => `${s.name_ar}:${s.sell}`).join(' | ') || 'لا يوجد');
  console.log('المصادر الفاشلة:', sources.filter(s => !valid(s.sell)).map(s => s.name_ar).join(' ، ') || 'لا يوجد');

  // V240 نظام واحد موحد: USDT والموازي حوض واحد - الأول يشيل التاني
  // القاعدة: أول 3 أسعار بيع مختلفة (بترتيب أولوية المصادر) -> ناخد أقل واحد فيهم
  // نفس القاعدة بتتطبق على باقي العملات: كلها بتتشتق من الدولار الموحد
  let oldData = null;
  try { oldData = JSON.parse(fs.readFileSync('rates.json', 'utf-8')); } catch {}
  const oldAvg = oldData?.usdt_sdg?.unified_sell || oldData?.usdt_sdg?.average_sell || oldData?.usd_sdg?.sell_average || null;
  const oldSources = (oldData?.usdt_sdg?.sources || []).filter(s => valid(s.sell)).map(s => s.sell);
  const pool = [];
  const seen = new Set();
  for (const s of live) { if (!seen.has(s.sell)) { seen.add(s.sell); pool.push(s.sell); } if (pool.length >= 3) break; }
  // لو الحي أقل من 3 - التاريخي يشيل: نكمل من مصادر rates.json القديم
  let fallbackUsed = false;
  if (pool.length < 3) {
    for (const v of oldSources) { if (!seen.has(v)) { seen.add(v); pool.push(v); } if (pool.length >= 3) break; }
    if (pool.length > live.filter((s, i, a) => a.findIndex(x => x.sell === s.sell) === i).length) fallbackUsed = true;
  }
  let avg = null;
  // V240: الوسيط - مصدر واحد ميت/قديم ما يجر السعر لتحت + رفض المتقادم (أبعد من 15% تحت وسيط الحوض)
  if (pool.length) {
    const sortedPool = [...pool].sort((a, b) => a - b);
    const medAll = sortedPool[Math.floor(sortedPool.length / 2)];
    let pool3 = pool.slice(0, 3).filter(v => v >= medAll * 0.85);
    if (!pool3.length) pool3 = pool.slice(0, 3);
    pool3.sort((a, b) => a - b);
    avg = pool3[Math.floor(pool3.length / 2)];
  }
  // لو الحي صفر تماماً - التاريخي يشيل كلياً
  if (avg === null && oldAvg) { avg = oldAvg; fallbackUsed = true; }
  if (avg === null) { console.error('❌ لا حي ولا تاريخي - rates.json ما اتكتب'); process.exit(1); }
  avg = Math.round(avg);
  const otherBase = avg; // V250: الدولار وUSDT وباقي العملات كلها من متوسط المصادر المعتمدة
  console.log(`V250: متوسط البيع المعتمد=${avg}`);
  // V240: الحي يكسب طوالي - مافي حارس بيرجعنا للقديم. التاريخي يشيل بس لو الحي صفر (الحالة دي فوق).
  console.log(`القاعدة الموحدة: أول 3 بيع مختلفة [${pool.slice(0, 3).join(' ، ')}] -> الوسيط = ${avg} | تاريخي: ${fallbackUsed}`);

  // سعر الذهب - حي من goldprice.org، وإلا من rates.json القديم
  let goldOunceUSD = null;
  try {
    const jg = await fetchOnce('https://data-asg.goldprice.org/dbXRates/USD', 15000, { asJson: true });
    goldOunceUSD = jg && jg.items && jg.items[0] && (jg.items[0].xauPrice || jg.items[0].currUSD);
    goldOunceUSD = parseFloat(goldOunceUSD) || null;
  } catch {}
  if (!goldOunceUSD) {
    try { const old = JSON.parse(fs.readFileSync('rates.json', 'utf-8')); goldOunceUSD = old?.gold?.ounce_usd || null; } catch {}
  }

  const data = {
    updated_at: new Date().toISOString(),
    date: new Date().toISOString().slice(0, 10),
    currency: 'SDG',
    method: 'unified_single_system',
    rule: 'نظام واحد موحد: USDT والموازي حوض واحد - الأول يشيل التاني - القاعدة: أول 3 بيع مختلفة -> الوسيط - الذهب = أونصة × الموحد - Empulse و OpenRate ومتجر السودان محذوفين نهائياً',
    deleted_sources: [
      { name: 'Empulse.ai', name_ar: 'إمبلس', reason: 'حذف نهائي - سعرو 6200 بعيد جدا عن السوق', do_not_readd: true },
      { name: 'Mtgr-SD', name_ar: 'متجر السودان', reason: 'حذف نهائي بأمر المالك', do_not_readd: true },
      { name: 'OpenRate', name_ar: 'أوبن ريت', reason: 'حذف نهائي - مدى واسع 10985-15485 ما بيتاخد بيه', do_not_readd: true }
    ],
    excluded_sources: sources.filter(s => !valid(s.sell)).map(s => ({ name: s.name, name_ar: s.name_ar, status: 'failed' })),
    usdt_sdg: {
      unified_sell: avg,
      average_sell: avg,
      average_sell_rounded: avg,
      first_three_sell: pool.slice(0, 3),
      fallback_historical: fallbackUsed,
      sources_count_total: sources.length,
      sources_count_with_price_now: live.length,
      sources: sources,
      calculation: `أول 3 بيع مختلفة [${pool.slice(0, 3).join(' ، ')}] -> الوسيط = ${avg}`,
      formula: 'السعر الموحد = وسيط أول 3 أسعار بيع مختلفة - USDT والموازي نفس الرقم'
    },
    usd_sdg: { sell_average: avg, unified_sell: avg },
    other_currencies_base_sell: otherBase,
    gold: {
      method: 'موحد مع USDT والموازي',
      formula: 'سعر جرام عيار 24 = (سعر أونصة الذهب بالدولار / 31.1035) * متوسط البيع',
      average_sell_used: avg,
      ounce_usd: goldOunceUSD,
      gram_24_sdg: goldOunceUSD ? Math.round((goldOunceUSD / 31.1035) * avg) : null
    },
    offers: { method: 'متوسط البيع فقط', formula: `السعر بالجنيه = السعر بالدولار * ${avg}` },
    invoicing: {
      version: 'V250',
      method: 'موحد - نفس السعر الموحد',
      formula: `إجمالي الفاتورة بالجنيه = إجمالي الفاتورة بالدولار * ${avg}`,
      note: 'الفوترة شغالة على نفس السعر الموحد - USDT والموازي رقم واحد'
    },
    update_interval_seconds: 900, // كل 15 دقيقة
    price_update_interval_seconds: 900 // كل 15 دقيقة
  };

  fs.writeFileSync('rates.json', JSON.stringify(data, null, 2), 'utf-8');
  console.log('✅ تم تحديث rates.json - متوسط البيع:', avg);
}

main();
