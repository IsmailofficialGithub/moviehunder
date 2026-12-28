// Language versions of a title. The catalog lists each dub as its own entry: "Jawan" and "Jawan [Hindi]".

const LANGS =
  "Hindi|English|Telugu|Tamil|Malayalam|Kannada|Bengali|Marathi|Japanese|Spanish|Korean|Chinese|Urdu|Punjabi|French|German|Russian|Arabic|Multi[- ]?Audio";
const TAG = new RegExp(`[\\[(]\\s*(${LANGS})\\s*(?:Dub(?:bed)?)?\\s*[\\])]`, "i");

/** "Hindi" for "Jawan [Hindi]", "" when the name carries no language. */
export function languageTag(name) {
  const m = String(name || "").match(TAG);
  return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() : "";
}

function baseName(name) {
  return String(name || "")
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\bS\d+(?:\s*-\s*S?\d+)?\b/gi, " ")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

const cleanSlug = (slug) => String(slug || "").replace(/^\/?detail\//, "").replace(/^\/+/, "");
const yearOf = (m) => String(m?.year || m?.release_date || "").slice(0, 4);

/**
 * Other language versions of the playing title, one per language. Only the exact same name counts,
 * so "Jawan 2" is never offered as audio for "Jawan".
 */
export function findDubs(movies, { title, slug, subjectId }) {
  const base = baseName(title);
  if (!base || !Array.isArray(movies)) return [];
  const isCurrent = (m) =>
    (slug && cleanSlug(m.slug) === cleanSlug(slug)) || (subjectId && String(m.subject_id) === String(subjectId));
  const same = movies.filter((m) => m?.slug && baseName(m.name) === base);
  const current = same.find(isCurrent);
  const currentLang = languageTag(current?.name || title) || "Original";
  const year = yearOf(current);

  const seen = new Set([currentLang]);
  const dubs = [];
  for (const m of same) {
    if (isCurrent(m)) continue;
    const lang = languageTag(m.name) || "Original";
    // Different films share a name, so an entry without a language must also be from the same year.
    if (lang === "Original" && (!year || yearOf(m) !== year)) continue;
    if (seen.has(lang)) continue;
    seen.add(lang);
    dubs.push({
      lang,
      title: m.name,
      slug: cleanSlug(m.slug),
      subjectId: m.subject_id ? String(m.subject_id) : "",
      poster: m.poster_url || "",
    });
  }
  return dubs;
}
