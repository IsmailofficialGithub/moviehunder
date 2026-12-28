const TMDB_IMG_W500 = "https://image.tmdb.org/t/p/w500";
const TMDB_IMG_W1280 = "https://image.tmdb.org/t/p/w1280";

let seedCache = { data: null, ts: 0 };
let regionalCache = { data: null, ts: 0 };
const SEED_TTL_MS = 30 * 60 * 1000;

function getProviderUrl() {
  return String(process.env.PRIMARY_PROVIDER_URL || "").trim().replace(/\/+$/, "");
}

export function mapPrimaryItem(raw) {
  if (!raw || !raw.id) return null;
  const isTv = raw.type === "tv";
  const type = isTv ? "tv" : "movie";
  const slug = `cb-${type}-${raw.id}`;
  const poster = raw.poster
    ? /^https?:\/\//i.test(raw.poster)
      ? raw.poster
      : `${TMDB_IMG_W500}${raw.poster}`
    : null;
  const backdrop = raw.backdrop
    ? /^https?:\/\//i.test(raw.backdrop)
      ? raw.backdrop
      : `${TMDB_IMG_W1280}${raw.backdrop}`
    : poster;

  return {
    name: raw.title || "Untitled",
    poster_url: poster,
    backdrop_url: backdrop,
    url: `/title/${slug}`,
    slug,
    badge: isTv ? "Series" : "HD",
    blurhash: null,
    year: raw.year ? String(raw.year) : raw.releaseDate ? String(raw.releaseDate).slice(0, 4) : null,
    rating: raw.voteAverage || raw.rating ? Number(raw.voteAverage || raw.rating).toFixed(1) : null,
    subject_id: String(raw.id),
    subject_type: isTv ? 2 : 1,
    description: raw.overview || null,
    genre: Array.isArray(raw.genres) ? raw.genres.join(",") : null,
    country: null,
    _primary: true,
    _mediaType: type,
  };
}

export function parsePrimarySlug(slug) {
  const m = String(slug || "").match(/^cb-(movie|tv)-(\d+)$/);
  if (!m) return null;
  return { type: m[1], id: m[2] };
}

async function fetchHomeSeed() {
  const providerUrl = getProviderUrl();
  if (!providerUrl) return null;
  if (seedCache.data && Date.now() - seedCache.ts < SEED_TTL_MS) return seedCache.data;

  const res = await fetch(providerUrl, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 1800 },
  }).catch(() => null);
  if (!res || !res.ok) return null;

  const html = await res.text();
  const match = html.match(/<script[^>]*id="home-catalog-seed"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return null;

  const parsed = JSON.parse(match[1]);
  seedCache = { data: parsed, ts: Date.now() };
  return parsed;
}

export async function searchPrimaryCatalog(q) {
  const providerUrl = getProviderUrl();
  if (!providerUrl || !q) return [];
  const res = await fetch(
    `${providerUrl}/api/catalog/search?q=${encodeURIComponent(q)}`,
    {
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(5000),
    }
  ).catch(() => null);
  if (!res || !res.ok) return [];
  const data = await res.json().catch(() => null);
  const titles = Array.isArray(data?.titles) ? data.titles : [];
  return titles.map(mapPrimaryItem).filter(Boolean);
}

async function fetchRegionalShelf(queries) {
  const seen = new Set();
  const out = [];
  const results = await Promise.all(queries.map((q) => searchPrimaryCatalog(q).catch(() => [])));
  for (const list of results) {
    for (const item of list) {
      if (!item?.slug || !item?.poster_url || seen.has(item.slug)) continue;
      seen.add(item.slug);
      out.push(item);
      if (out.length >= 24) return out;
    }
  }
  return out;
}

async function getRegionalShelves() {
  if (regionalCache.data && Date.now() - regionalCache.ts < SEED_TTL_MS) return regionalCache.data;
  const [hindi, southIndian, punjabi, moreAnime] = await Promise.all([
    fetchRegionalShelf(["3 Idiots", "Jawan", "Dangal", "Mirzapur", "Panchayat", "Pathaan", "Stree", "Gangs of Wasseypur", "PK", "Animal"]),
    fetchRegionalShelf(["RRR", "Baahubali", "KGF", "Pushpa", "Vikram", "Leo", "Kantara", "Salaar", "Jailer"]),
    fetchRegionalShelf(["Carry On Jatta", "Jatt & Juliet", "Qismat", "Angrej", "Chal Mera Putt", "Sardaar Ji", "Ardaas"]),
    fetchRegionalShelf(["Attack on Titan", "Demon Slayer", "Jujutsu Kaisen", "Naruto", "One Piece", "Death Note", "Solo Leveling", "Chainsaw Man"]),
  ]);
  const data = { hindi, southIndian, punjabi, moreAnime };
  regionalCache = { data, ts: Date.now() };
  return data;
}

