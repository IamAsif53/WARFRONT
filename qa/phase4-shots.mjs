// Phase 4 gallery: Boom Tube viewmodel, a cooked frag in flight, a C4 charge
// on a soldier, and a staged blast with launched bodies.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "qa-shots", "phase4");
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

const arrange = (distance = 3) =>
  page.evaluate((distance) => {
    const s = window.__ironline;
    const w = s.world;
    w.held = false;
    for (let i = 0; i < 600 && !w.enemies.some((e) => e.alive); i++) s.stepForQa(1);
    w.held = true;
    const p = w.player;
    p.x = 0;
    p.z = 6;
    p.y = 0;
    p.yaw = 0;
    p.pitch = -0.08;
    for (const [i, e] of w.enemies.filter((x) => x.alive).entries()) {
      e.x = (i - 1) * 1.2;
      e.z = 6 - distance - i * 0.4;
      e.y = 0;
      e.vx = 0;
      e.vz = 0;
      e.hp = e.maxHp;
      e.stagger = 0;
      e.meleeCooldown = 99;
      e.grenadeCooldown = 99;
    }
    return w.enemies.filter((x) => x.alive).length;
  }, distance);

const shot = async (name) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  console.log(`  ${name}.png`);
};

if (!(await arrange())) throw new Error("no enemy spawned");

await step(20, { selectSlot: 7 });
await shot("01-boom-tube");

await arrange();
await step(1, { selectSlot: 1 });
await step(20, { fragHeld: true });
await shot("02-frag-cooking");
await step(1);
await step(22);
await shot("03-frag-in-flight");

await arrange();
await step(1, { c4Pressed: true });
for (let i = 0; i < 40; i++) await step(1);
await shot("04-c4-stuck");

await arrange();
await page.evaluate(() => {
  const w = window.__ironline.world;
  const e = w.enemies.find((x) => x.alive);
  if (e) w.blast(e.x, 0.6, e.z + 1, 6.5, 135, true);
});
await step(8);
await shot("05-blast-launches");

if (errors.length > 0) {
  console.log("console/page errors:", errors.join(" ; "));
  process.exitCode = 1;
}
await browser.close();
