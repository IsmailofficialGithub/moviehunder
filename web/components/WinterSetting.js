"use client";

import { useSyncExternalStore } from "react";
import { isWinterMonth, isWinterOn, onSeasonChange, setWinter } from "../lib/season";
import styles from "../app/settings/settings.module.css";

const inSeason = () => isWinterMonth();
const never = () => false;

export default function WinterSetting() {
  const winter = useSyncExternalStore(onSeasonChange, isWinterOn, never);
  const available = useSyncExternalStore(onSeasonChange, inSeason, never);
  if (!available) return null;
  return (
    <div className={styles.row}>
      <div className={styles.rowText}>
        <p className={styles.rowLabel}>Winter theme</p>
        <p className={styles.rowHint}>Snow and icy colours on this device, until the end of February</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={winter}
        aria-label="Winter theme"
        className={styles.rowAction}
        onClick={() => setWinter(!winter)}
      >
        {winter ? "On" : "Off"}
      </button>
    </div>
  );
}
