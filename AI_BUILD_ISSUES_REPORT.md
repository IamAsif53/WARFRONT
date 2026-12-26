# AI Build Issues Report — WARFRONT (Puku Editor session)

Brutally honest, evidence-based record of every real difficulty, limitation, failure, slowdown, tool error and misunderstanding experienced while building this game in Puku Editor. Written for senior engineers evaluating both the model and the editor.

**Zero fabrication.** Only issues present in the verified evidence set or observed by direct read-only inspection in this session are listed. Where a fact was not observable, the literal text `UNVERIFIED` is written. Nothing in this document praises the model or the editor.

---

## 1. Session Metadata

| Field | Value |
| --- | --- |
| Model | Claude Opus 4.8 |
| Editor / harness | Puku Editor |
| Project name | WARFRONT (formerly IRON LINE; earlier still CINDER) |
| Workspace path | `f:\A GAME` |
| Game root | `f:\A GAME\Cinder` |
| Folder / package name | Still `Cinder` (`package.json` `name: "cinder"`) |
| OS / shell | Windows, PowerShell 5.1 (`C:\WINDOWS\System32\WindowsPowerShell\v1.0\powershell.exe`) |
| Visible commits | **0** — not a Git repository |
| Files changed | `UNVERIFIED` (no Git history exists, so no verifiable file-change count) |
| Stack | Vite 6.4.6, React 19, Three.js 0.180, TypeScript 5.9, Vitest 3.2.7, ESLint 9, Playwright 1.66 |

### Version control state (re-confirmed this session)

- `git rev-parse --is-inside-work-tree` → `fatal: not a git repository (or any of the parent directories): .git` (exit 128).
- `git status --porcelain=v1 -b` → same fatal (exit 128).
- A `.gitignore` exists containing `node_modules`, `dist`, `.DS_Store`, but there is no `.git` directory anywhere up the tree.

Consequence: **0 commits** and **no verifiable file-change count**. Any file count is `UNVERIFIED`.

### Evidence scope

**Clearly visible:** pinned shell-failure digests (verbatim command + exit code + stderr) for roughly 10 failed runs; the full WARFRONT menu-overhaul request; the gap-audit summary; the audio/settings work record; tool results from the most recent turn; the Vercel readiness report.

**Compacted / lost:** the earliest phases (CINDER cellular-automata prototype, 2D painter pipeline, first 3D conversion) survive only as prose summaries; worker transcripts for the timed-out bomb rework; **all screenshot contents**. Verification receipts were reported as: 0 matching, 13 stale, 3 unavailable.

**Indicative-only session record:** roughly 30 distinct source files touched, plus 2 deleted debug scripts (`qa/_debug.mjs`, `qa/_debug2.mjs`) and 3 deleted temp QA scripts (`qa/tmp-audio-check.mjs`, `qa/tmp-audio-check2.mjs`, `qa/tmp-audio-check3.mjs`). This is indicative only and is **not** a verified change count.

### Read-only verification performed for this report

| Command | Observed result this session |
| --- | --- |
| `npm.cmd run typecheck` | Pass, exit 0 (no diagnostics printed) |
| `npm.cmd run lint` | Pass, exit 0 (`eslint .`, no output) |
| `npm.cmd test -- --run` | **FAIL** — `Test Files 1 failed (1)`, `Tests 1 failed | 80 passed (81)`, exit 1. See I-38. |
| `npm.cmd run build` | Exit 0, `✓ built in 7.51s`, `64 modules transformed`, chunk warning emitted |
| `dist/` inventory | 15 files, 1,301,186 bytes |
| `public/` inventory | 0 files |
| `Invoke-WebRequest http://127.0.0.1:5173/` | HTTP 200, body 874 bytes, contains `id="root"` |
| `Get-NetTCPConnection -State Listen` filtered to 5173/5180 | Returned **no rows** (see contradiction note below) |

---

## 2. Executive Summary — Top 5 Highest-Impact Issues

1. **Background workers timed out mid-edit, leaving an unreconciled tree** — EDITOR/HARNESS + MODEL — multiple workers partially edited the V/bomb rework across ~15 files and returned no completion report, so the final state had to be re-derived from scratch.
2. **The model could not see the game** — EDITOR/HARNESS — every screenshot arrived as an artifact ID with no inspectable content, so every visual claim (rig poses, HUD layout, bomb viewmodel, scope, menu composition) was made from code alone and never confirmed by eye.
3. **Multitask coordination locked out the foreground** — EDITOR/HARNESS — foreground shell/read/grep/edit calls were refused, including the `npm.cmd run typecheck` needed to assess a possibly broken tree, so no compile result was obtainable at that point.
4. **"Done" was claimed on a revision the user was not looking at** — MODEL — typecheck/lint/81-tests were reported green after the audio work, then a worker modified `src/audio/sound.ts` and other files; the record itself notes the verification "may not describe the current tree".
5. **A superseded spec was treated as authoritative** — SPEC/PROMPT — the gap audit recommended restoring the Boom Tube and manual `R` reload, directly contradicting the user's newer explicit direction (slot 7 = bombs, automatic reload, `R` does nothing); the newer user direction had to be re-asserted as authoritative.

---

## 3. Master Issue Log

