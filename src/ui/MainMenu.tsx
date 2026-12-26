import type { MenuMood } from "../render/menuScene";
import { Button, ControlsList, Panel } from "./ControlsPanel";

const MOOD: Record<string, MenuMood> = {
  Campaign: "campaign",
  Training: "training",
  "Chaos Mode": "chaos",
};

export function MainMenu({
  muted,
  onCampaign,
  onTraining,
  onChaos,
  onHowTo,
  onSettings,
  onMute,
  onHover,
  onMood,
}: {
  muted: boolean;
  onCampaign: () => void;
  onTraining: () => void;
  onChaos: () => void;
  onHowTo: () => void;
  onSettings: () => void;
  onMute: () => void;
  onHover: () => void;
  onMood: (mood: MenuMood) => void;
}) {
  // Hovering a mode shifts the lobby: the hero changes stance and the sky
  // burns hotter, so the choice is visible before it is clicked.
  const moodProps = (label: string) => ({
    onEnter: () => {
      onMood(MOOD[label] ?? "campaign");
      onHover();
    },
    onLeave: () => onMood("campaign"),
    onFocus: () => onMood(MOOD[label] ?? "campaign"),
  });

  return (
    <div className="relative z-10 flex h-full w-full flex-col justify-center px-8 sm:px-16 lg:px-24">
      <div className="w-full max-w-md">
        <h1 className="text-6xl font-black tracking-[0.18em] text-[#F1EEE6] drop-shadow-[0_6px_30px_rgba(242,163,58,0.45)] sm:text-7xl">
          WARFRONT
        </h1>
        <p className="mt-2 text-xl font-medium tracking-[0.3em] text-[#F2A33A]">BREACH · BLAST · SURVIVE</p>

        <Panel className="mt-8 flex flex-col gap-3">
          <Button onClick={onCampaign} {...moodProps("Campaign")}>
            Campaign
          </Button>
          <Button variant="ghost" onClick={onTraining} {...moodProps("Training")}>
            Training
          </Button>
          <Button variant="ghost" onClick={onChaos} {...moodProps("Chaos Mode")}>
            Chaos Mode
          </Button>
          <Button variant="ghost" onClick={onHowTo} onHover={onHover}>
            How to Play
          </Button>
          <Button variant="ghost" onClick={onSettings} onHover={onHover}>
            Settings
          </Button>
          <Button variant="ghost" onClick={onMute} onHover={onHover}>
            {muted ? "Sound Off" : "Sound On"}
          </Button>
        </Panel>

        <p className="mt-6 max-w-md text-sm leading-relaxed text-[#9AA3B2]">
          Six campaign levels and a training ground. All six guns are yours from the first level — clear them for a
          better best score.
        </p>
      </div>
    </div>
  );
}

export function HowToPanel({ onBack }: { onBack: () => void }) {
  return (
    <div className="relative z-10 flex h-full w-full items-center justify-center p-6">
      {/* Header and Back are pinned; only the controls table scrolls, so the
          Back button can never be pushed off the bottom of a 720px window. */}
      <Panel className="flex max-h-full w-full max-w-3xl flex-col">
        <h2 className="mb-4 shrink-0 text-3xl font-bold text-[#F1EEE6]">How to Play</h2>
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          <ControlsList />
        </div>
        <div className="mt-5 flex shrink-0 justify-end">
          <Button onClick={onBack}>Back</Button>
        </div>
      </Panel>
    </div>
  );
}
