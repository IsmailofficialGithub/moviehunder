"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./Hero.module.css";

const MAX_SLIDES = 6;
const AUTO_MS = 5500;

// The home hero changes its look every few days. Every visitor gets the same layout in the same period.
// 80% new billboard, 20% old classic: 16 days billboard, then 4 days classic.
const LAYOUTS = ["billboard", "billboard", "billboard", "billboard", "classic"];
const PERIOD_DAYS = 4;
export function heroLayout(now = Date.now()) {
  const period = Math.floor(now / 86400000 / PERIOD_DAYS);
  return LAYOUTS[period % LAYOUTS.length];
}

// Banner items carry no genre/year/episodes, so the billboard reads them from the (server-cached) detail API.
const metaCache = new Map();
function useSlideMeta(slug, enabled) {
  // Keep the slug with its meta, so a new slide never shows the previous slide's trailer for a frame.
  const [state, setState] = useState(() => ({ slug, meta: metaCache.get(slug) || null }));
  useEffect(() => {
    if (!enabled || !slug || metaCache.has(slug)) return;
    let alive = true;
    fetch(`/api/detail/${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const m = d?.metadata || null;
        if (m) metaCache.set(slug, m);
        if (alive) setState({ slug, meta: m });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [slug, enabled]);
  return metaCache.get(slug) || (state.slug === slug ? state.meta : null);
}

function billboardInfo(item, meta) {
  const seasons = Array.isArray(meta?.seasons) ? meta.seasons.filter((x) => x?.se > 0) : [];
  const isSeries = seasons.length > 0;
  const episodes = seasons.reduce((n, x) => n + (Number(x.maxEp) || 0), 0);
  const genre = String(meta?.genre || "").split(",")[0].trim();
  const year = String(meta?.release_date || item.year || "").slice(0, 4);
  const facts = [
    meta ? (isSeries ? "Series" : "Movie") : null,
    genre || null,
    year || null,
    isSeries && episodes ? `${episodes} Episode${episodes === 1 ? "" : "s"}` : null,
  ].filter(Boolean);

  const q = new URLSearchParams({
    subjectId: String(item.subject_id || meta?.id || item.slug),
    detail_path: item.slug,
    se: String(isSeries ? seasons[0].se : 0),
    ep: String(isSeries ? 1 : 0),
    title: meta?.title || item.name,
  });
  if (meta?.poster) q.set("poster", meta.poster);
  return { facts, description: meta?.description || "", playHref: `/play?${q.toString()}` };
}

export default function Hero({ items = [] }) {
  const slides = (items || []).filter((m) => m?.slug && m?.name).slice(0, MAX_SLIDES);
  const [index, setIndex] = useState(0);
  const [imgError, setImgError] = useState(false);
  const timerRef = useRef(null);
  const touchRef = useRef({ x: 0, locked: false });

  const go = useCallback(
    (next) => {
      if (!slides.length) return;
      setIndex(((next % slides.length) + slides.length) % slides.length);
    },
    [slides.length]
  );

  // While a trailer plays, the slide stays until the trailer ends.
  const trailerPlayingRef = useRef(false);
  const resetTimer = useCallback(() => {
    clearInterval(timerRef.current);
    if (slides.length < 2 || trailerPlayingRef.current) return;
    timerRef.current = setInterval(() => {
      setIndex((i) => (i + 1) % slides.length);
    }, AUTO_MS);
  }, [slides.length]);

  useEffect(() => {
    resetTimer();
    return () => clearInterval(timerRef.current);
  }, [resetTimer]);

  useEffect(() => {
    setImgError(false);
    setTrailerOn(false);
    trailerPlayingRef.current = false;
  }, [index]);

  const [muted, setMuted] = useState(true);
  const [trailerOn, setTrailerOn] = useState(false);
  const [trailerOk, setTrailerOk] = useState(false);
  const sectionRef = useRef(null);
  const videoRef = useRef(null);

  // Skip trailers for data-saver and reduced-motion users.
  useEffect(() => {
    const saveData = navigator.connection?.saveData;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    setTrailerOk(!saveData && !reduce);
  }, []);

  // Pause the trailer when the hero is off screen, so it costs nothing while the user scrolls the rows.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => {
      const v = videoRef.current;
      if (!v) return;
      if (e.isIntersecting && e.intersectionRatio > 0.35) v.play().catch(() => {});
      else v.pause();
    }, { threshold: [0, 0.35, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const layout = heroLayout();
  const billboard = layout === "billboard";
  const item = slides[index];
  const meta = useSlideMeta(item?.slug, billboard);

  if (!slides.length) return null;

  const info = billboard ? billboardInfo(item, meta) : null;
  const trailerSrc = billboard && trailerOk ? meta?.trailer_url || null : null;

  return (
    <section
      ref={sectionRef}
      className={`${styles.hero} ${billboard ? styles.billboard : ""}`}
      data-layout={layout}
      onMouseEnter={() => clearInterval(timerRef.current)}
      onMouseLeave={resetTimer}
      onTouchStart={(e) => {
        touchRef.current = { x: e.touches[0]?.clientX || 0, locked: true };
        clearInterval(timerRef.current);
      }}
      onTouchEnd={(e) => {
        if (!touchRef.current.locked) return;
        const dx = (e.changedTouches[0]?.clientX || 0) - touchRef.current.x;
        touchRef.current.locked = false;
        if (Math.abs(dx) > 48) go(index + (dx < 0 ? 1 : -1));
        resetTimer();
      }}
    >
      {item.backdrop_url || item.poster_url ? (
        <div className={styles.media} key={item.slug || index}>
          {!imgError ? (
            <Image
              src={item.backdrop_url || item.poster_url}
              alt={
                item.name
                  ? `${item.name} - Watch Free on Offstream`
                  : "Featured Movie Poster"
              }
              fill
              priority={index === 0}
              fetchPriority={index === 0 ? "high" : "auto"}
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 90vw, 1280px"
              quality={80}
              className={styles.image}
              onError={() => setImgError(true)}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.backdrop_url || item.poster_url}
              alt={
                item.name
                  ? `${item.name} - Watch Free on Offstream`
                  : "Featured Movie Poster"
              }
              className={styles.image}
              decoding="async"
            />
          )}
        </div>
      ) : (
        <div className={styles.imageFallback} />
      )}
      {trailerSrc ? (
        <video
          key={trailerSrc}
          ref={videoRef}
          className={`${styles.trailer} ${trailerOn ? styles.trailerOn : ""}`}
          src={trailerSrc}
          autoPlay
          muted={muted}
          playsInline
          preload="auto"
          aria-hidden
          onPlaying={() => {
            setTrailerOn(true);
            trailerPlayingRef.current = true;
            clearInterval(timerRef.current);
          }}
          onEnded={() => {
            trailerPlayingRef.current = false;
            setTrailerOn(false);
            if (slides.length > 1) go(index + 1);
            resetTimer();
          }}
          onError={() => {
            trailerPlayingRef.current = false;
            setTrailerOn(false);
            resetTimer();
          }}
        />
      ) : null}
      {trailerSrc && trailerOn ? (
        <button
          type="button"
          className={styles.muteBtn}
          aria-label={muted ? "Unmute trailer" : "Mute trailer"}
          onClick={() => setMuted((m) => !m)}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden>
            <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
            {muted ? (
              <path d="M16 9.5l5 5M21 9.5l-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            ) : (
              <path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            )}
          </svg>
        </button>
      ) : null}
      {billboard ? (
        <>
          <div className={styles.billboardShade} aria-hidden />
          <div className={styles.billboardCopy} key={`copy-${item.slug}`}>
            <h2 className={styles.billboardTitle}>{item.name}</h2>
            {info.facts.length ? (
              <p className={styles.billboardFacts}>
                {info.facts.map((f, i) => (
                  <span key={f}>
                    {i ? <span className={styles.factDot} aria-hidden>•</span> : null}
                    {f}
                  </span>
                ))}
              </p>
            ) : null}
            {info.description ? <p className={styles.billboardDesc}>{info.description}</p> : null}
            <div className={styles.billboardActions}>
              <Link className={styles.playBtn} href={info.playHref}>
                <svg viewBox="0 0 24 24" aria-hidden className={styles.btnIcon}>
                  <path d="M7 4.5v15l12.5-7.5L7 4.5z" fill="currentColor" />
                </svg>
                Play
              </Link>
              <Link className={styles.infoBtn} href={`/title/${encodeURIComponent(item.slug)}`}>
                <svg viewBox="0 0 24 24" fill="none" aria-hidden className={styles.btnIcon}>
                  <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
                  <path d="M12 11v6M12 7.5v.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
                More Info
              </Link>
            </div>
          </div>
          <div className={styles.billboardTags}>
            {item.badge ? <span className={styles.tag}>{item.badge}</span> : null}
            <span className={styles.tag}>
              <span className={styles.tagRank}>#{index + 1}</span> Featured today
            </span>
          </div>
        </>
      ) : (
      <div className={styles.copy}>
        <p className={styles.eyebrow}>
          Featured{slides.length > 1 ? ` · ${index + 1}/${slides.length}` : ""}
        </p>
        <h2 className={styles.heroTitle}>{item.name}</h2>
        <p>{item.badge || "Featured pick"}</p>
        <Link
          className={styles.cta}
          href={`/title/${encodeURIComponent(item.slug)}`}
        >
          View details
          <svg
            className={styles.ctaIcon}
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden
          >
            <path
              d="M5 12h14M13 6l6 6-6 6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Link>
      </div>
      )}

      {slides.length > 1 ? (
        <>
          <button
            type="button"
            className={`${styles.arrow} ${styles.arrowPrev}`}
            aria-label="Previous banner"
            onClick={() => {
              go(index - 1);
              resetTimer();
            }}
          >
            <svg
              className={styles.arrowIcon}
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden
            >
              <path
                d="M15 6l-6 6 6 6"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className={`${styles.arrow} ${styles.arrowNext}`}
            aria-label="Next banner"
            onClick={() => {
              go(index + 1);
              resetTimer();
            }}
          >
            <svg
              className={styles.arrowIcon}
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden
            >
              <path
                d="M9 6l6 6-6 6"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <div className={styles.dots} role="tablist" aria-label="Banners">
            {slides.map((s, i) => (
              <button
                key={s.slug || i}
                type="button"
                role="tab"
                aria-label={`Slide ${i + 1}: ${s.name || "Featured"}`}
                aria-selected={i === index}
                className={`${styles.dot} ${i === index ? styles.dotOn : ""}`}
                onClick={() => {
                  go(i);
                  resetTimer();
                }}
              />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}
