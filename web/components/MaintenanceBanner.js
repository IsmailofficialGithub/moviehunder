"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, Gift } from "lucide-react";
import { useAuth } from "./AuthProvider";
import { getStoredSession, refreshSession } from "../lib/auth";
import styles from "./MaintenanceBanner.module.css";

// Fixed end time, so every visitor sees the same countdown. The notice removes itself after it.
const ENDS_AT = Date.UTC(2026, 11, 31, 10, 0, 0);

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

function formatLeft(ms) {
  const s = Math.floor(ms / 1000);
  const two = (n) => String(n).padStart(2, "0");
  return `${Math.floor(s / 86400)}d ${two(Math.floor(s / 3600) % 24)}h ${two(Math.floor(s / 60) % 60)}m ${two(s % 60)}s`;
}

export default function MaintenanceBanner({ inset = false }) {
  const { isSignedIn, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [left, setLeft] = useState(null);
  const [state, setState] = useState("idle"); // idle | busy | claimed | error
  const started = useRef(false);

  useEffect(() => {
    const tick = () => setLeft(ENDS_AT - Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  const claim = useCallback(async () => {
    setState("busy");
    try {
      await rewardRequest("POST");
      setState("claimed");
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
      .then((d) => d.claimed && setState("claimed"))
      .catch(() => {});
  }, [loading, isSignedIn, claim]);

  if (left !== null && left <= 0) return null;

  const onClick = () => {
    if (isSignedIn) claim();
    else router.push(`/signup?redirect=${encodeURIComponent(`${pathname}?claim=1`)}`);
  };

  return (
    <section className={`${styles.notice} ${inset ? styles.inset : ""}`} aria-label="Maintenance notice">
      <Gift size={20} className={styles.icon} aria-hidden />
      <div className={styles.text}>
        <p className={styles.title}>
          We&rsquo;re under maintenance. Something great is coming in{" "}
          <span className={styles.time}>{left === null ? "3 days" : formatLeft(left)}</span>
        </p>
        <p className={styles.sub} role="status">
          {state === "claimed"
            ? "Your reward card is saved to your account. Thanks for your trust!"
            : state === "error"
              ? "That didn’t work. Please try again."
              : "Thanks for waiting. Sign up and claim your reward card."}
        </p>
      </div>
      {state === "claimed" ? (
        <span className={styles.done}>
          <Check size={16} aria-hidden /> Claimed
        </span>
      ) : (
        <button type="button" className={styles.btn} onClick={onClick} disabled={loading || state === "busy"}>
          {state === "busy" ? "Claiming…" : "Claim reward"}
        </button>
      )}
    </section>
  );
}
