import { MaintenanceStrip } from "../components/Maintenance";
import CatalogRows from "../components/CatalogRows";
import EmptyState from "../components/EmptyState";
import { getHome } from "../lib/api";
import { getPrimaryHomeSections } from "../lib/primaryCatalog";
import BannerAd468x60 from "../components/ads/BannerAd468x60";
import NativeBannerAd from "../components/ads/NativeBannerAd";
import HomeSeoSection from "../components/HomeSeoSection";

export const revalidate = 3600;

export const metadata = {
  title: "Offstream — Watch Free Movies and TV Shows Online",
  description:
    "Stream thousands of free movies and TV shows online in HD on Offstream. Free Hollywood, Bollywood, and trending series.",
  alternates: {
    canonical: "https://offstream.co",
  },
  openGraph: {
    title: "Offstream — Watch Free Movies and TV Shows Online",
    description:
      "Watch free movies and TV shows online on Offstream - offstream.co. Stream thousands of free full movies in HD.",
    url: "https://offstream.co",
    siteName: "Offstream",
    type: "website",
  },
};

export default async function HomePage() {
  try {
    const data = (await getPrimaryHomeSections()) || (await getHome());
    return (
      <main className="page">
        <CatalogRows sections={data.sections || []} showHero afterHero={<MaintenanceStrip />} />
        <BannerAd468x60 />
        <HomeSeoSection />
        <NativeBannerAd />
      </main>
    );
  } catch {
    return (
      <main className="page">
        <EmptyState
          title="No items found"
          hint="Catalog isn’t available right now. Try again in a moment."
        />
        <HomeSeoSection />
      </main>
    );
  }
}
