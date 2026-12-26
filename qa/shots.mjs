// Capture a review gallery of IRON LINE at full quality (`?hq`), for a human to
// judge the visuals. Not a test: it asserts nothing.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.IRONLINE_URL ?? "http://127.0.0.1:5180/";
const QA = `${BASE}?qa=1&hq=1`;
const SHOTS = "qa-shots/review";
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const waitPlaying = () =>
  page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });

await page.goto(QA, { waitUntil: "domcontentloaded" });
await page.waitForSelector("h1");
await shot("01-menu");

async function openLevel(n) {
  await page.goto(QA, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("h1");
  if (n === 0) await page.getByRole("button", { name: "Training" }).click();
  else {
    await page.getByRole("button", { name: "Campaign" }).click();
    await page.getByText(`LEVEL ${n}`, { exact: true }).click();
  }
  await page.waitForSelector("canvas");
  await waitPlaying();
  // Let the title card clear and the first wave settle.
  await page.waitForTimeout(2600);
}

await openLevel(1);
await shot("02-level1-start");

// Look around so the vista, the props and the weapon are all in frame.
await page.mouse.click(640, 360);
await page.keyboard.down("KeyW");
await page.waitForTimeout(900);
await page.keyboard.up("KeyW");
await page.mouse.move(700, 350);
await shot("03-level1-moved");

// Firing: muzzle flash, tracer, shell.
await page.mouse.down();
await page.waitForTimeout(120);
await shot("04-firing");
await page.mouse.up();

// ADS on the pistol, then the Marksman scope.
await page.keyboard.press("Digit4");
await page.waitForTimeout(500);
await page.mouse.down({ button: "right" });
await page.waitForTimeout(500);
await shot("05-ads-ak47");
await page.mouse.up({ button: "right" });

await page.keyboard.press("Digit6");
await page.waitForTimeout(500);
await page.mouse.down();
await page.waitForTimeout(150);
await shot("06-plasma");
await page.mouse.up();

await page.keyboard.press("Digit5");
await page.waitForTimeout(500);
await page.mouse.down({ button: "right" });
await page.waitForTimeout(600);
await shot("07-scope");
await page.mouse.up({ button: "right" });

// An enemy in view: steer the camera onto the nearest living enemy.
const aimAtEnemy = async () => {
  const target = await page.evaluate(() => {
    const w = window.__ironline.world;
    const p = w.player;
    const e = w.enemies.filter((x) => x.alive).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    if (!e) return null;
    return { yaw: Math.atan2(-(e.x - p.x), -(e.z - p.z)), pitch: Math.atan2(1.2 - 1.6, Math.hypot(e.x - p.x, e.z - p.z)) };
  });
  if (!target) return false;
  await page.evaluate((t) => {
    const p = window.__ironline.world.player;
    p.yaw = t.yaw;
    p.pitch = t.pitch;
  }, target);
  await page.waitForTimeout(250);
  return true;
};
if (await aimAtEnemy()) await shot("08-enemy");

// Phase 2 close-ups: an enemy holding its weapon in a two-handed aim, and a
// dead one whose rifle has detached instead of standing upright over the body.
// The world is held so nothing moves between the aim and the capture.
const holdWorld = () => page.evaluate(() => { window.__ironline.world.held = true; });
const releaseWorld = () => page.evaluate(() => { window.__ironline.world.held = false; });

await holdWorld();
if (await aimAtEnemy()) {
  // Zoom the camera in so the pose is judged at close range.
  await page.evaluate(() => { window.__ironline.renderer.camera.fov = 24; window.__ironline.renderer.camera.updateProjectionMatrix(); });
  await page.waitForTimeout(300);
  await shot("08b-enemy-aim-closeup");
  await page.evaluate(() => { window.__ironline.renderer.camera.fov = 78; window.__ironline.renderer.camera.updateProjectionMatrix(); });
}
await releaseWorld();

// Kill the nearest enemy and capture the corpse with its detached weapon.
await page.evaluate(() => {
  const w = window.__ironline.world;
  const p = w.player;
  const e = w.enemies.filter((x) => x.alive).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  if (e) w.damageEnemy(e, 9999, e.x, e.y + 1, e.z, false, true);
});
await page.waitForTimeout(1400);
if (await aimAtEnemy()) await shot("08c-enemy-dead");

// Pistol with both hands, then the AK-47 at the hip.
await page.keyboard.press("Digit1");
await page.waitForTimeout(600);
await shot("09-pistol-hands");
await page.keyboard.press("Digit4");
await page.waitForTimeout(600);
await shot("09b-ak47-hip");

for (const n of [2, 3, 4, 5, 6]) {
  await openLevel(n);
  await shot(`${String(n + 8).padStart(2, "0")}-level${n}`);
}

await openLevel(0);
await shot("15-training");

// Narrow layout: the same scene at the 845px width the HUD has to survive.
await openLevel(1);
await page.setViewportSize({ width: 845, height: 714 });
await page.waitForTimeout(600);
await shot("16-level1-narrow");

// How to Play and Campaign at the short viewport, to prove nothing clips.
await page.goto(QA, { waitUntil: "domcontentloaded" });
await page.waitForSelector("h1");
await page.setViewportSize({ width: 845, height: 714 });
await page.getByRole("button", { name: "How to Play" }).click();
await page.waitForTimeout(300);
await shot("17-howto-narrow");
await page.getByRole("button", { name: "Back" }).click();
await page.getByRole("button", { name: "Campaign" }).click();
await page.waitForTimeout(300);
await shot("18-campaign-narrow");

await browser.close();
console.log(`review shots written to ${SHOTS}`);
