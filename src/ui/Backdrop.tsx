// Illustrated night-outpost backdrop for the menus, with a slow light sweep.

import { useEffect, useRef } from "react";

export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const start = performance.now();
    const stars = Array.from({ length: 90 }, (_, i) => ({
      x: ((i * 517) % 1000) / 1000,
      y: ((i * 331) % 620) / 1000,
      r: 0.6 + ((i * 13) % 10) / 10,
    }));

    const resize = (): void => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    const frame = (now: number): void => {
      const t = (now - start) / 1000;
      const w = canvas.width;
      const h = canvas.height;

      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#0A1220");
      sky.addColorStop(0.55, "#132033");
      sky.addColorStop(1, "#0B0E13");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      for (const s of stars) {
        ctx.fillStyle = `rgba(241,238,230,${0.35 + 0.35 * Math.sin(t * 1.4 + s.x * 40)})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h * 0.6, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Distant ridge.
      ctx.fillStyle = "#101A28";
      ctx.beginPath();
      ctx.moveTo(0, h * 0.62);
      for (let x = 0; x <= w; x += 40) {
        ctx.lineTo(x, h * 0.62 - Math.sin(x * 0.006) * 26 - Math.cos(x * 0.017) * 12);
      }
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();

      // Outpost silhouettes: bunker, watchtower, sandbags, tank.
      const base = h * 0.72;
      ctx.fillStyle = "#0D1420";
      ctx.fillRect(w * 0.08, base - 70, 240, 70);
      ctx.fillRect(w * 0.08 + 40, base - 120, 160, 50);
      ctx.fillRect(w * 0.74, base - 190, 22, 190);
      ctx.fillRect(w * 0.74 - 50, base - 210, 122, 44);
      ctx.fillRect(w * 0.82, base - 60, 210, 60);
      ctx.beginPath();
      ctx.arc(w * 0.82 + 60, base - 60, 46, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(w * 0.82 + 100, base - 78, 150, 16);
      for (let i = 0; i < 9; i++) {
        ctx.beginPath();
        ctx.roundRect(w * 0.3 + i * 54, base - 26, 50, 26, 12);
        ctx.fill();
      }

      // Warm windows.
      ctx.fillStyle = "rgba(242,163,58,0.75)";
      ctx.fillRect(w * 0.08 + 70, base - 100, 26, 20);
      ctx.fillRect(w * 0.08 + 150, base - 100, 26, 20);
      ctx.fillRect(w * 0.74 - 22, base - 198, 24, 18);

      // Ground.
      const ground = ctx.createLinearGradient(0, base, 0, h);
      ground.addColorStop(0, "#151C26");
      ground.addColorStop(1, "#0B0E13");
      ctx.fillStyle = ground;
      ctx.fillRect(0, base, w, h - base);

      // Slow light sweep from the watchtower.
      const sweep = Math.sin(t * 0.35) * 0.55;
      const tx = w * 0.74 + 11;
      const ty = base - 190;
      const len = Math.max(w, h) * 0.9;
      const beam = ctx.createRadialGradient(tx, ty, 8, tx, ty, len);
      beam.addColorStop(0, "rgba(255,226,160,0.42)");
      beam.addColorStop(1, "rgba(255,226,160,0)");
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.arc(tx, ty, len, Math.PI / 2 - 0.2 + sweep, Math.PI / 2 + 0.2 + sweep);
      ctx.closePath();
      ctx.fill();

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden />;
}
