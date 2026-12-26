// Phase 6 offline gate: load the production build with every non-local request
// blocked, then prove the menu, campaign, fonts and recorded gun audio still work.
import { chromium } from "playwright";

const BASE = process.env.IRONLINE_URL ?? "http://127.0.0.1:5190/";
const results = [];
const blocked = [];
const failedLocal = [];

function record(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const errors = [];

await context.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.protocol === "data:" || url.protocol === "blob:") {
    await route.continue();
    return;
  }
  blocked.push(url.href);
  await route.abort();
});
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("requestfailed", (request) => {
  const url = new URL(request.url());
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") failedLocal.push(url.href);
});

await page.goto(`${BASE}?qa=1`, { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByText("LEVEL 1", { exact: true }).click();
await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 20000 });

// Fonts are part of the bundle, so the page must not fall back to a system face.
const fonts = await page.evaluate(async () => {
  await document.fonts.ready;
  return [...document.fonts].filter((font) => font.status === "loaded").map((font) => font.family);
});
record("bundled fonts load without a network", fonts.some((family) => family.includes("Inter")), [...new Set(fonts)].join(", "));

// Wait for all six recorded gun buffers to decode from the local bundle.
await page.waitForFunction(() => window.__ironlineSound?.gunsLoaded === true, null, { timeout: 20000 }).catch(() => {});
const audio = await page.evaluate(() => ({
  loaded: window.__ironlineSound?.loadedGuns ?? [],
  state: window.__ironlineSound?.debugState ?? null,
}));
record("all six recorded gun shots decode offline", audio.loaded.join(",") === "1,2,3,4,5,6", JSON.stringify(audio));

const layout = await page.evaluate(() => ({
  scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
  canvas: [document.querySelector("canvas")?.clientWidth, document.querySelector("canvas")?.clientHeight],
}));
record("the offline build fits 1280x720", layout.scroll[0] <= 1280 && layout.scroll[1] <= 720 && layout.canvas[0] === 1280 && layout.canvas[1] === 720, JSON.stringify(layout));
record("no request left the machine", blocked.length === 0, blocked.join(" ; "));
record("no local asset failed", failedLocal.length === 0, failedLocal.join(" ; "));
record("zero console errors and zero page errors", errors.length === 0, errors.join(" ; "));

await browser.close();
const failed = results.filter((result) => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exitCode = 1;
