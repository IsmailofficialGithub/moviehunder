// Node API router for auth, sync, profiles, and device access (Prisma + nodemailer).
// Used by play-relay; Worker proxies these paths here.

import {
  verifyDeviceAccess,
  setDeviceBlocked,
  listDevices,
  assertAdmin,
} from "./access.js";
import {
  handleSignup,
  handleLogin,
  handleLogout,
  handleExchangeCode,
  handleRefresh,
  handleVerifyEmail,
  handleResendVerification,
  handleMe,
  handleSetPassword,
  handleGoogleStart,
  handleLinkGoogle,
  handleGoogleCallbackWithLink,
} from "./auth.js";
import {
  handleGetWatchProgress,
  handlePutWatchProgress,
  handleDeleteWatchProgress,
  handleGetPlaylists,
  handlePutPlaylists,
  handleGetLikes,
  handlePutLikes,
  handleGetDownloads,
  handlePutDownloads,
  handleSyncGuestHistory,
  handleGetWatchlist,
  handlePostWatchlist,
  handleDeleteWatchlist,
} from "./sync.js";
import {
  handlePlaybackStart,
  handlePlaybackHeartbeat,
  handlePlaybackStop,
  handleRequestCode,
  handleVerifyCode,
} from "./antisharing.js";
import {
  handleGetProfiles,
  handleCreateProfile,
  handleUpdateProfile,
  handleDeleteProfile,
  handleVerifyPin,
  handleSwitchProfile,
  handleForgotPin,
  handleResetPin,
} from "./profiles.js";
import {
  handleCreateParty,
  handleGetParty,
  handleJoinParty,
  handlePublicParties,
  handlePartyHistory,
  handleEndParty,
  handleUpdatePartySettings,
} from "./party.js";

import { handleClaimReward, handleGetReward, handleRedeemInvite } from "./rewards.js";

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

