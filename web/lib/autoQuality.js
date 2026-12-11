// Auto quality: pick the best progressive-MP4 source the viewer's connection can sustain.

// Highest quality Auto will pick. Every byte goes through our server, so 2160p (≈7+ Mbit/s per
// viewer) stays a manual choice. Raise to Infinity to allow it.
export const AUTO_MAX_HEIGHT = 1080;
// First pick when playback starts: a smaller file starts faster, and auto quality moves up seamlessly after.
export const START_MAX_HEIGHT = 720;

// Use only this share of the measured speed, so small dips don't cause buffering.
export const SAFETY = 0.75;
// Drop quality when the measured speed falls below the current bitrate by this margin.
export const SAFETY_DOWN = 0.9;

// Typical average bitrates (bit/s), used when the file size or duration is unknown.
const HEIGHT_BPS = [
  [2160, 12_000_000],
  [1440, 8_000_000],
  [1080, 4_500_000],
  [720, 2_500_000],
  [480, 1_100_000],
  [360, 700_000],
  [240, 400_000],
];

const STORE_KEY = "oh_bw_estimate";
const STORE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function heightOf(s) {
  const h = Number(s?.height) || parseInt(String(s?.resolution || ""), 10);
  return Number.isFinite(h) && h > 0 ? h : 0;
}

/** Average bitrate of a source in bit/s. */
export function sourceBitrate(s, durationSec) {
  const size = Number(s?.size_bytes);
  if (size > 0 && durationSec > 0 && Number.isFinite(durationSec)) return (size * 8) / durationSec;
  const h = heightOf(s);
  for (const [minH, bps] of HEIGHT_BPS) if (h >= minH) return bps;
  return HEIGHT_BPS[HEIGHT_BPS.length - 1][1];
}

/** Index of the best source that fits `bps` (after the safety margin); the lowest one if none fit. */
export function pickIndexForBandwidth(sources, bps, durationSec, maxHeight = AUTO_MAX_HEIGHT) {
  if (!Array.isArray(sources) || !sources.length) return 0;
  const all = sources.map((s, i) => ({ i, h: heightOf(s), rate: sourceBitrate(s, durationSec) }));
  const capped = all.filter((x) => !x.h || x.h <= maxHeight);
  const pool = capped.length ? capped : all;
  const budget = (Number(bps) || 0) * SAFETY;
  let best = null;
  let lowest = pool[0];
  for (const x of pool) {
    if (x.rate < lowest.rate) lowest = x;
    // Same bitrate (some titles ship 720p and 480p at the same size): prefer the sharper one.
    if (x.rate <= budget && (!best || x.rate > best.rate || (x.rate === best.rate && x.h > best.h))) best = x;
  }
  return (best || lowest).i;
}

/** Next source below `currentIndex` by bitrate, or `currentIndex` if it is already the lowest. */
export function stepDownIndex(sources, currentIndex, durationSec) {
  const cur = sourceBitrate(sources[currentIndex], durationSec);
  let pick = currentIndex;
  let pickRate = -1;
  sources.forEach((s, i) => {
    const r = sourceBitrate(s, durationSec);
    if (r < cur && r > pickRate) {
      pick = i;
      pickRate = r;
    }
  });
  return pick;
}

/** Combine a new speed sample into the running estimate (fast to drop, slower to rise). */
export function blendEstimate(prev, sample) {
  if (!(sample >= 0)) return prev;
  if (!(prev > 0)) return sample;
  const w = sample < prev ? 0.5 : 0.25;
  return prev * (1 - w) + sample * w;
}

/** Best guess of the connection speed before anything has been measured (bit/s or null). */
export function initialBandwidth() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const { bps, at } = JSON.parse(raw);
      if (bps > 0 && Date.now() - at < STORE_MAX_AGE_MS) return bps;
    }
  } catch {}
  try {
    // Chrome-only and capped at 10 Mbit/s, but a fair first guess.
    const mbps = navigator?.connection?.downlink;
    if (mbps > 0) return mbps * 1_000_000;
  } catch {}
  return null;
}

export function saveBandwidth(bps) {
  if (!(bps > 0)) return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ bps: Math.round(bps), at: Date.now() }));
  } catch {}
}
