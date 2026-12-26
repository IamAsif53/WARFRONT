// IRON LINE browser QA. Drives the real app in headless Chromium and asserts on
// live simulation state and the real WebGL canvas, never on a mock.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.IRONLINE_URL ?? "http://127.0.0.1:5180/";
/** Same app, with the opt-in QA handle switched on. */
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

const overflow = () =>
  page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
const state = (fn, arg) => page.evaluate(fn, arg);
const noOverflow = async (label) => {
  const o = await overflow();
  record(`${label} has zero overflow at 1280x720`, o.w <= 1280 && o.h <= 720, `${o.w}x${o.h}`);
};
const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png` });

/** Wait until the title card has cleared and the world is playing. */
async function waitPlaying() {
  await page.waitForFunction(() => window.__ironline?.world.phase === "playing", null, { timeout: 15000 });
}

const player = () =>
  state(() => {
    const p = window.__ironline.world.player;
    return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, hp: p.hp, stamina: p.stamina };
  });

async function hold(keys, ms) {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(ms);
  for (const k of keys) await page.keyboard.up(k);
  await page.waitForTimeout(80);
}

// ---------------------------------------------------------------- menu
await page.goto(QA, { waitUntil: "domcontentloaded" });
await page.waitForSelector("h1");
record("menu renders the IRON LINE title", (await page.textContent("h1"))?.trim() === "IRON LINE");
record("menu shows the subtitle", await page.getByText("HOLD THE LINE").isVisible());
for (const label of ["Campaign", "Training", "How to Play", "Settings", "Sound On"]) {
  record(`menu has a ${label} button`, await page.getByRole("button", { name: label }).isVisible());
}
await noOverflow("menu");
await shot("01-menu");

// -------------------------------------------------------------- settings
await page.getByRole("button", { name: "Settings" }).click();
const slider = page.getByLabel("Mouse sensitivity");
record("settings has a sensitivity slider", await slider.isVisible());
await slider.fill("1.8");
await page.getByRole("switch", { name: "Invert Y axis" }).click();
await page.getByRole("button", { name: "Back" }).click();
const savedSettings = await state(() => JSON.parse(localStorage.getItem("ironline.v1")).settings);
record(
  "settings persist to ironline.v1",
  Math.abs(savedSettings.sensitivity - 1.8) < 0.01 && savedSettings.invertY === true,
  JSON.stringify(savedSettings),
);
// ---- the "Test sound" button must really be audible, and must recover from a
// muted or zero-volume save (the usual reason a player hears nothing).
await page.getByRole("button", { name: "Settings" }).click();
const menuPeakDuring = (ms) =>
  state(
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
await page.getByRole("button", { name: "Test sound" }).click();
const chime = await menuPeakDuring(700);
record("Test sound plays an audible chime", chime > 0.05, `peak ${chime.toFixed(3)}`);

// Mute + zero the volume behind the UI's back, reopen settings, and test again.
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem("ironline.v1"));
  s.muted = true;
  s.settings.volume = 0;
  localStorage.setItem("ironline.v1", JSON.stringify(s));
});
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector("h1");
await page.getByRole("button", { name: "Settings" }).click();
await page.getByRole("button", { name: "Test sound" }).click();
const recovered = await menuPeakDuring(700);
const recoveredSave = await state(() => JSON.parse(localStorage.getItem("ironline.v1")));
record(
  "Test sound recovers a muted, zero-volume save",
  recovered > 0.05 && recoveredSave.muted === false && recoveredSave.settings.volume > 0,
  `peak ${recovered.toFixed(3)}, ${JSON.stringify({ muted: recoveredSave.muted, volume: recoveredSave.settings.volume })}`,
);
await page.getByRole("button", { name: "Back" }).click();

// Put the defaults back so the rest of the run behaves normally.
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem("ironline.v1"));
  s.settings = { sensitivity: 1, invertY: false, volume: 0.8 };
  localStorage.setItem("ironline.v1", JSON.stringify(s));
});

// ------------------------------------------------------------ how to play
await page.getByRole("button", { name: "How to Play" }).click();
const how = (await page.locator("body").innerText()).replace(/\s+/g, " ");
record(
  "How to Play lists every control",
  ["W A S D", "Mouse", "Left mouse", "Right mouse", "Space", "C or Ctrl", "Shift", "R", "1 to 6", "Esc"].every((k) =>
    how.includes(k),
  ),
);
// The Back button must stay inside the viewport even on a 714px-tall window.
const backBox = async () => (await page.getByRole("button", { name: "Back" }).boundingBox()) ?? { y: Infinity, height: 0 };
const backAt720 = await backBox();
await page.setViewportSize({ width: 845, height: 714 });
await page.waitForTimeout(200);
const backAt714 = await backBox();
await page.setViewportSize({ width: 1280, height: 720 });
await page.waitForTimeout(200);
record(
  "How to Play keeps Back on screen at 1280x720 and 845x714",
  backAt720.y + backAt720.height <= 720 && backAt714.y + backAt714.height <= 714,
  `720: y ${Math.round(backAt720.y)}+${Math.round(backAt720.height)}, 714: y ${Math.round(backAt714.y)}+${Math.round(backAt714.height)}`,
);
await page.getByRole("button", { name: "Back" }).click();

// ----------------------------------------------------------- level select
await page.getByRole("button", { name: "Campaign" }).click();
const cardText = (await page.locator("button").allTextContents()).join(" | ").replace(/\s+/g, " ");
record(
  "level select shows 6 levels plus Training",
  (cardText.match(/LEVEL \d/g) ?? []).length === 6 && /training ground/i.test(cardText),
);
record("no level is locked", !cardText.includes("LOCKED") && !cardText.includes("to unlock"), cardText.slice(0, 90));
await noOverflow("level select");
// All seven cards must be fully on screen without scrolling.
const cardBoxes = await page.locator("button", { hasText: /LEVEL \d|TRAINING GROUND/ }).all();
const offscreen = [];
for (const b of cardBoxes) {
  const r = await b.boundingBox();
  if (!r || r.y + r.height > 720 || r.y < 0) offscreen.push(await b.innerText().then((t) => t.slice(0, 14)));
}
record("level select fits all 7 cards at 1280x720", cardBoxes.length === 7 && offscreen.length === 0, offscreen.join(", "));
await shot("02-levels");
await page.getByRole("button", { name: "Back" }).click();

// -------------------------------------------------------------- level 1
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByText("LEVEL 1", { exact: true }).click();
await page.waitForSelector("canvas");
await waitPlaying();

const canvasSize = await state(() => {
  const c = document.querySelector("canvas");
  return { w: c.clientWidth, h: c.clientHeight };
});
record("the WebGL canvas fills the window", canvasSize.w === 1280 && canvasSize.h === 720, `${canvasSize.w}x${canvasSize.h}`);

const gl = await state(() => {
  const r = window.__ironline.renderer.renderer;
  const ctx = r.getContext();
  let meshes = 0;
  window.__ironline.renderer.scene.traverse((o) => {
    if (o.isMesh) meshes++;
  });
  return {
    lost: ctx.isContextLost(),
    triangles: r.info.render.triangles,
    calls: r.info.render.calls,
    meshes,
  };
});
record(
  "three.js is drawing real geometry",
  !gl.lost && gl.triangles > 50 && gl.calls > 5 && gl.meshes > 100,
  `${gl.triangles} triangles in view, ${gl.calls} draw calls, ${gl.meshes} meshes in the scene`,
);

const hudText = (await page.locator("body").innerText()).replace(/\s+/g, " ");
record(
  "the HUD shows level, wave, enemies, health and ammo",
  ["HEALTH", "ARMOR", "SPRINT", "1/3", "OUTPOST COURTYARD", "PISTOL"].every((k) => hudText.includes(k)),
  hudText.slice(0, 120),
);
const radarBox = await page.getByTestId("radar").boundingBox();
record("the tactical radar is on screen", !!radarBox && radarBox.width > 100 && radarBox.height > 100, JSON.stringify(radarBox));
await noOverflow("play view");
await shot("03-level1");

// ---- the bottom bar must be a single row whose three zones never overlap,
//      at the reference width and at the narrow 845px layout.
const hudZones = async () =>
  state(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x0: Math.round(r.left), x1: Math.round(r.right), y0: Math.round(r.top), y1: Math.round(r.bottom) };
    };
    return {
      vitals: rect(".hud-zone-vitals"),
      weapons: rect(".hud-zone-weapons"),
      ammo: rect(".hud-zone-ammo"),
      slots: document.querySelectorAll(".hud-slot").length,
      vw: window.innerWidth,
      vh: window.innerHeight,
    };
  });
const zonesClear = (z) => {
  if (!z.vitals || !z.weapons || !z.ammo) return false;
  const inside = (a) => a.x0 >= 0 && a.x1 <= z.vw && a.y1 <= z.vh;
  // A 1px tolerance: the gap is 14px, so any real overlap shows up here.
  const noOverlap = z.vitals.x1 <= z.weapons.x0 + 1 && z.weapons.x1 <= z.ammo.x0 + 1;
  return inside(z.vitals) && inside(z.weapons) && inside(z.ammo) && noOverlap && z.slots === 8;
};
const wide = await hudZones();
record("the bottom HUD zones do not overlap at 1280x720", zonesClear(wide), JSON.stringify(wide));
await page.setViewportSize({ width: 845, height: 714 });
await page.waitForTimeout(250);
const narrow = await hudZones();
record("the bottom HUD zones do not overlap at 845x714", zonesClear(narrow), JSON.stringify(narrow));
await shot("03b-level1-narrow");
await page.setViewportSize({ width: 1280, height: 720 });
await page.waitForTimeout(250);

// ---- movement
const start = await player();
await hold(["KeyW"], 500);
const fwd = await player();
record("W walks forward", Math.hypot(fwd.x - start.x, fwd.z - start.z) > 1.2, `${start.z.toFixed(2)} -> ${fwd.z.toFixed(2)}`);
await hold(["KeyS"], 500);
const back = await player();
record("S walks backward", Math.hypot(back.x - fwd.x, back.z - fwd.z) > 1.2);
await hold(["KeyA"], 500);
const left = await player();
record("A strafes left", Math.hypot(left.x - back.x, left.z - back.z) > 1.2);
await hold(["KeyD"], 500);
const right = await player();
record("D strafes right", Math.hypot(right.x - left.x, right.z - left.z) > 1.2);

// Compare live speeds rather than distances: the new cover props mean a
// distance walk can clip a crate and under-report.
const speedOf = async (keys) => {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(350);
  const v = await state(() => window.__ironline.world.player.moveSpeed);
  for (const k of keys) await page.keyboard.up(k);
  await page.waitForTimeout(150);
  return v;
};
const straight = await speedOf(["KeyW"]);
const diagonal = await speedOf(["KeyW", "KeyD"]);
record("diagonal travel is not faster than straight", Math.abs(diagonal - straight) < straight * 0.15, `${straight.toFixed(2)} vs ${diagonal.toFixed(2)}`);
// Stamina is finite, so compare live speeds rather than distances that depend
// on how much sprint earlier steps used up.
await page.keyboard.down("KeyW");
await page.waitForTimeout(300);
const walkSpeed = await state(() => window.__ironline.world.player.moveSpeed);
await page.keyboard.up("KeyW");
await page.waitForTimeout(2500);
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
await page.waitForTimeout(300);
const sprintSpeed = await state(() => window.__ironline.world.player.moveSpeed);
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
record("sprinting is faster than walking", sprintSpeed > walkSpeed * 1.3, `${walkSpeed.toFixed(2)} vs ${sprintSpeed.toFixed(2)} m/s`);

await page.keyboard.press("Space");
await page.waitForFunction(() => window.__ironline.world.player.y > 0.3, null, { timeout: 4000 }).catch(() => {});
const air = await player();
record("Space jumps", air.y > 0.3, `y ${air.y.toFixed(2)}`);
await page.waitForFunction(() => window.__ironline.world.player.onGround, null, { timeout: 4000 }).catch(() => {});
const landed = await player();
record("the player lands again", landed.y === 0 && (await state(() => window.__ironline.world.player.onGround)));

const eyeBefore = await state(() => window.__ironline.world.eye().y);
await page.keyboard.down("KeyC");
await page.waitForTimeout(400);
const eyeCrouched = await state(() => window.__ironline.world.eye().y);
await page.keyboard.up("KeyC");
await page.waitForTimeout(400);
const eyeAfter = await state(() => window.__ironline.world.eye().y);
record(
  "C crouches and stands back up",
  eyeCrouched < eyeBefore - 0.4 && Math.abs(eyeAfter - eyeBefore) < 0.05,
  `${eyeBefore.toFixed(2)} -> ${eyeCrouched.toFixed(2)} -> ${eyeAfter.toFixed(2)}`,
);

// ---- mouse look through real pointer lock
await page.mouse.click(640, 360);
await page.waitForTimeout(200);
const locked = await state(() => document.pointerLockElement !== null);
record("clicking the view captures the mouse", locked);
if (locked) {
  const before = await player();
  await page.mouse.move(700, 360, { steps: 6 });
  await page.mouse.move(820, 300, { steps: 6 });
  await page.waitForTimeout(120);
  const after = await player();
  record(
    "moving the mouse turns the camera",
    Math.abs(after.yaw - before.yaw) > 0.05 && Math.abs(after.pitch - before.pitch) > 0.02,
    `yaw ${before.yaw.toFixed(2)} -> ${after.yaw.toFixed(2)}, pitch ${before.pitch.toFixed(2)} -> ${after.pitch.toFixed(2)}`,
  );
  await page.mouse.move(640, 360, { steps: 4 });
}
const beforeTurn = await player();
await hold(["ArrowLeft"], 400);
const afterTurn = await player();
record("the arrow keys also turn the view", Math.abs(afterTurn.yaw - beforeTurn.yaw) > 0.3);

// ---- firing, ADS, reload
const ammo0 = await state(() => window.__ironline.world.ammo[0]);
await page.mouse.down();
await page.waitForTimeout(120);
await page.mouse.up();
await page.waitForTimeout(120);
const afterShot = await state(() => ({
  ammo: window.__ironline.world.ammo[0],
  shots: window.__ironline.world.shots,
  tracers: window.__ironline.renderer.tracers.length + window.__ironline.renderer.flashes.length,
}));
record("left click fires the pistol", afterShot.ammo === ammo0 - 1 && afterShot.shots >= 1, `ammo ${ammo0} -> ${afterShot.ammo}`);

// ---- audio: measure the real master bus while sounds play
const audio = () => state(() => window.__ironlineSound.debugState);
const peakDuring = (ms) =>
  state(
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

const audioState = await audio();
record(
  "the audio context exists and is running in play",
  audioState.unlocked && audioState.state === "running" && audioState.gain > 0,
  JSON.stringify(audioState),
);
// Silence is measured while the game is paused, so an enemy shot or a
// telegraph cue cannot land in the window; the recorded shot tail is given
// time to finish first.
await page.keyboard.press("Escape");
await page.getByRole("button", { name: "Resume" }).waitFor({ timeout: 5000 });
await page.waitForTimeout(2500);
const silence = await peakDuring(600);
record("silence measures as silence", silence < 0.01, `peak ${silence.toFixed(4)}`);
await page.getByRole("button", { name: "Resume" }).click();
await waitPlaying();
await page.waitForTimeout(200);

await page.mouse.down();
const shotPeak = await peakDuring(250);
await page.mouse.up();
record("firing produces real audio on the master bus", shotPeak > 0.05, `peak ${shotPeak.toFixed(3)}`);

// R is no longer a reload key: it must not start a reload.
await page.keyboard.press("Digit1");
await page.waitForTimeout(400);
await state(() => {
  window.__ironline.world.reloading = 0;
  window.__ironline.world.ammo[0] = 7;
});
await page.keyboard.press("KeyR");
await page.waitForTimeout(300);
const afterR = await state(() => ({ reloading: window.__ironline.world.reloading, ammo: window.__ironline.world.ammo[0] }));
record("R does not reload", afterR.reloading === 0 && afterR.ammo === 7, JSON.stringify(afterR));

// V is the fire key, and holding it keeps an automatic gun firing.
await page.keyboard.press("Digit2");
await page.waitForFunction(() => window.__ironline.world.slot === 2 && window.__ironline.world.switchTimer === 0, null, { timeout: 5000 }).catch(() => {});
const shotsBeforeV = await state(() => window.__ironline.world.shots);
await page.keyboard.down("KeyV");
await page.waitForTimeout(700);
const shotsHeld = await state(() => window.__ironline.world.shots);
await page.keyboard.up("KeyV");
record("V fires, and holding V keeps an automatic gun firing", shotsHeld - shotsBeforeV >= 3, `shots ${shotsBeforeV} -> ${shotsHeld}`);

// Each gun must sound different: fire one shot per gun and compare signatures.
const signatures = [];
for (const slot of [1, 2, 3, 4, 5, 6]) {
  await page.keyboard.press(`Digit${slot}`);
  await page.waitForFunction((s) => window.__ironline.world.slot === s && window.__ironline.world.switchTimer === 0, slot, { timeout: 5000 }).catch(() => {});
  await page.mouse.down();
  const p = await peakDuring(260);
  await page.mouse.up();
  await page.waitForTimeout(450);
  signatures.push(Number(p.toFixed(3)));
}
record("all six guns are audible", signatures.every((p) => p > 0.05), signatures.join(" "));
record("the guns do not all sound identical", new Set(signatures).size >= 3, signatures.join(" "));

// Mute must really silence the bus, and unmuting must bring it back.
await page.keyboard.press("KeyM");
await page.waitForTimeout(150);
const mutedState = await audio();
await page.mouse.down();
const mutedPeak = await peakDuring(250);
await page.mouse.up();
record("M mutes the master bus to silence", mutedState.muted && mutedState.gain === 0 && mutedPeak < 0.01, `${JSON.stringify(mutedState)}, peak ${mutedPeak.toFixed(4)}`);
await page.keyboard.press("KeyM");
await page.waitForTimeout(150);
const unmutedState = await audio();
await page.mouse.down();
const unmutedPeak = await peakDuring(250);
await page.mouse.up();
record("unmuting restores audio", !unmutedState.muted && unmutedState.gain > 0 && unmutedPeak > 0.05, `${JSON.stringify(unmutedState)}, peak ${unmutedPeak.toFixed(3)}`);

await page.keyboard.press("Digit1");
await page.waitForTimeout(400);

await page.mouse.down({ button: "right" });
await page.waitForTimeout(500);
const ads = await state(() => ({ ads: window.__ironline.world.ads, fov: window.__ironline.renderer.camera.fov }));
await page.mouse.up({ button: "right" });
record("right click aims down sights and narrows the field of view", ads.ads > 0.95 && ads.fov < 62, `ads ${ads.ads.toFixed(2)}, fov ${ads.fov.toFixed(1)}`);
await page.waitForTimeout(400);

// An empty magazine reloads by itself.
await state(() => {
  window.__ironline.world.ammo[0] = 0;
});
await page.waitForFunction(() => window.__ironline.world.reloading > 0, null, { timeout: 3000 }).catch(() => {});
const autoReloading = await state(() => window.__ironline.world.reloading > 0);
await page.waitForFunction(() => window.__ironline.world.reloading === 0, null, { timeout: 8000 }).catch(() => {});
const reloaded = await state(() => window.__ironline.world.ammo[0]);
record("an empty magazine reloads automatically", autoReloading && reloaded === 12, `ammo ${reloaded}`);

// ---- slot 7 is Bombs: label, bomb in hand with a sparking fuse, V throw.
await page.keyboard.press("Digit7");
await page.waitForFunction(() => window.__ironline.world.boom === true, null, { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(500);
const slot7 = await state(() => ({
  boom: window.__ironline.world.boom,
  strip: Array.from(document.querySelectorAll(".hud-slot-name")).map((n) => n.textContent),
  ammoName: document.querySelector(".hud-ammo-name")?.textContent,
  ammoCount: document.querySelector(".hud-ammo-count")?.textContent,
  viewmodel: window.__ironline.renderer.boom.root.visible,
  sparkOpacity: window.__ironline.renderer.boom.spark.opacity,
}));
record("slot 7 reads Bombs", slot7.boom && slot7.strip.includes("Bombs") && slot7.ammoName === "BOMBS", JSON.stringify(slot7));
record("selecting 7 shows the bomb in hand", slot7.viewmodel === true);
const sparkSamples = [];
for (let i = 0; i < 6; i++) {
  sparkSamples.push(await state(() => window.__ironline.renderer.boom.spark.opacity));
  await page.waitForTimeout(70);
}
record("the fuse spark flickers every frame", new Set(sparkSamples.map((v) => v.toFixed(3))).size > 1, sparkSamples.map((v) => v.toFixed(3)).join(" "));
await shot("05-bombs");

// Stage a deterministic throw at a marked point with enemies around it.
const staged = await state(() => {
  const w = window.__ironline.world;
  const p = w.player;
  w.enemies.length = 0;
  p.invuln = 999;
  p.sprinting = false;
  const eye = w.eye();
  p.pitch = Math.atan2(-eye.y, 12);
  p.recoilPitch = 0;
  p.recoilYaw = 0;
  const t = w.aimPoint();
  const inside = w.spawnEnemy("rifleman", { x: t.x + 0.5, z: t.z - 1 });
  const edge = w.spawnEnemy("heavy", { x: t.x, z: t.z + 5.5 });
  const outside = w.spawnEnemy("rifleman", { x: t.x, z: t.z + 10 });
  for (const e of w.enemies) {
    e.grenadeCooldown = 999;
    e.stagger = 999;
  }
  return { target: t, ids: [inside?.id, edge?.id, outside?.id] };
});
// Record the arc and the blast from inside the page so nothing is lost between
// animation frames.
await state(() => {
  const w = window.__ironline.world;
  const rec = (window.__bombQa = { peakY: -Infinity, blasts: [] });
  const step = w.step.bind(w);
  w.step = (dt, input) => {
    step(dt, input);
    for (const q of w.projectiles) if (q.kind === "bomb") rec.peakY = Math.max(rec.peakY, q.y);
  };
  const blast = w.blast.bind(w);
  w.blast = (x, y, z, radius, ...rest) => {
    rec.blasts.push({ x, y, z, radius });
    return blast(x, y, z, radius, ...rest);
  };
});
await page.keyboard.down("KeyV");
await page.waitForTimeout(150);
await page.keyboard.up("KeyV");
const thrown = await state(() => {
  const p = window.__ironline.world.projectiles.find((q) => q.kind === "bomb");
  return p ? { x: p.x, y: p.y, z: p.z, target: p.target } : null;
});
record("V throws a bomb at the marked point", !!thrown && !!thrown.target, JSON.stringify(thrown));
await page.waitForFunction(() => !window.__ironline.world.projectiles.some((q) => q.kind === "bomb"), null, { timeout: 6000 }).catch(() => {});
const blast = await state(() => {
  const w = window.__ironline.world;
  return {
    qa: window.__bombQa,
    alive: w.enemies.map((e) => ({ id: e.id, alive: e.alive })),
  };
});
record("the bomb arcs upward", blast.qa.peakY > (thrown ? thrown.y : 0) + 0.5, `start y ${thrown ? thrown.y.toFixed(2) : "n/a"}, peak ${blast.qa.peakY.toFixed(2)}`);
const lastBlast = blast.qa.blasts[blast.qa.blasts.length - 1];
record(
  "the bomb lands on the marked point",
  !!lastBlast && Math.hypot(lastBlast.x - staged.target.x, lastBlast.y - staged.target.y, lastBlast.z - staged.target.z) < 0.05,
  JSON.stringify({ target: staged.target, blast: lastBlast }),
);
record(
  "every enemy in the blast radius dies",
  blast.alive.filter((e) => staged.ids.slice(0, 2).includes(e.id)).every((e) => !e.alive) &&
    blast.alive.filter((e) => staged.ids[2] === e.id).every((e) => e.alive),
  JSON.stringify(blast.alive),
);
await page.keyboard.press("Digit1");
await page.waitForTimeout(400);
await shot("04-firing");

// ---- clear level 1 with real fire: an aimbot drives yaw/pitch to the nearest
// enemy in line of sight and the real mouse button fires.
async function fight(maxRounds) {
  let sinceFire = 0;
  let strafe = null;
  const setStrafe = async (key) => {
    if (strafe === key) return;
    if (strafe) await page.keyboard.up(strafe);
    strafe = key;
    if (strafe) await page.keyboard.down(strafe);
  };
  for (let i = 0; i < maxRounds; i++) {
    const st = await state(() => {
      const w = window.__ironline.world;
      const p = w.player;
      const eye = w.eye();
      let best = null;
      let bd = Infinity;
      for (const e of w.enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d < bd && w.canSee(eye, { x: e.x, y: e.y + 1.0, z: e.z })) {
          bd = d;
          best = e;
        }
      }
      if (best) {
        const dx = best.x - eye.x;
        const dz = best.z - eye.z;
        p.yaw = Math.atan2(-dx, -dz);
        p.pitch = Math.atan2(best.y + 1.0 - eye.y, Math.hypot(dx, dz));
      }
      const d = best ? Math.hypot(best.x - eye.x, best.z - eye.z) : Infinity;
      return {
        phase: w.phase,
        target: best !== null,
        reloading: w.reloading > 0,
        ammo: w.ammo[w.slot - 1],
        hp: p.hp,
        wave: w.wave,
        left: w.enemies.filter((e) => e.alive).length + w.spawnQueue.length,
        d,
      };
    });
    if (st.phase !== "playing") return st.phase;
    if (!st.target && st.left > 0) {
      // No clear shot from here: walk forward to find one, like a player would.
      await setStrafe(null);
      await page.keyboard.down("KeyW");
      await page.waitForTimeout(160);
      await page.keyboard.up("KeyW");
      continue;
    }
    // A player does not stand still in the open. Circle while shooting so the
    // run does not depend on the browser's frame timing.
    await setStrafe(Math.floor(i / 18) % 2 === 0 ? "KeyA" : "KeyD");
    if (st.target && !st.reloading && st.ammo > 0 && sinceFire >= 6) {
      await page.mouse.down();
      await page.waitForTimeout(50);
      await page.mouse.up();
      sinceFire = 0;
    } else {
      sinceFire++;
      await page.waitForTimeout(90);
    }
  }
  await setStrafe(null);
  return (await state(() => window.__ironline.world.phase)) ?? "playing";
}

await fight(900);
// Score must be visibly labelled in the HUD and match the simulation value.
// The HUD is pushed at 30 Hz, so wait for the last snapshot to catch up with
// the simulation rather than racing it.
await page
  .waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="score"]');
      return el && Number(el.textContent.replace(/\D/g, "")) === window.__ironline.world.score;
    },
    null,
    { timeout: 3000 },
  )
  .catch(() => {});
const hudScore = Number((await page.getByTestId("score").innerText()).replace(/\D/g, ""));
const simScore = await state(() => window.__ironline.world.score);
record(
  "the HUD shows a labelled SCORE that matches the simulation",
  (await page.getByTestId("score").isVisible()) &&
    (await page.locator("span", { hasText: /^SCORE$/ }).first().isVisible()) &&
    hudScore === simScore &&
    simScore > 0,
  `HUD ${hudScore}, sim ${simScore}`,
);
const end = await state(() => {
  const w = window.__ironline.world;
  return { phase: w.phase, wave: w.wave, waves: w.waveCount, kills: w.kills, shots: w.shots, hits: w.hits, hp: w.player.hp };
});
record("level 1 can be cleared with the pistol", end.phase === "victory", `phase ${end.phase}, wave ${end.wave}/${end.waves}, kills ${end.kills}, ${end.hits}/${end.shots} hits, hp ${Math.round(end.hp)}`);
record("every wave was played", end.wave === end.waves, `${end.wave}/${end.waves}`);

// React renders the victory screen one frame after the simulation ends.
await page.getByRole("button", { name: "Next Level" }).waitFor({ timeout: 5000 }).catch(() => {});
const victoryText = (await page.locator("body").innerText()).replace(/\s+/g, " ");
record(
  "the victory screen shows the summary and the next level",
  ["Level clear", "Next Level", "Accuracy", "Headshots", "Kills", "Time"].every((k) =>
    victoryText.toLowerCase().includes(k.toLowerCase()),
  ),
  victoryText.slice(-160),
);
await shot("05-victory");
const saved = await state(() => JSON.parse(localStorage.getItem("ironline.v1")));
record("clearing a level is saved", saved.cleared === 1 && saved.bestScore > 0, `cleared ${saved.cleared}, best ${saved.bestScore}`);

// ---------------------------------------------------------- level 2 guns
await page.getByRole("button", { name: "Next Level" }).click();
await waitPlaying();
const unlocked = await state(() => window.__ironline.world.unlocked);
record("level 2 also starts with every gun", unlocked === 6, `unlocked ${unlocked}`);
await page.keyboard.press("Digit2");
await page.waitForTimeout(150);
record("key 2 selects the SMG", (await state(() => window.__ironline.world.slot)) === 2);
await page.keyboard.press("Digit5");
await page.waitForTimeout(150);
record("key 5 selects the Marksman on level 2", (await state(() => window.__ironline.world.slot)) === 5);
await shot("06-level2");

// ---------------------------------------------------------------- pause
await page.keyboard.press("Escape");
await page.waitForTimeout(250);
const pauseText = (await page.locator("body").innerText()).replace(/\s+/g, " ");
record(
  "Esc pauses with resume, restart, settings and controls",
  ["Paused", "Resume", "Restart Level", "Main Menu", "Mouse sensitivity", "Invert Y axis"].every((k) => pauseText.includes(k)),
);
record("pausing releases the mouse", await state(() => document.pointerLockElement === null));
await shot("07-pause");
await page.getByRole("button", { name: "Resume" }).click();
await page.waitForTimeout(200);
record("Resume returns to play", (await state(() => window.__ironline.world.phase)) === "playing");

await page.keyboard.press("KeyM");
await page.waitForTimeout(150);
record("M mutes and the choice is saved", (await state(() => JSON.parse(localStorage.getItem("ironline.v1")).muted)) === true);
await page.keyboard.press("KeyM");

// -------------------------------------------------------------- defeat
await state(() => {
  const w = window.__ironline.world;
  w.player.invuln = 0;
  w.player.armor = 0;
  w.damagePlayer(999, w.player.x, w.player.z - 5);
});
await page.waitForTimeout(350);
const defeatText = (await page.locator("body").innerText()).replace(/\s+/g, " ");
record("losing all health shows Retry and Main Menu", defeatText.includes("Retry") && defeatText.includes("Main Menu"), defeatText.slice(-120));
await shot("08-defeat");
await page.getByRole("button", { name: "Retry" }).click();
await waitPlaying();
const retried = await state(() => ({ phase: window.__ironline.world.phase, hp: window.__ironline.world.player.hp }));
record("Retry restarts the level with full health", retried.phase === "playing" && retried.hp === 100);

// ------------------------------------------------------------- training
await page.goto(QA, { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Training" }).click();
await page.waitForSelector("canvas");
await waitPlaying();
const training = await state(() => {
  const w = window.__ironline.world;
  return { step: w.demo?.step, unlocked: w.unlocked, targets: w.targets.length, caption: w.demoCaption() };
});
record(
  "training opens with every gun and practice targets",
  training.step === "move" && training.unlocked === 6 && training.targets > 0,
  `step ${training.step}, unlocked ${training.unlocked}, targets ${training.targets}`,
);
await shot("09-training");
for (const slot of [1, 2, 3, 4, 5, 6]) {
  await page.keyboard.press(`Digit${slot}`);
  await page.waitForTimeout(120);
  const s = await state(() => window.__ironline.world.slot);
  if (s !== slot) record(`training can select gun ${slot}`, false, `slot ${s}`);
}
record("every gun is selectable in training", (await state(() => window.__ironline.world.slot)) === 6);

// The Marksman scope: hold ADS and check the HUD overlay appears.
await page.mouse.click(640, 360);
await page.waitForFunction(() => document.pointerLockElement !== null, null, { timeout: 5000 });
await page.keyboard.press("Digit5");
await page.waitForTimeout(600);
await page.mouse.down({ button: "right" });
await page.waitForTimeout(700);
const scoped = await state(() => ({ scoped: window.__ironline.world.hud().scoped, fov: window.__ironline.renderer.camera.fov }));
await shot("10-scope");
await page.mouse.up({ button: "right" });
record("the Marksman swaps to a scope when aiming", scoped.scoped && scoped.fov < 30, `scoped ${scoped.scoped}, fov ${scoped.fov.toFixed(1)}`);

// ------------------------------------------------------------- phase 1
// 1. A session that is playing but has never captured the mouse must hold the
//    world: no clock, no enemies, no bullets. The first click releases the hold.
await page.goto(QA, { waitUntil: "domcontentloaded" });
await page.getByRole("button", { name: "Campaign" }).click();
await page.getByText("LEVEL 1", { exact: true }).click();
await page.waitForSelector("canvas");
await waitPlaying();
const holdSnapshot = () =>
  state(() => {
    const w = window.__ironline.world;
    return { held: w.held, time: w.time, enemies: w.enemies.length, bullets: w.bullets.length, wave: w.wave };
  });
// One frame must run after the title hands over before the hold is asserted.
await page.waitForTimeout(300);
const hold0 = await holdSnapshot();
await page.waitForTimeout(1500);
const hold1 = await holdSnapshot();
record(
  "the world is held while the mouse is uncaptured",
  hold0.held && hold1.held && hold1.time === hold0.time && hold1.enemies === hold0.enemies && hold1.bullets === hold0.bullets && hold1.wave === hold0.wave,
  `time ${hold0.time.toFixed(2)} -> ${hold1.time.toFixed(2)}, enemies ${hold1.enemies}, bullets ${hold1.bullets}`,
);
await page.mouse.click(640, 360);
await page.waitForFunction(() => document.pointerLockElement !== null && !window.__ironline.world.held, null, { timeout: 5000 }).catch(() => {});
const released = await state(() => ({ locked: document.pointerLockElement !== null, held: window.__ironline.world.held }));
record("the first click captures the mouse and releases the hold", released.locked && !released.held, JSON.stringify(released));

// 2. Toggling bloom from the pause menu must not rebuild the session.
await page.keyboard.press("Escape");
await page.waitForTimeout(300);
const sessionSnapshot = () =>
  state(() => {
    const w = window.__ironline.world;
    const p = w.player;
    return { phase: w.phase, x: p.x, z: p.z, slot: w.slot, score: w.score, wave: w.wave, time: w.time };
  });
const beforeBloom = await sessionSnapshot();
await page.getByRole("switch", { name: "Post-processing (bloom)" }).click();
await page.waitForTimeout(400);
const afterBloom = await sessionSnapshot();
const sameSession = (a, b) =>
  a.phase === b.phase && a.x === b.x && a.z === b.z && a.slot === b.slot && a.score === b.score && a.wave === b.wave && a.time === b.time;
record(
  "the bloom toggle preserves pause state, weapon, score and position",
  sameSession(beforeBloom, afterBloom),
  `${JSON.stringify(beforeBloom)} -> ${JSON.stringify(afterBloom)}`,
);
record("bloom preference is stored device-locally", (await state(() => localStorage.getItem("ironline.gfx"))) === "off");
await page.getByRole("switch", { name: "Post-processing (bloom)" }).click();
await page.getByRole("button", { name: "Resume" }).click();
await page.waitForTimeout(200);

// 3. The match clock must stop once the run is over.
await state(() => {
  const w = window.__ironline.world;
  w.player.invuln = 0;
  w.player.armor = 0;
  w.damagePlayer(999, w.player.x, w.player.z - 5);
});
await page.waitForTimeout(400);
const endSnapshot = () => state(() => ({ phase: window.__ironline.world.phase, time: window.__ironline.world.time }));
const end0 = await endSnapshot();
await page.waitForTimeout(1200);
const end1 = await endSnapshot();
record(
  "the summary time is frozen after defeat",
  end0.phase === "defeat" && end1.phase === "defeat" && end1.time === end0.time,
  `time ${end0.time.toFixed(2)} -> ${end1.time.toFixed(2)}`,
);

// ------------------------------------------------- every level is open at once
// Start from a brand-new save: no level cleared, so this proves nothing is gated.
await state(() =>
  localStorage.setItem(
    "ironline.v1",
    JSON.stringify({ version: 1, cleared: 0, muted: false, bestScore: 0, trainingDone: false, settings: { sensitivity: 1, invertY: false, volume: 0.8 } }),
  ),
);
const looks = [];
for (const n of [1, 2, 3, 4, 5, 6]) {
  await page.goto(QA, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Campaign" }).click();
  await page.getByText(`LEVEL ${n}`, { exact: true }).click();
  await waitPlaying();
  const info = await state(() => {
    const w = window.__ironline.world;
    return {
      id: w.level.id,
      name: w.level.name,
      sky: w.level.sky.top,
      darkness: w.level.sky.darkness,
      hpMult: w.level.hpMult,
      waves: w.waveCount,
      props: w.level.props.length,
      unlocked: w.unlocked,
    };
  });
  looks.push(info);
  await shot(`2${n}-level${n}`);
  record(
    `level ${n} opens on a fresh save and plays`,
    info.id === n && info.waves > 0 && info.unlocked === 6,
    `${info.name}, ${info.waves} waves, ${info.props} props, ${info.unlocked} guns`,
  );
}
record("the six levels use six different skies", new Set(looks.map((l) => l.sky)).size === 6, looks.map((l) => l.sky).join(" "));
record("enemy health rises with every level", looks.every((l, i) => i === 0 || l.hpMult > looks[i - 1].hpMult), looks.map((l) => l.hpMult).join(" < "));

record("zero console errors and zero page errors", errors.length === 0, errors.join(" ; "));

await browser.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exitCode = 1;
