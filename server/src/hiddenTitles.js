/**
 * Titles hidden from every list (home, rows, search, related).
 * Their page still opens with the unlock code — see web/middleware.js.
 * Add the slug from the URL: offstream.co/title/<slug>
 */
export const HIDDEN_TITLE_SLUGS = ["breeder-6TS0gDm94r9"];

const HIDDEN_IDS = HIDDEN_TITLE_SLUGS.map((s) => s.split("-").pop());

/** @param {Record<string, unknown>|null|undefined} item */
export function isHiddenTitle(item) {
  if (!item || typeof item !== "object") return false;
  const slug = String(item.slug || item.detailPath || item.url || "").replace(/^\/title\//, "");
  if (!slug) return false;
  if (HIDDEN_TITLE_SLUGS.includes(slug)) return true;
  return HIDDEN_IDS.some((id) => slug.endsWith(`-${id}`));
}
