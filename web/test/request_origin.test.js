import test from "node:test";
import assert from "node:assert/strict";
import { isOwnSiteUrl } from "../lib/requestOrigin.js";

test("own site, subdomains and local dev are accepted", () => {
  for (const u of ["https://offstream.co", "https://www.offstream.co/play?x=1", "http://localhost:3001", "http://127.0.0.1:3001/"]) {
    assert.equal(isOwnSiteUrl(u), true, u);
  }
});

test("lookalike hosts and junk are rejected", () => {
  for (const u of ["https://offstream.co.evil.com", "https://notoffstream.co", "https://evil.com/?offstream.co", "null", ""]) {
    assert.equal(isOwnSiteUrl(u), false, u);
  }
});
