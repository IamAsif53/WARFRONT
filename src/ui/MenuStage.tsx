// Live 3D warzone behind the menus. Falls back to the painted backdrop when
// WebGL is unavailable, so the menu is never a black screen.

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { MenuScene, type MenuMood } from "../render/menuScene";
import { Backdrop } from "./Backdrop";

export function MenuStage({
  mood,
  sceneRef,
}: {
  mood: MenuMood;
  sceneRef: MutableRefObject<MenuScene | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let scene: MenuScene | null = null;
    try {
      scene = new MenuScene(canvas);
    } catch {
      setFailed(true);
      return;
    }
    scene.setMood(moodRef.current);
    scene.start();
    sceneRef.current = scene;
    if (new URLSearchParams(window.location.search).has("qa")) {
      (window as unknown as { __warfrontMenu?: MenuScene }).__warfrontMenu = scene;
    }
    const live = scene;
    return () => {
      sceneRef.current = null;
      delete (window as unknown as { __warfrontMenu?: MenuScene }).__warfrontMenu;
      live.dispose();
    };
  }, [sceneRef]);

  useEffect(() => {
    sceneRef.current?.setMood(mood);
  }, [mood, sceneRef]);

  if (failed) return <Backdrop />;
  return <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />;
}
