import { getApiBase, apiClientHeaders } from "./config";
import { getPrimaryCategory, getPrimaryDetail, parsePrimarySlug } from "./primaryCatalog";

async function api(path, { signal, next, cache } = {}) {
  const base = getApiBase();
  const options = {
    signal,
    headers: apiClientHeaders(),
  };
  if (next) options.next = next;
  if (cache) options.cache = cache;

  const res = await fetch(`${base}${path.startsWith("/") ? path : `/${path}`}`, options);
  const contentType = res.headers.get("content-type") || "";
  if (!res.ok) {
    if (contentType.includes("application/json")) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `Request failed (${res.status})`);
    }
    throw new Error(`Request failed (${res.status})`);
  }
  return res.json();
}

// Enable 3600-second (1 hour) revalidation for catalog endpoints to minimize ISR writes
export function getHome() {
  return api("/home", { next: { revalidate: 3600 } });
}

export async function getMovies() {
  return (await getPrimaryCategory("movies")) || api("/movies", { next: { revalidate: 3600 } });
}

export async function getTvSeries() {
  return (await getPrimaryCategory("tv")) || api("/tv-series", { next: { revalidate: 3600 } });
}

export async function getAnimation() {
  return (await getPrimaryCategory("anime")) || api("/animation", { next: { revalidate: 3600 } });
}

export async function getRanking() {
  return (await getPrimaryCategory("ranking")) || api("/ranking", { next: { revalidate: 3600 } });
}

export function searchTitles(q) {
  return api(`/api/search?q=${encodeURIComponent(q)}`);
}

export function searchSuggest(q, { signal } = {}) {
  return api(`/search/suggest?q=${encodeURIComponent(q)}`, { signal });
}

export async function getDetail(slug) {
  const parsed = parsePrimarySlug(slug);
  if (parsed) {
    const primary = await getPrimaryDetail(parsed.type, parsed.id);
    if (primary) return primary;
  }
  const data = await api(`/api/detail/${encodeURIComponent(slug)}`);
  // The raw trailer address must not reach the browser; the home hero gets it signed via /api/detail.
  if (data?.metadata) delete data.metadata.trailer_url;
  if (data) delete data.streams; // raw CDN links (trailer clips); the website never uses them
  return data;
}

export async function getEpisodes(slug) {
  const parsed = parsePrimarySlug(slug);
  if (parsed) {
    const primary = await getPrimaryDetail(parsed.type, parsed.id);
    if (primary) return { episodes: primary.episodes || [], seasons: primary.seasons || [] };
  }
  return api(`/api/episodes/${encodeURIComponent(slug)}`);
}

// Fetch content-type-aware recommendations (anime, movie, series)
export function getRecommendations({ type = "movie", exclude = "", limit = 16 } = {}) {
  const q = new URLSearchParams({
    type: String(type || "movie"),
    exclude: String(exclude || ""),
    limit: String(limit || 16),
  });
  return api(`/api/recommendations?${q.toString()}`);
}

// Free Audius catalog via backend
export function searchMusic(q, { limit = 24 } = {}) {
  const query = String(q || "").trim();
  const path = query
    ? `/api/music/search?q=${encodeURIComponent(query)}&limit=${limit}`
    : `/api/music/trending?limit=${limit}`;
  return api(path);
}

export function suggestMusic(q, { limit = 8 } = {}) {
  const query = String(q || "").trim();
  if (!query) return Promise.resolve({ suggestions: [] });
  return api(
    `/api/music/suggest?q=${encodeURIComponent(query)}&limit=${limit}`
  );
}
