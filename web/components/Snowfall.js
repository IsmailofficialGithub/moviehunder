"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { isWinterOn, onSeasonChange } from "../lib/season";

const FRAME_MS = 1000 / 30;

/** Snow behind the page content: it shows between posters, never over them or over a video. */
export default function Snowfall() {
  const canvasRef = useRef(null);
  const pathname = usePathname() || "";
  const winter = useSyncExternalStore(onSeasonChange, isWinterOn, () => false);
  const watching = pathname.startsWith("/play") || /^\/party\/[^/]+/.test(pathname);
  const show = winter && !watching;

  useEffect(() => {
    if (!show) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let flakes = [];
    let width = 0;
    let height = 0;
    let raf = 0;
    let last = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        ctx.globalAlpha = f.alpha;
        ctx.beginPath();
        ctx.arc(f.x + Math.sin(f.phase) * f.sway, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const resize = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * scale;
      canvas.height = height * scale;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.fillStyle = "#e6f5ff";
      const count = Math.min(90, Math.round((width * height) / 11000));
      flakes = Array.from({ length: count }, () => {
        const near = Math.random() ** 2; // most flakes are small and far away
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          r: 0.8 + near * 2.4,
          speed: 14 + near * 34,
          sway: 6 + near * 16,
          phase: Math.random() * Math.PI * 2,
          alpha: 0.25 + near * 0.5,
        };
      });
      draw();
    };

    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (now - last < FRAME_MS) return;
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      for (const f of flakes) {
        f.y += f.speed * dt;
        f.phase += dt * 0.7;
        if (f.y > height + 4) {
          f.y = -4;
          f.x = Math.random() * width;
        }
      }
      draw();
    };

    resize();
    window.addEventListener("resize", resize);
    if (!still) raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [show]);

  if (!show) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: -1, pointerEvents: "none" }}
    />
  );
}
