import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Gifts claimed before 2026-12-29 were only written here, one JSON line per account.
// They are copied to the account the first time that member comes back. Nothing new is added.
const OLD_CLAIMS = path.join(process.cwd(), ".data", "rewards.jsonl");

function backendUrl() {
  const env = (process.env.INTERNAL_API_BASE || process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production" && (!env || /127\.0\.0\.1|localhost/.test(env))) {
    return "https://api.offstream.co";
  }
  return env || "http://127.0.0.1:8787";
}

// Who is asking comes from their session, never from the request body.
async function backend(request, apiPath, method = "GET") {
  const headers = { Accept: "application/json", Authorization: request.headers.get("authorization") || "" };
  const appKey = String(process.env.APP_CLIENT_KEY || "").trim();
  if (appKey) headers["X-App-Key"] = appKey;
  const res = await fetch(`${backendUrl()}${apiPath}`, {
    method,
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function claimedBefore(userId) {
  const text = await fs.readFile(OLD_CLAIMS, "utf8").catch(() => "");
  return text.split("\n").some((line) => line && JSON.parse(line).userId === userId);
}

async function handle(request, method) {
  try {
    let reward = await backend(request, method === "POST" ? "/api/rewards/claim" : "/api/rewards", method);
    if (method === "GET" && reward.status === 200 && reward.body.canClaim) {
      const me = await backend(request, "/api/auth/me");
      if (me.body?.user?.id && (await claimedBefore(String(me.body.user.id)))) {
        reward = await backend(request, "/api/rewards/claim", "POST");
      }
    }
    return NextResponse.json(reward.body, { status: reward.status });
  } catch (err) {
    console.error("reward claim failed:", err?.message);
    return NextResponse.json({ error: "Try again in a moment" }, { status: 502 });
  }
}

export const GET = (request) => handle(request, "GET");
export const POST = (request) => handle(request, "POST");
