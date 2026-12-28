import { createPlaybackTicket } from "./mediaSecurity.js";

function getProviderUrl() {
  return String(process.env.PRIMARY_PROVIDER_URL || "").trim().replace(/\/+$/, "");
}

function getResolverUrl() {
  return String(process.env.PRIMARY_RESOLVER_URL || "http://127.0.0.1:8791").trim().replace(/\/+$/, "");
}

function getProviderName() {
  return String(process.env.NEXT_PUBLIC_PRIMARY_PROVIDER_NAME || "Primary").trim();
}

function cleanQuery(title, detailPath) {
  let s = String(title || "").trim();
  if (!s || /^\d+$/.test(s)) {
    s = String(detailPath || "")
      .replace(/^.*\/detail\//, "")
      .replace(/^\/+/, "")
      .replace(/-[A-Za-z0-9]{8,16}$/, "")
      .replace(/-/g, " ");
  }
  return s
    .replace(/\[\s*[^\]]*\]|\(\s*[^)]*\)/g, " ")
    .replace(/\b(hindi|english|tamil|telugu|malayalam|kannada|urdu|punjabi|bengali|marathi|korean|chinese|japanese|turkish|arabic|dual\s*audio|dubbed|dub|subbed|sub)\b/gi, " ")
    .replace(/\bs\d+(?:-s\d+)?\b/gi, " ")
    .replace(/\bseason\s*\d+\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normTitle(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export async function resolvePrimaryStreams({ title, detailPath, se = "0", ep = "0" }) {
  try {
    const providerUrl = getProviderUrl();
    const resolverUrl = getResolverUrl();
    if (!providerUrl || !resolverUrl) return null;

    const directMatch = String(detailPath || "").match(/^cb-(movie|tv)-(\d+)$/);
    let match = null;
    if (directMatch) {
      match = { id: Number(directMatch[2]), type: directMatch[1], title: title || "" };
    } else {
      const query = cleanQuery(title, detailPath);
      if (!query) return null;

      const searchCatalog = async (q) => {
        const res = await fetch(
          `${providerUrl}/api/catalog/search?q=${encodeURIComponent(q)}`,
          {
            headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
            signal: AbortSignal.timeout(4500),
          }
        ).catch(() => null);
        if (!res || !res.ok) return [];
        const data = await res.json().catch(() => null);
        return Array.isArray(data?.titles) ? data.titles : [];
      };

      const wantType = (parseInt(se, 10) > 0 || parseInt(ep, 10) > 0) ? "tv" : "movie";
      let titles = await searchCatalog(query);
      if (!titles.length && /[:\-–]/.test(query)) {
        const shortQuery = query.split(/[:\-–]/)[0].trim();
        if (shortQuery && shortQuery !== query) {
          titles = await searchCatalog(shortQuery);
        }
      }
      if (!titles.length) return null;

      const targetNorm = normTitle(query);
      const typedPool = titles.filter((t) => t?.type === wantType);
      const pool = typedPool.length ? typedPool : titles;

      match =
        pool.find((t) => normTitle(t.title) === targetNorm) ||
        pool.find((t) => normTitle(t.title).includes(targetNorm) || targetNorm.includes(normTitle(t.title))) ||
        pool[0];
    }

    if (!match?.id) return null;

    const mediaType = match.type === "tv" ? "tv" : "movie";
    const s = Math.max(1, parseInt(se, 10) || 1);
    const e = Math.max(1, parseInt(ep, 10) || 1);
    const mediaPath = mediaType === "tv" ? `/tv/${match.id}/${s}/${e}` : `/movie/${match.id}`;
    const templates = String(
      process.env.PRIMARY_EMBED_TEMPLATES ||
        "https://vidcore.to{path}?autoPlay=true,https://vidrock.net{path}"
    )
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const targetUrls = templates.map((tpl) => tpl.replace(/\{path\}/g, mediaPath));

    const res = await fetch(
      `${resolverUrl}/resolve?urls=${encodeURIComponent(targetUrls.join(","))}`,
      { signal: AbortSignal.timeout(22000) }
    ).catch(() => null);

    if (!res || !res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data?.ok || !Array.isArray(data.sources) || !data.sources.length) return null;

    const ref = data.referer || "https://vidcore.to/";
    const sources = data.sources
      .filter((src) => src?.url)
      .map((src) => {
        const ticket = createPlaybackTicket(src.url);
        return {
          url: `/api/hls?ticket=${encodeURIComponent(ticket)}&ref=${encodeURIComponent(ref)}&ext=.m3u8`,
          resolution: src.resolution || (src.height ? `${src.height}p` : "Auto"),
          height: src.height || 0,
          format: "HLS",
          size_bytes: null,
          id: src.resolution || null,
        };
      })
      .sort((a, b) => b.height - a.height);

    if (!sources.length) return null;

    return {
      ok: true,
      sources,
      tmdbId: match.id,
      mediaType,
      matchedTitle: match.title,
      host: getProviderName(),
    };
  } catch (err) {
    console.error("[primaryProviderResolver] error:", err?.message || err);
    return null;
  }
}
