import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { searchSubdl, subdlConfigured } from "../../../../lib/subdl";

export const dynamic = "force-dynamic";

// The player auto-searches on every play, so uncached this spent one SubDL call per viewer per
// episode and exhausted the daily quota. One lookup per title/episode per 12h, shared by everyone.
// Thrown errors (quota, network) are not cached.
const cachedSearchSubdl = unstable_cache(
  (query, season, episode, languages, type) =>
    searchSubdl({ query, season, episode, languages, type }),
  ["subdl-search-v1"],
  { revalidate: 12 * 60 * 60 }
);

export async function GET(request) {
  try {
    if (!subdlConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          configured: false,
          error: "Online subtitles aren’t set up yet",
          results: [],
        },
        { status: 200 }
      );
    }

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("query") || "";
    const season = searchParams.get("season") || "";
    const episode = searchParams.get("episode") || "";
    const languages = searchParams.get("languages") || "en";
    const type = searchParams.get("type") || "";

    if (!query.trim()) {
      return NextResponse.json(
        { ok: false, error: "query is required", results: [] },
        { status: 400 }
      );
    }

    const results = await cachedSearchSubdl(
      query.trim().toLowerCase(),
      season,
      episode,
      languages,
      type || undefined
    );

    return NextResponse.json({
      ok: true,
      configured: true,
      provider: "subdl",
      count: results.length,
      results,
    });
  } catch (err) {
    console.error("[subtitles/search]", err);
    if (/daily limit|429|rate.?limit/i.test(String(err?.message || ""))) {
      return NextResponse.json(
        {
          ok: false,
          configured: true,
          rateLimited: true,
          error: "Subtitle search is busy right now. Please try again later.",
          results: [],
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        error: "Subtitle search didn’t work",
        results: [],
      },
      { status: 502 }
    );
  }
}
