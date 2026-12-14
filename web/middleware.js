import { NextResponse } from "next/server";
import {
  UNLOCK_CODE,
  UNLOCK_COOKIE,
  isHiddenSlug,
} from "./lib/hiddenTitles";
import { getSiteUrl } from "./lib/config";

const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function setUnlockCookie(req, res) {
  res.cookies.set(UNLOCK_COOKIE, "1", {
    path: "/",
    maxAge: COOKIE_MAX_AGE,
    sameSite: "lax",
    httpOnly: true,
    secure: req.nextUrl.protocol === "https:",
  });
}

// Behind the proxy req.nextUrl is https://localhost:3030, so build the public URL.
function publicUrl(req, pathname) {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const local = !host || /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  const origin = local ? getSiteUrl() : `${req.headers.get("x-forwarded-proto") || "https"}://${host}`;
  return new URL(pathname, origin);
}

function unlockedRedirect(req, pathname) {
  const res = NextResponse.redirect(publicUrl(req, pathname));
  setUnlockCookie(req, res);
  return res;
}

export function middleware(req) {
  const { pathname, searchParams } = req.nextUrl;

  // Search box: any search that starts with "@open788269" also unlocks the
  // hidden titles in this browser. The search itself works as before.
  if (pathname === "/search") {
    const q = String(searchParams.get("q") || "").trim();
    if (q.toLowerCase().startsWith(UNLOCK_CODE.toLowerCase())) {
      const res = NextResponse.next();
      setUnlockCookie(req, res);
      return res;
    }
    return NextResponse.next();
  }

  // Hidden title page.
  const slug = decodeURIComponent(pathname.slice("/title/".length));
  if (!isHiddenSlug(slug)) return NextResponse.next();

  if (searchParams.get("code") === UNLOCK_CODE) {
    return unlockedRedirect(req, pathname);
  }
  if (req.cookies.get(UNLOCK_COOKIE)?.value === "1") {
    return NextResponse.next();
  }
  // Redirect to a missing path so the normal 404 page shows.
  return NextResponse.redirect(publicUrl(req, "/title-unavailable"));
}

export const config = {
  matcher: ["/search", "/title/:slug*"],
};
