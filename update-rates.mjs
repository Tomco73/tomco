// TOMCO - update-rates.mjs V227
// متوسط البيع فقط - كل المصادر حية، لا توجد أسعار ثابتة
// V227: محاولات ثانية + بديل Jina لو الموقع حظر سيرفر GitHub + حارس أخف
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

async function getAllSellPrices() {
  const sources = [];
  const push = (name, name_ar, sell, url) => {
    if (valid(sell)) sources.push({ name, name_ar, sell: Math.round(sell), url, status: 'active' });
    else sources.push({ name, name_ar, sell: null, url, status: 'failed' });
  };

  push('Binance P2P', 'بينانس P2P', await fetchBinance(), 'p2p.binance.com');
  push('Rate Sudan', 'ريت سودان', extractSell(await fetchPage('https://ratesudan.com/')), 'ratesudan.com');
  push('Mtgr-SD', 'متجر السودان', extractSell(await fetchPage('https://mtgr-sd.com/')), 'mtgr-sd.com');
  push('ETCurrency', 'إي تي كيرنسي', extractSell(await fetchPage('https://etcurrency.com/currency/usdt-to-sdg')), 'etcurrency.com');
  push('Sudan Akhbar', 'أخبار السودان', extractSell(await fetchPage('https://sudanakhbar.com/?s=' + encodeURIComponent('سعر الدولار الرقمي USDT السوق الموازي'))), 'sudanakhbar.com');
  push('Sudan Akhbar USDT', 'أخبار السودان USDT', extractSell(await fetchPage('https://sudanakhbar.com/?s=' + encodeURIComponent('سعر USDT'))), 'sudanakhbar.com');

  // جنيهنا / OKX / KuCoin - معلّقين لحد ما يتوفر رابط حي موثوق
  // *** Empulse محذوف نهائي - لا تضيفو هنا أبداً ***
  return sources;
}

async function main() {
  const sources = await getAllSellPrices();
  const live = sources.filter(s => valid(s.sell));

  console.log('المصادر الحية:', live.map(s => `${s.name_ar}:${s.sell}`).join(' | ') || 'لا يوجد');
  console.log('المصادر الفاشلة:', sources.filter(s => !valid(s.sell)).map(s => s.name_ar).join(' ، ') || 'لا يوجد');

  // حارس 1: صفر مصادر حية = لا نكتب شيئاً
  if (live.length < 1) {
    console.error('❌ فشل التحديث: 0 مصادر حية - rates.json ما اتكتب عشان السعر ما يتجمد');
    process.exit(1);
  }

  const sum = live.reduce((a, s) => a + s.sell, 0);
  const avg = Math.round(sum / live.length);
  console.log(`المعادلة: (${live.map(s => s.sell).join(' + ')}) / ${live.length} = ${avg}`);

  // حارس 2: لو المتوسط الجديد بعيد أكثر من 30% عن القديم، غالباً رقم غلط من الصفحة - نرفض الكتابة
  let oldAvg = null;
  try { const old = JSON.parse(fs.readFileSync('rates.json', 'utf-8')); oldAvg = old?.usdt_sdg?.average_sell || old?.usd_sdg?.sell_average || null; } catch {}
  if (oldAvg && Math.abs(avg - oldAvg) / oldAvg > 0.30) {
    console.error(`❌ رفض الكتابة: المتوسط الجديد ${avg} بعيد ${Math.round(Math.abs(avg - oldAvg) / oldAvg * 100)}% عن القديم ${oldAvg} - غالباً رقم غلط من صفحة`);
    process.exit(1);
  }
  console.log('متوسط البيع =', avg);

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
    method: 'average_sell_only',
    rule: 'كل المصادر موجودة عدا Empulse - محذوف نهائي - الشغل كله على متوسط البيع فقط - المصدر الفاشل يخرج من المتوسط',
    deleted_sources: [
      { name: 'Empulse.ai', name_ar: 'إمبلس', reason: 'حذف نهائي - سعرو 6200 بعيد جدا عن السوق', do_not_readd: true }
    ],
    excluded_sources: sources.filter(s => !valid(s.sell)).map(s => ({ name: s.name, name_ar: s.name_ar, status: 'failed' })),
    usdt_sdg: {
      average_sell: avg,
      average_sell_rounded: avg,
      sources_count_total: sources.length,
      sources_count_with_price_now: live.length,
      sources: sources,
      calculation: `(${live.map(s => s.sell).join(' + ')}) / ${live.length} = ${avg}`,
      formula: 'متوسط البيع = مجموع أسعار البيع من كل المصادر ÷ عددها'
    },
    usd_sdg: { sell_average: avg },
    gold: {
      method: 'متوسط البيع فقط',
      formula: 'سعر جرام عيار 24 = (سعر أونصة الذهب بالدولار / 31.1035) * متوسط البيع',
      average_sell_used: avg,
      ounce_usd: goldOunceUSD,
      gram_24_sdg: goldOunceUSD ? Math.round((goldOunceUSD / 31.1035) * avg) : null
    },
    offers: { method: 'متوسط البيع فقط', formula: `السعر بالجنيه = السعر بالدولار * ${avg}` },
    invoicing: {
      version: 'V227',
      method: 'متوسط البيع فقط',
      formula: `إجمالي الفاتورة بالجنيه = إجمالي الفاتورة بالدولار * ${avg}`,
      note: 'الفوترة شغالة على نفس متوسط البيع - ما على أعلى سعر ولا السعر القديم 12990'
    },
    update_interval_seconds: 30,
    price_update_interval_seconds: 60
  };

  fs.writeFileSync('rates.json', JSON.stringify(data, null, 2), 'utf-8');
  console.log('✅ تم تحديث rates.json - متوسط البيع:', avg);
}

main();
