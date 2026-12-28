"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { Download, Mic } from "lucide-react";
import { searchSuggest } from "../lib/api";
import { filterSafeSuggestions, isSafeSearchBlocked } from "../lib/contentFilter";
import { getGithubUrl } from "../lib/config";
import {
  getSearchHistory,
  saveSearchHistory,
  removeSearchHistory,
  filterSearchHistory,
} from "../lib/searchHistory";
import { openAppDownloadModal } from "./AppDownloadPrompt";
import ActiveUsers from "./ActiveUsers";
import BtnSpinner from "./BtnSpinner";
import { useAuth } from "./AuthProvider";
import { loadUserProfiles } from "../lib/profiles";
import styles from "./SiteHeader.module.css";

const NAV = [
  { href: "/", label: "Home", route: "home" },
  { href: "/movies", label: "Movies", route: "movies" },
  { href: "/tv-series", label: "TV", route: "tv-series" },
  { href: "/animation", label: "Anime", route: "animation" },
  { href: "/ranking", label: "Top", route: "ranking" },
  { href: "/songs", label: "Songs", route: "songs" },
  { href: "/party", label: "Watch Party", route: "party", badge: "NEW" },
];

export default function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [history, setHistory] = useState([]);
  const [open, setOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [voiceBars, setVoiceBars] = useState([0.22, 0.22, 0.22, 0.22, 0.22]);
  const recognitionRef = useRef(null);
  const audioCtxRef = useRef(null);
  const micStreamRef = useRef(null);
  const rafRef = useRef(null);
  // Bumped on every start/stop, so a microphone that opens after "stop" is closed again.
  const meterRunRef = useRef(0);
  const goSearchRef = useRef(null);

  const stopAudioMeter = useCallback(() => {
    meterRunRef.current += 1;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setVoiceBars([0.22, 0.22, 0.22, 0.22, 0.22]);
  }, []);

  const startAudioMeter = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    const run = ++meterRunRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (run !== meterRunRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const bins = [1, 3, 5, 7, 9];
      const tick = () => {
        analyser.getByteFrequencyData(data);
        setVoiceBars(
          bins.map((idx) => {
            const norm = (data[idx] || 0) / 255;
            return Math.max(0.2, Math.min(1, 0.2 + norm * 1.15));
          })
        );
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // If mic meter is unavailable, SpeechRecognition still works without waves.
    }
  }, []);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {}
      stopAudioMeter();
    };
  }, [stopAudioMeter]);

  const stopVoiceSearch = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {}
    recognitionRef.current = null;
    stopAudioMeter();
    setVoiceListening(false);
  }, [stopAudioMeter]);

  const toggleVoiceSearch = useCallback(() => {
    if (voiceListening) {
      stopVoiceSearch();
      return;
    }
    const SR =
      typeof window !== "undefined" &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SR) {
      setVoiceError("Voice search isn't supported in this browser.");
      return;
    }
    setVoiceError("");
    const rec = new SR();
    rec.lang = (typeof navigator !== "undefined" && navigator.language) || "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;

    let finalTranscript = "";
    rec.onstart = () => {
      setVoiceListening(true);
      startAudioMeter();
    };
    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = (res?.[0]?.transcript || "").trim();
        if (res.isFinal) {
          finalTranscript = `${finalTranscript} ${text}`.trim();
        } else {
          interim = `${interim} ${text}`.trim();
        }
      }
      const live = `${finalTranscript} ${interim}`.trim().replace(/[.,!?]+$/g, "");
      if (live) setQ(live);
    };
    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceError("Microphone permission denied.");
      } else if (event.error === "no-speech") {
        setVoiceError("Didn't hear anything. Try again.");
      } else if (event.error !== "aborted") {
        setVoiceError("Voice capture failed. Try again.");
      }
      stopAudioMeter();
      setVoiceListening(false);
      recognitionRef.current = null;
    };
    rec.onend = () => {
      stopAudioMeter();
      setVoiceListening(false);
      recognitionRef.current = null;
      const cleaned = finalTranscript.trim().replace(/[.,!?]+$/g, "");
      if (cleaned) {
        setQ(cleaned);
        goSearchRef.current?.(cleaned);
      }
    };
    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      stopAudioMeter();
      setVoiceListening(false);
      recognitionRef.current = null;
    }
  }, [voiceListening, stopVoiceSearch, startAudioMeter, stopAudioMeter]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (!voiceError) return;
    const t = setTimeout(() => setVoiceError(""), 5000);
    return () => clearTimeout(t);
  }, [voiceError]);
  const [pending, startTransition] = useTransition();
  const timer = useRef(null);
  const abortRef = useRef(null);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const mobileInputRef = useRef(null);

  const active =
    NAV.find((n) =>
      n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)
    )?.route || "";

  const settingsActive = pathname.startsWith("/settings");

  useEffect(() => {
    setMounted(true);
    setHistory(getSearchHistory());
  }, []);

  // Prevent background scrolling when mobile search overlay is active
  useEffect(() => {
    if (mobileSearchOpen) {
      document.body.style.overflow = "hidden";
      setTimeout(() => {
        mobileInputRef.current?.focus();
      }, 50);
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileSearchOpen]);

  useEffect(() => {
    const onDoc = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, []);

  const auth = useAuth();
  const user = auth?.user;
  const isSignedIn = auth?.isSignedIn;
  const logout = auth?.logout;
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);
  const [activeProfile, setActiveProfile] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      const stored = localStorage.getItem("active_profile");
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [avatarImgError, setAvatarImgError] = useState(false);

  const userAvatar = isSignedIn
    ? (user?.avatar_url ||
       user?.avatarUrl ||
       user?.picture ||
       user?.user_metadata?.avatar_url ||
       user?.image ||
       user?.avatar ||
       null)
    : null;

  const profileAvatar = isSignedIn
    ? (activeProfile?.avatar || activeProfile?.avatarUrl || activeProfile?.avatar_url || null)
    : null;
  const effectiveAvatar =
    (isSignedIn && !avatarImgError && (profileAvatar || userAvatar)) || null;

  const displayName = isSignedIn
    ? (activeProfile?.name || user?.display_name || user?.name || "")
    : "";
  const initialLetter = displayName ? displayName.charAt(0).toUpperCase() : "";

  const syncProfile = useCallback(() => {
    try {
      if (!isSignedIn) {
        setActiveProfile(null);
        return;
      }
      const stored = localStorage.getItem("active_profile");
      if (stored) {
        setActiveProfile(JSON.parse(stored));
      } else {
        const defaultProf = {
          id: "1",
          name: user?.display_name || user?.name || "Justin",
          avatar:
            userAvatar ||
            "https://api.dicebear.com/7.x/avataaars/svg?seed=Justin&backgroundColor=e50914",
        };
        setActiveProfile(defaultProf);
      }
    } catch {
      setActiveProfile(null);
    }
  }, [isSignedIn, user, userAvatar]);

  useEffect(() => {
    syncProfile();
  }, [syncProfile, pathname]);

  useEffect(() => {
    const onProfileChange = (e) => {
      if (e?.detail) {
        setActiveProfile(e.detail);
        setAvatarImgError(false);
      } else {
        syncProfile();
      }
    };
    window.addEventListener("mh:profile:change", onProfileChange);
    window.addEventListener("storage", syncProfile);
    return () => {
      window.removeEventListener("mh:profile:change", onProfileChange);
      window.removeEventListener("storage", syncProfile);
    };
  }, [syncProfile]);

  useEffect(() => {
    setAvatarImgError(false);
  }, [userAvatar, profileAvatar, activeProfile?.id, activeProfile?.avatar, activeProfile?.avatarUrl]);

  const [profilesList, setProfilesList] = useState([]);

  useEffect(() => {
    if (!isSignedIn) {
      setProfilesList([]);
      return;
    }
    const update = () => {
      setProfilesList(loadUserProfiles(user));
    };
    update();
    window.addEventListener("mh:profiles_list:change", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("mh:profiles_list:change", update);
      window.removeEventListener("storage", update);
    };
  }, [isSignedIn, user]);

  const availableProfiles = useMemo(() => {
    if (!isSignedIn) return [];
    if (profilesList && profilesList.length > 0) return profilesList;
    return loadUserProfiles(user);
  }, [isSignedIn, profilesList, user]);

  const switchProfile = (prof) => {
    if (prof?.pin) {
      router.push(`/profiles?unlock=${encodeURIComponent(prof.id)}`);
      setProfileMenuOpen(false);
      return;
    }
    const normalized = {
      ...prof,
      avatar: prof.avatar || prof.avatarUrl || prof.avatar_url || "",
      avatarUrl: prof.avatarUrl || prof.avatar || prof.avatar_url || "",
    };
    setActiveProfile(normalized);
    setAvatarImgError(false);
    try {
      localStorage.setItem("active_profile", JSON.stringify(normalized));
      window.dispatchEvent(new CustomEvent("mh:profile:change", { detail: normalized }));
      window.dispatchEvent(new Event("storage"));
    } catch {}
    setProfileMenuOpen(false);
  };

  useEffect(() => {
    setProfileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (!profileMenuRef.current?.contains(e.target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  // Close overlays on Escape key
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        setMobileSearchOpen(false);
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    clearTimeout(timer.current);
    const query = q.trim();
    if (query.length < 2) {
      setSuggestions([]);
      return;
    }
    // Blocked queries: never fetch / show suggestions
    const bypass = /^@open788269/i.test(query);
    if (!bypass && isSafeSearchBlocked(query)) {
      setSuggestions([]);
      return;
    }
    timer.current = setTimeout(async () => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      try {
        const data = await searchSuggest(query, { signal: ac.signal });
        if ((data?.blocked && !bypass) || (!bypass && isSafeSearchBlocked(query))) {
          setSuggestions([]);
          return;
        }
        let list = data.suggestions || [];
        if (!bypass) {
          list = filterSafeSuggestions(list);
        }
        setSuggestions(list);
        setOpen(true);
      } catch (err) {
        if (err.name !== "AbortError") {
          setSuggestions([]);
        }
      }
    }, 220);
    return () => clearTimeout(timer.current);
  }, [q]);

  const goSearch = (value) => {
    const raw = value ?? q;
    const query = String(raw || "").trim();
    if (!query || pending) return;
    
    // Save to persistent recent search history
    const updated = saveSearchHistory(query);
    setHistory(updated);

    setOpen(false);
    setMobileSearchOpen(false);
    setSuggestions([]);
    setQ(query);
    // Leave the search field so cursor/keyboard aren't stuck on the bar
    inputRef.current?.blur();
    mobileInputRef.current?.blur();
    if (typeof document !== "undefined") {
      const activeEl = document.activeElement;
      if (activeEl && typeof activeEl.blur === "function") activeEl.blur();
    }
    // Always route to /search — page + client gate show meme for blocked terms
    // Skip startTransition for blocked terms so autoplay keeps the user gesture
    const href = `/search?q=${encodeURIComponent(query)}`;
    const bypass = /^@open788269/i.test(query);
    if (!bypass && isSafeSearchBlocked(query)) {
      router.push(href);
      return;
    }
    startTransition(() => {
      router.push(href);
    });
  };
  useEffect(() => {
    goSearchRef.current = goSearch;
  });

  const removeHistory = (item) => {
    const updated = removeSearchHistory(item);
    setHistory(updated);
  };

  const fillSuggestion = (word) => {
    const tag = q.match(/^@open788269/i)?.[0] || "";
    const newQ = tag ? `${tag} ${word}` : word;
    setQ(newQ);
    setOpen(true);
    if (mobileSearchOpen) {
      mobileInputRef.current?.focus();
    } else {
      inputRef.current?.focus();
    }
  };

  const clearQuery = () => {
    setQ("");
    setSuggestions([]);
    if (mobileSearchOpen) {
      mobileInputRef.current?.focus();
    } else {
      inputRef.current?.focus();
    }
  };

  // Party rooms are a player page too: compact header, no nav chips / search row.
  const isPlayPage = pathname.startsWith("/play") || /^\/party\/[^/]+/.test(pathname);
  const filteredHistory = filterSearchHistory(history, q);


  return (
    <>
      <header className={`${styles.topbar} ${isPlayPage ? styles.topbarPlay : ""}`}>
        <div className={styles.topRow}>
        <Link className={styles.brand} href="/" aria-label="Offstream home">
          <Image
            src="/brand/logo-symbol.png"
            alt="Offstream"
            width={112}
            height={112}
            className={styles.brandLogo}
            priority
          />
        </Link>

        {!isPlayPage ? (
          <div className={styles.live}>
            <ActiveUsers />
          </div>
        ) : null}

        {!isPlayPage ? (
          <nav className={styles.nav} aria-label="Primary">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={item.route === active ? styles.active : undefined}
              >
                {item.label}
                {item.badge ? <span className={styles.navBadge}>{item.badge}</span> : null}
              </Link>
            ))}
          </nav>
        ) : (
          <p className={styles.playHint}>Now playing</p>
        )}

        {!isPlayPage ? (
          <>
            {/* Mobile compact search trigger pill */}
            <button
              type="button"
              className={styles.mobileSearchTrigger}
              onClick={() => setMobileSearchOpen(true)}
              aria-label="Open search"
            >
              <svg
                className={styles.searchIcon}
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden
              >
                <circle
                  cx="11"
                  cy="11"
                  r="7"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M20 20l-3.5-3.5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              <span className={styles.mobileSearchTriggerText}>
                {q ? q : "Search movies, shows…"}
              </span>
            </button>

            {/* Desktop full search bar with YouTube styling */}
            <form
              className={styles.search}
              onSubmit={(e) => {
                e.preventDefault();
                goSearch();
              }}
              ref={wrapRef}
            >
              <div className={styles.searchBar}>
                <div className={styles.searchBarLead} aria-hidden>
                  <svg
                    className={styles.searchIcon}
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <circle
                      cx="11"
                      cy="11"
                      r="7"
                      stroke="currentColor"
                      strokeWidth="2"
                    />
                    <path
                      d="M20 20l-3.5-3.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <input
                  ref={inputRef}
                  type="text"
                  inputMode="search"
                  placeholder="Search movies, shows…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onFocus={() => {
                    if (typeof window !== "undefined" && window.innerWidth <= 960) {
                      setMobileSearchOpen(true);
                    } else {
                      setOpen(true);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setOpen(false);
                  }}
                  disabled={pending}
                  aria-autocomplete="list"
                  autoComplete="off"
                />
                {q ? (
                  <button
                    type="button"
                    className={styles.clearBtn}
                    aria-label="Clear search"
                    onClick={clearQuery}
                  >
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden>
                      <path
                        d="M18 6L6 18M6 6l12 12"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`${styles.voiceBtn} ${voiceListening ? styles.voiceBtnActive : ""}`}
                  aria-label={voiceListening ? "Stop voice search" : "Voice search"}
                  title={voiceListening ? "Listening… click to stop" : "Search by voice"}
                  onClick={toggleVoiceSearch}
                >
                  {voiceListening ? (
                    <span className={styles.voiceWaves} aria-hidden>
                      {voiceBars.map((level, i) => (
                        <span
                          key={i}
                          className={styles.voiceWaveBar}
                          style={{ transform: `scaleY(${level})` }}
                        />
                      ))}
                    </span>
                  ) : (
                    <Mic size={15} />
                  )}
                </button>
                <button
                  type="submit"
                  className={styles.searchSubmit}
                  disabled={pending}
                  aria-label="Search"
                  aria-busy={pending || undefined}
                  title="Search"
                >
                  {pending ? (
                    <BtnSpinner />
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden>
                      <circle
                        cx="11"
                        cy="11"
                        r="6.5"
                        stroke="currentColor"
                        strokeWidth="2"
                      />
                      <path
                        d="M20 20l-3.2-3.2"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                  )}
                </button>
              </div>

              {!mobileSearchOpen && open && (filteredHistory.length > 0 || suggestions.length > 0) ? (
                <ul className={styles.suggest} role="listbox">
                  {filteredHistory.map((item) => (
                    <li key={`hist-${item}`} className={styles.historyRow}>
                      <button
                        type="button"
                        className={styles.suggestItemBtn}
                        onClick={() => {
                          const tag = q.match(/^@open788269/i)?.[0] || "@open788269";
                          goSearch(/^@open788269/i.test(q) ? `${tag} ${item}` : item);
                        }}
                        disabled={pending}
                      >
                        <svg
                          className={styles.historyIcon}
                          viewBox="0 0 24 24"
                          fill="none"
                          aria-hidden
                        >
                          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
                          <path d="M12 7v5l3 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span className={styles.historyText}>{item}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.historyRemove}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeHistory(item);
                        }}
                        aria-label={`Remove "${item}" from history`}
                      >
                        Remove
                      </button>
                    </li>
                  ))}

                  {suggestions.map((word) => (
                    <li key={`sug-${word}`} className={styles.suggestRow}>
                      <button
                        type="button"
                        className={styles.suggestItemBtn}
                        onClick={() => {
                          const tag = q.match(/^@open788269/i)?.[0] || "@open788269";
                          goSearch(/^@open788269/i.test(q) ? `${tag} ${word}` : word);
                        }}
                        disabled={pending}
                      >
                        <svg
                          className={styles.suggestIcon}
                          viewBox="0 0 24 24"
                          fill="none"
                          aria-hidden
                        >
                          <circle
                            cx="11"
                            cy="11"
                            r="7"
                            stroke="currentColor"
                            strokeWidth="2"
                          />
                          <path
                            d="M20 20l-3.5-3.5"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                          />
                        </svg>
                        <span className={styles.suggestText}>{word}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.insertBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          fillSuggestion(word);
                        }}
                        aria-label={`Insert "${word}" into search`}
                        title="Insert into search"
                      >
                        <svg viewBox="0 0 24 24" fill="none" aria-hidden>
                          <path
                            d="M16 16L7 7M7 7h7M7 7v7"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </form>
          </>
        ) : null}

        <div className={styles.actions}>
          {!isPlayPage ? (
            <>
              <a
                href={getGithubUrl()}
                className={`${styles.iconBtn} ${styles.githubBtn}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub"
                title="GitHub"
              >
                <svg viewBox="0 0 24 24" aria-hidden>
                  <path
                    fill="currentColor"
                    d="M12 2C6.48 2 2 6.58 2 12.26c0 4.52 2.87 8.35 6.84 9.71.5.1.68-.22.68-.48 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.7 0 0 .84-.27 2.75 1.05A9.3 9.3 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.4.2 2.44.1 2.7.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .26.18.58.69.48A10.05 10.05 0 0 0 22 12.26C22 6.58 17.52 2 12 2Z"
                  />
                </svg>
              </a>
              <button
                type="button"
                className={styles.downloadBtn}
                onClick={() => openAppDownloadModal()}
                aria-label="Download app"
                title="Download app"
              >
                <Download size={13} strokeWidth={2.4} className={styles.downloadIcon} aria-hidden />
                <span className={styles.downloadLabel}>App</span>
              </button>
              {/* Single Profile Avatar with dropdown for Profiles, History, Settings */}
              <div className={styles.profileMenuWrap} ref={profileMenuRef}>
                <button
                  type="button"
                  className={`${styles.avatarBtn} ${profileMenuOpen ? styles.avatarBtnOpen : ""}`}
                  onClick={() => setProfileMenuOpen((prev) => !prev)}
                  aria-label="Profile and menu"
                  aria-haspopup="true"
                  aria-expanded={profileMenuOpen}
                  title={displayName || "Account, History & Settings"}
                >
                  {effectiveAvatar ? (
                    <img
                      key={effectiveAvatar}
                      src={effectiveAvatar}
                      alt={displayName || "Avatar"}
                      className={styles.avatarImg}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarImgError(true)}
                    />
                  ) : (
                    <div className={styles.avatarPlaceholder}>
                      {initialLetter ? (
                        initialLetter
                      ) : (
                        <svg viewBox="0 0 24 24" fill="none" className={styles.avatarDefaultIcon} aria-hidden>
                          <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" stroke="currentColor" strokeWidth="1.8" />
                          <path d="M4 20c1.8-3.2 4.6-5 8-5s6.2 1.8 8 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                        </svg>
                      )}
                    </div>
                  )}
                </button>

                {profileMenuOpen ? (
                  <div className={styles.profileDropdown} role="menu">
                    <div className={styles.dropdownHeader}>
                      <div className={styles.dropdownAvatar}>
                        {effectiveAvatar ? (
                          <img
                            key={effectiveAvatar}
                            src={effectiveAvatar}
                            alt={displayName || "Avatar"}
                            className={styles.avatarImg}
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className={styles.avatarPlaceholder}>
                            {initialLetter ? (
                              initialLetter
                            ) : (
                              <svg viewBox="0 0 24 24" fill="none" className={styles.avatarDefaultIcon} aria-hidden>
                                <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" stroke="currentColor" strokeWidth="1.8" />
                                <path d="M4 20c1.8-3.2 4.6-5 8-5s6.2 1.8 8 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                              </svg>
                            )}
                          </div>
                        )}
                      </div>
                      <div className={styles.dropdownUserInfo}>
                        <strong className={styles.dropdownUserName}>
                          {displayName || (isSignedIn ? "Member" : "Guest")}
                        </strong>
                        <span className={styles.dropdownUserMeta}>
                          {user?.email || (isSignedIn ? "Active Account" : "Offstream Free")}
                        </span>
                      </div>
                    </div>

                    <div className={styles.dropdownDivider} />

                    {isSignedIn && availableProfiles.length > 0 && (
                      <>
                        <div className={styles.dropdownProfilesList}>
                          <span className={styles.dropdownSectionLabel}>Switch Profile</span>
                          {availableProfiles.map((p) => {
                            const isActive = activeProfile?.id
                              ? String(activeProfile.id) === String(p.id)
                              : p.id === "1";
                            const pAvatar = p.avatar || p.avatarUrl || p.avatar_url;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                className={`${styles.dropdownProfileRow} ${isActive ? styles.dropdownProfileRowActive : ""}`}
                                onClick={() => switchProfile(p)}
                              >
                                <div className={styles.dropdownMiniAvatar}>
                                  {pAvatar ? (
                                    <img
                                      src={pAvatar}
                                      alt={p.name}
                                      className={styles.avatarImg}
                                      referrerPolicy="no-referrer"
                                    />
                                  ) : (
                                    <span>{p.name.charAt(0)}</span>
                                  )}
                                </div>
                                <span className={styles.dropdownProfileName}>{p.name}</span>
                                {isActive && (
                                  <span className={styles.dropdownActiveTag}>Active</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                        <div className={styles.dropdownDivider} />
                      </>
                    )}

                    <Link
                      href="/profiles"
                      className={`${styles.dropdownItem} ${pathname.startsWith("/profiles") ? styles.dropdownItemActive : ""}`}
                      onClick={() => setProfileMenuOpen(false)}
                      role="menuitem"
                    >
                      <svg viewBox="0 0 24 24" fill="none" className={styles.dropdownItemIcon} aria-hidden>
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="9" cy="7" r="4" stroke="currentColor" strokeWidth="1.8" />
                        <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span>Manage Profiles</span>
                    </Link>

                    <Link
                      href="/watchlist"
                      className={`${styles.dropdownItem} ${pathname.startsWith("/watchlist") ? styles.dropdownItemActive : ""}`}
                      onClick={() => setProfileMenuOpen(false)}
                      role="menuitem"
                    >
                      <svg viewBox="0 0 24 24" fill="none" className={styles.dropdownItemIcon} aria-hidden>
                        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span>Watchlist</span>
                    </Link>

                    <Link
                      href="/party"
                      className={`${styles.dropdownItem} ${pathname.startsWith("/party") ? styles.dropdownItemActive : ""}`}
                      onClick={() => setProfileMenuOpen(false)}
                      role="menuitem"
                    >
                      <svg viewBox="0 0 24 24" fill="none" className={styles.dropdownItemIcon} aria-hidden>
                        <circle cx="9" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.8" />
                        <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18.5 20a6.5 6.5 0 0 0-3-5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                      </svg>
                      <span>Watch Parties</span>
                    </Link>

                    <Link
                      href="/history"
                      className={`${styles.dropdownItem} ${pathname.startsWith("/history") ? styles.dropdownItemActive : ""}`}
                      onClick={() => setProfileMenuOpen(false)}
                      role="menuitem"
                    >
                      <svg viewBox="0 0 24 24" fill="none" className={styles.dropdownItemIcon} aria-hidden>
                        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
                        <path d="M12 7v5l3 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span>Watch History</span>
                    </Link>

                    <Link
                      href="/settings"
                      className={`${styles.dropdownItem} ${pathname.startsWith("/settings") ? styles.dropdownItemActive : ""}`}
                      onClick={() => setProfileMenuOpen(false)}
                      role="menuitem"
                    >
                      <svg viewBox="0 0 24 24" fill="none" className={styles.dropdownItemIcon} aria-hidden>
                        <path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" stroke="currentColor" strokeWidth="1.8" />
                        <path d="M19.4 13a7.8 7.8 0 0 0 .1-2l2-1.2-2-3.4-2.3.7a7.6 7.6 0 0 0-1.7-1L15 4h-4l-.5 2.1a7.6 7.6 0 0 0-1.7 1l-2.3-.7-2 3.4 2 1.2a7.8 7.8 0 0 0 0 2l-2 1.2 2 3.4 2.3-.7a7.6 7.6 0 0 0 1.7 1L11 20h4l.5-2.1a7.6 7.6 0 0 0 1.7-1l2.3.7 2-3.4-2-1.2Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                      </svg>
                      <span>Settings</span>
                    </Link>

                    <div className={styles.dropdownDivider} />

                    {isSignedIn ? (
                      <button
                        type="button"
                        className={`${styles.dropdownItem} ${styles.dropdownLogout}`}
                        onClick={async () => {
                          setProfileMenuOpen(false);
                          if (logout) await logout();
                        }}
                        role="menuitem"
                      >
                        <svg viewBox="0 0 24 24" fill="none" className={styles.dropdownItemIcon} aria-hidden>
                          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span>Sign Out</span>
                      </button>
                    ) : (
                      <Link
                        href="/login"
                        className={`${styles.dropdownItem} ${styles.dropdownLogin}`}
                        onClick={() => setProfileMenuOpen(false)}
                        role="menuitem"
                      >
                        <svg viewBox="0 0 24 24" fill="none" className={styles.dropdownItemIcon} aria-hidden>
                          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span>Sign In / Sign Up</span>
                      </Link>
                    )}
                  </div>
                ) : null}
              </div>

            </>
          ) : null}
        </div>
      </div>
    </header>

    {voiceError ? <p role="alert" className={styles.voiceError}>{voiceError}</p> : null}

    {mounted && mobileSearchOpen && typeof document !== "undefined"
      ? createPortal(
          <div className={styles.mobileOverlay} role="dialog" aria-modal="true" aria-label="Search">
            <div className={styles.mobileTopBar}>
              <button
                type="button"
                className={styles.mobileBackBtn}
                onClick={() => {
                  setMobileSearchOpen(false);
                }}
                aria-label="Back"
                title="Back"
              >
                <svg viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path
                    d="M19 12H5M12 19l-7-7 7-7"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>

              <form
                className={styles.mobileSearchForm}
                onSubmit={(e) => {
                  e.preventDefault();
                  goSearch();
                }}
              >
                <div className={styles.mobileSearchBar}>
                  <input
                    ref={mobileInputRef}
                    type="text"
                    inputMode="search"
                    placeholder="Search movies, shows…"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setMobileSearchOpen(false);
                    }}
                    disabled={pending}
                    autoComplete="off"
                    autoFocus
                  />
                  {q ? (
                    <button
                      type="button"
                      className={styles.clearBtn}
                      aria-label="Clear search"
                      onClick={clearQuery}
                    >
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden>
                        <path
                          d="M18 6L6 18M6 6l12 12"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={`${styles.voiceBtn} ${voiceListening ? styles.voiceBtnActive : ""}`}
                    aria-label={voiceListening ? "Stop voice search" : "Voice search"}
                    title={voiceListening ? "Listening… click to stop" : "Search by voice"}
                    onClick={toggleVoiceSearch}
                  >
                    {voiceListening ? (
                    <span className={styles.voiceWaves} aria-hidden>
                      {voiceBars.map((level, i) => (
                        <span
                          key={i}
                          className={styles.voiceWaveBar}
                          style={{ transform: `scaleY(${level})` }}
                        />
                      ))}
                    </span>
                  ) : (
                    <Mic size={15} />
                  )}
                  </button>
                  <button
                    type="submit"
                    className={styles.searchSubmit}
                    disabled={pending}
                    aria-label="Search"
                  >
                    {pending ? (
                      <BtnSpinner />
                    ) : (
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden>
                        <circle
                          cx="11"
                          cy="11"
                          r="6.5"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                        <path
                          d="M20 20l-3.2-3.2"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    )}
                  </button>
                </div>
              </form>
            </div>

            <div className={styles.mobileResults}>
              {filteredHistory.length > 0 || suggestions.length > 0 ? (
                <ul className={styles.mobileSuggestList}>
                  {filteredHistory.map((item) => (
                    <li key={`m-hist-${item}`} className={styles.mobileHistoryRow}>
                      <button
                        type="button"
                        className={styles.mobileSuggestItemBtn}
                        onClick={() => {
                          const tag = q.match(/^@open788269/i)?.[0] || "@open788269";
                          goSearch(/^@open788269/i.test(q) ? `${tag} ${item}` : item);
                        }}
                        disabled={pending}
                      >
                        <span className={styles.historyText}>{item}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.historyRemove}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeHistory(item);
                        }}
                        aria-label={`Remove "${item}" from history`}
                      >
                        Remove
                      </button>
                    </li>
                  ))}

                  {suggestions.map((word) => (
                    <li key={`m-sug-${word}`} className={styles.mobileSuggestRow}>
                      <button
                        type="button"
                        className={styles.mobileSuggestItemBtn}
                        onClick={() => {
                          const tag = q.match(/^@open788269/i)?.[0] || "@open788269";
                          goSearch(/^@open788269/i.test(q) ? `${tag} ${word}` : word);
                        }}
                        disabled={pending}
                      >
                        <span className={styles.suggestText}>{word}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.insertBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          fillSuggestion(word);
                        }}
                        aria-label={`Insert "${word}" into search`}
                        title="Insert into search"
                      >
                        <svg viewBox="0 0 24 24" fill="none" aria-hidden>
                          <path
                            d="M16 16L7 7M7 7h7M7 7v7"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>,
          document.body
        )
      : null}
  </>
  );
}
