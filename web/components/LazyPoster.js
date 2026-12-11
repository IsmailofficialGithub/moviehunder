"use client";

import { useState } from "react";
import Image from "next/image";
import styles from "./LazyPoster.module.css";

// The CDN serves full-size posters (up to 2000x3000). Decoding hundreds of them made the home page
// scroll lag, so ask the CDN (Aliyun OSS) for a small WebP copy instead.
export function resizedPoster(src, width) {
  try {
    const u = new URL(src);
    if (!u.hostname.endsWith("aoneroom.com") || u.search) return src;
    u.search = `?x-oss-process=image/resize,w_${width}/format,webp`;
    return u.toString();
  } catch {
    return src;
  }
}

// Native Next.js image optimization with automatic WebP/AVIF generation and CDN caching.
// Falls back gracefully to native img tag if remote proxy fails.
export default function LazyPoster({
  src,
  alt = "",
  width,
  height,
  className,
  priority = false,
  sizes = "(max-width: 640px) 140px, 200px",
  resizeWidth = 400,
}) {
  const [loaded, setLoaded] = useState(false);
  const [useFallback, setUseFallback] = useState(false);

  if (!src) {
    return <div className={`${styles.shell} ${className || ""}`} />;
  }

  const hasExplicitDimensions = Boolean(width && height);
  const smallSrc = resizedPoster(src, resizeWidth);

  return (
    <div
      className={`${styles.shell} ${className || ""}`}
      style={{
        width: typeof width === "number" ? `${width}px` : width,
        height: typeof height === "number" ? `${height}px` : height,
      }}
    >
      {!useFallback ? (
        hasExplicitDimensions ? (
          <Image
            src={smallSrc}
            alt={alt}
            width={Number(width)}
            height={Number(height)}
            priority={priority}
            quality={70}
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => setUseFallback(true)}
            className={`${styles.img} ${loaded ? styles.loaded : ""}`}
          />
        ) : (
          <Image
            src={smallSrc}
            alt={alt}
            fill
            sizes={sizes}
            priority={priority}
            quality={70}
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => setUseFallback(true)}
            className={`${styles.img} ${loaded ? styles.loaded : ""}`}
          />
        )
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(true)}
          className={`${styles.img} ${loaded ? styles.loaded : ""}`}
        />
      )}
    </div>
  );
}
