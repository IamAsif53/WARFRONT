import { GUNS } from "../sim/guns";
import { CAMPAIGN_LEVELS, MAX_LEVEL } from "../sim/levels";
import { Button, Panel } from "./ControlsPanel";

export function LevelSelect({
  cleared,
  bestScore,
  onPick,
  onBack,
  onHover,
}: {
  cleared: number;
  bestScore: number;
  onPick: (id: number | "demo") => void;
  onBack: () => void;
  onHover: () => void;
}) {
  return (
    <div className="relative z-10 flex h-full w-full items-center justify-center p-4">
      {/*
        Every level is open from a fresh save, so the grid is 3x2 with Training
        as a slim full-width banner underneath. That fits a 720px window with no
        scroll, and the panel only scrolls as a safety net on shorter screens.
      */}
      <Panel className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden">
        <div className="mb-3 flex shrink-0 items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-[#F1EEE6]">Campaign</h2>
            <p className="mt-0.5 text-sm text-[#9AA3B2]">
              All levels open · Cleared {cleared} of {MAX_LEVEL} · Best score {bestScore}
            </p>
          </div>
          <Button variant="ghost" onClick={onBack} onHover={onHover}>
            Back
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {CAMPAIGN_LEVELS.map((lv) => {
              const n = lv.id as number;
              const done = n <= cleared;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => onPick(n)}
                  onMouseEnter={onHover}
                  className="cursor-pointer rounded-lg border border-white/12 bg-[#1B212B] px-4 py-3 text-left transition hover:border-[#F2A33A] active:translate-y-0.5"
                >
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-semibold tracking-widest text-[#F2A33A]">LEVEL {n}</span>
                    <span className="text-sm font-semibold">
                      {done ? <span className="text-[#2FB8A6]">CLEARED</span> : <span className="text-[#9AA3B2]">OPEN</span>}
                    </span>
                  </div>
                  <div className="mt-0.5 text-lg font-bold text-[#F1EEE6]">{lv.name}</div>
                  <div className="mt-1 text-sm text-[#9AA3B2]">
                    {lv.waves.length} waves · All {GUNS.length} guns available
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onPick("demo")}
            onMouseEnter={onHover}
            className="mt-2.5 flex w-full cursor-pointer items-center justify-between gap-4 rounded-lg border border-[#2FB8A6]/50 bg-[#1B212B] px-4 py-3 text-left transition hover:border-[#2FB8A6] active:translate-y-0.5"
          >
            <div>
              <div className="text-sm font-semibold tracking-widest text-[#2FB8A6]">TRAINING GROUND</div>
              <div className="mt-0.5 text-sm text-[#9AA3B2]">
                Guided captions for every control and every gun. Always open.
              </div>
            </div>
            <span className="shrink-0 text-sm font-semibold text-[#2FB8A6]">
              {GUNS.length} guns · {MAX_LEVEL} levels
            </span>
          </button>
        </div>
      </Panel>
    </div>
  );
}
