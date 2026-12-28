import { authFetch } from "./auth.js";

const INVITE_KEY = "mh.invite_code";
const CACHE_KEY = "mh.reward";
const THEME_KEY = "mh.gold_theme";

/** Only Founding Members can save these; the server checks. */
export const FOUNDER_AVATARS = ["crown", "clapper", "popcorn", "reel", "star", "ticket"].map((id) => ({
  id: `founder-${id}`,
  url: `https://offstream.co/avatars/founder/${id}.png`,
  label: `Founder ${id}`,
}));

/** Same picture from this site, so previews also work before a deploy. */
export function localAvatar(url) {
  return String(url || "").replace(/^https:\/\/offstream\.co(?=\/avatars\/founder\/)/, "");
}

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export const loadCachedReward = () => read(CACHE_KEY);
export const saveCachedReward = (reward) => write(CACHE_KEY, reward);
export const loadGoldTheme = () => read(THEME_KEY) === true;
export const saveGoldTheme = (on) => write(THEME_KEY, on ? true : null);

/** Through the website's route: it also carries over gifts claimed before accounts stored them. */
export const fetchReward = () => authFetch("/api/reward/claim");
export const claimReward = () => authFetch("/api/reward/claim", { method: "POST" });

export function isAdFree(reward, now = Date.now()) {
  return Boolean(reward?.claimed) && new Date(reward.adFreeUntil).getTime() > now;
}

export function inviteLink(code) {
  return `${window.location.origin}/signup?invite=${encodeURIComponent(code)}`;
}

/** Keep the code from an invite link until this visitor has an account (Google sign-up leaves the site). */
export function rememberInvite(search) {
  const code = new URLSearchParams(search).get("invite") || "";
  // Party links use ?invite= too; those codes are longer.
  if (/^[A-Za-z0-9_-]{8}$/.test(code)) write(INVITE_KEY, code);
}

export async function redeemRememberedInvite() {
  const code = read(INVITE_KEY);
  if (!code) return;
  try {
    await authFetch("/api/rewards/invite", { method: "POST", body: { code } });
    write(INVITE_KEY, null);
  } catch (err) {
    // 4xx is a final answer (old account, unknown code); anything else is retried on the next visit.
    if (err.status >= 400 && err.status < 500 && err.status !== 401) write(INVITE_KEY, null);
  }
}
