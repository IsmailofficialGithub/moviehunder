/** An HLS link is a small text playlist, not a video: saving it gives a file of a few KB. */
export function isDownloadable(source) {
  const url = source?.direct_url || source?.url || "";
  return !!url && !/hls|m3u8/i.test(source.format || "") && !/m3u8|\/api\/hls/i.test(url);
}
