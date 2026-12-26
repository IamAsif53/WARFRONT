// WARFRONT menu lobby QA. Drives the real menu in headless Chromium and checks
// the live 3D lobby, the hover moods and the deploy transition.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.IRONLINE_URL ?? "http://127.0.0.1:5180/";
const QA = `${BASE}?qa=1`;
const SHOTS = "qa-shots";
mkdirSync(SHOTS, { recursive: true });

const results = [];
const errors = [];

function record(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const noOverflow = async (label) => {
  const o = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
  record(`${label} has zero overflow at 1280x720`, o.w <= 1280 && o.h <= 720, `${o.w}x${o.h}`);
};

await page.goto(QA, { waitUntil: "domcontentloaded" });
await page.waitForSelector("h1");
record("menu renders the WARFRONT title", (await page.textContent("h1"))?.trim() === "WARFRONT");
for (const label of ["Campaign", "Training", "Chaos Mode", "How to Play", "Settings", "Sound On"]) {
  record(`menu has a ${label} button`, await page.getByRole("button", { name: label }).isVisible());
}
await noOverflow("menu");

// The lobby must be a live WebGL scene, not the painted fallback.
const lobby = await page.evaluate(() => {
  const scene = window.__warfrontMenu;
  if (!scene) return null;
  const r = scene.renderer;
  const ctx = r.getContext();
  let meshes = 0;
  scene.scene.traverse((o) => {
    if (o.isMesh) meshes++;
  });
  return {
    lost: ctx.isContextLost(),
    triangles: r.info.render.triangles,
    calls: r.info.render.calls,
    meshes,
    canvas: [scene.canvas.clientWidth, scene.canvas.clientHeight],
  };
});
record(
  "the menu lobby is a live 3D scene",
  !!lobby && !lobby.lost && lobby.triangles > 200 && lobby.calls > 5 && lobby.canvas[0] === 1280 && lobby.canvas[1] === 720,
  lobby ? `${lobby.triangles} triangles, ${lobby.calls} draw calls, ${lobby.meshes} meshes, ${lobby.canvas.join("x")}` : "no menu scene",
);
await page.waitForTimeout(900);
await shot("menu-01-campaign");

// Hovering a mode changes the lobby state.
await page.getByRole("button", { name: "Chaos Mode" }).hover();
// The mood blend is damped, and headless software rendering runs well under
// 60 fps, so wait for it to settle rather than racing a fixed delay.
await page.waitForFunction(() => window.__warfrontMenu.mood === "chaos" && window.__warfrontMenu.hot > 0.85, null, { timeout: 15000 }).catch(() => {});
const chaos = await page.evaluate(() => ({ mood: window.__warfrontMenu.mood, hot: window.__warfrontMenu.hot, fists: window.__warfrontMenu.rig.weaponHolder.visible }));
// Headless software rendering runs well under 60 fps, so the damped blends
// are only part-way after 900 ms; assert that they are clearly moving.
record("hovering Chaos Mode heats the lobby and raises the fists", chaos.mood === "chaos" && chaos.hot > 0.85 && chaos.fists === false, JSON.stringify(chaos));
await shot("menu-02-chaos");

await page.getByRole("button", { name: "Training" }).hover();
await page.waitForFunction(() => window.__warfrontMenu.mood === "training" && window.__warfrontMenu.tight > 0.85, null, { timeout: 15000 }).catch(() => {});
const training = await page.evaluate(() => ({ mood: window.__warfrontMenu.mood, tight: window.__warfrontMenu.tight, weapon: window.__warfrontMenu.shownWeapon }));
record("hovering Training pulls the camera in and swaps to the marksman", training.mood === "training" && training.tight > 0.85 && training.weapon === 5, JSON.stringify(training));
await shot("menu-03-training");

// The lobby keeps running behind the sub-screens.
await page.getByRole("button", { name: "Campaign" }).click();
await page.waitForTimeout(400);
record("the lobby survives the level list", await page.evaluate(() => !!window.__warfrontMenu && window.__warfrontMenu.running));
await noOverflow("level select");
await shot("menu-04-levels");
await page.getByRole("button", { name: "Back" }).click();

// Deploying pushes the camera in, then cuts to the battlefield and tears the
// lobby down completely.
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByText("LEVEL 1", { exact: true }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 45000 }).catch(async () => {
  const diag = await page.evaluate(() => ({
    menu: !!window.__warfrontMenu,
    session: !!window.__ironline,
    phase: window.__ironline?.world.phase,
    phaseTime: window.__ironline?.world.phaseTime,
    body: document.body.innerText.slice(0, 120).replace(/\s+/g, " "),
  }));
  record("level 1 starts playing", false, JSON.stringify(diag));
});
record("the lobby is torn down once play starts", await page.evaluate(() => window.__warfrontMenu === undefined));
record("zero console errors and zero page errors", errors.length === 0, errors.join(" ; "));

await browser.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exitCode = 1;
