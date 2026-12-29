"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { isWinterOn, onSeasonChange } from "../lib/season";
import styles from "./Snowfall.module.css";

const SPRITE = 64;
const BURST = 280; // size of the canvas a click puff is drawn on

function sprite(draw) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SPRITE;
  const ctx = canvas.getContext("2d");
  ctx.translate(SPRITE / 2, SPRITE / 2);
  draw(ctx);
  return canvas;
}

/** A soft round flake, for snow that is too far away to have a shape. */
function softFlake() {
  return sprite((ctx) => {
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, SPRITE / 2);
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(0.45, "rgba(240,250,255,.85)");
    glow.addColorStop(1, "rgba(225,243,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(-SPRITE / 2, -SPRITE / 2, SPRITE, SPRITE);
  });
}

/** A six-armed crystal. `twigs` are [distance along the arm, length] pairs. */
function crystal(twigs) {
  return sprite((ctx) => {
    ctx.strokeStyle = "#f4fbff";
    ctx.lineCap = "round";
    ctx.lineWidth = 3.2;
    for (let arm = 0; arm < 6; arm++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -28);
      for (const [at, length] of twigs) {
        ctx.moveTo(-length * 0.8, -at - length * 0.6);
        ctx.lineTo(0, -at);
        ctx.lineTo(length * 0.8, -at - length * 0.6);
      }
      ctx.stroke();
      ctx.rotate(Math.PI / 3);
    }
  });
}

function makeFlake(width, height, crystals) {
  const depth = Math.random() ** 1.6; // 0 = far away, 1 = close
  const shaped = depth > 0.42;
  const size = shaped ? 8 + depth * 14 : 2.5 + depth * 7;
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    size,
    image: shaped ? 1 + Math.floor(Math.random() * crystals) : 0,
    speed: 22 + depth * 58,
    drift: 0.35 + depth,
    sway: 5 + depth * 16,
    phase: Math.random() * Math.PI * 2,
    angle: Math.random() * Math.PI,
    spin: (Math.random() - 0.5) * 0.9,
    alpha: 0.45 + depth * 0.5,
  };
}

const FRAME_MS = 32; // about 30 frames a second is plenty for falling snow
const SCROLL_REST_MS = 160;

/**
 * Snow behind the page. It holds still while the page scrolls, and on a device that
 * cannot keep up it thins out and then stops, so the page itself always comes first.
 * `burst` is the small canvas for click puffs; null on player pages.
 */
