"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "./AuthProvider";
import {
  fetchReward,
  isAdFree,
  loadCachedReward,
  loadGoldTheme,
  redeemRememberedInvite,
  rememberInvite,
  saveCachedReward,
  saveGoldTheme,
} from "../lib/reward";

const RewardContext = createContext(null);

export function RewardProvider({ children }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const userId = user?.id || null;
  const [reward, setRewardState] = useState(null);
  const [ready, setReady] = useState(false); // true once we know whether this visitor is ad-free
  const [gold, setGold] = useState(false);

  const setReward = useCallback(
    (next) => {
      setRewardState(next);
      saveCachedReward(next ? { ...next, userId } : null);
    },
    [userId]
  );

  const refreshReward = useCallback(async () => {
    const next = await fetchReward();
    // A claim can finish while this older answer is still on its way.
    if (!next.claimed && loadCachedReward()?.userId === userId && loadCachedReward()?.claimed) return;
    setReward(next);
  }, [setReward, userId]);

  useEffect(() => {
    if (pathname === "/signup") rememberInvite(window.location.search);
  }, [pathname]);

  useEffect(() => {
    if (loading) return;
    if (!userId) {
      setRewardState(null);
      setReady(true);
      return;
    }
    const cached = loadCachedReward();
    if (cached?.userId === userId) {
      setRewardState(cached);
      setReady(true);
    } else {
      setRewardState(null);
      setReady(false);
    }
    setGold(loadGoldTheme());
    redeemRememberedInvite();
    refreshReward()
      .catch(() => {})
      .finally(() => setReady(true));
  }, [loading, userId, refreshReward]);

  const isFounder = Boolean(reward?.claimed);
  const goldOn = isFounder && gold;
  useEffect(() => {
    if (goldOn) document.documentElement.dataset.theme = "gold";
    else delete document.documentElement.dataset.theme;
  }, [goldOn]);

  const value = useMemo(
    () => ({
      reward,
      isFounder,
      refreshReward,
      setReward,
      showAds: ready && !isAdFree(reward),
      goldTheme: goldOn,
      setGoldTheme: (on) => {
        saveGoldTheme(on);
        setGold(on);
      },
    }),
    [reward, isFounder, refreshReward, setReward, ready, goldOn]
  );

  return <RewardContext.Provider value={value}>{children}</RewardContext.Provider>;
}

export function useRewards() {
  const ctx = useContext(RewardContext);
  if (!ctx) throw new Error("useRewards must be used within RewardProvider");
  return ctx;
}
