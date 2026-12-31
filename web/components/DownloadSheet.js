"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Download, HardDrive, Loader2, X } from "lucide-react";
import { formatBytes, resolveDownloads } from "../lib/stream";
import styles from "./DownloadSheet.module.css";

const QUALITY_LABELS = [
  [2160, "4K Ultra HD"],
  [1440, "Quad HD"],
  [1080, "Full HD"],
  [720, "HD"],
  [480, "Standard"],
  [360, "Data saver"],
  [0, "Low"],
];

function qualityLabel(height) {
  for (const [min, label] of QUALITY_LABELS) if (height >= min) return label;
  return "";
}

/** Link for a source. The file streams through nginx (/p/<ticket>), so the CDN address stays hidden. */
function downloadHref(source) {
  return source?.direct_url || source?.url || "";
}

/**
 * Lists every quality with its size and a download button.
 * `request` names the title, so whole files can be found when the player is on HLS.
 * Centered dialog on desktop, bottom sheet on phones.
 */
export default function DownloadSheet({ open, onClose, sources = [], title = "", subtitle = "", loading = false, request }) {
  const [mounted, setMounted] = useState(false);
  const [started, setStarted] = useState(null);
  const [found, setFound] = useState({ key: "", files: [] });
  const closeRef = useRef(null);
  const startedTimer = useRef(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  useEffect(() => () => clearTimeout(startedTimer.current), []);

  const requestKey = JSON.stringify([request, sources.map(downloadHref)]);
  const waiting = loading || found.key !== requestKey;
  useEffect(() => {
    if (!open || loading) return undefined;
    let live = true;
    resolveDownloads(sources, request)
      .catch(() => [])
      .then((files) => live && setFound({ key: requestKey, files }));
    return () => {
      live = false;
    };
    // requestKey stands for sources and request, which are new objects on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loading, requestKey]);

  if (!mounted || !open) return null;

  const list = found.files;

  const onStart = (key) => {
    setStarted(key);
    clearTimeout(startedTimer.current);
    startedTimer.current = setTimeout(() => setStarted(null), 5000);
  };

  return createPortal(
    <div className={styles.backdrop} onClick={onClose} role="presentation">
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="download-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.handle} aria-hidden />

        <div className={styles.header}>
          <div className={styles.headerIcon} aria-hidden>
            <Download size={18} />
          </div>
          <div className={styles.headerText}>
            <h2 id="download-sheet-title" className={styles.title}>
              Download
            </h2>
            {title ? (
              <p className={styles.subtitle}>
                {title}
                {subtitle ? <span className={styles.subtitleMeta}> · {subtitle}</span> : null}
              </p>
            ) : null}
          </div>
          <button ref={closeRef} type="button" className={styles.close} onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className={styles.body}>
          {waiting ? (
            <div className={styles.state}>
              <Loader2 size={20} className={styles.spin} />
              <span>Getting qualities…</span>
            </div>
          ) : list.length === 0 ? (
            <div className={styles.state}>
              <span>No downloads are available for this title right now. Please try again in a minute.</span>
            </div>
          ) : (
            <ul className={styles.list}>
              {list.map((s, i) => {
                const key = s.id || s.url || i;
                const size = formatBytes(s.size_bytes);
                const label = qualityLabel(s.height || 0);
                const isStarted = started === key;
                return (
                  <li key={key} className={styles.row}>
                    <span className={styles.res}>{s.resolution || (s.height ? `${s.height}p` : "Auto")}</span>
                    <span className={styles.meta}>
                      <span className={styles.label}>{label}</span>
                      <span className={styles.detail}>
                        <HardDrive size={12} aria-hidden />
                        {size || "Size unknown"} · {s.format || "MP4"}
                      </span>
                    </span>
                    <a
                      href={downloadHref(s)}
                      download
                      rel="noopener"
                      className={`${styles.action} ${isStarted ? styles.actionDone : ""}`}
                      onClick={() => onStart(key)}
                      aria-label={`Download ${s.resolution || ""}${size ? `, ${size}` : ""}`}
                    >
                      {isStarted ? <Check size={16} /> : <Download size={16} />}
                      <span>{isStarted ? "Started" : "Download"}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p className={styles.note}>
          {started
            ? "Your download has started. Check your browser’s downloads."
            : "Files save to your device as MP4. Links stay valid for a few hours."}
        </p>
      </div>
    </div>,
    document.body
  );
}
