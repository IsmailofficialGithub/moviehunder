export function parseM3u8(text, baseUrl) {
  const lines = String(text || "").split(/\r?\n/);
  const variants = [];
  const segments = [];
  let initUri = null;
  let encrypted = false;

  const resolve = (raw) => {
    try {
      return new URL(raw, baseUrl).href;
    } catch {
      return raw;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith("#EXT-X-KEY:")) {
      if (!/METHOD=NONE/i.test(line)) encrypted = true;
      continue;
    }
    if (line.startsWith("#EXT-X-MAP:")) {
      const m = line.match(/URI="([^"]+)"/i);
      if (m) initUri = resolve(m[1]);
      continue;
    }
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      const next = (lines[i + 1] || "").trim();
      if (next && !next.startsWith("#")) {
        variants.push(resolve(next));
        i += 1;
      }
      continue;
    }
    if (!line.startsWith("#")) {
      segments.push(resolve(line));
    }
  }

  return { variants, segments, initUri, encrypted };
}

export function sanitizeFilename(name, suffix = "") {
  const base = String(name || "video")
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${base || "video"}${suffix}`;
}

export function isHlsSource(s) {
  if (!s?.url) return false;
  return String(s.format || "").toUpperCase() === "HLS" || /\.m3u8(\?|$)/i.test(s.url) || s.url.includes("/api/hls?");
}

export async function downloadHlsStream(playlistUrl, filename, { onProgress, signal } = {}) {
  let target = new URL(playlistUrl, window.location.origin).href;
  let res = await fetch(target, { signal });
  if (!res.ok) throw new Error(`Could not load playlist (${res.status})`);

  let parsed = parseM3u8(await res.text(), target);
  if (parsed.variants.length && !parsed.segments.length) {
    target = parsed.variants[0];
    res = await fetch(target, { signal });
    if (!res.ok) throw new Error(`Could not load variant playlist (${res.status})`);
    parsed = parseM3u8(await res.text(), target);
  }

  if (parsed.encrypted) {
    throw new Error("This stream is encrypted and cannot be saved directly.");
  }

  const allUrls = parsed.initUri ? [parsed.initUri, ...parsed.segments] : parsed.segments;
  if (!allUrls.length) {
    throw new Error("No video segments found in playlist.");
  }

  const ext = parsed.initUri ? ".mp4" : ".ts";
  const mime = parsed.initUri ? "video/mp4" : "video/mp2t";
  const safeName = sanitizeFilename(filename, ext);

  let writable = null;
  if (typeof window.showSaveFilePicker === "function") {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: safeName,
        types: [{ description: "Video file", accept: { [mime]: [ext] } }],
      });
      writable = await handle.createWritable();
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      writable = null;
    }
  }

  const chunks = writable ? null : [];
  let bytes = 0;

  try {
    for (let i = 0; i < allUrls.length; i++) {
      const segRes = await fetch(allUrls[i], { signal });
      if (!segRes.ok) throw new Error(`Segment ${i + 1}/${allUrls.length} failed (${segRes.status})`);
      const buf = new Uint8Array(await segRes.arrayBuffer());
      bytes += buf.byteLength;
      if (writable) {
        await writable.write(buf);
      } else {
        chunks.push(buf);
      }
      if (typeof onProgress === "function") {
        onProgress({ done: i + 1, total: allUrls.length, bytes });
      }
    }

    if (writable) {
      await writable.close();
      return { savedVia: "disk", bytes, filename: safeName };
    }

    const blob = new Blob(chunks, { type: mime });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    return { savedVia: "blob", bytes, filename: safeName };
  } catch (err) {
    if (writable) {
      try { await writable.abort(); } catch {}
    }
    throw err;
  }
}
