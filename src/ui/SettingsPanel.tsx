import { useState } from "react";
import type { Settings } from "../sim/types";
import { Button, Panel, Slider, Toggle } from "./ControlsPanel";

export function SettingsPanel({
  settings,
  muted,
  onChange,
  onTestSound,
  post,
  onTogglePost,
  onBack,
}: {
  settings: Settings;
  muted: boolean;
  onChange: (next: Settings) => void;
  onTestSound: () => boolean;
  post: boolean;
  onTogglePost: () => void;
  onBack: () => void;
}) {
  const [local, setLocal] = useState<Settings>(settings);
  const [soundNote, setSoundNote] = useState<string | null>(null);
  const patch = (next: Partial<Settings>): void => {
    const merged = { ...local, ...next };
    setLocal(merged);
    onChange(merged);
  };
  const test = (): void => {
    const played = onTestSound();
    if (played) {
      setLocal((prev) => (prev.volume > 0 ? prev : { ...prev, volume: 0.8 }));
      setSoundNote(null);
    } else {
      setSoundNote("Sound is blocked by this browser. Click anywhere on the page, then press Test sound again.");
    }
  };
  return (
    <div className="relative z-10 flex h-full w-full items-center justify-center p-6">
      <Panel className="w-full max-w-xl">
        <h2 className="mb-5 text-3xl font-bold text-[#F1EEE6]">Settings</h2>
        <div className="space-y-5">
          <Slider
            label="Mouse sensitivity"
            value={local.sensitivity}
            min={0.2}
            max={2.5}
            step={0.05}
            format={(v) => v.toFixed(2)}
            onChange={(sensitivity) => patch({ sensitivity })}
          />
          <Slider
            label="Master volume"
            value={local.volume}
            min={0}
            max={1}
            step={0.05}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(volume) => patch({ volume })}
          />
          <Toggle
            label="Invert Y axis"
            checked={local.invertY}
            onChange={(invertY) => patch({ invertY })}
          />
          <Toggle label="Post-processing (bloom)" checked={post} onChange={onTogglePost} />
          <div className="rounded-lg border border-white/12 bg-[#1B212B] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-base font-semibold text-[#F1EEE6]">Check your audio</div>
                <div className="text-sm text-[#9AA3B2]">
                  {muted
                    ? "Sound is currently off. Testing turns it back on."
                    : "Plays a short chime so you can confirm your earbuds are connected."}
                </div>
              </div>
              <Button variant="ghost" onClick={test}>
                Test sound
              </Button>
            </div>
            {soundNote ? <p className="mt-3 text-sm text-[#F2A33A]">{soundNote}</p> : null}
          </div>
        </div>
        <div className="mt-6 flex justify-end">
          <Button onClick={onBack}>Back</Button>
        </div>
      </Panel>
    </div>
  );
}

export function SettingsBlock({
  settings,
  onChange,
  onTestSound,
  post,
  onTogglePost,
}: {
  settings: Settings;
  onChange: (next: Settings) => void;
  onTestSound?: () => boolean;
  post: boolean;
  onTogglePost: () => void;
}) {
  const [soundNote, setSoundNote] = useState<string | null>(null);
  const test = (): void => {
    const played = onTestSound?.() ?? false;
    setSoundNote(played ? null : "Sound is blocked by this browser. Click the page, then press Test sound again.");
  };
  return (
    <div className="space-y-4">
      <Slider
        label="Mouse sensitivity"
        value={settings.sensitivity}
        min={0.2}
        max={2.5}
        step={0.05}
        format={(v) => v.toFixed(2)}
        onChange={(sensitivity) => onChange({ ...settings, sensitivity })}
      />
      <Slider
        label="Master volume"
        value={settings.volume}
        min={0}
        max={1}
        step={0.05}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(volume) => onChange({ ...settings, volume })}
      />
      <Toggle
        label="Invert Y axis"
        checked={settings.invertY}
        onChange={(invertY) => onChange({ ...settings, invertY })}
      />
      <Toggle label="Post-processing (bloom)" checked={post} onChange={onTogglePost} />
      {onTestSound ? (
        <div className="rounded-lg border border-white/12 bg-[#1B212B] p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-[#9AA3B2]">No sound? Play a test chime.</span>
            <Button variant="ghost" onClick={test}>
              Test sound
            </Button>
          </div>
          {soundNote ? <p className="mt-2 text-sm text-[#F2A33A]">{soundNote}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