function startSnow(back, burst) {
  const images = [softFlake(), crystal([[11, 9], [19, 7]]), crystal([[15, 11]]), crystal([[8, 6], [15, 9], [22, 5]])];
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = window.matchMedia("(max-width: 800px)").matches;
  const light = phone || !burst || (navigator.hardwareConcurrency || 8) <= 4;
  const ctx = back.getContext("2d");
  const burstCtx = burst?.getContext("2d");
  let flakes = [];
  let puffs = []; // flakes thrown up by a click or tap
  let width = 0;
  let height = 0;
  let raf = 0;
  let last = 0; // last drawn frame
  let previous = 0; // last browser frame
  let scrolledAt = -SCROLL_REST_MS;
  let frames = 0;
  let slowFrames = 0;
  let slowRounds = 0;

  const paint = (target, f, x, alpha) => {
    target.save();
    target.globalAlpha = alpha;
    target.translate(x, f.y);
    if (f.image) target.rotate(f.angle);
    target.drawImage(images[f.image], -f.size / 2, -f.size / 2, f.size, f.size);
    target.restore();
  };

  const draw = () => {
    ctx.clearRect(0, 0, width, height);
    for (const f of flakes) paint(ctx, f, f.x + Math.sin(f.phase) * f.sway, f.alpha);
  };

  const resize = () => {
    // Phones fire resize whenever the address bar hides: keep the snow where it is.
    const sameWidth = window.innerWidth === width;
    width = window.innerWidth;
    height = window.innerHeight;
    back.width = width;
    back.height = height;
    if (!sameWidth) {
      const count = Math.min(light ? 60 : 130, Math.round((width * height) / 8000));
      flakes = Array.from({ length: count }, () => makeFlake(width, height, images.length - 1));
    }
    draw();
  };

  const drawPuffs = (dt) => {
    burstCtx.clearRect(0, 0, BURST, BURST);
    for (const p of puffs) {
      p.vy += 210 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      p.life -= dt / 1.1;
      if (p.life > 0) paint(burstCtx, p, p.x, p.life * 0.95);
    }
    puffs = puffs.filter((p) => p.life > 0);
    if (!puffs.length) burst.style.display = "none";
  };

  /** True once this device has proved too slow for moving snow. */
  const tooSlow = (gap) => {
    if (gap > 250) return false; // the tab was in the background, or a page was loading
    frames += 1;
    if (gap > 30) slowFrames += 1;
    if (frames < 90) return false;
    const slow = slowFrames > 45;
    frames = slowFrames = 0;
    slowRounds = slow ? slowRounds + 1 : 0;
    if (slowRounds === 1) flakes.length = Math.ceil(flakes.length / 2);
    return slowRounds >= 3;
  };

  const tick = (now) => {
    const gap = now - previous;
    previous = now;
    const resting = now - scrolledAt < SCROLL_REST_MS;
    if (!resting && tooSlow(gap)) {
      if (burst) burst.style.display = "none";
      window.removeEventListener("click", onPress);
      return; // the last flakes stay where they are
    }
    raf = requestAnimationFrame(tick);
    if (now - last < FRAME_MS - 4) return;
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (puffs.length) drawPuffs(dt);
    if (resting || document.fullscreenElement) return;
    const t = now / 1000;
    const wind = 16 + 22 * Math.sin(t / 7) + 14 * Math.sin(t / 2.9); // comes and goes in gusts
    for (const f of flakes) {
      f.y += f.speed * dt;
      f.x += wind * f.drift * dt;
      f.phase += dt * 0.8;
      f.angle += f.spin * dt;
      if (f.y > height + 20) {
        f.y = -20;
        f.x = Math.random() * width;
      }
      if (f.x > width + 30) f.x = -30;
      else if (f.x < -30) f.x = width + 30;
    }
    draw();
  };

  const onScroll = () => {
    scrolledAt = performance.now();
  };
  const onPress = (e) => {
    if (!e.detail) return; // a key press, which has no position
    burst.style.display = "block";
    burst.style.transform = `translate(${e.clientX - BURST / 2}px, ${e.clientY - BURST / 2}px)`;
    puffs = Array.from({ length: 12 }, (_, i) => {
      const angle = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
      const force = 40 + Math.random() * 70;
      return {
        x: BURST / 2,
        y: BURST / 2,
        vx: Math.cos(angle) * force,
        vy: Math.sin(angle) * force - 60,
        size: 7 + Math.random() * 10,
        image: 1 + (i % (images.length - 1)),
        angle,
        spin: (Math.random() - 0.5) * 6,
        life: 1,
      };
    });
  };

  resize();
  window.addEventListener("resize", resize);
  // Capture: scroll events do not bubble, and rows and panels scroll by themselves too.
  if (!still) {
    raf = requestAnimationFrame(tick);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    if (burst) window.addEventListener("click", onPress, { passive: true });
  }
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", resize);
    window.removeEventListener("scroll", onScroll, { capture: true });
    window.removeEventListener("click", onPress);
  };
}

/** Winter scenery on every page. Player pages keep it all behind the video, chat and controls. */
export default function Snowfall() {
  const backRef = useRef(null);
  const burstRef = useRef(null);
  const pathname = usePathname() || "";
  const winter = useSyncExternalStore(onSeasonChange, isWinterOn, () => false);
  const watching = pathname.startsWith("/play") || /^\/party\/[^/]+/.test(pathname);
  useEffect(
    () => (winter ? startSnow(backRef.current, watching ? null : burstRef.current) : undefined),
    [winter, watching]
  );

  if (!winter) return null;
  return (
    <div aria-hidden="true">
      <div className={styles.scene} />
      <canvas ref={backRef} className={styles.back} />
      {watching ? null : (
        <>
          <canvas ref={burstRef} width={BURST} height={BURST} className={styles.burst} />
          <div className={styles.frostLeft} />
          <div className={styles.frostRight} />
        </>
      )}
    </div>
  );
}
