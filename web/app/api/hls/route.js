import { NextResponse } from "next/server";
import { createPlaybackTicket, verifyPlaybackTicket } from "../../../lib/mediaSecurity";
import { isOwnSiteUrl } from "../../../lib/requestOrigin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function proxyUri(rawUri, baseUrl, ref) {
  try {
    const abs = new URL(rawUri, baseUrl).href;
    const ticket = createPlaybackTicket(abs);
    const ext = /\.m3u8(\?|$)/i.test(abs) ? "&ext=.m3u8" : "";
    return `/api/hls?ticket=${encodeURIComponent(ticket)}&ref=${encodeURIComponent(ref)}${ext}`;
  } catch {
    return rawUri;
  }
}

function rewriteM3u8(body, baseUrl, ref) {
  return body
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/gi, (_, uri) => `URI="${proxyUri(uri, baseUrl, ref)}"`);
      }
      return proxyUri(trimmed, baseUrl, ref);
    })
    .join("\n");
}

export async function GET(request) {
  try {
    const origin = request.headers.get("origin") || "";
    const referer = request.headers.get("referer") || "";
    const secFetchSite = request.headers.get("sec-fetch-site") || "";
    if (secFetchSite === "cross-site" || (origin && !isOwnSiteUrl(origin)) || (referer && !isOwnSiteUrl(referer))) {
      return NextResponse.json({ ok: false, error: "Access denied" }, { status: 403 });
    }

    const url = new URL(request.url);
    const ticket = url.searchParams.get("ticket");
    const ref = url.searchParams.get("ref") || "";

    if (!ticket) {
      return NextResponse.json({ ok: false, error: "ticket required" }, { status: 400 });
    }

    let targetUrl;
    try {
      targetUrl = verifyPlaybackTicket(ticket);
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid or expired ticket" }, { status: 403 });
    }

    const headers = { "User-Agent": UA };
    if (ref && /^https?:\/\//i.test(ref)) {
      headers.Referer = ref;
      try {
        headers.Origin = new URL(ref).origin;
      } catch {}
    }
    const range = request.headers.get("range");
    if (range) headers.Range = range;

    const upstream = await fetch(targetUrl, {
      headers,
      signal: AbortSignal.timeout(15000),
    });

    if (!upstream.ok && upstream.status !== 206) {
      return NextResponse.json({ ok: false, error: `Upstream ${upstream.status}` }, { status: upstream.status });
    }

    const ct = upstream.headers.get("content-type") || "";
    const isPlaylist = /mpegurl|m3u8/i.test(ct) || /\.m3u8(\?|$)/i.test(targetUrl);

    if (isPlaylist) {
      const text = await upstream.text();
      if (text.includes("#EXTM3U")) {
        const rewritten = rewriteM3u8(text, targetUrl, ref);
        return new NextResponse(rewritten, {
          status: 200,
          headers: {
            "Content-Type": "application/vnd.apple.mpegurl",
            "Cache-Control": "no-store",
          },
        });
      }
      return new NextResponse(text, {
        status: upstream.status,
        headers: { "Content-Type": ct || "text/plain" },
      });
    }

    const outHeaders = new Headers();
    if (ct) outHeaders.set("Content-Type", ct);
    const cl = upstream.headers.get("content-length");
    if (cl) outHeaders.set("Content-Length", cl);
    const cr = upstream.headers.get("content-range");
    if (cr) outHeaders.set("Content-Range", cr);
    const ar = upstream.headers.get("accept-ranges");
    if (ar) outHeaders.set("Accept-Ranges", ar);
    outHeaders.set("Cache-Control", "public, max-age=300");

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch (err) {
    console.error("[api/hls] error:", err?.message || err);
    return NextResponse.json({ ok: false, error: "HLS proxy failed" }, { status: 500 });
  }
}