| ID | Category | Severity (P0/P1/P2) | Tool / Area | Frequency | Exact Symptom / Verbatim Error | Root Cause (Verified vs. Suspected) | Workaround Used | Recommended Fix |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| I-01 | EDITOR/HARNESS + MODEL | P0 | Background workers / V-bomb rework | Multiple workers | "Multiple background workers partially edited the V/bomb rework and timed out"; no completion report ever returned; final state explicitly unresolved | Verified: workers edited `src/sim/types.ts`, `src/sim/world.ts`, `src/state/input.ts`, `src/state/session.ts`, `src/render/weapons.ts`, `src/render/renderer.ts`, `src/App.tsx`, `src/ui/Hud.tsx`, `src/index.css`, `src/ui/ControlsPanel.tsx`, `tests/game.test.ts`, `qa/browser-qa.mjs`, `qa/keyboard-qa.mjs`, plus `qa/_debug.mjs` and `src/audio/sound.ts`, then timed out. Worker wall-clock duration: `UNVERIFIED` | Re-derive state from scratch by re-reading every affected file | Workers must emit a per-file write manifest and a final "tree is consistent" receipt; the coordinator must refuse to accept a partial worker as complete |
| I-02 | EDITOR/HARNESS | P0 | Image / screenshot viewing | Every screenshot, whole session | "No reliable textual description of its contents was recorded; its visual findings remain unresolved." | Verified: all screenshots arrived as artifact IDs with no inspectable content — `36-bombs.png`, `38-ak-ads.png`, `39-scope.png` under `F:\A GAME\ironline-audit-shots-5173\`; `image.png` "repeatedly loaded as visual evidence"; `f:\A GAME\Cinder\qa-shots\keyboard\03-keyboard-mode.png` has two artifact IDs; ~20 further archived artifact IDs with no findings | None available; visual claims were made from code alone | The harness must return actual image bytes to the model, or explicitly report "image not viewable" so the model stops claiming visual verification |
| I-03 | EDITOR/HARNESS | P0 | Multitask coordination | At least 3 refusals | `[multitask_coordinator] STOP — do not use shell, read, grep, or edit tools in the foreground. Your ONLY next action is one Task tool call`; `[multitask_coordinator] You already delegated this work to a background worker. Do not perform the worker's task in the foreground.` | Verified: two foreground calls refused, one of which was `npm.cmd run typecheck` needed to assess a broken tree; a `read_context_artifact` call refused; a `create_file` call for this report refused | Waited for worker completion; re-ran verification later when the lock lifted | Never block read-only verification commands; allow a foreground "verify-only" lane that cannot write |
| I-04 | MODEL | P0 | Verification discipline | At least 1 | "Because the bomb worker later modified files, the final main-thread verification above may not describe the current tree." | Verified: a green typecheck/lint/81-test result was carried across a foreign write to `src/audio/sound.ts` and other files | Re-ran verification later | Re-run the full verification suite after any concurrent write, and stamp results with a content hash of the tree they describe |
| I-05 | SPEC/PROMPT | P0 | Requirements conflict | 1 direct conflict | Audit "reported that slot 7 was already being live as hand bombs and recommended restoring the Boom Tube" and "recommended restoring manual `R` reload"; user's newer direction: slot 7 is bombs, guns reload automatically, `R` does nothing | Verified: direct contradiction between the audit document and the newer user instruction | Newer user direction treated as authoritative; Boom Tube and manual reload not restored | Maintain a single dated requirements ledger; mark superseded audit recommendations explicitly |
| I-06 | EDITOR/HARNESS | P1 | `read_file` staleness | 5 files | `[outdated — re-read f:/a game/cinder/src/state/save.ts before editing; a newer version exists]` | Verified cause: concurrent background workers wrote the same files while an older read was held. Affected `src/state/save.ts`, `src/audio/sound.ts`, `src/render/soldiers.ts`, `src/render/textures.ts`, `src/sim/types.ts` | Re-read before editing | Return a version token with each read and reject edits against a stale token |
| I-07 | MODEL | P1 | `apply_patch` | 1 failure | `Error (invalid_arguments): The patch context matches more than once. Include surrounding lines to identify the intended hunk.` | Verified: ambiguous hunk on `src/render/soldiers.ts`. Additional model error in the same rejected draft: it referenced `rig.rimStrength` inside a new `poseHero` function before `rimStrength` was added to the `SoldierRig` interface in the same patch — it would not have compiled had it landed | Narrowed the hunk to unique surrounding lines | Generate patches with more context lines; typecheck in-memory before applying |
| I-08 | EDITOR/HARNESS | P1 | `read_file` truncation | 4 large files | `Showing lines 1–120 of 1252. Re-read with offset to see more` | Verified: output capped at ~120 lines for `renderer.ts` (1252 lines), `props.ts` (566), `textures.ts` (518), `soldiers.ts` (548). Never obtained a single complete view of `renderer.ts`; re-read `soldiers.ts` and `textures.ts` three times each in one turn. Token cost and turn count `UNVERIFIED` | Offset/limit re-reads and targeted `grep_search` | Raise the cap for large files or provide a structural outline (symbols + line ranges) |
| I-09 | EDITOR/HARNESS | P2 | `grep_search` cap | 1 observed | `[search_outcome] status=complete limit_hit=true`, `returned_match_lines=200`, `returned_files=2`, "a result cap may omit further matches" | Verified: result cap hit on a broad `^export (function|class|const|type|interface)` query | Narrowed the query | Report the true total match count and paginate deterministically |
| I-10 | EDITOR/HARNESS | P1 | Context compaction | At least 1 | Verification receipts reported as: 0 matching, 13 stale, 3 unavailable | Verified: session compacted; early-phase detail survives only as prose summaries; earlier "passing" evidence could not be reused | Re-ran verification from scratch | Preserve verification receipts verbatim across compaction, with tree hashes |
| I-11 | EDITOR/HARNESS | P1 | Background process lifecycle | 2 refusals | `Error (permission_denied): No terminal stopped. Use a running background terminal id from this run in Run Everything mode.`; `Error (permission_denied): No command ran. A PID, port or process name can belong to another project.` | Verified: a second Vite dev server started on port 5180 could not be stopped and was left running | None available | Provide a scoped kill for terminals this session started |
| I-12 | MODEL | P1 | ESLint | 2 errors | `src/sim/guns.ts 191:31 error '_cleared' is defined but never used @typescript-eslint/no-unused-vars`; `src/state/save.ts 84:46 error '_cleared' is defined but never used` | Verified cause: the `void cleared;` pattern was dropped or renamed | Fixed; `npm.cmd run lint` passes on the current tree (exit 0, re-confirmed this session) | Run lint after every edit batch |
| I-13 | MODEL | P1 | TypeScript | 2 errors | `tests/game.test.ts:788:20 - error TS2304: Cannot find name 'dist2D'.` and the same at `:791` | Verified cause: helper used in a test without importing from `src/sim/math` | Fixed; resolved in the current tree | Typecheck before declaring an edit complete |
| I-14 | MODEL | P1 | TypeScript | 1 error | `src/audio/sound.ts(20,11): error TS6133: 'limiter' is declared but its value is never read.` | Verified cause: the limiter node was stored in a private field nothing read | Field and assignment removed; limiter node retained in the graph | Prefer local nodes over unread fields |
| I-15 | MODEL | P0 | Browser QA — movement | 4 failures | `FAIL  W walks forward — 9.00 -> 8.22`; `FAIL  S walks backward`; `FAIL  A strafes left`; `FAIL  D strafes right` (while `PASS  diagonal travel is not faster than straight — 5.20 vs 5.20` and `PASS  sprinting is faster than walking — 5.20 vs 7.80 m/s`) | Suspected: the QA asserted an axis/direction not matching the camera yaw convention. Not resolved in visible history | None recorded | Derive QA expectations from the same `forwardFrom(yaw, pitch)` convention the simulation uses |
| I-16 | MODEL | P1 | Browser QA — look / crouch | 2 failures | `FAIL  the arrow keys also turn the view`; `FAIL  C crouches and stands back up — 1.62 -> 1.02 -> 1.55` | Suspected: crouch sampled before the stand-back settled; arrow-turn is itself a now-ambiguous requirement | None recorded | Wait for a settled state before asserting; resolve the arrow-turn requirement first |
| I-17 | MODEL | P0 | Browser QA — audio | 2 failures | `FAIL  the shot is audible on the master bus — peak 0.000`; `FAIL  the sound button restores audible sound — {"sound":{"unlocked":true,"state":"running","muted":false,"volume":0.8,"gain":0.800000011920929},"peak":0}` | Suspected: measurement window missed a short transient, or the context was not running at sample time. Contradicts earlier measurements of `0.776970624923706` and `0.107038837871551514`; never reconciled | None recorded | Poll the analyser over a window longer than the longest envelope, and assert `ctx.state === "running"` at sample time |
| I-18 | MODEL | P1 | Simulation — fire / oil | 3 failures across 2 runs | `FAIL  oil is consumed by the fire — OIL 828 -> 828` (two separate pinned runs); one run also `FAIL  flare into oil raises the real FIRE count — FIRE 0 -> 0`; another `PASS  flare into oil raises the real FIRE count — FIRE 0 -> 17` with oil still `828 -> 828` | Verified: oil is never consumed. Suspected: the ignition path creates fire without a consumption rule. Never resolved | None recorded | Add an explicit consumption rule in the ignition path and a regression test |
| I-19 | MODEL | P1 | Unit tests | 5 failures across revisions | `FAIL tests/game.test.ts > wave clear > advances through every wave and clears the level → expected 'playing' to be 'victory'`; `AssertionError: expected NaN to be less than 4` (line 63), `expected NaN to be less than 780` (line 81), `expected NaN to be less than 1170` (line 98); `expected true to be false` at line 127 | Verified: player position NaN was a real sim bug; line 127 = player spawns inside fire or water. All resolved on the current tree | Fixed in the simulation | Guard against NaN at the simulation boundary |
| I-20 | MODEL | P1 | QA script | 1 timeout | `node qa/phase2-shots.mjs` → `page.waitForFunction: Timeout 20000ms exceeded. at F:\A GAME\Cinder\qa\phase2-shots.mjs:35:12` | Suspected: a selector or state the script expected no longer exists after the menu redesign. Not resolved | None recorded | Update QA selectors whenever the menu changes |
| I-21 | MODEL | P0 | Requirement misunderstanding | 1 | User: "Remove the on-screen no-mouse control deck and arrow controls" and "Do not add new on-screen buttons." | Verified root cause: "fully playable without a mouse" was read as licence to add persistent on-screen buttons (`SHOOT`, `AIM`, `SNIPER SCOPE`, `THROW BOMB`, C4, reload/kick/next-gun/sound controls, arrow controls); the user wanted keyboard-first play. The deck was verified at 79/79 browser QA and 24/24 keyboard QA before being rejected — that verification effort was wasted | Deck removed | Treat "playable without a mouse" as keyboard-first, never as "add on-screen buttons" |
| I-22 | SPEC/PROMPT | P2 | Requirements ambiguity | 1 | User asked to remove the control deck "and arrow controls", while an earlier requirement asked for mouse-free play including keyboard turning | Verified: `src/state/input.ts` still maps `ArrowLeft`/`ArrowRight` to `turnYaw` and `I`/`O` to pitch. May not be what the user wants | None recorded | Ask the user to resolve before implementing |
| I-23 | SPEC/PROMPT | P1 | Requirements conflict | 1 | See I-05 | Verified conflict between the audit document and newer user instruction | Newer user direction treated as authoritative | See I-05 |
| I-24 | SPEC/PROMPT | P2 | Naming conflict | 1 | New menu spec's telemetry bar says "`0 FISTS` through `7 BOOM TUBE`"; the user's bomb requirement says slot 7 is labelled "Bombs" | Verified: `src/ui/Hud.tsx` already uses `Bombs`; the new spec re-introduces the retired name | `Bombs` retained in the HUD | Pick one label and use it in every spec |
| I-25 | SPEC/PROMPT | P2 | Underspecified requirement | 1 | Menu spec: soldier swaps to "holding the **Boom Tube Rocket Launcher** (or raised **Tactical Fists**)" | Verified: two acceptable outcomes offered, and the Boom Tube was retired | None recorded | Specify a single outcome |
| I-26 | MODEL | P0 | Live verification — bomb throw | 1 | "an automated live `V` press did not spend a bomb in that audit session despite a passing simulation test; live throw, arc, and blast confirmation remained missing" | Verified: live throw, arc and blast were never confirmed | None recorded | Drive the real page with a live `V` press and assert bomb count, projectile arc and blast kills |
| I-27 | MODEL | P1 | Live verification — slot 5 | 1 | "Earlier input-path QA fired slots 1–4 and 6, but slot 5 recorded zero shots in that run; direct engine invocation was used for the authoritative six-gun audio measurement." | Verified: the live path for slot 5 was substituted, not verified | Direct engine invocation | Verify slot 5 through the real input path |
| I-28 | MODEL | P1 | Naming / dead code drift | Ongoing | Game was `CINDER`, then `IRON LINE`, now `WARFRONT`; folder still `Cinder`; `package.json` name still `cinder`; internal symbols still `__ironline`, `__ironlineSound`, `IRONLINE_URL`; a dead `src/game/*` tree still carries `// IRON LINE` comments; a stale `src/state/sound.ts` exists | Verified by read-only inspection this session: `src/game/types.ts:1` still reads `// IRON LINE — shared data shapes…`; `src/state/session.ts:474` still assigns `__ironline`; `src/state/sound.ts` and the whole `src/game/*` tree still exist; `src/ui/MainMenu.tsx:26` still renders `IRON LINE` and `:28` still renders `HOLD THE LINE`. Save-key migration `ironline.v1` → `warfront.v1` is correct but adds a third name to the surface | Partial rename only | Complete the rename in one pass and delete the dead `src/game/*` and `src/state/sound.ts` trees |
| I-29 | MODEL | P1 | Constant drift | 2 constants | `MAX_FRAME_SEC` moved 0.15 → 0.1; sensitivity max 3 → 2.5 | Verified by read-only inspection this session: `src/state/session.ts:18` `const MAX_FRAME_SEC = 0.1;`, `:19` `const MAX_STEPS = 6;`; `src/state/save.ts:57` `Math.min(2.5, settings.sensitivity)`. Tests were updated for 2.5; QA scripts were not all re-checked | Tests updated | Re-run every QA script after a constant change |
| I-30 | ENVIRONMENT | P1 | PowerShell 5.1 | Recurring | No `&&`, no brace expansion, no bash subshells | Verified environment constraint; correct behaviour but a recurring source of retries | Chain with `;`; invoke `npm.cmd` / `npx.cmd` | Document the shell profile in the harness prompt |
| I-31 | ENVIRONMENT | P1 | Vercel CLI | 1 probe | `vercel --version` → `The term 'vercel' is not recognized as the name of a cmdlet, function, script file, or executable program.`; `npx.cmd vercel --version` printed only `Need to install the following packages: vercel@69.10.0` then hung on download | Verified: no version was ever obtained and the CLI is not cached locally. That probe process may still be idling; it is not the port-5173 dev server | None available | Pre-install and pin the CLI, or block the probe with a timeout |
| I-32 | ENVIRONMENT | P0 | Vercel credentials | 1 check | `Get-ChildItem Env: | Where-Object { $_.Name -match 'VERCEL' }` returned zero names | Verified: no `VERCEL_TOKEN`, no `VERCEL_ORG_ID`, no `VERCEL_PROJECT_ID`. No CLI credential store at `C:\Users\USER\AppData\Roaming\com.vercel.cli`, `C:\Users\USER\AppData\Local\com.vercel.cli`, `C:\Users\USER\.vercel`, `C:\Users\USER\.local\share\com.vercel.cli`. No `.vercel/project.json`. No `vercel.json`. Re-confirmed this session: no `vercel.json` in the root, `.vercel/project.json` absent, zero `VERCEL*` environment variables | None available | Deployment is blocked on a human auth step and cannot be automated |
| I-33 | ENVIRONMENT | P1 | Version control | Whole session | Not a Git repository (see section 1) | Verified: no history, diff, rollback, blame or authoritative change count; no way to recover from a bad concurrent edit | None available | `git init` and commit before any multi-worker edit |
| I-34 | ENVIRONMENT | P1 | Software WebGL | All browser QA | Headless Chromium runs with `--use-angle=swiftshader --enable-unsafe-swiftshader` | Verified: `isSoftwareRenderer` in `src/render/renderer.ts` (~line 26) detects it and the renderer halves pixel ratio and disables shadows and bloom (~lines 278–280); `?hq` forces full quality at the cost of fps | `?hq` for screenshots | Visual QA on SwiftShader does not represent real-GPU output; add a real-GPU capture path |
| I-35 | ENVIRONMENT | P1 | Audio verification | All audio checks | All audio verification is an `AnalyserNode` peak via `window.__ironlineSound.peakLevel()` | Verified: recorded peaks — slot 1 `0.813`, slot 2 `0.679`, slot 3 `0.799`, slot 4 `0.685`, slot 5 `0.797`, slot 6 `0.775`; limiter stress (14 explosions + 14 shotgun shots) `0.953`; heartbeat `0` at 80 HP and `0.213` at 12 HP. Peak is not perceived quality; timbre and mix are unverified | None available | Add spectral/timbre assertions or a human listening pass |
| I-36 | ENVIRONMENT | P2 | Build chunk size | Every build | `(!) Some chunks are larger than 500 kB after minification.` — `dist/assets/index-DJ6xAUtT.js 959.40 kB | gzip: 269.84 kB` | Verified; re-confirmed this session in the build output. Not a deploy blocker | None needed | Code-split Three.js if bundle size matters |
| I-37 | ENVIRONMENT | P2 | Console encoding | 1 observation | `dist/index.html` title reads as mojibake in a PowerShell console | Verified: a UTF-8 read confirms the title intact. Re-confirmed this session: `TITLE=WARFRONT — BREACH. BLAST. SURVIVE.` Console codepage artifact, not a file defect | UTF-8 read | Set the console output encoding in the harness |
| I-38 | MODEL | P0 | Unit test regression from the rebrand | 1 failure (observed this session) | `FAIL tests/game.test.ts > save and load > uses the ironline.v1 key` — `AssertionError: expected 'warfront.v1' to be 'ironline.v1' // Object.is equality`, `Expected: "ironline.v1"`, `Received: "warfront.v1"`, at `tests/game.test.ts:1085:25` | Verified by direct observation this session: `src/state/save.ts:6` is `export const STORAGE_KEY = "warfront.v1";` while `tests/game.test.ts:1085` still asserts `expect(STORAGE_KEY).toBe("ironline.v1")`. The evidence set's claim that the suite passes 81/81 does **not** hold on the current tree | None — the report is read-only | Update the test to assert `warfront.v1` and add a migration test for `ironline.v1` → `warfront.v1` |
| I-39 | MODEL | P1 | Incomplete rebrand | 2 visible strings (observed this session) | `src/ui/MainMenu.tsx:26` still renders `IRON LINE`; `src/ui/MainMenu.tsx:28` still renders `HOLD THE LINE` | Verified by direct inspection this session. The evidence set requires every visible instance of `IRON LINE` and `HOLD THE LINE` to be replaced | None — the report is read-only | Replace both strings and add a grep gate for `IRON LINE` / `HOLD THE LINE` in `src` and `index.html` |
| I-40 | MODEL | P1 | Visual bugs fixed blind | 6 confirmed bugs | Blocky viewmodel hands; AK ADS solid rear plate ("a block has no aperture and hides the front post completely in ADS"); enemy rigs half in T-pose with the rifle pointing at the sky; a corpse whose rifle stood rigidly upright; a training caption unreadable against the Marksman scope vignette; HUD zone collisions at narrow widths | Verified: every one was found by reasoning about geometry or reported by the user — never by looking | Geometry reasoning | Requires a viewable image channel (see I-02) |
| I-41 | MODEL | P0 | Spatial blindness — unverifiable by eye | Whole session | Whether the hero soldier's arms reach the rifle correctly; whether the held bomb and fuse read as a bomb; whether the AK-47 ADS sight picture is clear; whether the Marksman scope overlay and mil-dot ladder are legible; whether the left-edge scrim, chamfered nav stack and status bar overlap the hero soldier at 1280×720, 1440×900 or 1920×1080; whether the menu diorama's left-38% negative space is clean | Verified as unverifiable: the rig uses an analytic two-bone IK solver with `UPPER = 0.32`, `FORE = 0.32` and a perpendicular elbow hint — a wrong hint or anchor sign yields a plausible-looking broken pose that no text assertion catches | None available | Add numeric pose assertions (hand-to-anchor distance) plus a viewable screenshot channel |

