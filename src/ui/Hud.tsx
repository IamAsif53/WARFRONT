import type { ReactElement } from "react";
import type { HudOverlay, HudSnapshot } from "../sim/types";
import { GUNS, gunOf } from "../sim/guns";

const RADAR_PX = 176;
const RADAR_RANGE = 34;
/** Strip labels, short enough that no weapon name is ever truncated. */
const SHORT_NAMES: Record<number, string> = {
  0: "Fists",
  7: "Bombs",
  1: "Pistol",
  2: "SMG",
  3: "Shotgun",
  4: "AK-47",
  5: "Marksman",
  6: "Plasma",
};

/** Clipped corner shared by the HUD panels. */
const CLIP = { clipPath: "polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 10px 100%, 0 calc(100% - 10px))" };

function Vitals({
  label,
  value,
  text,
  color,
}: {
  label: string;
  value: number;
  text: string;
  color: string;
}) {
  const pct = Math.max(0, Math.min(100, value * 100));
  return (
    <div className="hud-vitals-row">
      <span className="hud-vitals-label">{label}</span>
      <div className="hud-vitals-bar">
        <div
          className="h-full transition-[width] duration-75"
          style={{ width: `${pct}%`, background: color, boxShadow: `0 0 10px ${color}` }}
        />
      </div>
      <span className="hud-vitals-num font-mono-num">{text}</span>
    </div>
  );
}

/** Top-left tactical radar: the map rotates so the player's view points up. */
function Radar({ radar }: { radar: HudOverlay["radar"] }) {
  const scale = RADAR_PX / (RADAR_RANGE * 2);
  const cx = RADAR_PX / 2;
  const cy = RADAR_PX / 2;
  const cos = Math.cos(radar.yaw);
  const sin = Math.sin(radar.yaw);
  const toRadar = (x: number, z: number): { x: number; y: number } => {
    const dx = x - radar.px;
    const dz = z - radar.pz;
    return { x: cx + (dx * cos - dz * sin) * scale, y: cy + (dx * sin + dz * cos) * scale };
  };

  const r = cx - 3;
  const clipId = "radar-clip";
  // The N marker rides the rim and rotates with the map.
  const north = { x: cx + Math.sin(radar.yaw) * -1 * (r - 9), y: cy - Math.cos(radar.yaw) * (r - 9) };
  return (
    <div className="absolute left-4 top-4" data-testid="radar">
      <svg width={RADAR_PX} height={RADAR_PX} role="img" aria-label="Radar">
        <defs>
          <clipPath id={clipId}>
            <circle cx={cx} cy={cy} r={r} />
          </clipPath>
          <radialGradient id="radar-bg" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#16202C" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#0A0E14" stopOpacity="0.78" />
          </radialGradient>
        </defs>
        <circle cx={cx} cy={cy} r={r} fill="url(#radar-bg)" />
        <g clipPath={`url(#${clipId})`}>
          {radar.props.map((b, i) => {
            const a = toRadar(b.x0, b.z0);
            const c = toRadar(b.x1, b.z1);
            return (
              <rect
                key={i}
                x={Math.min(a.x, c.x)}
                y={Math.min(a.y, c.y)}
                width={Math.max(1.5, Math.abs(c.x - a.x))}
                height={Math.max(1.5, Math.abs(c.y - a.y))}
                fill="rgba(160,176,196,0.5)"
              />
            );
          })}
          {/* Player FOV cone: always up, because the map rotates with the player. */}
          <path d={`M ${cx} ${cy} L ${cx - 42} ${cy - 74} L ${cx + 42} ${cy - 74} Z`} fill="rgba(74,242,255,0.16)" />
          {radar.blips.map((b, i) => {
            const p = toRadar(b.x, b.z);
            return (
              <g key={i}>
                <circle cx={p.x} cy={p.y} r={7} fill="rgba(255,46,68,0.22)" className="radar-pulse" />
                <circle cx={p.x} cy={p.y} r={3.2} fill="#FF2E44" />
              </g>
            );
          })}
        </g>
        {[0.33, 0.66].map((k) => (
          <circle key={k} cx={cx} cy={cy} r={r * k} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth={1} />
        ))}
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth={1.2} />
        <circle cx={cx} cy={cy} r={3.6} fill="#F1EEE6" />
        <circle cx={cx} cy={cy} r={3.6} fill="none" stroke="#4AF2FF" strokeWidth={1.4} />
        <text x={north.x} y={north.y} textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={800} fill="#F2A33A">
          N
        </text>
      </svg>
    </div>
  );
}

