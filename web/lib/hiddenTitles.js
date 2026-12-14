/**
 * Hidden titles: removed from every list by the API (server/src/hiddenTitles.js).
 * Their page opens only after the user enters the unlock code:
 *   - in the URL:          /title/<slug>?code=@open788269
 *   - or in the search box: any search that starts with @open788269
 * The code sets a cookie, so the page stays open in that browser.
 */
export const HIDDEN_TITLE_SLUGS = ["breeder-6TS0gDm94r9"];

export const UNLOCK_CODE = "@open788269";

export const UNLOCK_COOKIE = "os_hidden_unlock";

export function isHiddenSlug(slug) {
  const s = String(slug || "");
  return HIDDEN_TITLE_SLUGS.some((h) => s === h || s.endsWith(`-${h.split("-").pop()}`));
}
