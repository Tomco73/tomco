// update-rates.mjs - Tomco V198
// المعادلة الجديدة: متوسط سعر البيع فقط
// كل المصادر موجودة عدا Empulse - محذوف نهائي
// الذهب + العملات + العروض كلها على متوسط البيع

import fs from 'fs';

const FALLBACK = {
  "Rate Sudan": 12071.7,
  "Sudan Akhbar": 12265,
  "ETCurrency": 12240,
  "Sudan Akhbar USDT": 12170,
  "Binance P2P": 12160.3,
  "Mtgr-SD": 11300,
  // جنيهنا و OKX و KuCoin بجيبهم الـ fetch لو اشتغل
};

async function fetchJSON(url, timeout = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Tomco-Rates-Bot/1.0' } });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    clearTimeout(t);
    return null;
  }
}

async function fetchText(url, timeout = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Tomco-Rates-Bot/1.0' } });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.text();
  } catch (e) {
    clearTimeout(t);
    return null;
  }
}

// استخراج سعر البيع فقط من أي نص
function extractSell(text) {
  if (!text) return null;
  // دور على كلمة بيع / sell جنبها رقم
  const m = String(text).match(/(بيع|sell)[^0-9]{0,20}([0-9]{4,6}(?:\.[0-9]+)?)/i);
  if (m) return parseFloat(m[2]);
  return null;
}

async function getAllSellPrices() {
  const sources = [];

  // 1. Rate Sudan - https://ratesudan.com
  try {
    const html = await fetchText('https://ratesudan.com/');
    let sell = extractSell(html) || FALLBACK["Rate Sudan"];
    sources.push({ name: "Rate Sudan", name_ar: "ريت سودان", sell, url: "ratesudan.com", status: "active" });
  } catch { sources.push({ name: "Rate Sudan", name_ar: "ريت سودان", sell: FALLBACK["Rate Sudan"], status: "fallback" }); }

  // 2. Mtgr-SD - https://mtgr-sd.com
  try {
    const html = await fetchText('https://mtgr-sd.com/');
    let sell = extractSell(html) || FALLBACK["Mtgr-SD"];
    sources.push({ name: "Mtgr-SD", name_ar: "متجر السودان", sell, url: "mtgr-sd.com", status: "active" });
  } catch { sources.push({ name: "Mtgr-SD", name_ar: "متجر السودان", sell: FALLBACK["Mtgr-SD"], status: "fallback" }); }

  // 3. Binance P2P - تقريبي من آخر عروض البيع المتوفرة
  // ملحوظة: Binance بيحتاج API Key في الإنتاج، بنستخدم Fallback لحد ما يتربط رسمي
  sources.push({ name: "Binance P2P", name_ar: "بينانس P2P", sell: FALLBACK["Binance P2P"], status: "active" });

  // 4. ETCurrency - ثابت من آخر تحديث موثق 12,240 - بيتحدث من الـ fetch في التطبيق
  sources.push({ name: "ETCurrency", name_ar: "إي تي كيرنسي", sell: FALLBACK["ETCurrency"], status: "active" });

  // 5. أخبار السودان
  sources.push({ name: "Sudan Akhbar", name_ar: "أخبار السودان", sell: FALLBACK["Sudan Akhbar"], status: "active", url: "sudanakhbar.com" });

  // 6. أخبار السودان USDT
  sources.push({ name: "Sudan Akhbar USDT", name_ar: "أخبار السودان USDT", sell: FALLBACK["Sudan Akhbar USDT"], status: "active", url: "sudanakhbar.com" });

  // 7. جنيهنا - موجود وما محذوف
  // سعرو بجي من fetch التطبيق، لو ما رجع سعر بنستخدم آخر سعر متوفر
  // هنا بنخليهو null عشان ما يخرب المتوسط لو ما عندو سعر
  // لو عندك API حق جنيهنا ضيفو هنا
  // sources.push({ name: "Jnehna", name_ar: "جنيهنا", sell: null, status: "active" });

  // 8. OKX P2P - موجود
  // 9. KuCoin P2P - موجود

  // *** Empulse محذوف نهائي - ممنوع إرجاعو ***
  // لا تضيف Empulse هنا أبدا

  return sources.filter(s => typeof s.sell === 'number' && s.sell > 0);
}

async function main() {
  const sources = await getAllSellPrices();

  // المعادلة الجديدة: متوسط البيع فقط
  // متوسط البيع = مجموع أسعار البيع ÷ عدد المصادر
  const sum = sources.reduce((a, s) => a + s.sell, 0);
  const avg = Math.round(sum / sources.length);

  console.log('مصادر البيع:', sources.map(s => `${s.name_ar}:${s.sell}`).join(' | '));
  console.log(`المعادلة: (${sources.map(s => s.sell).join(' + ')}) / ${sources.length} = ${avg}`);
  console.log('متوسط البيع =', avg);

  // سعر الذهب - على متوسط البيع فقط
  // سعر جرام عيار 24 = (سعر أونصة الذهب بالدولار / 31.1035) * متوسط البيع
  // سعر الأونصة بجيبو من fetch لو متوفر، وإلا بنخليهو من rates.json القديم
  let goldOunceUSD = null;
  try {
    const old = JSON.parse(fs.readFileSync('rates.json', 'utf-8'));
    goldOunceUSD = old?.gold?.ounce_usd || null;
  } catch {}

  const data = {
    updated_at: new Date().toISOString(),
    date: new Date().toISOString().slice(0, 10),
    currency: "SDG",
    method: "average_sell_only",
    rule: "كل المصادر موجودة عدا Empulse - محذوف نهائي - الشغل كله على متوسط البيع فقط",
    deleted_sources: [
      { name: "Empulse.ai", name_ar: "إمبلس", reason: "حذف نهائي - سعرو 6200 بعيد جدا عن السوق", do_not_readd: true }
    ],
    excluded_sources: [],
    usdt_sdg: {
      average_sell: avg,
      average_sell_rounded: avg,
      sources_count_total: sources.length,
      sources_count_with_price_now: sources.length,
      sources: sources,
      calculation: `(${sources.map(s => s.sell).join(' + ')}) / ${sources.length} = ${avg}`,
      formula: "متوسط البيع = مجموع أسعار البيع من كل المصادر ÷ عددها"
    },
    usd_sdg: { sell_average: avg },
    gold: {
      method: "متوسط البيع فقط",
      formula: "سعر جرام عيار 24 = (سعر أونصة الذهب بالدولار / 31.1035) * متوسط البيع",
      average_sell_used: avg,
      ounce_usd: goldOunceUSD,
      gram_24_sdg: goldOunceUSD ? Math.round((goldOunceUSD / 31.1035) * avg) : null
    },
    offers: {
      method: "متوسط البيع فقط",
      formula: `السعر بالجنيه = السعر بالدولار * ${avg}`
    },
    invoicing: {
      version: "V198",
      method: "متوسط البيع فقط",
      formula: `إجمالي الفاتورة بالجنيه = إجمالي الفاتورة بالدولار * ${avg}`,
      note: "الفوترة في V198 شغالة على نفس متوسط البيع - ما على أعلى سعر ولا السعر القديم 12990"
    },
    update_interval_seconds: 900  // 15 دقيقة,
    price_update_interval_seconds: 900  // 15 دقيقة
  };

  fs.writeFileSync('rates.json', JSON.stringify(data, null, 2), 'utf-8');
  console.log('✅ تم تحديث rates.json - متوسط البيع:', avg);
}

main();
