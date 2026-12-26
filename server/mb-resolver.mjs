// Play-link resolver. Since 2026-12 the catalog's play API answers plain HTTP clients with a 23 s
// "this version will be discontinued" notice clip instead of the real streams; only its own player page,
// running in a real browser, gets them. So we keep one headless browser open, load the player page for
// the title, and hand back the stream list that page receives.
//
//   GET /play?subjectId=..&detailPath=..&se=0&ep=0  ->  { streams: [...] }   (raw upstream stream objects)
//   GET /health
//
// Runs under the deployer's PM2 as "moviehunter-mb" (see scripts/deploy-release.sh).
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const PORT = Number(process.env.MB_RESOLVER_PORT || 8789);
const H5_API = "https://h5-api.aoneroom.com/wefeed-h5api-bff";
const FALLBACK_ORIGIN = process.env.MB_PLAYER_ORIGIN || "https://mzfi.me";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CACHE_MS = 20 * 60_000; // signed links; re-resolve well before they could expire
const MAX_PAGES = 2; // the server is short on memory: at most two player pages at once
const RECYCLE_AFTER = 150; // restart the browser now and then so it doesn't grow

function findChrome() {
  if (process.env.MB_CHROME) return process.env.MB_CHROME;
  const root = path.join(os.homedir(), ".cache/ms-playwright");
  try {
    for (const dir of fs.readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
      for (const sub of ["chrome-linux", "chrome-headless-shell-linux64", "chrome-linux64"]) {
        const bin = path.join(root, dir, sub, sub.startsWith("chrome-headless") ? "chrome-headless-shell" : "headless_shell");
        if (fs.existsSync(bin)) return bin;
      }
    }
  } catch {}
  return "/usr/bin/google-chrome";
}

// The player domain moves now and then; the catalog tells its own site where it is.
let playerOrigin = FALLBACK_ORIGIN;
let originCheckedAt = 0;
async function getPlayerOrigin() {
  if (Date.now() - originCheckedAt < 30 * 60_000) return playerOrigin;
  originCheckedAt = Date.now();
  try {
    const r = await fetch(`${H5_API}/media-player/get-domain`, {
      headers: { "User-Agent": UA, Origin: playerOrigin, Referer: `${playerOrigin}/` },
      signal: AbortSignal.timeout(5000),
    });
    const d = String((await r.json())?.data || "");
    if (/^https:\/\/[a-z0-9.-]+\/?$/i.test(d)) playerOrigin = d.replace(/\/+$/, "");
  } catch {}
  return playerOrigin;
}

let browserP = null;
let context = null;
let served = 0;
async function getContext() {
  // Recycle only when no other page is open on the old browser.
  if (browserP && (served < RECYCLE_AFTER || active > 1)) {
    await browserP;
    return context;
  }
  const old = browserP;
  browserP = null;
  if (old) old.then((b) => b.close()).catch(() => {});
  served = 0;
  browserP = chromium.launch({
    executablePath: findChrome(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--mute-audio", "--js-flags=--max-old-space-size=192"],
  });
  const browser = await browserP;
  browser.on("disconnected", () => {
    if (browserP) browserP = null;
  });
  context = await browser.newContext({ userAgent: UA, viewport: { width: 1280, height: 720 } });
  // Only the app code and its API matter: skip pictures, video, fonts.
  await context.route("**/*", (route) =>
    ["image", "media", "font"].includes(route.request().resourceType()) ? route.abort() : route.continue()
  );
  return context;
}

const cache = new Map();
const inflight = new Map();
let active = 0;
const waiters = [];
async function slot() {
  if (active < MAX_PAGES) return void active++;
  await new Promise((r) => waiters.push(r));
  active++;
}
function release() {
  active--;
  waiters.shift()?.();
}

const isNotice = (u) => /\/\/macdn\.aoneroom\.com\/other\//i.test(String(u || ""));

async function resolveOnce(subjectId, detailPath, se, ep) {
  await slot();
  let page;
  try {
    const ctx = await getContext();
    served++;
    page = await ctx.newPage();
    const origin = await getPlayerOrigin();
    const q = new URLSearchParams({ id: subjectId, type: "/movie/detail", lang: "en" });
    if (Number(se) > 0) {
      q.set("detailSe", String(se));
      q.set("detailEp", String(ep));
    }
    const want = (u) => u.includes("/subject/play?") && u.includes(`subjectId=${subjectId}`);
    const resp = page.waitForResponse((r) => want(r.url()), { timeout: 15000 });
    await page.goto(`${origin}/spa/videoPlayPage/movies/${encodeURIComponent(detailPath)}?${q}`, {
      waitUntil: "commit",
      timeout: 15000,
    });
    const body = await (await resp).json();
    const streams = (body?.data?.streams || []).filter((s) => s?.url && !isNotice(s.url));
    return { streams, se: Number(se), ep: Number(ep) };
  } finally {
    page?.close().catch(() => {});
    release();
  }
}

async function resolve(subjectId, detailPath, se, ep) {
  const key = `${subjectId}:${se}:${ep}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  if (inflight.has(key)) return inflight.get(key);
  const p = resolveOnce(subjectId, detailPath, se, ep)
    .then((value) => {
      if (value.streams.length) cache.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// Keep the cache from growing forever.
setInterval(() => {
  for (const [k, v] of cache) if (Date.now() - v.at > CACHE_MS) cache.delete(k);
}, 5 * 60_000).unref();

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (code, obj) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    if (url.pathname === "/health") return send(200, { ok: true, origin: playerOrigin, cached: cache.size, active });
    if (url.pathname !== "/play") return send(404, { error: "not found" });
    const subjectId = url.searchParams.get("subjectId") || "";
    const detailPath = url.searchParams.get("detailPath") || "";
    const se = url.searchParams.get("se") || "0";
    const ep = url.searchParams.get("ep") || "0";
    if (!/^\d+$/.test(subjectId) || !/^[\w-]+$/.test(detailPath) || !/^\d+$/.test(se) || !/^\d+$/.test(ep)) {
      return send(400, { error: "subjectId, detailPath, se, ep required" });
    }
    try {
      send(200, await resolve(subjectId, detailPath, se, ep));
    } catch (err) {
      // A broken browser is relaunched on the next request.
      if (/closed|disconnected|Target/i.test(String(err?.message))) served = RECYCLE_AFTER;
      send(502, { error: String(err?.message || err).slice(0, 200) });
    }
  })
  .listen(PORT, "127.0.0.1", () => {
    console.log(`mb-resolver on 127.0.0.1:${PORT}`);
    // Start the browser now, so the first viewer doesn't wait for it.
    getContext().catch((err) => console.error("browser start failed:", err?.message));
  });