// Handles Node API requests
// Returns Response or null if path not handled
export async function handleNodeApi(request, opts = {}) {
  const env = opts.env || process.env;
  const url = new URL(request.url);
  const p = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method || "GET";

  // ── Access ──────────────────────────────────────────────
  if (p === "/api/access/verify" && method === "POST") {
    const body = await readJson(request);
    try {
      const result = await verifyDeviceAccess(env, body);
      return json({ ok: result.allowed, ...result }, result.allowed ? 200 : 403);
    } catch (err) {
      console.error("[access/verify]", err);
      return json(
        {
          ok: false,
          allowed: true,
          mode: "degraded",
          error: err.message || "Access check failed",
          hint: "Check DATABASE_URL and that Prisma migrations are applied",
        },
        503
      );
    }
  }

  if (p === "/api/access/devices" && method === "GET") {
    const auth = assertAdmin(env, request);
    if (!auth.ok) return json({ error: auth.error }, 401);
    try {
      const devices = await listDevices(env, {
        limit: url.searchParams.get("limit"),
      });
      return json({ ok: true, devices });
    } catch (err) {
      return json({ error: err.message || "List failed" }, 502);
    }
  }

  if (p === "/api/access/block" && method === "POST") {
    const auth = assertAdmin(env, request);
    if (!auth.ok) return json({ error: auth.error }, 401);
    const body = await readJson(request);
    try {
      const row = await setDeviceBlocked(env, body);
      return json({ ok: true, device: row });
    } catch (err) {
      return json({ error: err.message || "Block failed" }, 502);
    }
  }

  // ── Auth ────────────────────────────────────────────────
  if (p === "/api/auth/signup" && method === "POST") {
    return fromHandler(await handleSignup(request));
  }
  if (p === "/api/auth/login" && method === "POST") {
    return fromHandler(await handleLogin(request));
  }
  if (p === "/api/auth/exchange" && method === "POST") {
    return fromHandler(await handleExchangeCode(request));
  }
  if (p === "/api/auth/logout" && method === "POST") {
    return fromHandler(await handleLogout(request));
  }
  if (p === "/api/auth/refresh" && method === "POST") {
    return fromHandler(await handleRefresh(request));
  }
  if (p === "/api/auth/verify-email" && method === "POST") {
    return fromHandler(await handleVerifyEmail(request));
  }
  if (p === "/api/auth/resend-verification" && method === "POST") {
    return fromHandler(await handleResendVerification(request));
  }
  if (p === "/api/auth/me" && method === "GET") {
    return fromHandler(await handleMe(request));
  }
  if (p === "/api/auth/set-password" && method === "POST") {
    return fromHandler(await handleSetPassword(request));
  }
  if (p === "/api/auth/google/start" && (method === "GET" || method === "POST")) {
    return fromHandler(await handleGoogleStart(request));
  }
  if (p === "/api/auth/google/callback" && method === "GET") {
    return fromHandler(await handleGoogleCallbackWithLink(request));
  }
  if (p === "/api/auth/link/google" && method === "POST") {
    return fromHandler(await handleLinkGoogle(request));
  }

  // ── Sync ────────────────────────────────────────────────
  if (p === "/api/sync/watch-progress" && method === "GET") {
    return fromHandler(await handleGetWatchProgress(request));
  }
  if (p === "/api/sync/watch-progress" && method === "PUT") {
    return fromHandler(await handlePutWatchProgress(request));
  }
  if (p === "/api/sync/watch-progress" && method === "DELETE") {
    return fromHandler(await handleDeleteWatchProgress(request));
  }
  if (p === "/api/sync/playlists" && method === "GET") {
    return fromHandler(await handleGetPlaylists(request));
  }
  if (p === "/api/sync/playlists" && method === "PUT") {
    return fromHandler(await handlePutPlaylists(request));
  }
  if (p === "/api/sync/likes" && method === "GET") {
    return fromHandler(await handleGetLikes(request));
  }
  if (p === "/api/sync/likes" && method === "PUT") {
    return fromHandler(await handlePutLikes(request));
  }
  if (p === "/api/sync/downloads" && method === "GET") {
    return fromHandler(await handleGetDownloads(request));
  }
  if (p === "/api/sync/downloads" && method === "PUT") {
    return fromHandler(await handlePutDownloads(request));
  }
  if (p === "/api/history/sync" && method === "POST") {
    return fromHandler(await handleSyncGuestHistory(request));
  }
  if ((p === "/api/watchlist" || p.startsWith("/api/watchlist/")) && method === "GET") {
    return fromHandler(await handleGetWatchlist(request));
  }
  if ((p === "/api/watchlist" || p.startsWith("/api/watchlist/")) && method === "POST") {
    return fromHandler(await handlePostWatchlist(request));
  }
  if ((p === "/api/watchlist" || p.startsWith("/api/watchlist/")) && method === "DELETE") {
    return fromHandler(await handleDeleteWatchlist(request, p));
  }

  // ── Anti-Sharing ───────────────────────────────────────
  if (p === "/api/playback/start" && method === "POST") {
    return fromHandler(await handlePlaybackStart(request));
  }
  if (p === "/api/playback/heartbeat" && method === "POST") {
    return fromHandler(await handlePlaybackHeartbeat(request));
  }
  if (p === "/api/playback/stop" && method === "POST") {
    return fromHandler(await handlePlaybackStop(request));
  }
  if (p === "/api/household/request-code" && method === "POST") {
    return fromHandler(await handleRequestCode(request));
  }
  if (p === "/api/household/verify-code" && method === "POST") {
    return fromHandler(await handleVerifyCode(request));
  }

  // ── Watch party ────────────────────────────────────────
  if (p === "/api/party" && method === "POST") {
    return fromHandler(await handleCreateParty(request));
  }
  if (p === "/api/party/join" && method === "POST") {
    return fromHandler(await handleJoinParty(request));
  }
  if (p === "/api/party/public" && method === "GET") {
    return fromHandler(await handlePublicParties(request));
  }
  if (p === "/api/party/history" && method === "GET") {
    return fromHandler(await handlePartyHistory(request));
  }
  {
    const ps = p.match(/^\/api\/party\/room\/([^/]+)\/settings$/);
    if (ps && (method === "POST" || method === "PATCH")) {
      return fromHandler(await handleUpdatePartySettings(request, decodeURIComponent(ps[1])));
    }
    const pm = p.match(/^\/api\/party\/room\/([^/]+)(\/end)?$/);
    if (pm && !pm[2] && method === "GET") {
      return fromHandler(await handleGetParty(request, decodeURIComponent(pm[1])));
    }
    if (pm && pm[2] && method === "POST") {
      return fromHandler(await handleEndParty(request, decodeURIComponent(pm[1])));
    }
  }

  // ── Founding Member gift ───────────────────────────────
  if (p === "/api/rewards" && method === "GET") {
    return fromHandler(await handleGetReward(request));
  }
  if (p === "/api/rewards/claim" && method === "POST") {
    return fromHandler(await handleClaimReward(request));
  }
  if (p === "/api/rewards/invite" && method === "POST") {
    return fromHandler(await handleRedeemInvite(request));
  }

  // ── Profiles ───────────────────────────────────────────
  if (p === "/api/profiles") {
    if (method === "GET") return fromHandler(await handleGetProfiles(request));
    if (method === "POST") return fromHandler(await handleCreateProfile(request));
  }
  if (p.startsWith("/api/profiles/")) {
    const parts = p.slice("/api/profiles/".length).split("/");
    const profileId = decodeURIComponent(parts[0] || "");
    const action = parts[1] || "";
    if (profileId) {
      if (action === "" && method === "PUT") {
        return fromHandler(await handleUpdateProfile(request, profileId));
      }
      if (action === "" && method === "DELETE") {
        return fromHandler(await handleDeleteProfile(request, profileId));
      }
      if (action === "verify-pin" && method === "POST") {
        return fromHandler(await handleVerifyPin(request, profileId));
      }
      if (action === "switch" && method === "POST") {
        return fromHandler(await handleSwitchProfile(request, profileId));
      }
      if (action === "forgot-pin" && method === "POST") {
        return fromHandler(await handleForgotPin(request, profileId));
      }
      if (action === "reset-pin" && method === "POST") {
        return fromHandler(await handleResetPin(request, profileId));
      }
    }
  }

  return null;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function fromHandler(result) {
  if (!result) return json({ error: "Empty handler result" }, 500);
  if (result.redirect) {
    return Response.redirect(result.redirect, result.status || 302);
  }
  const res = json(result.body ?? {}, result.status || 200);
  if (result.headers) {
    Object.entries(result.headers).forEach(([k, v]) => res.headers.set(k, v));
  }
  return res;
}

export function isNodeApiPath(pathname) {
  const p = String(pathname || "").replace(/\/+$/, "") || "/";
  return (
    p.startsWith("/api/access") ||
    p.startsWith("/api/auth") ||
    p.startsWith("/api/sync") ||
    p.startsWith("/api/history/sync") ||
    p.startsWith("/api/playback") ||
    p.startsWith("/api/household") ||
    p.startsWith("/api/profiles") ||
    p.startsWith("/api/party") ||
    p.startsWith("/api/rewards") ||
    p.startsWith("/api/watchlist")
  );
}
