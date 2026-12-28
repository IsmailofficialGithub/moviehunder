"use client";

import { ADS_CONFIG } from "../../lib/ads";
import { useAdLimiter } from "../../lib/adTracker";
import { useRewards } from "../RewardProvider";

export default function BannerAd468x60() {
  const shouldRender = useAdLimiter();
  const { showAds } = useRewards();
  if (!ADS_CONFIG.ENABLE_ADS || !showAds || !shouldRender) return null;

  return (
    <div className="ad-container banner-ad-468x60">
      <iframe
        title="Advertisement"
        width="468"
        height="60"
        loading="lazy"
        src={`${ADS_CONFIG.FRAME_URL}/banner`}
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      />
    </div>
  );
}