export async function getPrimaryHomeSections() {
  const [seed, regional] = await Promise.all([fetchHomeSeed(), getRegionalShelves()]);
  if (!seed?.shelves || !seed?.rows) return null;

  const shelfToItems = (key) =>
    (seed.shelves[key] || [])
      .map((idKey) => mapPrimaryItem(seed.rows[idKey]))
      .filter(Boolean);

  const spotlight = shelfToItems("spotlight").filter((i) => i.backdrop_url);
  const trending = shelfToItems("trending");
  const movies = shelfToItems("movies");
  const tv = shelfToItems("tv");
  const baseAnime = shelfToItems("anime");
  const animeSeen = new Set(baseAnime.map((i) => i.slug));
  const anime = [...baseAnime, ...(regional.moreAnime || []).filter((i) => !animeSeen.has(i.slug))];
  const popular = shelfToItems("provider");

  const sections = [];
  if (spotlight.length) sections.push({ section: "Banner", movies: spotlight, count: spotlight.length });
  if (trending.length) sections.push({ section: "Trending Now", movies: trending, count: trending.length });
  if (movies.length) sections.push({ section: "Popular Movies", movies, count: movies.length });
  if (tv.length) sections.push({ section: "Popular TV Series", movies: tv, count: tv.length });
  if (anime.length) sections.push({ section: "Anime", movies: anime, count: anime.length });
  if (regional.hindi?.length) sections.push({ section: "Hindi", movies: regional.hindi, count: regional.hindi.length });
  if (regional.southIndian?.length) sections.push({ section: "South Indian", movies: regional.southIndian, count: regional.southIndian.length });
  if (regional.punjabi?.length) sections.push({ section: "Punjabi", movies: regional.punjabi, count: regional.punjabi.length });
  if (popular.length) sections.push({ section: "Top Picks", movies: popular, count: popular.length });

  return sections.length ? { sections } : null;
}

export async function getPrimaryCategory(category) {
  const seed = await fetchHomeSeed();
  if (!seed?.shelves || !seed?.rows) return null;

  const allItems = Object.values(seed.rows).map(mapPrimaryItem).filter(Boolean);
  const shelfToItems = (key) =>
    (seed.shelves[key] || [])
      .map((idKey) => mapPrimaryItem(seed.rows[idKey]))
      .filter(Boolean);

  let movies = [];
  if (category === "movies") {
    const primary = shelfToItems("movies");
    const seen = new Set(primary.map((i) => i.slug));
    movies = [...primary, ...allItems.filter((i) => i._mediaType === "movie" && !seen.has(i.slug))];
  } else if (category === "tv") {
    const primary = shelfToItems("tv");
    const seen = new Set(primary.map((i) => i.slug));
    movies = [...primary, ...allItems.filter((i) => i._mediaType === "tv" && !seen.has(i.slug))];
  } else if (category === "anime") {
    movies = shelfToItems("anime");
  } else if (category === "ranking") {
    movies = [...allItems].sort((a, b) => (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0));
  }

  return movies.length ? { movies, count: movies.length } : null;
}

export async function getPrimaryDetail(type, id) {
  const providerUrl = getProviderUrl();
  if (!providerUrl) return null;
  const res = await fetch(`${providerUrl}/api/catalog/title/${type}/${id}`, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(6000),
    next: { revalidate: 3600 },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const data = await res.json().catch(() => null);
  const item = data?.item;
  if (!item) return null;

  const isTv = item.type === "tv" || type === "tv";
  const poster = item.poster
    ? /^https?:\/\//i.test(item.poster)
      ? item.poster
      : `${TMDB_IMG_W500}${item.poster}`
    : null;
  const backdrop = item.backdrop
    ? /^https?:\/\//i.test(item.backdrop)
      ? item.backdrop
      : `${TMDB_IMG_W1280}${item.backdrop}`
    : poster;

  const rawSeasons = Array.isArray(data?.seasons) ? data.seasons : Array.isArray(item.seasons) ? item.seasons : [];
  const episodes = [];
  if (isTv) {
    if (rawSeasons.length) {
      for (const s of rawSeasons) {
        const sNum = Number(s.season_number ?? s.season ?? s.number ?? 1) || 1;
        const count = Number(s.episode_count ?? s.count ?? (Array.isArray(s.episodes) ? s.episodes.length : 0)) || 0;
        for (let eNum = 1; eNum <= count; eNum++) {
          episodes.push({ se: sNum, ep: eNum, name: `Episode ${eNum}` });
        }
      }
    }
    if (!episodes.length && Number(item.episodes) > 0) {
      for (let eNum = 1; eNum <= Number(item.episodes); eNum++) {
        episodes.push({ se: 1, ep: eNum, name: `Episode ${eNum}` });
      }
    }
    if (!episodes.length) {
      episodes.push({ se: 1, ep: 1, name: "Episode 1" });
    }
  }

  return {
    slug: `cb-${isTv ? "tv" : "movie"}-${item.id}`,
    metadata: {
      id: String(item.id),
      title: item.title || "Untitled",
      poster,
      backdrop,
      description: item.overview || "",
      release_date: item.releaseDate || (item.year ? String(item.year) : ""),
      genre: Array.isArray(item.genres) ? item.genres.join(", ") : "",
      country: Array.isArray(item.countries) ? item.countries.join(", ") : "",
      imdb_rating: item.voteAverage ? Number(item.voteAverage).toFixed(1) : null,
      duration: item.runtime ? `${item.runtime} min` : null,
      subject_type: isTv ? 2 : 1,
    },
    seasons: isTv
      ? [...new Set(episodes.map((e) => e.se))].map((se) => ({
          se,
          maxEp: Math.max(...episodes.filter((e) => e.se === se).map((e) => e.ep)),
        }))
      : [],
    episodes,
  };
}
