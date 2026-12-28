import { Suspense } from "react";
import { preconnect } from "react-dom";
import PlayClient from "./PlayClient";
import { getPlayRelayBase } from "../../lib/config";

export const metadata = {
  title: "Play · Offstream",
  robots: {
    index: false,
    follow: false,
  },
};

export default function PlayPage() {
  // Open the connection to the video proxy while the player still asks for the link.
  try {
    const relay = new URL(getPlayRelayBase());
    if (relay.protocol === "https:") preconnect(relay.origin);
  } catch {}
  return (
    <Suspense fallback={<main style={{ padding: 24 }}>Loading player…</main>}>
      <PlayClient />
    </Suspense>
  );
}
