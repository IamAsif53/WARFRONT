// Phase 5 browser checks: Chaos Mode, the live kill/style feed, combo call-out
// and a squad bark. Everything is read from the real running game.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "qa-shots", "phase5");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.IRONLINE_URL ?? "http://127.0.0.1:5180/";
const QA = `${BASE}?qa=1&hq=1`;

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
const results = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});

function record(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const shot = async (name) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
};

await page.goto(QA, { waitUntil: "domcontentloaded" });
record("the menu offers Chaos Mode", await page.getByRole("button", { name: "Chaos Mode" }).isVisible());
await page.getByRole("button", { name: "Chaos Mode" }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });

// Let the first generated wave enter and make the soldiers notice the player.
await page.evaluate(() => {
  const s = window.__ironline;
  s.world.held = false;
  for (let i = 0; i < 900 && !s.world.enemies.some((e) => e.alive && e.spotted); i++) s.stepForQa(1);
});

const opening = await page.evaluate(() => {
  const w = window.__ironline.world;
  return {
    id: w.level.id,
    chaos: w.hud().chaos,
    wave: w.wave,
    waveCount: w.waveCount,
    living: w.livingEnemies,
    barks: w.events.filter((ev) => ev.type === "bark").length,
  };
});
record("Chaos Mode starts an endless generated wave", opening.id === "chaos" && opening.chaos && opening.wave >= 1 && opening.waveCount === 0 && opening.living > 0, JSON.stringify(opening));
await shot("01-chaos-wave");

// Two quick kills build a combo and must appear in the same live feed.
await page.evaluate(() => {
  const w = window.__ironline.world;
  const targets = w.enemies.filter((e) => e.alive).slice(0, 2);
  for (const e of targets) w.damageEnemy(e, 99999, e.x, e.y + 1, e.z, false, true);
});
await page.getByTestId("feed").waitFor({ timeout: 5000 });
await page.getByTestId("combo").waitFor({ timeout: 5000 });
const feedback = await page.evaluate(() => ({
  combo: window.__ironline.world.combo,
  feed: [...document.querySelectorAll(".hud-feed-row")].map((row) => row.textContent?.replace(/\s+/g, " ").trim()),
  comboText: document.querySelector('[data-testid="combo"]')?.textContent?.replace(/\s+/g, " ").trim(),
}));
record("two quick kills show a 2x combo", feedback.combo === 2 && feedback.comboText === "2× COMBO", JSON.stringify(feedback));
record("the kill feed names the soldiers that went down", feedback.feed.filter((row) => row?.includes("DOWN")).length >= 2, JSON.stringify(feedback.feed));
await shot("02-kill-feed-combo");

// An airborne kill pays AIRMAIL, which must share the feed with kills.
await page.evaluate(() => {
  const w = window.__ironline.world;
  const e = w.enemies.find((x) => x.alive);
  if (!e) return;
  e.launched = true;
  e.y = 1;
  w.damageEnemy(e, 99999, e.x, e.y + 1, e.z, false, true);
});
await page.waitForTimeout(500);
const styleRows = await page.locator(".hud-feed-style").count();
record("style awards use the same feed", styleRows >= 1, `${styleRows} style rows`);
await shot("03-style-feed");

const layout = await page.evaluate(() => {
  const boxes = [...document.querySelectorAll(".hud-feed-row, .hud-combo")].map((el) => el.getBoundingClientRect());
  return {
    inside: boxes.every((r) => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight),
    page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
  };
});
record("feed and combo stay on screen without overflow", layout.inside && layout.page[0] <= 1280 && layout.page[1] <= 720, JSON.stringify(layout));

record("zero console errors and zero page errors", errors.length === 0, errors.join(" ; "));
await browser.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exitCode = 1;
