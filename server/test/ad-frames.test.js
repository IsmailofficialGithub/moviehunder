import test from "node:test";
import assert from "node:assert/strict";
import { adFrame } from "../src/adFrames.js";

test("ad frames are served for known kinds only, and only our site may embed them", async () => {
  const res = adFrame("/ads/frame/banner");
  assert.match(res.headers.get("content-type"), /text\/html/);
  assert.match(res.headers.get("content-security-policy"), /^frame-ancestors https:\/\/offstream\.co /);
  assert.match(await res.text(), /invoke\.js/);
  assert.ok(adFrame("/ads/frame/native"));
  for (const p of ["/ads/frame/x", "/ads/frame/banner/..", "/home"]) assert.equal(adFrame(p), null);
});