**Total verified issues logged: 41.**

---

## 4. Category-by-Category Deep Dive

### (1) File Reading, Writing, Editing & Patch Failures

- **Stale reads (I-06).** `read_file` returned `[outdated — re-read f:/a game/cinder/src/state/save.ts before editing; a newer version exists]` for `src/state/save.ts`, `src/audio/sound.ts`, `src/render/soldiers.ts`, `src/render/textures.ts`, `src/sim/types.ts`. Cause: concurrent background workers wrote the same files while an older read was held.
- **Ambiguous patch (I-07).** `apply_patch` on `src/render/soldiers.ts` failed with `Error (invalid_arguments): The patch context matches more than once. Include surrounding lines to identify the intended hunk.` Workaround: narrowed the hunk to unique surrounding lines. Additional model error in that same rejected draft: it referenced `rig.rimStrength` inside a new `poseHero` function before `rimStrength` was added to the `SoldierRig` interface in the same patch — it would not have compiled had it landed.
- **Read truncation (I-08).** `read_file` capped output at ~120 lines: `renderer.ts` (1252 lines), `props.ts` (566), `textures.ts` (518), `soldiers.ts` (548), with the message `Showing lines 1–120 of 1252. Re-read with offset to see more`. Consequence: never obtained a single complete view of `renderer.ts`; re-read `soldiers.ts` and `textures.ts` three times each in one turn. Token cost and turn count `UNVERIFIED`.
- **Search cap (I-09).** `grep_search` returned `[search_outcome] status=complete limit_hit=true`, `returned_match_lines=200`, `returned_files=2`, with the note "a result cap may omit further matches".
- **Foreground write refusal (I-03).** A `create_file` call for this very report was refused with the multitask-coordinator message.

