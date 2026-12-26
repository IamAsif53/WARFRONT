// Phase 2 close-up gallery: enemy rig poses and first-person hands.
// The player is teleported next to a frozen enemy so the pose can be judged
// at close range instead of through a zoom the renderer overwrites.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "qa-shots", "phase2");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.IRONLINE_URL ?? "http://127.0.0.1:5180/";
const QA = `${BASE}?qa=1&hq=1`;

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});

// The rig captures hide the whole React HUD, including the click-to-capture
// hint, so the soldier is the only thing in frame. The tag has to be added
// after navigation: a style added to about:blank is discarded on goto.
const hideHud = async () => {
  await page.addStyleTag({ content: "#root > div > *:not(canvas){display:none!important}" });
};

await page.goto(QA, { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByText("LEVEL 1", { exact: true }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });
// The world is held from the moment play begins, so the first wave never
// spawns on its own. Advance the simulation until a soldier exists.
await page.evaluate(() => {
  const s = window.__ironline;
  s.world.held = false;
  for (let i = 0; i < 600 && !s.world.enemies.some((e) => e.alive); i++) s.stepForQa(1);
  s.world.held = true;
});
await hideHud();

/** Advance the simulation a few frames with an input frame, then re-freeze it. */
const stepHeld = (frames, input) =>
  page.evaluate(
    ({ frames, input }) => {
      const s = window.__ironline;
      s.world.held = false;
      s.stepForQa(frames, input);
      s.world.held = true;
    },
    { frames, input },
  );

/**
 * Stand `dist` metres from the first living enemy at the given compass angle
 * (0 = south of it looking north, 90 = east of it looking west) and wait for
 * the smoothed camera to settle before reporting where the enemy lands on
 * screen. Without the wait the projection is read from the old camera.
 */
const faceEnemy = async (dist, opts = {}) => {
  await page.evaluate(
    ({ dist, angle, aiming, moving }) => {
      const s = window.__ironline;
      const w = s.world;
      const p = w.player;
      w.held = true;
      const e = w.enemies.find((x) => x.alive);
      if (!e) return;
      const a = (angle * Math.PI) / 180;
      p.x = e.x + Math.sin(a) * dist;
      p.z = e.z + Math.cos(a) * dist;
      p.y = e.y;
      p.vx = 0;
      p.vz = 0;
      // Yaw 0 looks down -Z, so facing the enemy is the angle from it to us.
      p.yaw = Math.atan2(p.x - e.x, p.z - e.z);
      p.pitch = 0;
      e.yaw = Math.atan2(p.x - e.x, p.z - e.z);
      e.pitch = 0;
      e.moving = moving;
      e.telegraph = aiming ? 0.2 : 0;
      e.walkPhase = 1.2;
    },
    { dist, angle: opts.angle ?? 0, aiming: opts.aiming ?? false, moving: opts.moving ?? false },
  );
  await page.waitForTimeout(700);
  return page.evaluate(() => {
    const s = window.__ironline;
    const e = s.world.enemies.find((x) => x.alive);
    if (!e) return null;
    const at = s.renderer.project(e.x, e.y + 1.2, e.z, window.innerWidth, window.innerHeight);
    return { x: Math.round(at.x), y: Math.round(at.y), visible: at.visible };
  });
};

const shot = async (name, at) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  const ok = !at || (at.visible && at.x > 200 && at.x < 1080 && at.y > 80 && at.y < 640);
  console.log(`  ${name}.png${at ? `  enemy at ${at.x},${at.y}${ok ? "" : "  <-- OUT OF FRAME"}` : ""}`);
  if (!ok) errors.push(`${name}: enemy not in frame`);
};

console.log("enemy rig:");
await shot("01-enemy-aim-front", await faceEnemy(1.5, { aiming: true }));
await shot("02-enemy-lowready-front", await faceEnemy(1.5, { aiming: false, moving: true }));
await shot("03-enemy-aim-side", await faceEnemy(1.5, { aiming: true, angle: 90 }));
await shot("04-enemy-aim-rear", await faceEnemy(1.5, { aiming: true, angle: 180 }));

// Kill it and capture the corpse with the weapon it dropped.
await page.evaluate(() => {
  const w = window.__ironline.world;
  const e = w.enemies.find((x) => x.alive);
  if (e) w.damageEnemy(e, 9999, e.x, e.y + 1, e.z, false, true);
  w.held = false;
});
await page.waitForTimeout(1600);
await shot("05-enemy-dead", await faceEnemy(2.0));

console.log("first-person hands:");
await page.evaluate(() => {
  window.__ironline.world.held = true;
});
// Restore the HUD: the hands are judged with the weapon bar in view.
await page.addStyleTag({ content: "#root > div > *:not(canvas){display:revert!important}" });
for (const [slot, name] of [
  [1, "pistol"],
  [2, "smg"],
  [3, "shotgun"],
  [4, "ak47"],
  [5, "marksman"],
  [6, "plasma"],
]) {
  await stepHeld(30, { selectSlot: slot });
  await shot(`1${slot}-${name}-hip`);
}

// AK-47 down sights: the open notch must leave the front post visible.
// Driven through the sim step helper, because ADS needs the world to advance
// and the world is frozen for these captures.
await stepHeld(30, { selectSlot: 4 });
await stepHeld(45, { ads: true });
await shot("20-ak47-ads");
await stepHeld(30, { ads: false });

if (errors.length > 0) {
  console.log("console/page errors:", errors.join(" ; "));
  process.exitCode = 1;
}
await browser.close();
