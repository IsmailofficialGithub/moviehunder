"use client";

import Link from "next/link";
import { useState } from "react";
import { claimReward, inviteLink, isAdFree } from "../lib/reward";
import { useRewards } from "./RewardProvider";
import FounderBadge from "./FounderBadge";
import styles from "../app/settings/settings.module.css";

const day = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export default function FounderSettings() {
  const { reward, isFounder, setReward, goldTheme, setGoldTheme } = useRewards();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  if (!isFounder && !reward?.canClaim) return null;

  async function onClaim() {
    setBusy(true);
    setNote("");
    try {
      setReward(await claimReward());
    } catch (e) {
      setNote(e.message || "That didn’t work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function onCopy() {
    const link = inviteLink(reward.invite.code);
    try {
      await navigator.clipboard.writeText(link);
      setNote("Invite link copied");
    } catch {
      setNote(link);
    }
  }

  const row = (label, hint, action) => (
    <div className={styles.row}>
      <div className={styles.rowText}>
        <p className={styles.rowLabel}>{label}</p>
        <p className={styles.rowHint}>{hint}</p>
      </div>
      {action}
    </div>
  );

  const invite = reward.invite;
  return (
    <section className={styles.group} aria-labelledby="settings-founder">
      <h2 id="settings-founder" className={styles.groupTitle}>
        Founding Member
      </h2>
      <div className={styles.panel}>
        {!isFounder ? (
          row(
            "Your thank-you gift",
            "Badge, exclusive avatars, gold theme, extra profiles and ad-free days",
            <button type="button" className={styles.rowAction} disabled={busy} onClick={onClaim}>
              {busy ? "Claiming…" : "Claim"}
            </button>
          )
        ) : (
          <>
            {row("Your badge", "Yours forever, shown in profiles and Watch Party", <FounderBadge />)}
            {row(
              "Ad-free",
              isAdFree(reward) ? `Until ${day(reward.adFreeUntil)}` : `Ended ${day(reward.adFreeUntil)}. Invite a friend for more days`
            )}
            {row(
              "Invite friends",
              `+${invite.daysEach} ad-free days for each new friend who verifies their email. ${invite.joined} of ${invite.max} joined${
                invite.waiting ? `, ${invite.waiting} still to verify` : ""
              }`,
              <button type="button" className={styles.rowAction} onClick={onCopy}>
                Copy link
              </button>
            )}
            {row(
              "Gold theme",
              "A gold look on this device",
              <button
                type="button"
                role="switch"
                aria-checked={goldTheme}
                aria-label="Gold theme"
                className={styles.rowAction}
                onClick={() => setGoldTheme(!goldTheme)}
              >
                {goldTheme ? "On" : "Off"}
              </button>
            )}
            {row(
              "Profiles and avatars",
              `${reward.extraProfiles} extra profiles and 6 exclusive avatars`,
              <Link href="/profiles" className={styles.rowLink}>
                Open
              </Link>
            )}
          </>
        )}
      </div>
      <p className={styles.rowHint} role="status" style={{ marginTop: 10, overflowWrap: "anywhere" }}>
        {note}
      </p>
    </section>
  );
}
