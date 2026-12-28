"use client";
import { useState, useEffect } from "react";
import styles from "./MaintenanceBanner.module.css";

const MAINTENANCE_END = Date.now() + 3 * 24 * 60 * 60 * 1000; // 3 days from now

export default function MaintenanceBanner() {
  const [timeLeft, setTimeLeft] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [email, setEmail] = useState("");
  const [claimed, setClaimed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const updateTimer = () => {
      const now = Date.now();
      const diff = MAINTENANCE_END - now;
      if (diff <= 0) {
        setTimeLeft(null);
        return;
      }
      const days = Math.floor(diff / (24 * 60 * 60 * 1000));
      const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
      const mins = Math.floor((diff % (60 * 60 * 1000)) / (60 * 1000));
      setTimeLeft(`${days}d ${hours}h ${mins}m`);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 60000);
    return () => clearInterval(interval);
  }, []);

  const handleClaim = async () => {
    if (!email) return;
    setLoading(true);
    try {
      await fetch("/api/reward/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      setClaimed(true);
      localStorage.setItem("reward_claimed", "true");
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (localStorage.getItem("reward_claimed")) setClaimed(true);
  }, []);

  if (!timeLeft) return null;

  return (
    <>
      <div className={styles.banner}>
        <span>⏱️ We're under maintenance. </span>
        <strong>{timeLeft}</strong>
        <button onClick={() => setShowModal(true)} className={styles.claimBtn}>
          Claim Reward
        </button>
      </div>

      {showModal && (
        <div className={styles.modal} onClick={() => !claimed && setShowModal(false)}>
          <div className={styles.content} onClick={(e) => e.stopPropagation()}>
            <h2>🎁 Claim Your Reward</h2>
            <p>Thank you for your trust. We're back in {timeLeft}.</p>
            {!claimed ? (
              <>
                <input
                  type="email"
                  placeholder="Your email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={styles.input}
                />
                <button onClick={handleClaim} disabled={!email || loading} className={styles.btn}>
                  {loading ? "Claiming..." : "Claim Reward"}
                </button>
              </>
            ) : (
              <p className={styles.success}>✓ Reward claimed! Check your email soon.</p>
            )}
            <button onClick={() => setShowModal(false)} className={styles.close}>
              ✕
            </button>
          </div>
        </div>
      )}
    </>
  );
}
