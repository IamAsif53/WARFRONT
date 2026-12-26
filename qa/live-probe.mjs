import { chromium } from "playwright";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "qa-shots", "audit");
mkdirSync(OUT, { recursive: true });
const BASE = "http://127.0.0.1:5180/?qa=1";
const notes = [];
const errors = [];

const browser = await chromium.launch({ headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
const state = (fn) => page.evaluate(fn);
async function shot(name) {
  try {
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
    notes.push({ shot: name, ok: true });
  } catch (e) {
    notes.push({ shot: name, ok: false, err: String(e) });
  }
}

await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 20000 });
await page.getByRole("button", { name: "Campaign" }).click({ timeout: 15000 });
await page.getByRole("button", { name: /Outpost Courtyard/ }).click({ timeout: 15000 });
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });
await shot("03-held");
notes.push({
  held: await state(() => ({
    held: window.__ironline.world.held,
    ammo: window.__ironline.world.ammo[0],
    shots: window.__ironline.world.shots,
    enemies: window.__ironline.world.enemies.filter((e) => e.alive).length,
  })),
});

await page.locator("canvas").click({ position: { x: 500, y: 280 }, timeout: 5000 }).catch((e) => notes.push({ canvasClick: String(e) }));
await page.waitForTimeout(250);
notes.push({
  afterCaptureClick: await state(() => ({
    locked: !!document.pointerLockElement,
    ammo: window.__ironline.world.ammo[0],
    shots: window.__ironline.world.shots,
    held: window.__ironline.world.held,
    phase: window.__ironline.world.phase,
  })),
});

await page.evaluate(() => {
  const s = window.__ironline;
  s.world.held = false;
  if (s.world.phase === "paused") s.world.phase = "playing";
});
await page.getByRole("button", { name: "PLAY WITHOUT A MOUSE" }).click({ timeout: 3000 }).catch(() => {});
await page.getByRole("button", { name: "Resume" }).click({ timeout: 3000 }).catch(() => {});
await page.evaluate(() => {
  window.__ironline.world.held = false;
  if (window.__ironline.world.phase === "paused") window.__ironline.world.phase = "playing";
});

const z0 = await state(() => window.__ironline.world.player.z);
await page.keyboard.down("KeyW");
await page.waitForTimeout(450);
await page.keyboard.up("KeyW");
const z1 = await state(() => window.__ironline.world.player.z);
await page.keyboard.press("Space");
await page.waitForTimeout(140);
const jumpY = await state(() => window.__ironline.world.player.y);
await page.waitForTimeout(800);
await page.keyboard.down("KeyC");
await page.waitForTimeout(300);
const crouch = await state(() => ({ eye: window.__ironline.world.eye().y, crouch: window.__ironline.world.player.crouch }));
await shot("04-crouch");
await page.keyboard.up("KeyC");
const ammo0 = await state(() => window.__ironline.world.ammo[0]);
await page.keyboard.press("KeyJ");
await page.waitForTimeout(150);
const ammo1 = await state(() => window.__ironline.world.ammo[0]);
notes.push({ move: { z0, z1, walked: z1 < z0 - 0.4 }, jumpY, crouch, fire: { ammo0, ammo1 } });

await page.evaluate(() => {
  const w = window.__ironline.world;
  const e = w.enemies.find((o) => o.alive);
  if (!e) return;
  w.player.x = e.x;
  w.player.z = e.z + 5.5;
  w.player.yaw = 0;
  w.player.pitch = -0.05;
  w.player.hp = 100;
  w.player.armor = 0;
  for (const o of w.enemies) {
    o.grenadeCooldown = 999;
    o.cooldown = 0;
  }
});
await page.waitForTimeout(400);
await shot("05-enemy-close");
await page.waitForTimeout(2600);
notes.push({
  afterEnemyFire: await state(() => ({
    hp: window.__ironline.world.player.hp,
    enemies: window.__ironline.world.enemies.filter((e) => e.alive).map((e) => ({ type: e.type, hp: e.hp, state: e.state })),
  })),
});
await shot("06-after-enemy-fire");

await page.goto("http://127.0.0.1:5180/?qa=1", { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Training" }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });
notes.push({
  training: await state(() => ({
    step: window.__ironline.world.demo?.step,
    caption: window.__ironline.world.demoCaption(),
    hint: window.__ironline.world.demoHint(),
  })),
});
await shot("07-training");

await page.goto("http://127.0.0.1:5180/?qa=1", { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByRole("button", { name: /Night Garrison/ }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });
await page.evaluate(() => {
  window.__ironline.world.held = false;
});
await page.waitForTimeout(400);
await shot("08-night");
notes.push({ errors });
writeFileSync(join(OUT, "probe.json"), JSON.stringify(notes, null, 2));
console.log(JSON.stringify(notes, null, 2));
await browser.close();
