// Phase 3 close-up gallery: fists, kick, helmet pop and a launched body.
// The world is stepped through the QA helper so every pose is deterministic.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "qa-shots", "phase3");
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

await page.goto(QA, { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByText("LEVEL 1", { exact: true }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });

const step = (frames, input = {}) =>
  page.evaluate(
    ({ frames, input }) => {
      const s = window.__ironline;
      s.world.held = false;
      s.stepForQa(frames, input);
      s.world.held = true;
    },
    { frames, input },
  );

/** Put the player and one soldier face to face, with the world frozen. */
const arrange = (distance = 2.2) =>
  page.evaluate((distance) => {
    const s = window.__ironline;
    const w = s.world;
    w.held = false;
    for (let i = 0; i < 600 && !w.enemies.some((e) => e.alive); i++) s.stepForQa(1);
    w.held = true;
    const e = w.enemies.find((x) => x.alive);
    if (!e) return false;
    const p = w.player;
    p.x = 0;
    p.z = 0;
    p.y = 0;
    p.yaw = 0;
    p.pitch = 0;
    e.x = 0;
    e.z = -distance;
    e.y = 0;
    e.vx = 0;
    e.vz = 0;
    e.yaw = 0;
    e.pitch = 0;
    e.hp = e.maxHp;
    e.stagger = 0;
    e.meleeCooldown = 99;
    return true;
  }, distance);

const shot = async (name) => {
  await page.waitForTimeout(450);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  console.log(`  ${name}.png`);
};

if (!(await arrange())) throw new Error("no enemy spawned");

await step(20, { selectSlot: 0 });
await shot("01-fists-guard");

await arrange();
await step(1, { selectSlot: 0 });
await step(3, { fire: true });
await shot("02-fist-punch");

await arrange();
await step(1, { selectSlot: 0 });
await step(30, { ads: true });
await shot("03-uppercut-charge");

await arrange();
await step(1, { selectSlot: 0 });
await step(40, { ads: true });
await step(2);
await page.waitForTimeout(180);
await shot("04-uppercut-launch");

await arrange();
await step(1, { selectSlot: 1 });
await step(1, { kickPressed: true });
await page.waitForTimeout(140);
await shot("05-quick-kick");

await arrange();
await step(1, { kickPressed: true });
await step(10);
await shot("06-body-airborne");

if (errors.length > 0) {
  console.log("console/page errors:", errors.join(" ; "));
  process.exitCode = 1;
}
await browser.close();
