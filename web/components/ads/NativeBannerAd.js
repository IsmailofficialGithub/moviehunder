"use client";

import { ADS_CONFIG } from "../../lib/ads";
import { useAdLimiter } from "../../lib/adTracker";
import { useRewards } from "../RewardProvider";

export default function NativeBannerAd() {
  const shouldRender = useAdLimiter();
  const { showAds } = useRewards();
  if (!ADS_CONFIG.ENABLE_ADS || !showAds || !shouldRender) return null;

  return (
    <div className="ad-container native-banner-ad">
      <iframe
        title="Advertisement"
        width="100%"
        height="250"
        loading="lazy"
        src={`${ADS_CONFIG.FRAME_URL}/native`}
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      />
    </div>
  );
}
