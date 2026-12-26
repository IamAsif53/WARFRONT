// Live audit of IRON LINE 3D. Screenshots use CDP so a WebGL frame cannot stall Playwright.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "qa-shots", "audit");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.IRONLINE_URL ?? "http://127.0.0.1:5180/";
const notes = [];
const errors = [];

const browser = await chromium.launch({
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-sandbox"],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});

async function shot(name) {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
}
const state = (fn, arg) => page.evaluate(fn, arg);

await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector("h1");
notes.push({ menu: (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 400) });
await shot("01-menu");

await page.getByRole("button", { name: "Settings" }).click();
notes.push({ settings: (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 600) });
await shot("02-settings");
await page.getByRole("button", { name: "Back" }).click();

await page.goto(`${BASE}?qa=1`, { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByRole("button", { name: /Outpost Courtyard/ }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });
await shot("03-held");

const held0 = await state(() => ({
  held: window.__ironline.world.held,
  ammo: window.__ironline.world.ammo[0],
  shots: window.__ironline.world.shots,
  hp: window.__ironline.world.player.hp,
}));
notes.push({ held0 });

await page.locator("canvas").click({ position: { x: 640, y: 300 } });
await page.waitForTimeout(300);
const afterCaptureClick = await state(() => ({
  locked: document.pointerLockElement !== null,
  ammo: window.__ironline.world.ammo[0],
  shots: window.__ironline.world.shots,
  held: window.__ironline.world.held,
}));
notes.push({ afterCaptureClick });

await page.keyboard.press("Escape").catch(() => {});
await page.getByRole("button", { name: "PLAY WITHOUT A MOUSE" }).click().catch(() => {});
await page.getByRole("button", { name: "Resume" }).click().catch(() => {});
await page.waitForTimeout(200);
await page.evaluate(() => {
  window.__ironline.world.held = false;
  if (window.__ironline.world.phase === "paused") window.__ironline.world.phase = "playing";
});

const start = await state(() => {
  const w = window.__ironline.world;
  const p = w.player;
  return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, eye: w.eye().y, hp: p.hp, armor: p.armor, height: p.height };
});

await page.keyboard.down("KeyW");
await page.waitForTimeout(500);
await page.keyboard.up("KeyW");
const walked = await state(() => ({ x: window.__ironline.world.player.x, z: window.__ironline.world.player.z }));
await page.keyboard.press("Space");
await page.waitForTimeout(150);
const jumped = await state(() => ({ y: window.__ironline.world.player.y, onGround: window.__ironline.world.player.onGround }));
await page.waitForTimeout(800);
await page.keyboard.down("KeyC");
await page.waitForTimeout(350);
const crouched = await state(() => ({
  eye: window.__ironline.world.eye().y,
  crouch: window.__ironline.world.player.crouch,
  height: window.__ironline.world.player.height,
}));
await shot("04-crouch");
await page.keyboard.up("KeyC");

const beforeFire = await state(() => ({ ammo: window.__ironline.world.ammo[0], shots: window.__ironline.world.shots }));
await page.keyboard.down("KeyJ");
await page.waitForTimeout(90);
await page.keyboard.up("KeyJ");
await page.waitForTimeout(180);
const afterFire = await state(() => ({ ammo: window.__ironline.world.ammo[0], shots: window.__ironline.world.shots }));
notes.push({ start, walked, jumped, crouched, beforeFire, afterFire });

await page.evaluate(() => {
  const w = window.__ironline.world;
  const e = w.enemies.find((o) => o.alive);
  if (!e) return;
  w.player.x = e.x;
  w.player.z = e.z + 6;
  w.player.y = 0;
  w.player.yaw = 0;
  w.player.pitch = 0;
  for (const o of w.enemies) o.grenadeCooldown = 999;
});
await page.waitForTimeout(500);
await shot("05-enemy-close");
const enemyPose = await state(() => {
  const e = window.__ironline.world.enemies.find((o) => o.alive);
  return e ? { type: e.type, hp: e.hp, x: e.x, y: e.y, z: e.z, yaw: e.yaw, state: e.state } : null;
});
notes.push({ enemyPose });

await page.evaluate(() => {
  const w = window.__ironline.world;
  const e = w.enemies.find((o) => o.alive);
  if (!e) return;
  e.cooldown = 0;
  e.telegraph = 0.01;
  e.burstLeft = 0;
  e.spread = 0;
  w.player.hp = 100;
  w.player.armor = 0;
  w.player.crouch = 0;
});
await page.waitForTimeout(2800);
const hpAfter = await state(() => ({
  hp: window.__ironline.world.player.hp,
  armor: window.__ironline.world.player.armor,
  height: window.__ironline.world.player.height,
}));
notes.push({ hpAfter, standingHit: hpAfter.hp < 100 });
await shot("06-after-enemy-fire");

await page.goto(`${BASE}?qa=1`, { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Training" }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });
await page.getByRole("button", { name: "PLAY WITHOUT A MOUSE" }).click();
await page.waitForTimeout(250);
const train0 = await state(() => ({
  caption: window.__ironline.world.demoCaption(),
  hint: window.__ironline.world.demoHint(),
  step: window.__ironline.world.demo?.step,
}));
notes.push({ train0 });
await shot("07-training");

await page.goto(`${BASE}?qa=1`, { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByRole("button", { name: /Night Garrison/ }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });
await page.getByRole("button", { name: "PLAY WITHOUT A MOUSE" }).click();
await page.evaluate(() => {
  window.__ironline.world.held = false;
});
await page.waitForTimeout(500);
await shot("08-night");

const wav = await page.evaluate(async () => {
  const r = await fetch("/audio/01_pistol_shot.wav");
  return { ok: r.ok, type: r.headers.get("content-type"), len: Number(r.headers.get("content-length") || 0) };
});
notes.push({ wav, errors });

writeFileSync(join(OUT, "notes.json"), JSON.stringify({ notes, errors }, null, 2));
console.log(JSON.stringify({ notes, errors }, null, 2));
await browser.close();
