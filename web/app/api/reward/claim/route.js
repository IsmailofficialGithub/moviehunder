import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// One JSON line per account, kept on the server outside the build output.
const FILE = path.join(process.cwd(), ".data", "rewards.jsonl");
let queue = Promise.resolve();

function backendUrl() {
  const env = (process.env.INTERNAL_API_BASE || process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production" && (!env || /127\.0\.0\.1|localhost/.test(env))) {
    return "https://api.offstream.co";
  }
  return env || "http://127.0.0.1:8787";
}

// Who is asking comes from their session, never from the request body.
async function getUser(request) {
  const auth = request.headers.get("authorization") || "";
  if (!/^Bearer \S+/.test(auth)) return null;
  const headers = { Accept: "application/json", Authorization: auth };
  const appKey = String(process.env.APP_CLIENT_KEY || "").trim();
  if (appKey) headers["X-App-Key"] = appKey;
  const res = await fetch(`${backendUrl()}/api/auth/me`, { headers, cache: "no-store", signal: AbortSignal.timeout(6000) });
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new Error(`auth ${res.status}`);
  return (await res.json())?.user || null;
}

async function findClaim(userId) {
  const text = await fs.readFile(FILE, "utf8").catch((err) => {
    if (err.code === "ENOENT") return "";
    throw err;
  });
  for (const line of text.split("\n")) {
    if (!line) continue;
    const row = JSON.parse(line);
    if (row.userId === userId) return row;
  }
  return null;
}

async function handle(request, save) {
  try {
    const user = await getUser(request);
    if (!user?.id) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
    const userId = String(user.id);
    if (!save) {
      const row = await findClaim(userId);
      return NextResponse.json({ claimed: Boolean(row), claimedAt: row?.claimedAt || null });
    }

    // One at a time, so a double click can't store two claims.
    const job = queue.then(async () => {
      const existing = await findClaim(userId);
      if (existing) return existing;
      await fs.mkdir(path.dirname(FILE), { recursive: true, mode: 0o700 });
      const row = { userId, email: user.email, claimedAt: new Date().toISOString() };
      await fs.appendFile(FILE, `${JSON.stringify(row)}\n`, { mode: 0o600 });
      return row;
    });
    queue = job.catch(() => {});
    const row = await job;
    return NextResponse.json({ claimed: true, claimedAt: row.claimedAt });
  } catch (err) {
    console.error("reward claim failed:", err?.message);
    return NextResponse.json({ error: "Try again in a moment" }, { status: 502 });
  }
}

export const GET = (request) => handle(request, false);
export const POST = (request) => handle(request, true);
