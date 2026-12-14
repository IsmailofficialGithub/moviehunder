import { NextResponse } from "next/server";
import {
  UNLOCK_CODE,
  UNLOCK_COOKIE,
  isHiddenSlug,
} from "./lib/hiddenTitles";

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

function unlockedRedirect(req, pathname) {
  const url = req.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  const res = NextResponse.redirect(url);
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
  // Redirect (not rewrite): behind the proxy a rewrite targets https://localhost and fails.
  const url = req.nextUrl.clone();
  url.pathname = "/title-unavailable";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/search", "/title/:slug*"],
};