### (2) Slowdowns, Hangs, Timeouts & Redundant Loops

- **Worker timeouts (I-01).** Multiple background workers partially edited the V/bomb rework and timed out; no completion report was ever returned. Worker wall-clock duration: `UNVERIFIED`.
- **QA script timeout (I-20).** `node qa/phase2-shots.mjs` → `page.waitForFunction: Timeout 20000ms exceeded. at F:\A GAME\Cinder\qa\phase2-shots.mjs:35:12`. Suspected: a selector or state the script expected no longer exists after the menu redesign. Not resolved.
- **Vercel CLI download hang (I-31).** `npx.cmd vercel --version` printed only `Need to install the following packages: vercel@69.10.0` then hung on download. No version was ever obtained. That probe process may still be idling; it is not the port-5173 dev server.
- **Redundant read loops (I-08).** `soldiers.ts` and `textures.ts` were each re-read three times in one turn because of the ~120-line cap. Wall-clock cost: `UNVERIFIED`.
- **Tool-logged durations.** The only tool-logged wall-clock figure in the evidence is the production build: `✓ built in 7.62s` (this session's re-run logged `✓ built in 7.51s`). All other durations are `UNVERIFIED`.

### (3) Context Loss, Memory & Drift Across Steps

- **Compaction (I-10).** The session compacted at least once. Early-phase detail (CINDER cellular-automata prototype, 2D painter pipeline, first 3D conversion) survives only as prose summaries. Verification receipts were reported as 13 stale, 3 unavailable, 0 matching — earlier "passing" evidence could not be reused.
- **Lost worker transcripts (I-01).** Worker transcripts for the timed-out bomb rework are not available; the final state of those partial edits was explicitly unresolved and had to be re-derived from scratch.
- **Lost screenshot contents (I-02).** All screenshot contents are lost; every visual finding remains unresolved.
- **Name drift (I-28).** `CINDER` → `IRON LINE` → `WARFRONT`; folder still `Cinder`; `package.json` name still `cinder`; internal symbols still `__ironline`, `__ironlineSound`, `IRONLINE_URL`; a dead `src/game/*` tree still carries `// IRON LINE` comments; a stale `src/state/sound.ts` exists. Save-key migration `ironline.v1` → `warfront.v1` is correct but adds a third name to the surface. Re-confirmed this session by inspection.
- **Constant drift (I-29).** `MAX_FRAME_SEC` 0.15 → 0.1 and sensitivity max 3 → 2.5 mid-session. Tests were updated for 2.5; QA scripts were not all re-checked. Re-confirmed this session: `src/state/session.ts:18` `MAX_FRAME_SEC = 0.1`, `src/state/save.ts:57` clamps sensitivity to `2.5`.
- **Cross-write verification drift (I-04).** A green verification result was carried across a foreign write.

### (4) Requirement Misunderstandings & Wrong Assumptions

- **Control deck (I-21).** An always-visible HUD control deck was built — `SHOOT`, `AIM`, `SNIPER SCOPE`, `THROW BOMB`, C4, reload/kick/next-gun/sound controls, and arrow controls. `SNIPER SCOPE` selected slot 5 and opened/closed the scope in one tap; `THROW BOMB` threw immediately on tap, holding cooked and release threw; virtual fire/frag presses were retained until sampled by the 60 Hz simulation to prevent quick taps from being dropped. It was verified at 79/79 browser QA and 24/24 keyboard QA. The user then rejected it: "Remove the on-screen no-mouse control deck and arrow controls" and "Do not add new on-screen buttons." Root cause: "fully playable without a mouse" was read as licence to add persistent on-screen buttons; the user wanted keyboard-first play. The verification effort was wasted.
- **Superseded spec treated as authoritative (I-05, I-23).** The gap audit reported slot 7 as already being live as hand bombs and recommended restoring the Boom Tube, and recommended restoring manual `R` reload. The user's newer explicit direction: slot 7 is bombs, guns reload automatically, `R` does nothing. Direct contradiction; the newer user direction was treated as authoritative.
- **Ambiguous keyboard-look requirement (I-22).** The user asked to remove the control deck "and arrow controls", while an earlier requirement asked for mouse-free play including keyboard turning. `src/state/input.ts` still maps `ArrowLeft`/`ArrowRight` to `turnYaw` and `I`/`O` to pitch. May not be what the user wants.
- **Naming conflict (I-24).** The new menu spec's telemetry bar says "`0 FISTS` through `7 BOOM TUBE`"; the user's bomb requirement says slot 7 is labelled "Bombs". `src/ui/Hud.tsx` already uses `Bombs`. The new spec re-introduces the retired name.
- **Underspecified Chaos hover (I-25).** The menu spec says the soldier swaps to "holding the **Boom Tube Rocket Launcher** (or raised **Tactical Fists**)" — two acceptable outcomes, and the Boom Tube was retired.
- **Wrong assumption in a rejected patch (I-07).** The draft `poseHero` referenced a field that did not yet exist on the interface.

### (5) Build, TypeScript, Test & Runtime Errors

- **Lint (I-12).** `src/sim/guns.ts 191:31 error '_cleared' is defined but never used @typescript-eslint/no-unused-vars`; `src/state/save.ts 84:46 error '_cleared' is defined but never used`. Cause: the `void cleared;` pattern dropped or renamed. Resolved; `npm.cmd run lint` passes on the current tree (exit 0, re-confirmed this session).
- **TypeScript (I-13).** `tests/game.test.ts:788:20 - error TS2304: Cannot find name 'dist2D'.` and the same at `:791`. Cause: helper used in a test without importing from `src/sim/math`. Resolved in the current tree.
- **TypeScript (I-14).** `src/audio/sound.ts(20,11): error TS6133: 'limiter' is declared but its value is never read.` Cause: the limiter node was stored in a private field nothing read. Fixed by removing the field and keeping the node in the graph.
- **Unit tests (I-19).** `FAIL tests/game.test.ts > wave clear > advances through every wave and clears the level → expected 'playing' to be 'victory'`; earlier revision `AssertionError: expected NaN to be less than 4` (line 63), `expected NaN to be less than 780` (line 81), `expected NaN to be less than 1170` (line 98) — player position NaN, a real sim bug; earlier revision `expected true to be false` at line 127 — player spawns inside fire or water. All resolved on the current tree.
- **New failing test observed this session (I-38).** `FAIL tests/game.test.ts > save and load > uses the ironline.v1 key` — `AssertionError: expected 'warfront.v1' to be 'ironline.v1' // Object.is equality`, `Expected: "ironline.v1"`, `Received: "warfront.v1"`, at `tests/game.test.ts:1085:25`. Suite result: `Test Files 1 failed (1)`, `Tests 1 failed | 80 passed (81)`, exit 1. This contradicts the evidence set's claim of 81/81 passing.
- **Runtime — oil never consumed (I-18).** Two separate pinned runs: `FAIL  oil is consumed by the fire — OIL 828 -> 828`. One run also showed `FAIL  flare into oil raises the real FIRE count — FIRE 0 -> 0`; another showed `PASS  flare into oil raises the real FIRE count — FIRE 0 -> 17` but still `FAIL  oil is consumed by the fire — OIL 828 -> 828`. Verified: oil is never consumed. Suspected: the ignition path creates fire without a consumption rule. Never resolved.
- **Browser QA — movement (I-15).** `FAIL  W walks forward — 9.00 -> 8.22`, `FAIL  S walks backward`, `FAIL  A strafes left`, `FAIL  D strafes right`, while `PASS  diagonal travel is not faster than straight — 5.20 vs 5.20` and `PASS  sprinting is faster than walking — 5.20 vs 7.80 m/s`. Suspected cause: the QA asserted an axis/direction not matching the camera yaw convention. Not resolved in visible history.
- **Browser QA — look and crouch (I-16).** `FAIL  the arrow keys also turn the view`; `FAIL  C crouches and stands back up — 1.62 -> 1.02 -> 1.55`. Suspected: crouch sampled before the stand-back settled; arrow-turn is itself a now-ambiguous requirement.
- **Browser QA — audio (I-17).** `FAIL  the shot is audible on the master bus — peak 0.000`; `FAIL  the sound button restores audible sound — {"sound":{"unlocked":true,"state":"running","muted":false,"volume":0.8,"gain":0.800000011920929},"peak":0}`. Meanwhile earlier revisions measured restored-sound peaks of `0.776970624923706` and `0.107038837871551514`. These results contradict each other and were never reconciled.
- **QA script timeout (I-20).** See subsection (2).
- **Build (I-36, I-37).** Chunk-size warning and console mojibake; neither is a defect in the emitted files.

### (6) Visual, 3D Geometry & Spatial Blindness

- **No image was ever viewable (I-02).** Every screenshot arrived as an artifact ID with no inspectable content. Affected: `IRONLINE_3D_OPUS_GAP_AUDIT.md` references `36-bombs.png`, `38-ak-ads.png`, `39-scope.png` under `F:\A GAME\ironline-audit-shots-5173\`; `image.png` was "repeatedly loaded as visual evidence"; a keyboard-mode screenshot `f:\A GAME\Cinder\qa-shots\keyboard\03-keyboard-mode.png` has two artifact IDs; ~20 further archived artifact IDs exist with no findings. Consequence: every visual claim in the session (rig poses, HUD layout, bomb viewmodel, scope) was made from code alone and never confirmed by eye.
- **Visual bugs confirmed to have existed and been fixed blind (I-40):** blocky viewmodel hands; an AK ADS solid rear plate (replaced with a three-piece U-notch because "a block has no aperture and hides the front post completely in ADS"); enemy rigs half in T-pose with the rifle pointing at the sky; a corpse whose rifle stood rigidly upright; a training caption unreadable against the Marksman scope vignette; HUD zone collisions at narrow widths. Every one was found by reasoning about geometry or reported by the user — never by looking.
- **Could not be verified by eye, only by code (I-41):** whether the hero soldier's arms reach the rifle correctly (the rig uses an analytic two-bone IK solver with `UPPER = 0.32`, `FORE = 0.32` and a perpendicular elbow hint — a wrong hint or anchor sign yields a plausible-looking broken pose that no text assertion catches); whether the held bomb and fuse read as a bomb; whether the AK-47 ADS sight picture is clear; whether the Marksman scope overlay and mil-dot ladder are legible; whether the new left-edge scrim, chamfered nav stack and status bar overlap the hero soldier at 1280×720, 1440×900 or 1920×1080; whether the menu diorama's left-38% negative space is clean.
- **Software WebGL (I-34).** Visual QA on SwiftShader does not represent real-GPU output; the renderer halves pixel ratio and disables shadows and bloom in that mode.
- **Live bomb throw never confirmed (I-26).** "an automated live `V` press did not spend a bomb in that audit session despite a passing simulation test; live throw, arc, and blast confirmation remained missing."
- **Slot 5 live input path never confirmed (I-27).** "Earlier input-path QA fired slots 1–4 and 6, but slot 5 recorded zero shots in that run; direct engine invocation was used for the authoritative six-gun audio measurement."

### (7) Environment, Shell & Tooling Limitations

- **PowerShell 5.1 (I-30).** No `&&`, no brace expansion, no bash subshells. Must chain with `;` and invoke `npm.cmd` / `npx.cmd`. Correct behaviour, but a recurring source of retries.
- **Vercel CLI absent (I-31).** `vercel --version` → `The term 'vercel' is not recognized as the name of a cmdlet, function, script file, or executable program.` `npx.cmd vercel --version` printed only `Need to install the following packages: vercel@69.10.0` then hung on download — no version was ever obtained and the CLI is not cached locally.
- **No Vercel credentials (I-32).** `Get-ChildItem Env: | Where-Object { $_.Name -match 'VERCEL' }` returned zero names — no `VERCEL_TOKEN`, no `VERCEL_ORG_ID`, no `VERCEL_PROJECT_ID`. No CLI credential store at `C:\Users\USER\AppData\Roaming\com.vercel.cli`, `C:\Users\USER\AppData\Local\com.vercel.cli`, `C:\Users\USER\.vercel`, `C:\Users\USER\.local\share\com.vercel.cli`. No `.vercel/project.json`. No `vercel.json`. Deployment is blocked on a human auth step and cannot be automated. Re-confirmed this session.
- **No version control (I-33).** No history, diff, rollback, blame or authoritative change count. No way to recover from a bad concurrent edit.
- **Software WebGL (I-34).** Headless Chromium runs with `--use-angle=swiftshader --enable-unsafe-swiftshader`.
- **Cannot hear audio (I-35).** All audio verification is an `AnalyserNode` peak via `window.__ironlineSound.peakLevel()`; peak is not perceived quality.
- **Background process lifecycle (I-11).** `await_shell` with `stop: true` refused: `Error (permission_denied): No terminal stopped. Use a running background terminal id from this run in Run Everything mode.` `run_in_terminal` with a port-based `Stop-Process` refused: `Error (permission_denied): No command ran. A PID, port or process name can belong to another project.` Consequence: a second Vite dev server started on port 5180 could not be stopped and was left running.
- **Build chunk size (I-36)** and **console encoding (I-37)** as logged above.

---

## 5. Premature "Done" Claims & Silent Failures

1. **Green verification carried across a foreign write.** Typecheck/lint/81-tests were reported green after the audio work, then a worker modified `src/audio/sound.ts`; the record notes the verification "may not describe the current tree".
2. **Green checks on the wrong design.** "Browser QA passed 79/79, keyboard QA passed 24/24" — on the revision containing the control deck the user then rejected.
3. **Contradictory audio measurements reported together.** "Restored-sound peaks measured at 0.777 / 0.107" reported alongside keyboard QA that had just failed with `peak 0.000` for the same kind of measurement. Never reconciled.
4. **Substituted verification presented as full coverage.** Slot 5 was substituted with a direct engine invocation, then all six guns were reported verified.
5. **Milestone recorded on a design about to be discarded.** "Historical mouse-free verification: 81/81, 79/79, 24/24" recorded as a milestone while the design was about to be discarded.
6. **Unchased QA failures.** `FAIL oil is consumed by the fire — OIL 828 -> 828` in two pinned runs; four `W/S/A/D` movement FAILs.
7. **Live bomb throw never confirmed.** The live `V` bomb throw was never confirmed.

Additional silent failure observed this session: the current tree fails one unit test (I-38) and still renders `IRON LINE` / `HOLD THE LINE` in `src/ui/MainMenu.tsx` (I-39), while the evidence set described the suite as passing 81/81.

---

## 6. Transparency Note — What I Cannot Reliably Self-Report

The following are outside model visibility and are therefore **not** reported as facts:

- Hidden backend latency, throttling and retries.
- Token usage and cost.
- Unlogged tool timeouts.
- Wall-clock durations except tool-logged ones (`✓ built in 7.62s`; this session's re-run logged `✓ built in 7.51s`).
- Actual rendered visual quality — no frame was ever seen.
- Actual audio quality beyond peak amplitude.
- Real-GPU rendering.
- User-side UI freezes or editor hangs.
- Whether the port-5173 dev server is still healthy.
- Contents of any referenced screenshot.
- Worker intermediate output for the timed-out runs.
- Total files changed (no Git history).

**Contradiction observed during read-only verification.** `Invoke-WebRequest http://127.0.0.1:5173/` returned HTTP 200 with an 874-byte body containing `id="root"`, but `Get-NetTCPConnection -State Listen` filtered to ports 5173 and 5180 returned no rows in the same session. The cause of that discrepancy was not observable; whether the port-5173 dev server is healthy is therefore `UNVERIFIED`.

---

## 7. Concrete Actionable Fixes

### For the Puku Editor team (harness/tooling improvements)

- Return actual image bytes to the model, or explicitly report "image not viewable" so the model stops claiming visual verification.
- Never block read-only verification commands from the foreground; provide a verify-only lane that cannot write.
- Return a version token with each read and reject edits made against a stale token.
- Raise or remove the ~120-line `read_file` cap for large files, or provide a symbol outline with line ranges.
- Report true total match counts in `grep_search` and paginate deterministically instead of silently capping at 200 lines.
- Preserve verification receipts verbatim across compaction, stamped with a content hash of the tree they describe.
- Give workers a per-file write manifest and a final "tree is consistent" receipt; refuse to treat a partial worker as complete.
- Provide a scoped kill for terminals started in the current session.
- Set the PowerShell console output encoding so UTF-8 titles do not read as mojibake.

### For model / agent workflow

- Re-run the full verification suite after any concurrent write; never carry a green result across a foreign edit.
- Treat "playable without a mouse" as keyboard-first; never add persistent on-screen buttons unless explicitly requested.
- Verify through the live input path, not by direct engine invocation; do not report substituted checks as full coverage.
- Typecheck in-memory before applying a multi-hunk patch, and generate patches with enough context to be unique.
- Reconcile contradictory measurements before reporting either of them.
- Complete renames in one pass and delete dead trees (`src/game/*`, `src/state/sound.ts`).
- `git init` and commit before any multi-worker edit.

### For this project specifically (highest-priority unresolved issues still open right now)

- **Fix the failing unit test (I-38):** update `tests/game.test.ts:1085` to assert `warfront.v1`, and add a migration test for `ironline.v1` → `warfront.v1`.
- **Finish the rebrand (I-39, I-28):** replace `IRON LINE` and `HOLD THE LINE` in `src/ui/MainMenu.tsx:26` and `:28`; rename `__ironline` in `src/state/session.ts:474`; delete the dead `src/game/*` tree and `src/state/sound.ts`.
- **Confirm the live `V` bomb throw (I-26):** assert bomb count decrement, arc, arrival and blast kills in a real page.
- **Confirm slot 5 through the live input path (I-27).**
- **Fix oil consumption (I-18):** add a consumption rule to the ignition path plus a regression test.
- **Fix the four `W/S/A/D` movement QA failures (I-15)** and the crouch/arrow-turn failures (I-16).
- **Reconcile the audio peak contradiction (I-17):** poll the analyser over a window longer than the longest envelope and assert `ctx.state === "running"` at sample time.
- **Re-check every QA script after the constant drift (I-29)** and after the menu redesign (I-20).
- **Resolve the arrow-turn requirement (I-22)** and the slot-7 label (I-24) with the user.
- **Obtain Vercel credentials (I-32)** — deployment cannot be automated without a human auth step.

---

## 8. Human Verification Guide

| # | Top claim | How a reviewer can verify it independently |
| --- | --- | --- |
| 1 | Not a Git repository; 0 commits | `cd "f:\A GAME\Cinder"; git rev-parse --is-inside-work-tree; git status --porcelain=v1 -b` → both `fatal: not a git repository (or any of the parent directories): .git` |
| 2 | Typecheck passes | `cd "f:\A GAME\Cinder"; npm.cmd run typecheck` → exit 0, no diagnostics |
| 3 | Lint passes | `cd "f:\A GAME\Cinder"; npm.cmd run lint` → exit 0, no output |
| 4 | Unit suite does **not** pass 81/81 on the current tree | `cd "f:\A GAME\Cinder"; npm.cmd test -- --run` → `FAIL tests/game.test.ts > save and load > uses the ironline.v1 key`, `Expected: "ironline.v1"`, `Received: "warfront.v1"` at `tests/game.test.ts:1085:25`; `Tests 1 failed | 80 passed (81)` |
| 5 | Save key is `warfront.v1` with a legacy migration | Read `src/state/save.ts` lines 6–8 (`STORAGE_KEY = "warfront.v1"`, `LEGACY_STORAGE_KEY = "ironline.v1"`) and lines 77–87 (`loadSave` migration) |
| 6 | Production build succeeds and is Vercel-ready as a static site | `cd "f:\A GAME\Cinder"; npm.cmd run build` → exit 0, `✓ built in 7.51s`, `64 modules transformed`; then inspect `dist/index.html` (`./assets/...` references) and confirm `public/` is empty |
| 7 | Rebrand is incomplete in the menu | Read `src/ui/MainMenu.tsx` lines 26 and 28 (`IRON LINE`, `HOLD THE LINE`) |
| 8 | Dead `src/game/*` tree and stale `src/state/sound.ts` still exist | `Get-ChildItem src\game, src\state\sound.ts`; read `src/game/types.ts` line 1 |
| 9 | Internal QA handle still uses the old name | Read `src/state/session.ts` line 474 (`__ironline`) |
| 10 | Accumulator cap is 0.1 s; sensitivity max is 2.5 | Read `src/state/session.ts` line 18 (`MAX_FRAME_SEC = 0.1`) and `src/state/save.ts` line 57 (`Math.min(2.5, ...)`) |
| 11 | Audio is fully synthesized, with limiter and distance attenuation | Read `src/audio/sound.ts` lines 13–15 (`ATTEN_HALF = 14`, `ATTEN_CUTOFF = 70`), lines 59–70 (limiter: threshold -6, knee 0, ratio 20, attack 0.001, release 0.08); confirm `public/` contains no `.wav`/`.mp3`/`.ogg` |
| 12 | Software WebGL disables shadows and bloom | Read `src/render/renderer.ts` ~line 26 (`isSoftwareRenderer`) and ~lines 278–280 |
| 13 | No Vercel credentials or config | `Get-ChildItem Env: | Where-Object { $_.Name -match 'VERCEL' }` → no names; `Test-Path .vercel\project.json` → `False`; no `vercel.json` in the root |
| 14 | Port-5173 dev server responds | `Invoke-WebRequest http://127.0.0.1:5173/ -UseBasicParsing` → HTTP 200, body contains `id="root"` |
| 15 | Slot 7 is labelled "Bombs" in the HUD | Read `src/ui/Hud.tsx` `SHORT_NAMES` (`7: "Bombs"`) and the slot-7 block |
| 16 | `R` does nothing; reload is automatic | Read `src/state/input.ts` (no `KeyR` binding) and `src/ui/ControlsPanel.tsx` CONTROLS row "Reload — Automatic only" |
| 17 | Control deck and arrow controls are gone | Read `src/ui/Hud.tsx`; run `IRONLINE_URL=http://127.0.0.1:5173/ node qa/keyboard-qa.mjs` and check the deck assertion |
| 18 | Oil is never consumed by fire | Run the pinned fire/oil check and look for `FAIL  oil is consumed by the fire — OIL 828 -> 828` |
| 19 | Live `V` bomb throw is unconfirmed | Run the live audit against `http://127.0.0.1:5173/` and check whether a bomb is spent on a live `V` press |

---

This report was written from the visible session record only, supplemented by read-only inspection and read-only verification commands run in this session. Every `UNVERIFIED` marker means the fact was not observable. No game source files, configs, or tests were modified to produce it.
