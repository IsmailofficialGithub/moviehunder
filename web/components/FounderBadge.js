import { Crown } from "lucide-react";
import styles from "./Founder.module.css";

export default function FounderBadge({ compact = false }) {
  return (
    <span className={styles.badge} title="Founding Member">
      <Crown size={12} strokeWidth={2.4} aria-hidden />
      {compact ? <span className={styles.srOnly}>Founding Member</span> : "Founding Member"}
    </span>
  );
}
