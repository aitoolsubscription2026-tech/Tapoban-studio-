// Tapoban Studio - লিংক সার্ভার (Cloudflare Worker)
// GET /?url=<খবরের লিংক>   -> { title, image, date, site }
// GET /img?u=<ছবির লিংক>    -> ছবিটি CORS হেডারসহ ফেরত দেয় (যাতে কার্ডে বসানো যায়)

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};
const UA = "Mozilla/5.0 (compatible; facebookexternalhit/1.1; +http://www.facebook.com/externalhatch_uatext.php)";
const BN = "০১২৩৪৫৬৭৮৯";
const MONTHS = ["জানুয়ারি","ফেব্রুয়ারি","মার্চ","এপ্রিল","মে","জুন","জুলাই","আগস্ট","সেপ্টেম্বর","অক্টোবর","নভেম্বর","ডিসেম্বর"];

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

function safeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return null;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return null;
  if (h.includes(":")) return null; // IPv6 literal
  return u;
}

function decode(s) {
  return (s || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
}

function meta(html, prop) {
  const p = prop.replace(/[:.]/g, "\\$&");
  const a = new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*?content=["']([^"']*)["']`, "i").exec(html);
  if (a) return decode(a[1]);
  const b = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*?(?:property|name)=["']${p}["']`, "i").exec(html);
  return b ? decode(b[1]) : "";
}

function bnDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  // বাংলাদেশ সময় (UTC+6)
  const l = new Date(d.getTime() + 6 * 3600 * 1000);
  const n = (x) => String(x).replace(/\d/g, (c) => BN[c]);
  return `${n(l.getUTCDate())} ${MONTHS[l.getUTCMonth()]} ${n(l.getUTCFullYear())}`;
}

function cleanTitle(title, site) {
  let t = title;
  if (site) {
    const s = site.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`\\s*[|\\-–—:]\\s*${s}\\s*$`, "i"), "").replace(new RegExp(`^\\s*${s}\\s*[|\\-–—:]\\s*`, "i"), "");
  }
  return t.trim();
}

export default {
  async fetch(req) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const u = new URL(req.url);

    if (u.pathname === "/img") {
      const target = safeUrl(u.searchParams.get("u") || "");
      if (!target) return json({ error: "bad url" }, 400);
      const r = await fetch(target, { headers: { "User-Agent": UA, Accept: "image/*" }, redirect: "follow" });
      const ct = r.headers.get("content-type") || "";
      if (!r.ok || !ct.startsWith("image/")) return json({ error: "not an image" }, 502);
      return new Response(r.body, { headers: { ...CORS, "Content-Type": ct, "Cache-Control": "public, max-age=86400" } });
    }

    const target = safeUrl(u.searchParams.get("url") || "");
    if (!target) return json({ error: "bad url" }, 400);
    let r;
    try {
      r = await fetch(target, { headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "bn,en;q=0.8" }, redirect: "follow" });
    } catch {
      return json({ error: "fetch failed" }, 502);
    }
    if (!r.ok) return json({ error: "http " + r.status }, 502);
    const html = (await r.text()).slice(0, 400000);

    const site = meta(html, "og:site_name");
    const rawTitle = meta(html, "og:title") || meta(html, "twitter:title") || decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1]);
    let image = meta(html, "og:image") || meta(html, "twitter:image");
    if (image) { try { image = new URL(image, target).href; } catch { image = ""; } }
    const date = bnDate(meta(html, "article:published_time") || meta(html, "og:updated_time") || meta(html, "datePublished"));

    return json({ title: cleanTitle(rawTitle, site), image, date, site });
  },
};
