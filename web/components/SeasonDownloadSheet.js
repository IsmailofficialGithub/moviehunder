"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, Download, Loader2, Square, X } from "lucide-react";
import { isDownloadable } from "../lib/downloads";
import { formatBytes, resolveStreams } from "../lib/stream";
import base from "./DownloadSheet.module.css";
import styles from "./SeasonDownloadSheet.module.css";

const QUALITIES = [
  { height: 1080, label: "1080p", hint: "Full HD" },
  { height: 720, label: "720p", hint: "HD" },
  { height: 480, label: "480p", hint: "Standard" },
  { height: 360, label: "360p", hint: "Data saver" },
];

// Gap between starting files, so browsers don't drop rapid-fire downloads.
const START_GAP_MS = 1500;

/** Best source at or below the wanted height; the smallest one if all are higher. */
function pickSource(sources, wanted) {
  const usable = (sources || []).filter(isDownloadable);
  if (!usable.length) return null;
  const fit = usable.filter((s) => (s.height || 0) <= wanted).sort((a, b) => (b.height || 0) - (a.height || 0));
  if (fit.length) return fit[0];
  return [...usable].sort((a, b) => (a.height || 0) - (b.height || 0))[0];
}

/**
 * Start a browser download. The link is nginx /p/<ticket>; the CDN marks it as an attachment.
 * Each file gets its own hidden iframe: starting downloads by navigating the page (link clicks)
 * made each new one cancel the previous one if the server hadn't answered yet, so only the last
 * few episodes downloaded. iOS Safari doesn't download from iframes, so it gets a link click.
 */
function triggerDownload(href) {
  const isIOS =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIOS) {
    const a = document.createElement("a");
    a.href = href;
    a.rel = "noopener";
    a.setAttribute("download", "");
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 1000);
    return;
  }
  const frame = document.createElement("iframe");
  frame.style.display = "none";
  frame.setAttribute("aria-hidden", "true");
  frame.src = href;
  document.body.appendChild(frame);
  // The browser's download manager owns the file once it starts; tidy the frame up later.
  setTimeout(() => frame.remove(), 120000);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Download a whole season (or single episodes) in the chosen quality.
 * Links are fetched per episode only when needed, then files start one after another.
 */