function Crosshair({ spread, hidden }: { spread: number; hidden: boolean }) {
  if (hidden) return null;
  const gap = Math.min(60, Math.max(4, Math.round(spread * 620) + 5));
  // Bright cyan bars with a thin dark outline stay visible on sky and on shadow.
  const bar = "absolute bg-[#7DF9FF] outline outline-1 outline-black/80";
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2 h-0 w-0">
      <div className={`${bar} h-[2px] w-2.5 -translate-y-1/2`} style={{ right: gap }} />
      <div className={`${bar} h-[2px] w-2.5 -translate-y-1/2`} style={{ left: gap }} />
      <div className={`${bar} h-2.5 w-[2px] -translate-x-1/2`} style={{ bottom: gap }} />
      <div className={`${bar} h-2.5 w-[2px] -translate-x-1/2`} style={{ top: gap }} />
      <div className="absolute left-0 top-0 h-[3px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white outline outline-1 outline-black/80" />
    </div>
  );
}

function HitMarker({ kind }: { kind: HudOverlay["hitMarker"] }) {
  if (kind === "none") return null;
  const color = kind === "kill" ? "#FF2E44" : kind === "head" ? "#FFD24A" : "#FFFFFF";
  const size = kind === "kill" ? 40 : kind === "head" ? 34 : 28;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
      aria-hidden
    >
      <g stroke="rgba(0,0,0,0.85)" strokeWidth={5} strokeLinecap="round">
        <line x1="6" y1="6" x2="14" y2="14" />
        <line x1="34" y1="6" x2="26" y2="14" />
        <line x1="6" y1="34" x2="14" y2="26" />
        <line x1="34" y1="34" x2="26" y2="26" />
      </g>
      <g stroke={color} strokeWidth={2.6} strokeLinecap="round">
        <line x1="6" y1="6" x2="14" y2="14" />
        <line x1="34" y1="6" x2="26" y2="14" />
        <line x1="6" y1="34" x2="14" y2="26" />
        <line x1="34" y1="34" x2="26" y2="26" />
        {/* Headshot and kill add a second, inner tick. */}
        {kind === "body" ? null : (
          <>
            <line x1="12" y1="12" x2="16" y2="16" />
            <line x1="28" y1="12" x2="24" y2="16" />
            <line x1="12" y1="28" x2="16" y2="24" />
            <line x1="28" y1="28" x2="24" y2="24" />
          </>
        )}
      </g>
    </svg>
  );
}

/** Red arc around the crosshair, rotated toward whoever shot the player. */
function DamageArc({ angle }: { angle: number | null }) {
  if (angle === null) return null;
  const deg = (angle * 180) / Math.PI;
  return (
    <div
      className="pointer-events-none absolute left-1/2 top-1/2 h-56 w-56"
      style={{ transform: `translate(-50%, -50%) rotate(${deg}deg)` }}
      aria-hidden
    >
      <svg width={224} height={224} viewBox="0 0 224 224">
        <path d="M 70 36 A 86 86 0 0 1 154 36" fill="none" stroke="#FF2E44" strokeWidth={7} strokeLinecap="round" opacity={0.92} />
      </svg>
    </div>
  );
}

function ReloadRing({ progress }: { progress: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <svg
      width={56}
      height={56}
      viewBox="0 0 56 56"
      className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
      aria-label="Reloading"
    >
      <circle cx={28} cy={28} r={r} fill="none" stroke="rgba(0,0,0,0.55)" strokeWidth={4.5} />
      <circle
        cx={28}
        cy={28}
        r={r}
        fill="none"
        stroke="#F2A33A"
        strokeWidth={3}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(1, progress)))}
        transform="rotate(-90 28 28)"
      />
    </svg>
  );
}

/** High-contrast scope: a dark mask with a circular window and fine cross. */
function Scope() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <svg width="100%" height="100%" className="absolute inset-0">
        <defs>
          <mask id="scope-mask">
            <rect width="100%" height="100%" fill="white" />
            <circle cx="50%" cy="50%" r="38%" fill="black" />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="#05070A" mask="url(#scope-mask)" />
        <circle cx="50%" cy="50%" r="38%" fill="none" stroke="#05070A" strokeWidth={6} />
      </svg>
      <div className="absolute left-1/2 top-1/2 h-[76%] w-px -translate-x-1/2 -translate-y-1/2 bg-black/85" />
      <div className="absolute left-1/2 top-1/2 h-px w-[76%] -translate-x-1/2 -translate-y-1/2 bg-black/85" />
      <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#FF2E44]" />
    </div>
  );
}

