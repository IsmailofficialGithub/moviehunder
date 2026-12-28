import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const PORT = Number(process.env.PRIMARY_RESOLVER_PORT || 8791);
const PROVIDER_ORIGIN = (process.env.PRIMARY_PROVIDER_URL || "https://cuebox.tv").replace(/\/+$/, "");
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CACHE_MS = 15 * 60_000;
const RECYCLE_AFTER = 120;

function findChrome() {
  if (process.env.MB_CHROME) return process.env.MB_CHROME;
  const root = path.join(os.homedir(), ".cache/ms-playwright");
  try {
    for (const dir of fs.readdirSync(root).filter((d) => d.startsWith("chromium")).sort().reverse()) {
      for (const sub of [
        "chrome-headless-shell-linux64/chrome-headless-shell",
        "chrome-linux/headless_shell",
        "chrome-linux/chrome",
        "chrome-linux64/chrome",
      ]) {
        const p = path.join(root, dir, sub);
        if (fs.existsSync(p)) return p;
      }
    }
  } catch {}
  return undefined;
}

let browser = null;
let launching = null;
let uses = 0;
const cache = new Map();
const inflight = new Map();

async function getBrowser() {
  if (browser && uses >= RECYCLE_AFTER) {
    const old = browser;
    browser = null;
    uses = 0;
    old.close().catch(() => {});
  }
  if (browser) return browser;
  if (!launching) {
    launching = chromium
      .launch({
        executablePath: findChrome(),
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
      })
      .then((b) => {
        browser = b;
        b.on("disconnected", () => {
          if (browser === b) browser = null;
        });
        launching = null;
        return b;
      })
      .catch((err) => {
        launching = null;
        throw err;
      });
  }
  return launching;
}

function parseMasterM3u8(text, baseUrl) {
  const variants = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
    const next = (lines[i + 1] || "").trim();
    if (!next || next.startsWith("#")) continue;
    const resMatch = line.match(/RESOLUTION=(\d+)x(\d+)/i);
    const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
    const height = resMatch ? parseInt(resMatch[2], 10) : 0;
    let absUrl = next;
    try {
      absUrl = new URL(next, baseUrl).href;
    } catch {}
    variants.push({
      url: absUrl,
      resolution: height ? `${height}p` : "Auto",
      height,
      bandwidth: bwMatch ? parseInt(bwMatch[1], 10) : 0,
      format: "HLS",
    });
  }
  const byHeight = new Map();
  for (const v of variants) {
    const prev = byHeight.get(v.height);
    if (!prev || v.bandwidth > prev.bandwidth) byHeight.set(v.height, v);
  }
  return [...byHeight.values()].sort((a, b) => b.height - a.height);
}

async function resolveEmbedUrl(embedUrl) {
  const cached = cache.get(embedUrl);
  if (cached && cached.exp > Date.now()) return cached.data;

  const b = await getBrowser();
  uses += 1;

  const ctx = await b.newContext({
    userAgent: UA,
    extraHTTPHeaders: { Referer: `${PROVIDER_ORIGIN}/` },
  });
  const page = await ctx.newPage();

  const candidates = [];
  const seen = new Set();

  await page.route("**/*", (route) => {
    const type = route.request().resourceType();
    if (type === "image" || type === "font" || type === "stylesheet") {
      return route.abort();
    }
    return route.continue();
  });

  page.on("response", (res) => {
    const u = res.url();
    if (seen.has(u)) return;
    if (/\.m3u8(\?|$)/i.test(u) && !/vidcore\.to\/_next/i.test(u)) {
      seen.add(u);
      candidates.push(u);
    }
  });

  try {
    await page.goto(embedUrl, { waitUntil: "domcontentloaded", timeout: 10000 });
    const deadline = Date.now() + 7000;
    while (candidates.length === 0 && Date.now() < deadline) {
      await page.waitForTimeout(250);
    }
    if (candidates.length > 0) {
      await page.waitForTimeout(600);
    }
  } catch {
  } finally {
    await ctx.close().catch(() => {});
  }

  const refOrigin = new URL(embedUrl).origin;
  const referer = `${refOrigin}/`;

  for (const m3u8Url of candidates) {
    try {
      const r = await fetch(m3u8Url, {
        headers: { Referer: referer, Origin: refOrigin, "User-Agent": UA },
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) continue;
      const body = await r.text();
      if (!body.includes("#EXTM3U")) continue;

      const variants = parseMasterM3u8(body, m3u8Url);
      const sources =
        variants.length > 0
          ? variants
          : [{ url: m3u8Url, resolution: "Auto", height: 0, format: "HLS" }];

      const data = { ok: true, m3u8Url, referer, sources };
      if (cache.size > 200) cache.delete(cache.keys().next().value);
      cache.set(embedUrl, { data, exp: Date.now() + CACHE_MS });
      return data;
    } catch {}
  }

  return null;
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (u.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, browser: Boolean(browser), cached: cache.size }));
  }

  if (u.pathname !== "/resolve") {
    res.writeHead(404, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: false, error: "Not found" }));
  }

  const urlParam = u.searchParams.get("url");
  const urlsParam = u.searchParams.get("urls");
  const targetUrls = urlsParam
    ? urlsParam.split(",").map((s) => s.trim()).filter((s) => /^https?:\/\//i.test(s))
    : urlParam && /^https?:\/\//i.test(urlParam)
      ? [urlParam]
      : [];

  if (!targetUrls.length) {
    res.writeHead(400, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: false, error: "Valid url or urls param required" }));
  }

  try {
    const cacheKey = targetUrls.join("|");
    let p = inflight.get(cacheKey);
    if (!p) {
      p = (async () => {
        for (const target of targetUrls) {
          const r = await resolveEmbedUrl(target).catch(() => null);
          if (r && r.sources?.length) return r;
        }
        return null;
      })().finally(() => inflight.delete(cacheKey));
      inflight.set(cacheKey, p);
    }
    const result = await p;
    if (!result) {
      res.writeHead(404, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error: "No HLS stream found" }));
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(result));
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: false, error: err?.message || "Resolver failed" }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[primary-resolver] listening on http://127.0.0.1:${PORT}`);
});
