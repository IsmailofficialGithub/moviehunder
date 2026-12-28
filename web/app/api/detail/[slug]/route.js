import { NextResponse } from "next/server";
import { getApiBase, apiClientHeaders, mediaTicketUrl } from "../../../../lib/config";
import { createPlaybackTicket } from "../../../../lib/mediaSecurity";
import { getPrimaryDetail, parsePrimarySlug } from "../../../../lib/primaryCatalog";

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  try {
    const { slug } = await params;
    if (!slug) {
      return NextResponse.json({ error: "Slug required" }, { status: 400 });
    }
    const cleanSlug = String(slug).replace(/^\/?detail\//, "").replace(/^\/+/, "").trim();
    const parsed = parsePrimarySlug(cleanSlug);
    if (parsed) {
      const primary = await getPrimaryDetail(parsed.type, parsed.id);
      if (primary) return NextResponse.json(primary);
    }

    // Query local server first, fall back to configured remote
    const bases = ["http://127.0.0.1:8787"];
    const configured = getApiBase();
    if (configured && !bases.includes(configured)) {
      bases.push(configured);
    }

    let lastErr = null;
    for (const base of bases) {
      try {
        const res = await fetch(`${base}/detail/${encodeURIComponent(cleanSlug)}`, {
          headers: apiClientHeaders(),
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const data = await res.json();
          // Trailers go through the media proxy like full videos, so the CDN address stays server-side.
          const trailer = data?.metadata?.trailer_url;
          if (trailer) data.metadata.trailer_url = mediaTicketUrl(createPlaybackTicket(trailer));
          delete data.streams; // raw CDN links; the website never uses them
          return NextResponse.json(data);
        }
      } catch (err) {
        lastErr = err;
      }
    }

    return NextResponse.json(
      { error: lastErr?.message || "Title not found" },
      { status: 404 }
    );
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
