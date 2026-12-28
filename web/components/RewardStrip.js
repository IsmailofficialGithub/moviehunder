"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, Gift } from "lucide-react";
import { useAuth } from "./AuthProvider";
import { useRewards } from "./RewardProvider";
import { claimReward } from "../lib/reward";
import styles from "./RewardStrip.module.css";

// The gift is for accounts created before this moment. Same as REOPEN_AT in server/src/rewards.js.
const JOIN_BEFORE = Date.UTC(2026, 11, 31, 10, 0, 0);

function useReward() {
  const { user, isSignedIn, loading } = useAuth();
  const { reward, setReward } = useRewards();
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState("idle"); // idle | busy | error
  const [fresh, setFresh] = useState(false); // claimed just now, so play the reveal
  const [joinOpen, setJoinOpen] = useState(true);
  const started = useRef(false);

  useEffect(() => setJoinOpen(Date.now() < JOIN_BEFORE), []);

  const claim = useCallback(async () => {
    setState("busy");
    try {
      setReward(await claimReward());
      setFresh(true);
      setState("idle");
      // A reload must not claim and celebrate again.
      const url = new URL(window.location.href);
      if (url.searchParams.has("claim")) {
        url.searchParams.delete("claim");
        window.history.replaceState(window.history.state, "", url);
      }
    } catch {
      setState("error");
    }
  }, [setReward]);

  // Signed in: finish the claim if they just came back from sign-up.
  useEffect(() => {
    if (loading || !isSignedIn || started.current) return;
    started.current = true;
    if (new URLSearchParams(window.location.search).get("claim") === "1") {
      claim();
    }
  }, [loading, isSignedIn, claim]);

  const onClaim = () => {
    if (isSignedIn) return claim();
    const q = new URLSearchParams(window.location.search);
    q.set("claim", "1");
    router.push(`/signup?redirect=${encodeURIComponent(`${pathname}?${q}`)}`);
  };

  const owner = user?.display_name || user?.email || "";
  return {
    state: reward?.claimed ? "claimed" : state,
    fresh,
    claimedAt: reward?.claimedAt,
    owner,
    onClaim,
    // Guests can still join in time; members see it if they have the gift or can take it.
    available: isSignedIn ? Boolean(reward?.claimed || reward?.canClaim) : joinOpen,
    disabled: loading || state === "busy",
  };
}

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

function RewardCard({ claimed, fresh, owner, claimedAt }) {
  const date = claimedAt
    ? new Date(claimedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "";
  return (
    <div className={styles.stage}>
      <div
        className={`${styles.card} ${claimed ? styles.flipped : ""} ${fresh ? styles.fresh : ""}`}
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
          <p className={styles.cardName}>Founding Member</p>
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

function GiftList() {
  return (
    <ul className={styles.giftList}>
      {["Founding Member badge, forever", "Exclusive avatars and gold theme", "2 extra profiles", "30 days ad-free, +7 for each friend you invite"].map(
        (text) => (
          <li key={text}>
            <Check size={15} strokeWidth={2.6} aria-hidden /> {text}
          </li>
        )
      )}
    </ul>
  );
}

// Slim line for the home page. Claiming here opens the card in a dialog.
export default function RewardStrip() {
  const { state, fresh, claimedAt, owner, onClaim, available, disabled } = useReward();
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);

  const show = useCallback(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    setOpen(true);
  }, []);
  useEffect(() => {
    if (fresh) show();
  }, [fresh, show]);

  if (!available) return null;

  return (
    <section className={styles.strip} aria-label="Founding Member gift">
      <p className={styles.stripText}>
        <strong>Founding Member gift</strong>
        <span className={styles.stripNote}>Badge, gold theme and 30 days ad-free</span>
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
            <GiftList />
            <button type="button" className={styles.cta} onClick={() => dialog.current?.close()}>
              Done
            </button>
          </div>
        ) : null}
      </dialog>
    </section>
  );
}
