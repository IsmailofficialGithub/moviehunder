// Videos are closed until this moment (same for every visitor); everything reopens by itself after it.
export const MAINTENANCE_ENDS_AT = Date.UTC(2026, 11, 31, 10, 0, 0);

export function isMaintenance() {
  if (process.env.NEXT_PUBLIC_MAINTENANCE_BYPASS === "true") return false;
  return Date.now() < MAINTENANCE_ENDS_AT;
}

// Pages that show the full maintenance screen instead of their content.
export function isMaintenancePath(pathname) {
  return isMaintenance() && /^\/(title\/.|play\/|party\/.)/.test(`${pathname || ""}/`);
}

// The catalog's "this version will be discontinued" clip, which it sends in place of a movie.
export function isNoticeClip(url) {
  return /\/\/macdn\.aoneroom\.com\/other\//i.test(String(url || ""));
}
