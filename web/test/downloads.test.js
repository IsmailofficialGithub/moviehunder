import test from "node:test";
import assert from "node:assert/strict";
import { isDownloadable } from "../lib/downloads.js";

test("only whole video files are offered for download", () => {
  assert.equal(isDownloadable({ url: "https://api.example/p/abc", format: "MP4" }), true);
  assert.equal(isDownloadable({ url: "/api/hls?url=x", format: "HLS" }), false);
  assert.equal(isDownloadable({ url: "https://cdn.example/a/master.m3u8" }), false);
  assert.equal(isDownloadable({}), false);
});