/** Vector silhouette for each gun, drawn to scale so the strip reads at a glance. */
function GunIcon({ slot, active }: { slot: number; active: boolean }) {
  const body = active ? "#F1EEE6" : "#8D97A6";
  const accent = active ? "#F2A33A" : "#6E7786";
  const shapes: Record<number, ReactElement> = {
    0: (
      <>
        <rect x="8" y="6" width="16" height="11" rx="4" fill={body} />
        <rect x="32" y="6" width="16" height="11" rx="4" fill={body} />
        <rect x="8" y="15" width="16" height="3" rx="1" fill={accent} />
        <rect x="32" y="15" width="16" height="3" rx="1" fill={accent} />
      </>
    ),
    1: (
      <>
        <rect x="10" y="6" width="30" height="6" rx="1" fill={body} />
        <path d="M14 12 h8 l-3 9 h-7 z" fill={accent} />
        <rect x="10" y="12" width="18" height="3" rx="1" fill={body} />
      </>
    ),
    2: (
      <>
        <rect x="8" y="6" width="36" height="7" rx="1" fill={body} />
        <rect x="16" y="13" width="5" height="9" rx="1" fill={accent} />
        <rect x="30" y="13" width="5" height="6" rx="1" fill={accent} />
        <rect x="8" y="4" width="20" height="2" rx="1" fill={accent} />
      </>
    ),
    3: (
      <>
        <rect x="4" y="6" width="46" height="4" rx="1.5" fill={body} />
        <rect x="4" y="11" width="30" height="3" rx="1" fill={body} />
        <rect x="20" y="9" width="14" height="5" rx="1" fill={accent} />
        <path d="M34 9 h12 l4 6 h-16 z" fill={accent} />
      </>
    ),
    4: (
      <>
        <rect x="6" y="6" width="38" height="6" rx="1" fill={body} />
        <path d="M22 12 h7 q5 4 7 9 h-6 q-2 -4 -6 -5 z" fill={accent} />
        <path d="M34 12 h10 l5 6 h-12 z" fill={accent} />
        <rect x="6" y="3" width="26" height="3" rx="1" fill={accent} />
      </>
    ),
    5: (
      <>
        <rect x="2" y="7" width="48" height="3" rx="1" fill={body} />
        <rect x="16" y="3" width="20" height="4" rx="1.5" fill={accent} />
        <path d="M22 10 h8 l3 8 h-11 z" fill={accent} />
        <rect x="2" y="10" width="16" height="4" rx="1" fill={body} />
      </>
    ),
    6: (
      <>
        <rect x="8" y="5" width="34" height="9" rx="2" fill={body} />
        <rect x="4" y="7" width="6" height="5" rx="1" fill={accent} />
        <rect x="16" y="14" width="7" height="6" rx="1" fill={accent} />
        <path d="M32 14 h10 l4 6 h-14 z" fill={accent} />
      </>
    ),
    7: (
      <>
        <circle cx="22" cy="12" r="7.5" fill={body} />
        <rect x="19" y="2.5" width="6" height="3" rx="1" fill={accent} />
        <path d="M25 3 q6 -3 9 1" fill="none" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
        <path d="M36 1 l1.6 2.6 l2.9 0.3 l-2.2 1.9 l0.7 2.9 l-2.5 -1.5 l-2.5 1.5 l0.7 -2.9 l-2.2 -1.9 l2.9 -0.3 z" fill={accent} />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 56 20" className="hud-slot-icon" aria-hidden>
      {shapes[slot] ?? shapes[1]}
    </svg>
  );
}

export function Hud({
  hud,
  overlay,
  onClick,
  onKeyboard,
}: {
  hud: HudSnapshot;
  overlay: HudOverlay;
  onClick: () => void;
  onKeyboard: () => void;
}) {
  const gun = gunOf(hud.slot);
  const playing = hud.phase === "playing";
  const fistCross = hud.fists && hud.meleeCharge > 0.02;
  const showCross = playing && !hud.scoped && hud.ads < 0.6;
  const lowHp = hud.hp < 30;
  const ammoLow = hud.ammo <= Math.max(1, Math.floor(hud.magazine * 0.25));

  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      {hud.scoped ? <Scope /> : null}

      {hud.scoped && playing ? (
        <div className="hud-scope-hint">
          SCOPE ON · Press <kbd>K</kbd> or release right mouse to lower it
        </div>
      ) : null}

      {/* Damage vignette, with a standing pulse while health is critical. */}
      {overlay.hurtFlash > 0.01 || (lowHp && playing) ? (
        <div
          className={`absolute inset-0 ${lowHp && playing ? "low-hp-pulse" : ""}`}
          style={{
            background: `radial-gradient(ellipse at center, rgba(255,46,68,0) 48%, rgba(255,46,68,${Math.min(0.8, overlay.hurtFlash * 0.75 + (lowHp && playing ? 0.28 : 0))}) 100%)`,
          }}
        />
      ) : null}

      <Radar radar={overlay.radar} />
      <Crosshair spread={hud.crosshairSpread} hidden={!showCross && !fistCross} />
      <HitMarker kind={playing ? overlay.hitMarker : "none"} />
      <DamageArc angle={playing ? overlay.damageAngle : null} />
      {hud.reloading ? <ReloadRing progress={hud.reloadProgress} /> : null}

      {/* Top match strip */}
      <div className="hud-top">
        <span className="hud-top-level">{hud.levelName}</span>
        <span className="hud-top-sep" />
        <span className="hud-top-label">WAVE</span>
        <span className="hud-pill font-mono-num">
          {hud.chaos ? `${Math.max(1, hud.wave)}/∞` : hud.waveCount > 0 ? `${Math.max(1, hud.wave)}/${hud.waveCount}` : "TRAINING"}
        </span>
        <span className="hud-top-sep" />
        <span className="hud-top-label">ENEMIES</span>
        <span className="hud-pill">
          <span className="h-2 w-2 rounded-full bg-[#FF2E44]" />
          <span className="font-mono-num font-bold text-[#FF6A76]">{hud.enemiesLeft}</span>
        </span>
        <span className="hud-top-sep" />
        <span className="hud-top-label">SCORE</span>
        <span className="hud-pill font-mono-num font-black text-[#F1EEE6]" data-testid="score">
          {hud.score}
        </span>
      </div>

      {/*
        Transient wave banner. It sits below the top strip and is never rendered
        over the bottom bar, so it cannot collide with the weapon strip.
      */}
      {hud.banner ? (
        <div className="banner-in hud-banner">
          <div className="text-3xl font-black tracking-[0.28em] text-[#F1EEE6]">{hud.banner}</div>
          {hud.bannerSub ? (
            <div className="mt-0.5 text-xs font-bold tracking-[0.24em] text-[#F2A33A] uppercase">{hud.bannerSub}</div>
          ) : null}
        </div>
      ) : null}

      {/*
        Training captions are docked under the top strip rather than above the
        bottom bar: the Marksman scope vignette and the weapon strip both own
        the lower half of the screen, and a caption there was unreadable.
      */}
      {hud.demoCaption ? (
        <div className="hud-training" style={CLIP}>
          <div className="text-[11px] font-bold tracking-[0.24em] text-[#2FD9C0]">TRAINING {hud.demoProgress ?? ""}</div>
          <div className="mt-1 text-lg font-semibold text-[#F1EEE6]">{hud.demoCaption}</div>
          {hud.demoHint ? (
            <div
              className={`mt-2.5 inline-block rounded-sm px-3 py-1 text-xs font-bold tracking-wider text-[#0C1016] ${
                hud.demoPulse ? "animate-bounce bg-[#F1EEE6] ring-2 ring-[#F2A33A]" : "bg-[#F2A33A]"
              }`}
            >
              {hud.demoHint}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Kill and style feed: a narrow right-hand column, clear of the radar,
          the match strip and the bottom weapon bar. */}
      {playing && overlay.feed.length > 0 ? (
        <div className="hud-feed" data-testid="feed">
          {overlay.feed.map((row) => (
            <div key={row.id} className={`hud-feed-row ${row.kind === "kill" ? "hud-feed-kill" : "hud-feed-style"}`}>
              <span className="hud-feed-label">{row.label}</span>
              {row.bonus > 0 ? <span className="hud-feed-bonus font-mono-num">+{row.bonus}</span> : null}
            </div>
          ))}
        </div>
      ) : null}

      {playing && hud.combo > 1 ? (
        <div className="hud-combo" data-testid="combo">
          <span className="font-mono-num">{hud.combo}</span>× COMBO
        </div>
      ) : null}

      {/*
        Bottom bar: one flex row with three zones that can never overlap. The
        weapon strip shrinks and drops its labels before it runs out of room.
      */}
      <div className="hud-bar">
        <div className="hud-zone hud-zone-vitals" style={CLIP}>
          <Vitals label="HEALTH" value={hud.hp / 100} text={`${hud.hp}`} color="#FF4D5E" />
          <Vitals label="ARMOR" value={hud.armor / 100} text={`${hud.armor}`} color="#6CC3FF" />
          <Vitals label="SPRINT" value={hud.stamina} text={`${Math.round(hud.stamina * 100)}`} color="#2FD9C0" />
        </div>

        <div className="hud-zone hud-zone-weapons">
          <div className="hud-slot" data-active={hud.fists ? "true" : "false"}>
            <div className="hud-slot-head">
              <span className="font-mono-num text-[10px] font-bold text-[#F2A33A]">0</span>
              <span className="hud-slot-name">Fists</span>
            </div>
            <GunIcon slot={0} active={hud.fists} />
            {hud.fists ? <span className="hud-slot-active-bar" /> : null}
          </div>
          {GUNS.map((g) => {
            const active = !hud.fists && !hud.boom && hud.slot === g.slot;
            return (
              <div key={g.slot} className="hud-slot" data-active={active ? "true" : "false"}>
                <div className="hud-slot-head">
                  <span className="font-mono-num text-[10px] font-bold text-[#F2A33A]">{g.slot}</span>
                  <span className="hud-slot-name">{SHORT_NAMES[g.slot]}</span>
                </div>
                <GunIcon slot={g.slot} active={active} />
                {active ? <span className="hud-slot-active-bar" /> : null}
              </div>
            );
          })}
          <div className="hud-slot" data-active={hud.boom ? "true" : "false"}>
            <div className="hud-slot-head">
              <span className="font-mono-num text-[10px] font-bold text-[#F2A33A]">7</span>
              <span className="hud-slot-name">Bombs</span>
            </div>
            <GunIcon slot={7} active={hud.boom} />
            {hud.boom ? <span className="hud-slot-active-bar" /> : null}
          </div>
        </div>

        <div className="hud-zone hud-zone-ammo" style={CLIP}>
          <div className="hud-ammo-name">{hud.fists ? "FISTS" : hud.boom ? "BOMBS" : gun.name}</div>
          <div
            className={`font-mono-num hud-ammo-count ${
              hud.ammo === 0 ? "text-[#FF2E44]" : ammoLow ? "text-[#F2A33A]" : "text-[#F1EEE6]"
            } ${ammoLow ? "ammo-pulse" : ""}`}
          >
            {hud.fists ? "[F] KICK" : hud.boom ? hud.bombs : hud.ammo}
            {!hud.fists && !hud.boom ? <span className="hud-ammo-mag"> / {hud.magazine}</span> : null}
          </div>
          <div className="hud-ammo-hint">
            [G] FRAG {hud.frags} · [Q] C4 {hud.c4}
          </div>
        </div>
      </div>

      {/* Mouse capture, or the mouse-free choice, while neither is active. */}
      {playing && !overlay.locked && !overlay.keyboardMode ? (
        <div className="pointer-events-auto absolute left-1/2 top-1/2 flex -translate-x-1/2 translate-y-16 flex-col items-center gap-2">
          <button type="button" onClick={onClick} className="cursor-pointer rounded-full border border-[#F2A33A]/70 bg-[#0C1016]/85 px-5 py-2 text-xs font-bold tracking-[0.2em] text-[#F2A33A]">
            CLICK TO CAPTURE THE MOUSE
          </button>
          <button type="button" onClick={onKeyboard} className="cursor-pointer rounded-full border border-[#2FD9C0]/70 bg-[#0C1016]/85 px-5 py-2 text-xs font-bold tracking-[0.2em] text-[#2FD9C0]">
            PLAY WITHOUT A MOUSE
          </button>
        </div>
      ) : null}
    </div>
  );
}
