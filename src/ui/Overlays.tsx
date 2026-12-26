import type { HudSnapshot, Settings } from "../sim/types";
import { Button, ControlsList, Panel } from "./ControlsPanel";
import { SettingsBlock } from "./SettingsPanel";

export function TitleCard({
  levelNumber,
  name,
  objective,
}: {
  levelNumber: number | null;
  name: string;
  objective: string;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#0B0E13]/70">
      <div className="w-[min(720px,90vw)] rounded-xl border border-[#F2A33A]/50 bg-[#14181F] px-8 py-6 text-center shadow-2xl">
        <div className="text-base font-bold tracking-[0.3em] text-[#F2A33A]">
          {levelNumber === null ? "TRAINING" : `LEVEL ${levelNumber}`}
        </div>
        <h2 className="mt-1 text-4xl font-black text-[#F1EEE6]">{name}</h2>
        <p className="mt-3 text-xl text-[#F1EEE6]">{objective}</p>
      </div>
    </div>
  );
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function Summary({ hud }: { hud: HudSnapshot }) {
  const accuracy = hud.shots > 0 ? Math.round((hud.hits / hud.shots) * 100) : 0;
  const rows: [string, string][] = [
    ["Score", `${hud.score}`],
    ["Accuracy", `${accuracy}%`],
    ["Headshots", `${hud.headshots}`],
    ["Kills", `${hud.kills}`],
    ["Time", clock(hud.time)],
  ];
  return (
    <div className="mt-4 grid grid-cols-5 gap-2">
      {rows.map(([label, value]) => (
        <div key={label} className="rounded-lg bg-[#1B212B] px-2 py-3">
          <div className="text-xs font-bold tracking-wider text-[#9AA3B2]">{label.toUpperCase()}</div>
          <div className="mt-1 text-xl font-black tabular-nums text-[#F1EEE6]">{value}</div>
        </div>
      ))}
    </div>
  );
}

export function Overlays({
  hud,
  nextLevel,
  settings,
  onSettings,
  onTestSound,
  post,
  onTogglePost,
  onResume,
  onRestart,
  onMenu,
  onNext,
  onMute,
}: {
  hud: HudSnapshot;
  nextLevel: number | null;
  settings: Settings;
  onSettings: (next: Settings) => void;
  onTestSound: () => boolean;
  post: boolean;
  onTogglePost: () => void;
  onResume: () => void;
  onRestart: () => void;
  onMenu: () => void;
  onNext: () => void;
  onMute: () => void;
}) {
  if (hud.phase === "paused") {
    return (
      <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-[#0B0E13]/80 p-6">
        <Panel className="my-auto flex w-full max-w-3xl flex-col gap-4">
          <h2 className="text-3xl font-bold text-[#F1EEE6]">Paused</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Button onClick={onResume}>Resume</Button>
            <Button variant="ghost" onClick={onRestart}>
              Restart Level
            </Button>
            <Button variant="ghost" onClick={onMute}>
              {hud.muted ? "Sound Off" : "Sound On"}
            </Button>
            <Button variant="danger" onClick={onMenu}>
              Main Menu
            </Button>
          </div>
          <div className="mt-1">
            <div className="mb-3 text-lg font-semibold text-[#F2A33A]">Settings</div>
            <SettingsBlock
              settings={settings}
              onChange={onSettings}
              onTestSound={onTestSound}
              post={post}
              onTogglePost={onTogglePost}
            />
          </div>
          <div className="mt-1">
            <div className="mb-2 text-lg font-semibold text-[#F2A33A]">Controls</div>
            <ControlsList />
          </div>
        </Panel>
      </div>
    );
  }

  if (hud.phase === "victory") {
    const training = hud.levelId === "demo";
    return (
      <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-[#0B0E13]/80 p-6">
        <Panel className="my-auto w-full max-w-2xl text-center">
          <div className="text-base font-bold tracking-[0.3em] text-[#2FB8A6]">
            {training ? "TRAINING COMPLETE" : "LEVEL CLEAR"}
          </div>
          <h2 className="mt-1 text-4xl font-black text-[#F1EEE6]">{hud.levelName}</h2>
          <Summary hud={hud} />
          {training ? (
            <p className="mt-5 text-lg text-[#F1EEE6]">
              Campaign and training are complete. Every control and every gun is yours.
            </p>
          ) : null}
          <div className="mt-6 flex flex-col gap-3">
            {nextLevel !== null ? <Button onClick={onNext}>Next Level</Button> : null}
            <Button variant="ghost" onClick={onRestart}>
              Replay
            </Button>
            <Button variant="ghost" onClick={onMenu}>
              Main Menu
            </Button>
          </div>
        </Panel>
      </div>
    );
  }

  if (hud.phase === "defeat") {
    return (
      <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-[#0B0E13]/85 p-6">
        <Panel className="my-auto w-full max-w-xl text-center">
          <div className="text-base font-bold tracking-[0.3em] text-[#E0453F]">LINE BROKEN</div>
          <h2 className="mt-1 text-4xl font-black text-[#F1EEE6]">You fell</h2>
          <Summary hud={hud} />
          <p className="mt-4 text-lg text-[#F1EEE6]">Use the crates for cover, crouch behind low walls, and keep moving.</p>
          <div className="mt-6 flex flex-col gap-3">
            <Button onClick={onRestart}>Retry</Button>
            <Button variant="ghost" onClick={onMenu}>
              Main Menu
            </Button>
          </div>
        </Panel>
      </div>
    );
  }

  return null;
}
