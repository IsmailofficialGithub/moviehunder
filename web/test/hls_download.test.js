import test from "node:test";
import assert from "node:assert/strict";
import { parseM3u8, sanitizeFilename, isHlsSource } from "../lib/hlsDownload.js";

test("parseM3u8 extracts media segments and resolves relative URLs", () => {
  const m3u8 = [
    "#EXTM3U",
    "#EXT-X-TARGETDURATION:6",
    "#EXTINF:6.0,",
    "seg-001.ts",
    "#EXTINF:6.0,",
    "/api/hls?ticket=abc",
    "#EXT-X-ENDLIST",
  ].join("\n");
  const out = parseM3u8(m3u8, "https://offstream.co/api/hls?ticket=root");
  assert.equal(out.encrypted, false);
  assert.equal(out.variants.length, 0);
  assert.deepEqual(out.segments, [
    "https://offstream.co/api/seg-001.ts",
    "https://offstream.co/api/hls?ticket=abc",
  ]);
});

test("parseM3u8 detects master variants and encrypted keys", () => {
  const master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000\n1080/index.m3u8\n";
  const mOut = parseM3u8(master, "https://offstream.co/p/master.m3u8");
  assert.deepEqual(mOut.variants, ["https://offstream.co/p/1080/index.m3u8"]);
  assert.equal(mOut.segments.length, 0);

  const enc = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\nseg.ts\n';
  assert.equal(parseM3u8(enc, "https://offstream.co/p/index.m3u8").encrypted, true);
});

test("sanitizeFilename and isHlsSource handle edge cases", () => {
  assert.equal(sanitizeFilename('Spider-Man: No Way Home?', ".ts"), "Spider-Man No Way Home.ts");
  assert.equal(isHlsSource({ url: "/api/hls?ticket=1", format: "HLS" }), true);
  assert.equal(isHlsSource({ url: "https://cdn.example/video.mp4", format: "MP4" }), false);
});