export default function SeasonDownloadSheet({ open, onClose, title = "", season, episodes = [], subjectId, detailPath }) {
  const [mounted, setMounted] = useState(false);
  const [quality, setQuality] = useState(720);
  const [status, setStatus] = useState({}); // ep -> { state, info }
  const [running, setRunning] = useState(false);
  const cancelRef = useRef(false);
  const cacheRef = useRef(new Map()); // ep -> sources
  const closeRef = useRef(null);

  useEffect(() => setMounted(true), []);

  // New season: forget per-episode state.
  useEffect(() => {
    setStatus({});
    cacheRef.current = new Map();
  }, [season, subjectId]);

  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const setEp = (ep, state, info = "") => setStatus((s) => ({ ...s, [ep]: { state, info } }));

  const downloadOne = useCallback(
    async (episode) => {
      const ep = String(episode.ep);
      setEp(ep, "resolving");
      try {
        let sources = cacheRef.current.get(ep);
        if (!sources) {
          const res = await resolveStreams({
            subjectId,
            detailPath,
            se: episode.se ?? season,
            ep: episode.ep,
            title,
          });
          sources = res?.sources || [];
          cacheRef.current.set(ep, sources);
        }
        const src = pickSource(sources, quality);
        if (!src) throw new Error("no source");
        triggerDownload(src.direct_url || src.url);
        const size = formatBytes(src.size_bytes);
        setEp(ep, "started", [src.resolution, size].filter(Boolean).join(" · "));
        return src.size_bytes || 0;
      } catch {
        setEp(ep, "failed", "Not available right now");
        return 0;
      }
    },
    [subjectId, detailPath, season, title, quality]
  );

  const downloadAll = async () => {
    cancelRef.current = false;
    setRunning(true);
    for (const episode of episodes) {
      if (cancelRef.current) break;
      const st = status[String(episode.ep)]?.state;
      if (st === "started") continue;
      await downloadOne(episode);
      if (cancelRef.current) break;
      await sleep(START_GAP_MS);
    }
    setRunning(false);
  };

  const stop = () => {
    cancelRef.current = true;
    setRunning(false);
  };

  if (!mounted || !open) return null;

  const startedCount = Object.values(status).filter((s) => s.state === "started").length;
  const total = episodes.length;
  const pct = total ? Math.round((startedCount / total) * 100) : 0;

  return createPortal(
    <div className={base.backdrop} onClick={onClose} role="presentation">
      <div
        className={`${base.sheet} ${styles.sheet}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="season-download-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={base.handle} aria-hidden />

        <div className={base.header}>
          <div className={base.headerIcon} aria-hidden>
            <Download size={18} />
          </div>
          <div className={base.headerText}>
            <h2 id="season-download-title" className={base.title}>
              Download Season {season}
            </h2>
            <p className={base.subtitle}>
              {title}
              <span className={base.subtitleMeta}> · {total} episodes</span>
            </p>
          </div>
          <button ref={closeRef} type="button" className={base.close} onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className={styles.controls}>
          <div className={styles.qualityRow} role="radiogroup" aria-label="Quality">
            {QUALITIES.map((q) => (
              <button
                key={q.height}
                type="button"
                role="radio"
                aria-checked={quality === q.height}
                className={`${styles.qualityPill} ${quality === q.height ? styles.qualityPillActive : ""}`}
                onClick={() => setQuality(q.height)}
                disabled={running}
              >
                <span className={styles.qualityLabel}>{q.label}</span>
                <span className={styles.qualityHint}>{q.hint}</span>
              </button>
            ))}
          </div>

          <div className={styles.allRow}>
            {running ? (
              <button type="button" className={styles.stopBtn} onClick={stop}>
                <Square size={14} fill="currentColor" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                className={styles.allBtn}
                onClick={downloadAll}
                disabled={!total || startedCount === total}
              >
                <Download size={16} />
                <span>
                  {startedCount === total && total
                    ? "All episodes started"
                    : startedCount
                      ? `Download remaining ${total - startedCount}`
                      : `Download all ${total} episodes`}
                </span>
              </button>
            )}
            {startedCount > 0 || running ? (
              <div className={styles.progress} aria-live="polite">
                <div className={styles.progressBar}>
                  <span style={{ width: `${pct}%` }} />
                </div>
                <span className={styles.progressText}>
                  {startedCount}/{total} started
                </span>
              </div>
            ) : null}
          </div>
        </div>

        <div className={base.body}>
          <ul className={base.list}>
            {episodes.map((episode, i) => {
              const ep = String(episode.ep ?? i + 1);
              const st = status[ep]?.state || "idle";
              const info = status[ep]?.info || "";
              const name = String(episode.name || "")
                .replace(/^episode\s*\d+\s*[-:]*\s*/i, "")
                .trim();
              return (
                <li key={`${season}-${ep}`} className={`${base.row} ${styles.epRow}`}>
                  <span className={`${base.res} ${styles.epNum}`}>E{ep}</span>
                  <span className={base.meta}>
                    <span className={base.label}>{name || `Episode ${ep}`}</span>
                    <span className={`${base.detail} ${st === "failed" ? styles.failed : ""}`}>
                      {st === "resolving"
                        ? "Preparing…"
                        : st === "started"
                          ? `Started · ${info}`
                          : st === "failed"
                            ? info
                            : `Season ${season} · Episode ${ep}`}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={`${base.action} ${st === "started" ? base.actionDone : ""} ${styles.epAction}`}
                    onClick={() => downloadOne(episode)}
                    disabled={st === "resolving"}
                    aria-label={`Download episode ${ep}`}
                  >
                    {st === "resolving" ? (
                      <Loader2 size={16} className={base.spin} />
                    ) : st === "started" ? (
                      <Check size={16} />
                    ) : st === "failed" ? (
                      <AlertCircle size={16} />
                    ) : (
                      <Download size={16} />
                    )}
                    <span>{st === "started" ? "Again" : st === "failed" ? "Retry" : "Download"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <p className={base.note}>
          Files download one after another in the chosen quality (or the closest one available). If your
          browser asks to allow multiple downloads, choose Allow.
        </p>
      </div>
    </div>,
    document.body
  );
}
