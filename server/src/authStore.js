// Short-lived auth state: failed-login counters and one-time sign-in codes.
// Kept in Redis, with an in-memory copy for when Redis is down.
import crypto from "node:crypto";
import { getRedis } from "./redis.js";

const WINDOW_SECONDS = 15 * 60;
const MAX_PER_EMAIL_IP = 10;
const MAX_PER_EMAIL = 50;
const CODE_SECONDS = 60;
const MAX_MEMORY_KEYS = 10_000;

const memory = new Map();

const sha = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");
const redisOrNull = () => getRedis().catch(() => null);

function memGet(key) {
  const row = memory.get(key);
  if (!row) return null;
  if (row.exp <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return row.value;
}

function memSet(key, value, seconds) {
  if (memory.size >= MAX_MEMORY_KEYS) {
    for (const [k, row] of memory) if (row.exp <= Date.now()) memory.delete(k);
    if (memory.size >= MAX_MEMORY_KEYS) memory.delete(memory.keys().next().value);
  }
  const old = memory.get(key);
  memory.set(key, { value, exp: old && old.exp > Date.now() ? old.exp : Date.now() + seconds * 1000 });
}

function clientIp(request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown"
  );
}

// Per email+address, plus a higher cap per email so switching address doesn't reset the count.
function loginKeys(email, request) {
  return [
    [`login_fail:${sha(`${email}|${clientIp(request)}`)}`, MAX_PER_EMAIL_IP],
    [`login_fail:${sha(email)}`, MAX_PER_EMAIL],
  ];
}

export async function isLoginBlocked(email, request) {
  const redis = await redisOrNull();
  for (const [key, max] of loginKeys(email, request)) {
    let count = memGet(key) || 0;
    if (redis) count = Math.max(count, Number(await redis.get(key).catch(() => 0)) || 0);
    if (count >= max) return true;
  }
  return false;
}

export async function recordFailedLogin(email, request) {
  const redis = await redisOrNull();
  for (const [key] of loginKeys(email, request)) {
    memSet(key, (memGet(key) || 0) + 1, WINDOW_SECONDS);
    if (!redis) continue;
    try {
      if ((await redis.incr(key)) === 1) await redis.expire(key, WINDOW_SECONDS);
    } catch {}
  }
}

export async function clearFailedLogins(email, request) {
  const redis = await redisOrNull();
  for (const [key] of loginKeys(email, request)) {
    memory.delete(key);
    if (redis) await redis.del(key).catch(() => {});
  }
}

/** A code for the sign-in redirect: works once, for one minute, and holds no token itself. */
export async function createSignInCode(userId) {
  const code = crypto.randomBytes(32).toString("base64url");
  const key = `signin_code:${sha(code)}`;
  const redis = await redisOrNull();
  const stored = redis && (await redis.set(key, String(userId), { EX: CODE_SECONDS }).catch(() => null));
  if (!stored) memSet(key, String(userId), CODE_SECONDS);
  return code;
}

/** Returns the user id and burns the code, or null if it is unknown, used or expired. */
export async function takeSignInCode(code) {
  if (!code) return null;
  const key = `signin_code:${sha(code)}`;
  const local = memGet(key);
  memory.delete(key);
  if (local) return local;
  const redis = await redisOrNull();
  if (!redis) return null;
  const [userId] = await redis.multi().get(key).del(key).exec();
  return userId || null;
}
