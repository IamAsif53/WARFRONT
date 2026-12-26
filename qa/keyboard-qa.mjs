// Mouse-free gate: no mouse capture at any point. Every action below uses a
// keyboard key, and audio is measured on the real bus.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "qa-shots", "keyboard");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.IRONLINE_URL ?? "http://127.0.0.1:5180/";
const results = [];
const errors = [];

function record(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});

const state = (fn, arg) => page.evaluate(fn, arg);
const shot = (name) => page.screenshot({ path: join(OUT, `${name}.png`) });
/** Poll the real master bus while an action runs, so a short sound is not missed. */
const peakDuring = (ms) =>
  page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const end = performance.now() + ms;
        let peak = 0;
        const poll = () => {
          peak = Math.max(peak, window.__ironlineSound.peakLevel());
          if (performance.now() < end) requestAnimationFrame(poll);
          else resolve(peak);
        };
        poll();
      }),
    ms,
  );

await page.goto(`${BASE}?qa=1`, { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByText("LEVEL 1", { exact: true }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });

// Freeze the match so the checks are deterministic, then opt into mouse-free play.
await state(() => {
  window.__ironline.world.held = true;
});
record("the match offers a mouse-free start", await page.getByRole("button", { name: "PLAY WITHOUT A MOUSE" }).isVisible());
await page.getByRole("button", { name: "PLAY WITHOUT A MOUSE" }).click();
await page.waitForFunction(() => window.__ironline.world.held === false, null, { timeout: 5000 });
record("mouse-free mode starts the match without pointer lock", (await state(() => document.pointerLockElement)) === null);

// The on-screen control deck is gone for good.
const deck = await state(() => ({
  deck: document.querySelectorAll(".hud-deck, .hud-look, [data-testid='control-deck']").length,
  buttons: document.querySelectorAll(".hud-deck-button, .hud-look button").length,
}));
record("the on-screen control deck and look arrows are removed", deck.deck === 0 && deck.buttons === 0, JSON.stringify(deck));

// Keep the match quiet while the input checks run.
await state(() => {
  const w = window.__ironline.world;
  w.player.invuln = 999;
  for (const e of w.enemies) e.grenadeCooldown = 999;
});

// V fires and makes real sound.
const before = await state(() => ({ ammo: window.__ironline.world.ammo[0], shots: window.__ironline.world.shots }));
await page.keyboard.down("KeyV");
const fired = await peakDuring(300);
await page.keyboard.up("KeyV");
await page.waitForTimeout(150);
const after = await state(() => ({ ammo: window.__ironline.world.ammo[0], shots: window.__ironline.world.shots }));
record("V shoots without a mouse", after.shots === before.shots + 1 && after.ammo === before.ammo - 1, JSON.stringify({ before, after }));
record("the shot is audible on the master bus", fired > 0.02, `peak ${fired.toFixed(3)}`);

// Holding V keeps an automatic gun firing.
await page.keyboard.press("Digit2");
await page.waitForFunction(() => window.__ironline.world.slot === 2 && window.__ironline.world.switchTimer === 0, null, { timeout: 5000 }).catch(() => {});
const auto0 = await state(() => window.__ironline.world.shots);
await page.keyboard.down("KeyV");
await page.waitForTimeout(700);
const auto1 = await state(() => window.__ironline.world.shots);
await page.keyboard.up("KeyV");
record("holding V keeps an automatic gun firing", auto1 - auto0 >= 3, `shots ${auto0} -> ${auto1}`);

// R does not reload.
await page.keyboard.press("Digit1");
await page.waitForFunction(() => window.__ironline.world.slot === 1 && window.__ironline.world.switchTimer === 0, null, { timeout: 5000 }).catch(() => {});
await state(() => {
  const w = window.__ironline.world;
  w.reloading = 0;
  w.ammo[0] = 7;
});
await page.keyboard.press("KeyR");
await page.waitForTimeout(300);
const afterR = await state(() => ({ reloading: window.__ironline.world.reloading, ammo: window.__ironline.world.ammo[0] }));
record("R does not reload", afterR.reloading === 0 && afterR.ammo === 7, JSON.stringify(afterR));

// An empty magazine reloads by itself.
await state(() => {
  window.__ironline.world.ammo[0] = 0;
});
await page.waitForFunction(() => window.__ironline.world.reloading > 0, null, { timeout: 3000 }).catch(() => {});
const autoReloading = await state(() => window.__ironline.world.reloading > 0);
await page.waitForFunction(() => window.__ironline.world.reloading === 0, null, { timeout: 8000 }).catch(() => {});
const reloaded = await state(() => window.__ironline.world.ammo[0]);
record("an empty magazine reloads automatically", autoReloading && reloaded === 12, `ammo ${reloaded}`);

// Frag grenade: hold to cook, release to throw.
const fragsBefore = await state(() => window.__ironline.world.frags);
const liveBefore = await state(() => window.__ironline.world.projectiles.filter((p) => p.kind === "frag" && p.fromPlayer).length);
await page.keyboard.down("KeyL");
await page.waitForTimeout(350);
const cooking = await state(() => window.__ironline.world.fragCooking);
await page.keyboard.up("KeyL");
await page.waitForTimeout(600);
const frag = await state(() => ({ frags: window.__ironline.world.frags, live: window.__ironline.world.projectiles.filter((p) => p.kind === "frag" && p.fromPlayer).length }));
record("L cooks a frag, then throws it on release", cooking > 0 && frag.frags === fragsBefore - 1 && frag.live === liveBefore + 1, JSON.stringify({ cooking, fragsBefore, liveBefore, frag }));

// C4: Q throws, Q again detonates.
const c4Before = await state(() => window.__ironline.world.c4);
await page.keyboard.press("KeyQ");
await page.waitForFunction(() => window.__ironline.world.charges.length === 1, null, { timeout: 5000 }).catch(() => {});
const placed = await state(() => ({ c4: window.__ironline.world.c4, charges: window.__ironline.world.charges.length }));
record("Q throws a C4 charge", placed.c4 === c4Before - 1 && placed.charges === 1, JSON.stringify(placed));
await page.keyboard.press("KeyQ");
await page.waitForTimeout(200);
record("pressing Q again detonates it", (await state(() => window.__ironline.world.charges.length)) === 0);

// Slot 7 is Bombs.
await page.keyboard.press("Digit7");
await page.waitForFunction(() => window.__ironline.world.boom === true, null, { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(500);
const slot7 = await state(() => ({
  boom: window.__ironline.world.boom,
  strip: Array.from(document.querySelectorAll(".hud-slot-name")).map((n) => n.textContent),
  ammoName: document.querySelector(".hud-ammo-name")?.textContent,
  ammoCount: document.querySelector(".hud-ammo-count")?.textContent,
  viewmodel: window.__ironline.renderer.boom.root.visible,
}));
record("slot 7 reads Bombs", slot7.boom && slot7.strip.includes("Bombs") && slot7.ammoName === "BOMBS" && Number(slot7.ammoCount) === 5, JSON.stringify(slot7));
record("selecting 7 shows the bomb in hand", slot7.viewmodel === true);
const sparkSamples = [];
for (let i = 0; i < 6; i++) {
  sparkSamples.push(await state(() => window.__ironline.renderer.boom.spark.opacity));
  await page.waitForTimeout(70);
}
record("the fuse spark flickers every frame", new Set(sparkSamples.map((v) => v.toFixed(3))).size > 1, sparkSamples.map((v) => v.toFixed(3)).join(" "));
await shot("01-bombs");

// Stage a deterministic throw at the marked point with enemies around it.
const staged = await state(() => {
  const w = window.__ironline.world;
  const p = w.player;
  w.enemies.length = 0;
  p.invuln = 999;
  p.sprinting = false;
  const eye = w.eye();
  // Turn to the most open direction so the crosshair marks open ground a good
  // way off and the bomb has room for a real upward arc.
  let bestYaw = p.yaw;
  let bestDist = 0;
  for (let i = 0; i < 24; i++) {
    p.yaw = (i / 24) * Math.PI * 2;
    p.pitch = Math.atan2(-eye.y, 14);
    const q = w.aimPoint();
    const d = Math.hypot(q.x - eye.x, q.z - eye.z);
    if (d > bestDist) {
      bestDist = d;
      bestYaw = p.yaw;
    }
  }
  p.yaw = bestYaw;
  p.pitch = Math.atan2(-eye.y, Math.min(14, bestDist - 0.5));
  p.recoilPitch = 0;
  p.recoilYaw = 0;
  const t = w.aimPoint();
  // Off the aim ray, so the crosshair keeps marking the ground point while the
  // enemies stand inside and outside the blast radius.
  const dx = t.x - eye.x;
  const dz = t.z - eye.z;
  const len = Math.hypot(dx, dz) || 1;
  const rx = -dz / len;
  const rz = dx / len;
  const inside = w.spawnEnemy("rifleman", { x: t.x + rx * 3, z: t.z + rz * 3 });
  const edge = w.spawnEnemy("heavy", { x: t.x - rx * 5.5, z: t.z - rz * 5.5 });
  const outside = w.spawnEnemy("rifleman", { x: t.x + rx * 11, z: t.z + rz * 11 });
  for (const e of w.enemies) e.stagger = 999;
  const rec = (window.__bombQa = { spawnY: null, peakY: -Infinity, blasts: [] });
  const step = w.step.bind(w);
  w.step = (dt, input) => {
    step(dt, input);
    for (const q of w.projectiles) {
      if (q.kind !== "bomb") continue;
      if (rec.spawnY === null) rec.spawnY = q.y;
      rec.peakY = Math.max(rec.peakY, q.y);
    }
  };
  const blast = w.blast.bind(w);
  w.blast = (x, y, z, radius, ...rest) => {
    rec.blasts.push({ x, y, z, radius });
    return blast(x, y, z, radius, ...rest);
  };
  const marked = w.aimPoint();
  return { target: marked, dist: bestDist, ids: [inside?.id, edge?.id, outside?.id] };
});
await page.keyboard.down("KeyV");
await page.waitForTimeout(150);
await page.keyboard.up("KeyV");
const thrown = await state(() => {
  const p = window.__ironline.world.projectiles.find((q) => q.kind === "bomb");
  return p ? { y: p.y, target: p.target } : null;
});
record("V throws a bomb at the marked point", !!thrown && !!thrown.target, JSON.stringify(thrown));
await page.waitForFunction(() => !window.__ironline.world.projectiles.some((q) => q.kind === "bomb"), null, { timeout: 6000 }).catch(() => {});
const outcome = await state(() => ({ qa: window.__bombQa, alive: window.__ironline.world.enemies.map((e) => ({ id: e.id, alive: e.alive })) }));
record("the bomb arcs upward", outcome.qa.peakY > (outcome.qa.spawnY ?? 0) + 0.3, `spawn ${outcome.qa.spawnY?.toFixed(2)}, peak ${outcome.qa.peakY.toFixed(2)}`);
const lastBlast = outcome.qa.blasts[outcome.qa.blasts.length - 1];
record(
  "the bomb lands on the marked point",
  !!lastBlast && Math.hypot(lastBlast.x - staged.target.x, lastBlast.y - staged.target.y, lastBlast.z - staged.target.z) < 0.05,
  JSON.stringify({ target: staged.target, blast: lastBlast }),
);
record(
  "every enemy in the blast radius dies",
  outcome.alive.filter((e) => staged.ids.slice(0, 2).includes(e.id)).every((e) => !e.alive) && outcome.alive.filter((e) => staged.ids[2] === e.id).every((e) => e.alive),
  JSON.stringify(outcome.alive),
);

// Sound controls: M mutes, M again restores.
const sound = await state(() => window.__ironlineSound.debugState);
record("audio is running and audible in mouse-free mode", sound.state === "running" && sound.gain > 0 && !sound.muted, JSON.stringify(sound));
await page.keyboard.press("KeyM");
await page.waitForTimeout(250);
const muted = await state(() => window.__ironlineSound.debugState);
record("M mutes to silence", muted.muted && muted.gain === 0, JSON.stringify(muted));
await page.keyboard.press("KeyM");
await page.waitForTimeout(250);
const restored = await state(() => window.__ironlineSound.debugState);
record("M restores audible sound", !restored.muted && restored.gain > 0, JSON.stringify(restored));

const layout = await state(() => ({
  page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
}));
record("the HUD fits without page overflow", layout.page[0] <= 1280 && layout.page[1] <= 720, JSON.stringify(layout));
await shot("02-keyboard-mode");
record("zero console errors and zero page errors", errors.length === 0, errors.join(" ; "));

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exitCode = 1;
