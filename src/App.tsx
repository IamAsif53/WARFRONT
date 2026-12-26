// React root. Menus and HUD are React; the battlefield is a WebGL canvas.

import { useCallback, useEffect, useRef, useState } from "react";
import { SoundEngine } from "./audio/sound";
import { MenuScene, type MenuMood } from "./render/menuScene";
import { MAX_LEVEL, getLevel } from "./sim/levels";
import type { HudOverlay, HudSnapshot, LevelId, SaveV1, Settings } from "./sim/types";
import type { World } from "./sim/world";
import { Session } from "./state/session";
import { DEFAULT_SETTINGS, levelUnlocked, loadSave, persistSave } from "./state/save";
import { Hud } from "./ui/Hud";
import { LevelSelect } from "./ui/LevelSelect";
import { MenuStage } from "./ui/MenuStage";
import { HowToPanel, MainMenu } from "./ui/MainMenu";
import { Overlays, TitleCard } from "./ui/Overlays";
import { SettingsPanel } from "./ui/SettingsPanel";

type Screen = "menu" | "levels" | "howto" | "settings" | "play";

const EMPTY_RADAR: HudOverlay["radar"] = { px: 0, pz: 0, yaw: 0, size: { x: 1, z: 1 }, props: [], blips: [] };

const EMPTY_OVERLAY: HudOverlay = {
  hitMarker: "none",
  hurtFlash: 0,
  damageAngle: null,
  locked: false,
  keyboardMode: false,
  soundBlocked: false,
  radar: EMPTY_RADAR,
  feed: [],
};

const EMPTY_HUD: HudSnapshot = {
  phase: "title",
  levelId: 1,
  levelName: "",
  objective: "",
  wave: 0,
  waveCount: 0,
  enemiesLeft: 0,
  score: 0,
  hp: 100,
  armor: 0,
  stamina: 1,
  slot: 1,
  fists: false,
  meleeCharge: 0,
  boom: false,
  bombs: 5,
  frags: 3,
  c4: 2,
  fragCooking: 0,
  combo: 0,
  chaos: false,
  unlocked: 1,
  ammo: 12,
  magazine: 12,
  reloading: false,
  reloadProgress: 0,
  ads: 0,
  scoped: false,
  crosshairSpread: 0,
  muted: false,
  banner: null,
  bannerSub: null,
  demoCaption: null,
  demoHint: null,
  demoProgress: null,
  demoPulse: false,
  kills: 0,
  headshots: 0,
  shots: 0,
  hits: 0,
  time: 0,
};

