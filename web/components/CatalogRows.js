"use client";

import { useState } from "react";
import Hero from "./Hero";
import ContinueWatchingRow from "./ContinueWatchingRow";
import TitleCard from "./TitleCard";
import TitleGrid from "./TitleGrid";
import RowScroller from "./RowScroller";
import LazyRow from "./LazyRow";
import styles from "./CatalogRows.module.css";

/** Fewer cards = fewer decoded images in memory */
const MAX_PER_ROW = 24;

export default function CatalogRows({ sections = [], showHero = true, afterHero = null }) {
  const [activeCategory, setActiveCategory] = useState("All");
  const usable = sections.filter((s) => s.movies?.length);
  if (!usable.length) {
    return <p className="status">No titles found.</p>;
  }

  const banner = usable.find((s) => s.section?.toLowerCase() === "banner");
  const rows = usable.filter((s) => s !== banner);
  const bannerItems =
    banner?.movies?.length
      ? banner.movies
      : rows[0]?.movies?.slice(0, 6) || [];

  const categories = ["All", ...rows.map((r) => r.section).filter(Boolean)];
  const visibleRows =
    activeCategory === "All"
      ? rows
      : rows.filter((r) => r.section === activeCategory);

  return (
    <div>
      {showHero && bannerItems.length ? <Hero items={bannerItems} /> : null}
      {afterHero}
      {showHero && categories.length > 2 ? (
        <nav className={styles.categoryBar} aria-label="Filter categories">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`${styles.categoryChip} ${
                activeCategory === cat ? styles.categoryChipActive : ""
              }`}
              onClick={() => setActiveCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </nav>
      ) : null}
      {activeCategory === "All" ? (
        <>
          <ContinueWatchingRow />
          {visibleRows.map((section, index) => (
            <section
              key={`${section.section || "row"}-${index}`}
              className={styles.row}
            >
              <div className="row-head">
                <h2>{section.section}</h2>
                <span>{section.count || section.movies.length} titles</span>
              </div>
              <LazyRow minHeight={300}>
                <RowScroller>
                  {section.movies.slice(0, MAX_PER_ROW).map((item, i) => (
                    <TitleCard
                      key={item.slug || item.id || `${item.name}-${i}`}
                      item={item}
                    />
                  ))}
                </RowScroller>
              </LazyRow>
            </section>
          ))}
        </>
      ) : (
        visibleRows.map((section) => (
          <TitleGrid
            key={section.section}
            title={section.section}
            movies={section.movies}
          />
        ))
      )}
    </div>
  );
}
