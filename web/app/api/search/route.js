import { NextResponse } from "next/server";
import { getApiBase, apiClientHeaders } from "../../../lib/config";
import { searchPrimaryCatalog } from "../../../lib/primaryCatalog";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const q = url.searchParams.get("q") || "";
    if (!q) {
      return NextResponse.json({ movies: [] });
    }

    const primaryResults = await searchPrimaryCatalog(q).catch(() => []);
    const seen = new Set(primaryResults.map((m) => String(m.name || "").toLowerCase().trim()));

    const bases = ["http://127.0.0.1:8787"];
    const configured = getApiBase();
    if (configured && !bases.includes(configured)) {
      bases.push(configured);
    }

    let secondary = [];
    for (const base of bases) {
      try {
        const res = await fetch(`${base}/search?q=${encodeURIComponent(q)}`, {
          headers: apiClientHeaders(),
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const data = await res.json();
          secondary = Array.isArray(data?.movies) ? data.movies : [];
          break;
        }
      } catch {}
    }

    const merged = [
      ...primaryResults,
      ...secondary.filter((m) => !seen.has(String(m?.name || "").toLowerCase().trim())),
    ];
    return NextResponse.json({ movies: merged, count: merged.length });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