export function App() {
  const [save, setSave] = useState<SaveV1>(() => loadSave());
  const [screen, setScreen] = useState<Screen>("menu");
  const [levelId, setLevelId] = useState<LevelId>(1);
  const [hud, setHud] = useState<HudSnapshot>(EMPTY_HUD);
  const [overlay, setOverlay] = useState<HudOverlay>(EMPTY_OVERLAY);
  const [showTitle, setShowTitle] = useState(false);
  const [menuSound] = useState(() => new SoundEngine());
  // Graphics preference is device-local rather than part of the ironline.v1
  // save, so toggling bloom never changes the stored save shape.
  const [post, setPost] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("ironline.gfx") !== "off";
    } catch {
      return true;
    }
  });

  const [mood, setMood] = useState<MenuMood>("campaign");
  const [deploying, setDeploying] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<Session | null>(null);
  const menuSceneRef = useRef<MenuScene | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  const settings: Settings = save.settings ?? DEFAULT_SETTINGS;

  useEffect(() => {
    menuSound.setMuted(save.muted);
    menuSound.setVolume(settings.volume);
  }, [save.muted, settings.volume, menuSound]);

  const commit = useCallback((next: SaveV1) => {
    setSave(next);
    persistSave(next);
  }, []);

  // Opt-in handle so browser QA can measure that audio really plays.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("qa")) return;
    (window as unknown as { __ironlineSound?: SoundEngine }).__ironlineSound = menuSound;
  }, [menuSound]);

  // Keep audio unlocked on every gesture. Browsers suspend an AudioContext
  // again when the output device changes (earbuds connecting, a call starting)
  // and only a fresh user gesture is allowed to resume it, so a one-shot
  // listener is not enough.
  useEffect(() => {
    const unlock = (): void => menuSound.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    window.addEventListener("touchstart", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("touchstart", unlock);
    };
  }, [menuSound]);

  const testSound = useCallback((): boolean => {
    // A muted save or a zero master volume is the usual cause of "no sound".
    // Repair both so the check is always audible, then play it.
    const cur = saveRef.current;
    const unmuted = { ...cur, muted: false };
    const currentSettings = unmuted.settings ?? DEFAULT_SETTINGS;
    const nextSettings = currentSettings.volume > 0 ? currentSettings : { ...currentSettings, volume: DEFAULT_SETTINGS.volume };
    const next = nextSettings === currentSettings ? unmuted : { ...unmuted, settings: nextSettings };
    if (next !== cur) {
      commit(next);
      menuSound.setMuted(false);
      menuSound.setVolume(nextSettings.volume);
      sessionRef.current?.setMuted(false);
      sessionRef.current?.applySettings(nextSettings);
    }
    return menuSound.testTone();
  }, [commit, menuSound]);

  const openLevel = useCallback(
    async (id: LevelId) => {
      menuSound.unlock();
      menuSound.ui("click");
      // From a menu the lobby camera pushes in before the battlefield takes
      // over. From an in-game "Next Level" there is no lobby, so skip it.
      const scene = menuSceneRef.current;
      if (scene) {
        setDeploying(true);
        await scene.deploy();
      }
      setDeploying(false);
      setLevelId(id);
      setHud(EMPTY_HUD);
      setOverlay(EMPTY_OVERLAY);
      setShowTitle(true);
      setScreen("play");
    },
    [menuSound],
  );

  // Create and tear down the session whenever the played level changes.
  // `post` is deliberately not a dependency: toggling bloom must update the
  // live renderer in place, never rebuild the session and reset the level.
  const postRef = useRef(post);
  postRef.current = post;
  useEffect(() => {
    if (screen !== "play") return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const cur = saveRef.current;
    const session = new Session(canvas, levelId, cur.cleared, cur.muted, cur.settings ?? DEFAULT_SETTINGS, menuSound, {
      onHud: (snap, nextOverlay) => {
        setHud(snap);
        setOverlay(nextOverlay);
      },
      onLevelClear: (world: World) => {
        const now = saveRef.current;
        const campaign = typeof world.level.id === "number";
        const cleared = campaign ? Math.max(now.cleared, world.level.id as number) : now.cleared;
        commit({
          ...now,
          cleared,
          bestScore: Math.max(now.bestScore, world.score),
          trainingDone: now.trainingDone || world.level.id === "demo",
        });
      },
      onDefeat: (world: World) => {
        const now = saveRef.current;
        if (world.score > now.bestScore) commit({ ...now, bestScore: world.score });
      },
      onMute: (muted) => {
        commit({ ...saveRef.current, muted });
        menuSound.setMuted(muted);
      },
    });
    sessionRef.current = session;
    session.setPostProcessing(postRef.current);
    if (new URLSearchParams(window.location.search).has("qa")) session.exposeForQa();
    session.start();

    const onResize = (): void => session.resize(window.innerWidth, window.innerHeight);
    onResize();
    window.addEventListener("resize", onResize);
    const t = window.setTimeout(() => setShowTitle(false), 2000);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", onResize);
      session.dispose();
      sessionRef.current = null;
    };
  }, [screen, levelId, commit, menuSound]);

  const toggleMute = useCallback(() => {
    const cur = saveRef.current;
    const muted = !cur.muted;
    commit({ ...cur, muted });
    menuSound.setMuted(muted);
    menuSound.ui(muted ? "muteOn" : "muteOff");
    sessionRef.current?.setMuted(muted);
  }, [commit, menuSound]);

  const applySettings = useCallback(
    (next: Settings) => {
      const cur = saveRef.current;
      commit({ ...cur, settings: next });
      sessionRef.current?.applySettings(next);
      menuSound.setVolume(next.volume);
    },
    [commit, menuSound],
  );

  const togglePost = useCallback(() => {
    setPost((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("ironline.gfx", next ? "on" : "off");
      } catch {
        // Storage unavailable: the choice still applies for this session.
      }
      sessionRef.current?.setPostProcessing(next);
      return next;
    });
  }, []);

  const restart = useCallback(() => {
    sessionRef.current?.restart();
    sessionRef.current?.requestLock();
    setShowTitle(true);
    window.setTimeout(() => setShowTitle(false), 2000);
  }, []);

  const toMenu = useCallback(() => {
    setScreen("menu");
  }, []);

  // One branch for every menu screen, so the 3D lobby is built once and keeps
  // running behind the level list, the controls and the settings.
  if (screen !== "play") {
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#0B0E13] text-[#F1EEE6]">
        <MenuStage mood={mood} sceneRef={menuSceneRef} />
        {screen === "menu" ? (
          <MainMenu
            muted={save.muted}
            onCampaign={() => {
              menuSound.unlock();
              menuSound.ui("click");
              setScreen("levels");
            }}
            onTraining={() => openLevel("demo")}
            onChaos={() => openLevel("chaos")}
            onHowTo={() => {
              menuSound.unlock();
              menuSound.ui("click");
              setScreen("howto");
            }}
            onSettings={() => {
              menuSound.unlock();
              menuSound.ui("click");
              setScreen("settings");
            }}
            onMute={toggleMute}
            onHover={() => menuSound.ui("hover")}
            onMood={setMood}
          />
        ) : null}
        {screen === "levels" ? (
          <LevelSelect
            cleared={save.cleared}
            bestScore={save.bestScore}
            onPick={(id) => {
              if (id === "demo") {
                void openLevel("demo");
                return;
              }
              if (!levelUnlocked(id, save.cleared)) {
                menuSound.ui("locked");
                return;
              }
              void openLevel(id as LevelId);
            }}
            onBack={() => setScreen("menu")}
            onHover={() => menuSound.ui("hover")}
          />
        ) : null}
        {screen === "howto" ? <HowToPanel onBack={() => setScreen("menu")} /> : null}
        {screen === "settings" ? (
          <SettingsPanel
            settings={settings}
            muted={save.muted}
            onChange={applySettings}
            onTestSound={testSound}
            post={post}
            onTogglePost={togglePost}
            onBack={() => setScreen("menu")}
          />
        ) : null}
        {/* The deploy push-in ends in black, so the cut to the battlefield is
            never a hard jump between two unrelated frames. */}
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-0 z-30 bg-[#07090C] transition-opacity duration-300 ${
            deploying ? "opacity-100" : "opacity-0"
          }`}
        />
      </div>
    );
  }

  const level = getLevel(levelId);
  const nextLevel: number | null = typeof levelId === "number" && levelId < MAX_LEVEL ? levelId + 1 : null;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0B0E13] text-[#F1EEE6]">
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-crosshair"
        onClick={() => {
          menuSound.unlock();
          if (hud.phase === "playing") sessionRef.current?.requestLock();
        }}
      />
      <Hud
        hud={hud}
        overlay={overlay}
        onClick={() => sessionRef.current?.requestLock()}
        onKeyboard={() => sessionRef.current?.enableKeyboardMode()}
      />
      {showTitle ? (
        <TitleCard
          levelNumber={typeof levelId === "number" ? levelId : null}
          name={level.name}
          objective={level.objective}
        />
      ) : null}
      <Overlays
        hud={hud}
        nextLevel={nextLevel}
        settings={settings}
        onSettings={applySettings}
        onTestSound={testSound}
        post={post}
        onTogglePost={togglePost}
        onResume={() => sessionRef.current?.togglePause()}
        onRestart={restart}
        onMenu={toMenu}
        onNext={() => nextLevel !== null && openLevel(nextLevel as LevelId)}
        onMute={toggleMute}
      />
    </div>
  );
}

export default App;
