"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, Gift } from "lucide-react";
import { useAuth } from "./AuthProvider";
import { getStoredSession, refreshSession } from "../lib/auth";
import { MAINTENANCE_ENDS_AT, isMaintenance } from "../lib/maintenance";
import styles from "./Maintenance.module.css";

async function rewardRequest(method) {
  const send = () =>
    fetch("/api/reward/claim", {
      method,
      headers: { Authorization: `Bearer ${getStoredSession()?.access_token || ""}` },
    });
  let res = await send();
  if (res.status === 401) {
    await refreshSession();
    res = await send();
  }
  if (!res.ok) throw new Error(`reward ${res.status}`);
  return res.json();
}

// Milliseconds left; null until mounted, so server and browser render the same markup.
function useTimeLeft() {
  const [left, setLeft] = useState(() => (isMaintenance() ? null : 0));
  useEffect(() => {
    if (!isMaintenance()) {
      setLeft(0);
      return;
    }
    const tick = () => setLeft(Math.max(0, MAINTENANCE_ENDS_AT - Date.now()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return left;
}

function useReward() {
  const { user, isSignedIn, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState("idle"); // idle | busy | claimed | error
  const [claimedAt, setClaimedAt] = useState(null);
  const [fresh, setFresh] = useState(false); // claimed just now, so play the reveal
  const started = useRef(false);

  const claim = useCallback(async () => {
    setState("busy");
    try {
      const d = await rewardRequest("POST");
      setClaimedAt(d.claimedAt);
      setFresh(true);
      setState("claimed");
      // A reload must not claim and celebrate again.
      const url = new URL(window.location.href);
      if (url.searchParams.has("claim")) {
        url.searchParams.delete("claim");
        window.history.replaceState(window.history.state, "", url);
      }
    } catch {
      setState("error");
    }
  }, []);

  // Signed in: finish the claim if they just came back from sign-up, else show whether it's claimed.
  useEffect(() => {
    if (loading || !isSignedIn || started.current) return;
    started.current = true;
    if (new URLSearchParams(window.location.search).get("claim") === "1") {
      claim();
      return;
    }
    rewardRequest("GET")
      .then((d) => {
        if (!d.claimed) return;
        setClaimedAt(d.claimedAt);
        setState("claimed");
      })
      .catch(() => {});
  }, [loading, isSignedIn, claim]);

  const onClaim = () => {
    if (isSignedIn) return claim();
    const q = new URLSearchParams(window.location.search);
    q.set("claim", "1");
    router.push(`/signup?redirect=${encodeURIComponent(`${pathname}?${q}`)}`);
  };

  const owner = user?.display_name || user?.email || "";
  return { state, fresh, claimedAt, owner, onClaim, isSignedIn, disabled: loading || state === "busy" };
}

function split(ms) {
  const s = Math.floor((ms || 0) / 1000);
  return [
    ["days", Math.floor(s / 86400)],
    ["hours", Math.floor(s / 3600) % 24],
    ["min", Math.floor(s / 60) % 60],
    ["sec", s % 60],
  ];
}

const two = (n) => String(n).padStart(2, "0");

const CONFETTI = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2;
  const reach = 130 + ((i * 53) % 90);
  return {
    "--x": `${Math.round(Math.cos(angle) * reach * 1.25)}px`,
    "--y": `${Math.round(Math.sin(angle) * reach - 40)}px`,
    "--r": `${(i * 97) % 540}deg`,
    "--c": ["#f5c518", "#bd84db", "#ffffff", "#8a3fc4"][i % 4],
    "--d": `${(i % 5) * 25}ms`,
  };
});

function RewardCard({ claimed, fresh, busy, owner, claimedAt }) {
  const date = claimedAt
    ? new Date(claimedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "";
  return (
    <div className={styles.stage}>
      <div
        className={`${styles.card} ${claimed ? styles.flipped : ""} ${fresh ? styles.fresh : ""} ${busy ? styles.busy : ""}`}
      >
        <div className={`${styles.face} ${styles.front}`} aria-hidden={claimed}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-symbol.png" alt="" width={46} height={37} />
          <Gift className={styles.bigGift} size={132} strokeWidth={1.1} aria-hidden />
          <p className={styles.cardName}>Your reward</p>
          <p className={styles.cardMeta}>Claim it to open the card</p>
        </div>
        <div className={`${styles.face} ${styles.back}`} aria-hidden={!claimed}>
          <div className={styles.cardTop}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-symbol.png" alt="" width={46} height={37} />
            <Check size={26} strokeWidth={2.6} aria-hidden />
          </div>
          <p className={styles.cardName}>Reward card</p>
          <p className={styles.cardMeta}>
            <span className={styles.cardOwner}>{owner}</span>
            <span>{date}</span>
          </p>
          <span className={styles.sheen} />
        </div>
      </div>
      {fresh ? (
        <div className={styles.confetti} aria-hidden>
          {CONFETTI.map((style, i) => (
            <i key={i} style={style} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

// Slim line for the home page. Claiming here opens the card in a dialog.
export function MaintenanceStrip() {
  const left = useTimeLeft();
  const { state, fresh, claimedAt, owner, onClaim, disabled } = useReward();
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);

  const show = useCallback(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    setOpen(true);
  }, []);
  useEffect(() => {
    if (fresh) show();
  }, [fresh, show]);

  if (left === 0) return null;
  const [d, h, m, s] = split(left).map(([, v]) => v);

  return (
    <section className={styles.strip} aria-label="Maintenance notice">
      <p className={styles.stripText}>
        <strong>Under maintenance</strong>
        <span className={styles.stripTime}>
          {left === null ? "Back in 3 days" : `Back in ${d}d ${two(h)}:${two(m)}:${two(s)}`}
        </span>
      </p>
      {state === "claimed" ? (
        <button type="button" className={styles.stripBtn} onClick={show}>
          <Check size={15} aria-hidden /> View your reward
        </button>
      ) : (
        <button type="button" className={styles.stripBtn} onClick={onClaim} disabled={disabled}>
          <Gift size={15} aria-hidden />
          {state === "busy" ? "Claiming…" : state === "error" ? "Try again" : "Claim your reward"}
        </button>
      )}
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-label="Your reward"
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      >
        {open ? (
          <div className={styles.dialogBody}>
            <RewardCard claimed fresh={fresh} owner={owner} claimedAt={claimedAt} />
            <h2 className={styles.dialogTitle}>It&rsquo;s yours</h2>
            <p className={styles.note}>Your reward card is saved to your account. Thank you for your trust.</p>
            <button type="button" className={styles.cta} onClick={() => dialog.current?.close()}>
              Done
            </button>
          </div>
        ) : null}
      </dialog>
    </section>
  );
}

function MaintenanceScreen({ left, title, poster }) {
  const { state, fresh, claimedAt, owner, onClaim, isSignedIn, disabled } = useReward();
  const claimed = state === "claimed";

  return (
    <section className={`${styles.screen} ${title ? "" : styles.full}`} aria-label="Maintenance notice">
      {poster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className={styles.backdrop} src={poster} alt="" />
      ) : null}
      <div className={styles.inner}>
        <div className={styles.copy}>
          <h1 className={styles.heading}>We&rsquo;ll be right back</h1>
          <p className={styles.lead}>
            {title ? <strong>{title}</strong> : "This video"} is closed while we work on something great. Every movie
            and series opens again when the timer ends.
          </p>
          <div className={styles.clock} role="timer" aria-label="Time until videos reopen">
            {split(left).map(([label, value]) => (
              <div key={label} className={styles.unit}>
                <span className={styles.num}>{left === null ? "--" : two(value)}</span>
                <span className={styles.label}>{label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className={styles.rewardCol}>
          <RewardCard claimed={claimed} fresh={fresh} busy={state === "busy"} owner={owner} claimedAt={claimedAt} />
          <p className={styles.note} role="status">
            {claimed
              ? "Claimed and saved to your account. Thank you for your trust."
              : state === "error"
                ? "That didn’t work. Please try again."
                : "A thank-you gift for waiting with us."}
          </p>
          {claimed ? (
            <Link className={styles.cta} href="/">
              Back to home
            </Link>
          ) : (
            <button type="button" className={styles.cta} onClick={onClaim} disabled={disabled}>
              {state === "busy" ? "Claiming…" : isSignedIn ? "Claim my reward" : "Sign up and claim"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

// Shows the maintenance screen in place of the page until the timer ends.
export function MaintenanceGate({ title, poster, children }) {
  const left = useTimeLeft();
  if (left === 0) return children;
  return <MaintenanceScreen left={left} title={title} poster={poster} />;
}
