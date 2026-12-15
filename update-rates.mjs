// TOMCO - update-rates.mjs V225
// متوسط البيع فقط - كل المصادر حية، لا توجد أسعار ثابتة (FALLBACK محذوف نهائياً)
// المصدر الفاشل يخرج من المتوسط ولا يُحسب بسعر قديم
// لو أقل من مصدرين حيين: لا نكتب rates.json أبداً (تشغيل فاشل أحسن من سعر مجمد)
// *** Empulse محذوف نهائي - ممنوع إرجاعو ***
import fs from 'node:fs';

async function fetchText(url, timeout = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Tomco-Rates-Bot/1.0' } });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.text();
  } catch (e) { clearTimeout(t); return null; }
}

async function fetchJSON(url, timeout = 12000, options = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Tomco-Rates-Bot/1.0', 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.json();
  } catch (e) { clearTimeout(t); return null; }
}

// استخراج سعر البيع فقط من أي نص - يقبل الأرقام بالفواصل مثل 13,456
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

// Binance P2P - جلب حي حقيقي (نقطة عامة، ما بتحتاج API Key)
async function fetchBinance() {
  try {
    const prices = [];
    for (const payTypes of [['BankTransfer'], ['BankofKhartoum'], ['BankofKhartoum', 'BankTransfer']]) {
      for (const page of [1, 2]) {
        const j = await fetchJSON('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search', 12000, {
          method: 'POST',
          body: JSON.stringify({ asset: 'USDT', fiat: 'SDG', merchantCheck: false, page, rows: 10, payTypes, publisherType: null, tradeType: 'SELL' })
        });
        (j && j.data || []).forEach(a => {
          const p = parseFloat(a && a.adv && a.adv.price);
          if (valid(p)) prices.push(p);
        });
      }
    }
    if (!prices.length) return null;
    prices.sort((a, b) => a - b);
    const mid = prices.slice(0, 10);
    return mid.reduce((a, b) => a + b, 0) / mid.length;
  } catch { return null; }
}

async function getAllSellPrices() {
  const sources = [];
  const push = (name, name_ar, sell, url) => {
    if (valid(sell)) sources.push({ name, name_ar, sell: Math.round(sell), url, status: 'active' });
    else sources.push({ name, name_ar, sell: null, url, status: 'failed' });
  };

  // 1. Binance P2P
  push('Binance P2P', 'بينانس P2P', await fetchBinance(), 'p2p.binance.com');

  // 2. Rate Sudan
  push('Rate Sudan', 'ريت سودان', extractSell(await fetchText('https://ratesudan.com/')), 'ratesudan.com');

  // 3. Mtgr-SD
  push('Mtgr-SD', 'متجر السودان', extractSell(await fetchText('https://mtgr-sd.com/')), 'mtgr-sd.com');

  // 4. ETCurrency
  push('ETCurrency', 'إي تي كيرنسي', extractSell(await fetchText('https://etcurrency.com/currency/usdt-to-sdg')), 'etcurrency.com');

  // 5. أخبار السودان
  push('Sudan Akhbar', 'أخبار السودان', extractSell(await fetchText('https://sudanakhbar.com/?s=' + encodeURIComponent('سعر الدولار الرقمي USDT السوق الموازي'))), 'sudanakhbar.com');

  // 6. أخبار السودان USDT
  push('Sudan Akhbar USDT', 'أخبار السودان USDT', extractSell(await fetchText('https://sudanakhbar.com/?s=' + encodeURIComponent('سعر USDT'))), 'sudanakhbar.com');

  // 7. جنيهنا - معلّق لحد ما يتوفر رابط/ API حي (null = ما بيتحسب في المتوسط)
  // 8. OKX P2P - معلّق لحد ما يتوفر رابط حي
  // 9. KuCoin P2P - معلّق لحد ما يتوفر رابط حي
  // *** Empulse محذوف نهائي - لا تضيفو هنا أبداً ***

  return sources;
}

async function main() {
  const sources = await getAllSellPrices();
  const live = sources.filter(s => valid(s.sell));

  console.log('المصادر الحية:', live.map(s => `${s.name_ar}:${s.sell}`).join(' | ') || 'لا يوجد');
  console.log('المصادر الفاشلة:', sources.filter(s => !valid(s.sell)).map(s => s.name_ar).join(' ، ') || 'لا يوجد');

  // حارس: أقل من مصدرين حيين = لا نكتب شيئاً، ونفشل التشغيل عشان يبان في الـ Workflow
  if (live.length < 2) {
    console.error(`❌ فشل التحديث: ${live.length} مصدر حي فقط - rates.json ما اتكتب عشان السعر ما يتجمد`);
    process.exit(1);
  }

  // المعادلة: متوسط البيع = مجموع أسعار البيع الحية ÷ عدد المصادر الحية
  const sum = live.reduce((a, s) => a + s.sell, 0);
  const avg = Math.round(sum / live.length);
  console.log(`المعادلة: (${live.map(s => s.sell).join(' + ')}) / ${live.length} = ${avg}`);
  console.log('متوسط البيع =', avg);

  // سعر الذهب - حي من goldprice.org، وإلا من rates.json القديم
  let goldOunceUSD = null;
  try {
    const jg = await fetchJSON('https://data-asg.goldprice.org/dbXRates/USD');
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
      version: 'V225',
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
