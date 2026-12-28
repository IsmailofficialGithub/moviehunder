"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { isWinterOn, onSeasonChange } from "../lib/season";
import styles from "./Snowfall.module.css";

const SPRITE = 64;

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

function makeFlake(front, width, height, crystals) {
  const depth = Math.random() ** 1.6; // 0 = far away, 1 = close
  const shaped = front || depth > 0.42;
  const size = front ? 14 + depth * 16 : shaped ? 7 + depth * 13 : 2.5 + depth * 7;
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    size,
    image: shaped ? 1 + Math.floor(Math.random() * crystals) : 0,
    speed: front ? 60 + depth * 55 : 22 + depth * 58,
    drift: 0.35 + depth,
    sway: 5 + depth * 16,
    phase: Math.random() * Math.PI * 2,
    angle: Math.random() * Math.PI,
    spin: (Math.random() - 0.5) * 0.9,
    alpha: front ? 0.22 + depth * 0.2 : 0.45 + depth * 0.5,
  };
}

/** `front` is null on player pages: nothing may fall over a video there. */
function startSnow(back, front) {
  const images = [softFlake(), crystal([[11, 9], [19, 7]]), crystal([[15, 11]]), crystal([[8, 6], [15, 9], [22, 5]])];
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = window.matchMedia("(max-width: 800px)").matches;
  const light = phone || (navigator.hardwareConcurrency || 8) <= 4; // fewer flakes on slower devices
  const watching = !front;
  const frameMs = watching || phone ? 32 : 15; // half the frames beside a video and on phones
  const layers = [
    { canvas: back, front: false, area: phone ? 6500 : light || watching ? 9000 : 5200, max: watching ? 110 : 230 },
    { canvas: front, front: true, area: light ? 220000 : 130000, max: 8 },
  ]
    .filter((layer) => layer.canvas)
    .map((layer) => ({ ...layer, ctx: layer.canvas.getContext("2d"), flakes: [] }));
  let puffs = []; // flakes thrown up by a click or tap
  let scrolled = 0; // pixels scrolled since the last frame
  let width = 0;
  let height = 0;
  let raf = 0;
  let last = 0;

  const draw = () => {
    for (const { ctx, flakes } of layers) {
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        ctx.save();
        ctx.globalAlpha = f.alpha;
        ctx.translate(f.x + Math.sin(f.phase) * f.sway, f.y);
        if (f.image) ctx.rotate(f.angle);
        ctx.drawImage(images[f.image], -f.size / 2, -f.size / 2, f.size, f.size);
        ctx.restore();
      }
    }
    if (watching) return;
    const { ctx } = layers[layers.length - 1];
    for (const p of puffs) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life) * 0.95;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.drawImage(images[p.image], -p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
  };

  const resize = () => {
    // Phones fire resize whenever the address bar hides: keep the snow where it is.
    const sameWidth = window.innerWidth === width;
    const scale = Math.min(window.devicePixelRatio || 1, phone ? 1 : 1.5);
    width = window.innerWidth;
    height = window.innerHeight;
    for (const layer of layers) {
      layer.canvas.width = width * scale;
      layer.canvas.height = height * scale;
      layer.ctx.setTransform(scale, 0, 0, scale, 0, 0);
      if (sameWidth) continue;
      const count = Math.min(layer.max, Math.round((width * height) / layer.area));
      layer.flakes = Array.from({ length: count }, () => makeFlake(layer.front, width, height, images.length - 1));
    }
    draw();
  };

  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (now - last < frameMs) return;
    if (document.fullscreenElement) return; // nobody can see the snow
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const t = now / 1000;
    const wind = 16 + 22 * Math.sin(t / 7) + 14 * Math.sin(t / 2.9); // comes and goes in gusts
    // Scrolling stirs the snow: near flakes move further than far ones.
    const stir = Math.max(-160, Math.min(160, scrolled));
    scrolled = 0;
    puffs = puffs.filter((p) => p.life > 0);
    for (const p of puffs) {
      p.vy += 210 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      p.life -= dt / 1.1;
    }
    for (const { flakes } of layers) {
      for (const f of flakes) {
        f.y += f.speed * dt - stir * 0.3 * f.drift;
        if (f.y < -40) f.y += height + 60;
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
    }
    draw();
  };

  const scroller = document.querySelector(".appMain");
  let scrollTop = scroller?.scrollTop || 0;
  const onScroll = () => {
    scrolled += scroller.scrollTop - scrollTop;
    scrollTop = scroller.scrollTop;
  };
  const onPress = (e) => {
    if (puffs.length > 60) return;
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
      const force = 50 + Math.random() * 110;
      puffs.push({
        x: e.clientX,
        y: e.clientY,
        vx: Math.cos(angle) * force,
        vy: Math.sin(angle) * force - 60,
        size: 7 + Math.random() * 10,
        image: 1 + (i % (images.length - 1)),
        angle,
        spin: (Math.random() - 0.5) * 6,
        life: 1,
      });
    }
  };

  resize();
  window.addEventListener("resize", resize);
  if (!still) {
    raf = requestAnimationFrame(tick);
    scroller?.addEventListener("scroll", onScroll, { passive: true });
    if (!watching) window.addEventListener("pointerdown", onPress, { passive: true });
  }
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", resize);
    scroller?.removeEventListener("scroll", onScroll);
    window.removeEventListener("pointerdown", onPress);
  };
}

/** Winter scenery on every page. Player pages keep it all behind the video, chat and controls. */
export default function Snowfall() {
  const backRef = useRef(null);
  const frontRef = useRef(null);
  const pathname = usePathname() || "";
  const winter = useSyncExternalStore(onSeasonChange, isWinterOn, () => false);
  const watching = pathname.startsWith("/play") || /^\/party\/[^/]+/.test(pathname);
  useEffect(
    () => (winter ? startSnow(backRef.current, watching ? null : frontRef.current) : undefined),
    [winter, watching]
  );

  if (!winter) return null;
  return (
    <div aria-hidden="true">
      <div className={styles.aurora} />
      <div className={styles.star} />
      <div className={styles.scene} />
      <div className={styles.mist} />
      <canvas ref={backRef} className={styles.back} />
      {watching ? null : (
        <>
          <canvas ref={frontRef} className={styles.front} />
          <div className={styles.frostLeft} />
          <div className={styles.frostRight} />
        </>
      )}
    </div>
  );
}
