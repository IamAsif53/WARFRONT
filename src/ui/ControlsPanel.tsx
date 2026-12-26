import type { ReactNode } from "react";

const CONTROLS: [string, string][] = [
  ["W A S D", "Move. Diagonals are not faster."],
  ["Mouse", "Look. Click the view to capture the mouse; Esc releases it."],
  ["V or left mouse", "Fire. Hold to keep an automatic gun firing."],
  ["K", "Toggle aim on the current gun. On the Marksman this opens the scope lens."],
  ["I / O", "Look up / down without a mouse."],
  ["Right mouse", "Aim down sights. The Marksman swaps to a scope."],
  ["Space", "Jump. A jump at a low crate or barrier mantles it."],
  ["C or Ctrl", "Crouch. Tighter spread, slower movement, hides you behind low cover."],
  ["Shift", "Sprint. Drains the stamina bar and stops you firing."],
  ["Reload", "Automatic only. An empty magazine reloads by itself."],
  ["0 to 7, wheel, E", "0 raises your fists, 1 to 6 pick a gun, 7 is Bombs. E or the wheel cycle weapons."],
  ["Fists: LMB / RMB", "Left click jab-cross. Hold right click to charge, release for an uppercut."],
  ["F", "Quick-kick. Works with any weapon and costs sprint stamina."],
  ["G or L", "Tap to lob a frag grenade, or hold to cook it and release to throw. Overcook it and it goes off in your hand. You start with 3."],
  ["Q or U", "Throw sticky C4. Press again to detonate every placed charge. You start with 2."],
  ["7, then V", "Select Bombs, then throw one. The bomb arcs up and lands exactly on the point the crosshair marks, and kills every enemy inside its blast radius."],
  ["Left / Right arrows", "Turn the view without a mouse."],
  ["Esc or P", "Pause and release the mouse."],
  ["M", "Mute or unmute the sound."],
];

export function Button({
  children,
  onClick,
  onHover,
  onEnter,
  onLeave,
  onFocus,
  variant = "primary",
  disabled = false,
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  onHover?: () => void;
  /** Pointer or keyboard focus entering the button. */
  onEnter?: () => void;
  /** Pointer leaving the button. */
  onLeave?: () => void;
  onFocus?: () => void;
  variant?: "primary" | "ghost" | "danger";
  disabled?: boolean;
  className?: string;
}) {
  const base =
    "rounded-lg px-6 py-3 text-lg font-semibold tracking-wide transition active:translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A33A]";
  const styles =
    variant === "primary"
      ? "bg-[#F2A33A] text-[#14181F] hover:bg-[#FFB95A]"
      : variant === "danger"
        ? "bg-[#E0453F] text-[#F1EEE6] hover:bg-[#F0605A]"
        : "border border-white/15 bg-[#1B212B]/90 text-[#F1EEE6] hover:border-[#F2A33A] hover:text-[#F2A33A]";
  const off = disabled ? "cursor-not-allowed opacity-45 hover:bg-transparent" : "cursor-pointer";
  return (
    <button
      type="button"
      className={`${base} ${styles} ${off} ${className}`}
      onClick={disabled ? undefined : onClick}
      onMouseEnter={() => {
        onHover?.();
        if (!disabled) onEnter?.();
      }}
      onMouseLeave={onLeave}
      onFocus={disabled ? undefined : onFocus}
      aria-disabled={disabled}
    >
      {children}
    </button>
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-xl border border-white/10 bg-[#14181F]/95 p-6 shadow-2xl backdrop-blur-sm ${className}`}
    >
      {children}
    </div>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-base font-semibold text-[#F1EEE6]">{label}</span>
        <span className="text-base font-bold tabular-nums text-[#F2A33A]">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-full cursor-pointer accent-[#F2A33A]"
      />
    </label>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-white/12 bg-[#1B212B] px-4 py-3 text-left"
    >
      <span className="text-base font-semibold text-[#F1EEE6]">{label}</span>
      <span
        className={`rounded px-2 py-0.5 text-sm font-bold ${
          checked ? "bg-[#F2A33A] text-[#14181F]" : "bg-white/10 text-[#9AA3B2]"
        }`}
      >
        {checked ? "ON" : "OFF"}
      </span>
    </button>
  );
}

export function ControlsList() {
  return (
    <table className="w-full border-collapse text-left text-base">
      <tbody>
        {CONTROLS.map(([keys, what]) => (
          <tr key={keys} className="border-b border-white/8 last:border-none">
            <th scope="row" className="w-[36%] py-3 pr-4 align-top font-semibold text-[#F2A33A]">
              {keys}
            </th>
            <td className="py-3 align-top text-[#F1EEE6]">{what}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
