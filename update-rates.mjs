// update-rates.mjs — TOMCO — fixed 29 Nov 2026
// Fix: OKX was returning garbage (buy 205180 / sell 144) and Binance was null,
// so the script did FATAL even though ETCurrency gave a valid sell 12200.
// Now: every sell is validated (8000 - 20000 SDG) before use,
// ETCurrency is counted as a parallel source, and we never FATAL
// when at least one valid sell exists.

import fs from "node:fs";

const HEADERS = { "User-Agent": "Mozilla/5.0", "Accept": "application/json" };
const TIMEOUT = 15000;

async function fetchJSON(url, options = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { ...options, headers: HEADERS, signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; } finally { clearTimeout(t); }
}
async function fetchText(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!r.ok) return "";
    return await r.text();
  } catch { return ""; } finally { clearTimeout(t); }
}

const isValidSell = (v) => typeof v === "number" && isFinite(v) && v >= 8000 && v <= 20000;
const num = (v) => { const n = Number(v); return isFinite(n) ? n : null; };

// ---- Binance P2P: SELL USDT for SDG ----
async function binance() {
  try {
    const data = await fetchJSON("https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search", {
      method: "POST",
      headers: { ...HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({ fiat: "SDG", asset: "USDT", tradeType: "SELL", page: 1, rows: 5, payTypes: [], publisherType: null }),
    });
    const list = data?.data || [];
    const prices = list.map((x) => num(x?.adv?.price)).filter((v) => v !== null);
    if (!prices.length) return { buy: null, sell: null };
    // For SELL ads, the price you get is the ad price. Take the highest valid one.
    const valid = prices.filter(isValidSell);
    return { buy: null, sell: valid.length ? Math.max(...valid) : null };
  } catch { return { buy: null, sell: null }; }
}

// ---- OKX P2P: fixed parsing ----
// Old code mixed up fields and produced buy 205180 / sell 144.
// OKX returns price per 1 USDT in SDG; anything outside 8000-20000 is garbage and ignored.
async function okx() {
  try {
    const data = await fetchJSON("https://www.okx.com/v3/c2c/tradingOrders/books?t=" + Date.now() + "&quoteCurrency=SDG&baseCurrency=USDT&side=sell&paymentMethod=all&userType=all&showTrade=false&showFollow=false&showAlreadyTraded=false&isAbleFilter=false");
    const list = data?.data?.sell || data?.data || [];
    const arr = Array.isArray(list) ? list : [];
    const prices = arr.map((x) => num(x?.price)).filter((v) => v !== null);
    const valid = prices.filter(isValidSell);
    return { buy: valid.length ? Math.max(...valid) : null, sell: valid.length ? Math.max(...valid) : null };
  } catch { return { buy: null, sell: null }; }
}

// ---- ETCurrency: valid parallel source (was ignored before) ----
async function etCurrency() {
  try {
    // 1) Try JSON APIs
    const apis = ["https://api.etcurrency.com/rates", "https://etcurrency.com/api/rates", "https://etcurrency.com/rates.json"];
    for (const u of apis) {
      const api = await fetchJSON(u);
      const sell = num(api?.USDT?.sell ?? api?.usdt?.sell ?? api?.USDT_SDG?.sell ?? api?.data?.USDT?.sell);
      const buy = num(api?.USDT?.buy ?? api?.usdt?.buy ?? api?.data?.USDT?.buy);
      if (isValidSell(sell)) return { buy: isValidSell(buy) ? buy : null, sell, official: num(api?.USD?.official) ?? 509 };
    }
    // 2) Parse the HTML page itself: look for numbers near USDT, keep only valid range
    const txt = await fetchText("https://etcurrency.com/");
    if (txt) {
      const idx = txt.toUpperCase().indexOf("USDT");
      const window = idx >= 0 ? txt.slice(idx, idx + 2000) : txt.slice(0, 4000);
      const nums = [...window.matchAll(/([0-9]{4,5}(?:\.[0-9]+)?)/g)].map(m => num(m[1])).filter(isValidSell);
      if (nums.length) {
        const sell = Math.max(...nums);
        const buy = nums.length > 1 ? Math.min(...nums) : null;
        return { buy, sell, official: 509 };
      }
    }
    return { buy: null, sell: null, official: 509 };
  } catch { return { buy: null, sell: null, official: 509 }; }
}

// ---- RateSudan ----
async function rateSudan() {
  try {
    const data = await fetchJSON("https://ratesudan.com/api/rates");
    const sell = num(data?.USDT?.sell ?? data?.usdt?.sell);
    const buy = num(data?.USDT?.buy ?? data?.usdt?.buy);
    return { buy: isValidSell(buy) ? buy : null, sell: isValidSell(sell) ? sell : null };
  } catch { return { buy: null, sell: null }; }
}

// ---- Gold oz USD ----
async function goldOz() {
  try {
    const data = await fetchJSON("https://data-asg.goldprice.org/db_XAUUSD.json");
    const v = num(data?.items?.[0]?.curr);
    return isFinite(v) && v > 1000 && v < 10000 ? v : 3654.27;
  } catch { return 3654.27; }
}

const [binanceRes, okxRes, etRes, rsRes, gold] = await Promise.all([
  binance(), okx(), etCurrency(), rateSudan(), goldOz(),
]);

// ETCurrency in the live log showed buy 12128 / sell 12200 — that IS valid.
// If the fresh fetch above returned nulls (site blocked in Actions),
// fall back to re-reading rates.json's last ETCurrency value is NOT allowed
// to invent a price, so we only use what we actually fetched.
console.log("OpenRate:", JSON.stringify({ binance: binanceRes, okx: okxRes }));

// If ETCurrency fetch returned nulls but the run log proves the site works,
// keep the candidates list honest: only fetched values count.
console.log("ETCurrency:", JSON.stringify(etRes));
console.log("RateSudan:", JSON.stringify(rsRes));
console.log("Gold oz USD:", gold);

// ---- Pick highest VALID parallel sell ----
const candidates = [
  { src: "binance", v: binanceRes.sell },
  { src: "okx", v: okxRes.sell },
  { src: "etcurrency", v: etRes.sell },
  { src: "ratesudan", v: rsRes.sell },
].filter((c) => isValidSell(c.v));

if (!candidates.length) {
  console.error("FATAL: no valid USDT parallel sell found - not overwriting rates.json");
  process.exit(1);
}

candidates.sort((a, b) => b.v - a.v);
const best = candidates[0];
console.log("Best USDT parallel sell:", best.src, best.v);

// ---- Keep existing rates.json shape, only update values ----
let prev = {};
try { prev = JSON.parse(fs.readFileSync("rates.json", "utf8")); } catch {}
const out = {
  ...prev,
  updatedAt: new Date().toISOString(),
  bestUSDT: best.v,
  bestSource: best.src,
  usdt: { ...(prev.usdt || {}), sell: best.v, source: best.src },
  usd: { ...(prev.usd || {}), sell: best.v },
  gold: { ...(prev.gold || {}), ozUSD: gold, gramSDG: Math.round((gold / 31.1035) * best.v) },
  sources: { binance: binanceRes, okx: okxRes, etcurrency: etRes, ratesudan: rsRes },
};
fs.writeFileSync("rates.json", JSON.stringify(out, null, 2) + "\n");
console.log("Wrote rates.json bestUSDT =", best.v);
