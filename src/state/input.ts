// DOM events to the plain input frame the simulation reads.
// Pointer lock drives the camera; a keyboard turn is kept as a fallback.

import { emptyInput } from "../sim/world";
import type { InputFrame, WeaponSlot } from "../sim/types";

const BASE_SENSITIVITY = 0.0022;

/** Keys that mean the player is playing without a mouse. */
const KEYBOARD_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "Space", "ShiftLeft", "ShiftRight",
  "KeyC", "ControlLeft", "KeyF", "KeyG", "KeyQ", "KeyU", "KeyE", "KeyV",
  "KeyJ", "KeyK", "KeyL", "KeyI", "KeyO",
  "Digit0", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7",
]);

export class InputController {
  readonly frame: InputFrame = emptyInput();
  locked = false;
  sensitivity = 1;
  invertY = false;

  private readonly held = new Set<string>();
  private fireHeld = false;
  private adsHeld = false;
  /** The K key toggles aiming instead of holding it. */
  private adsLatched = false;
  private cycleEdge = 0;
  private slotEdge: WeaponSlot | null = null;
  private kickEdge = false;
  private c4Edge = false;
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly target: HTMLElement;
  private readonly onUi: (action: "pause" | "mute" | "keyboard") => void;
  private readonly onLockChange: (locked: boolean) => void;

  constructor(
    target: HTMLElement,
    onUi: (action: "pause" | "mute" | "keyboard") => void,
    onLockChange: (locked: boolean) => void,
  ) {
    this.target = target;
    this.onUi = onUi;
    this.onLockChange = onLockChange;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
    document.addEventListener("mousemove", this.onMouseMove);
    target.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    target.addEventListener("wheel", this.onWheel, { passive: true });
    target.addEventListener("contextmenu", this.onContext);
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
    document.removeEventListener("mousemove", this.onMouseMove);
    this.target.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    this.target.removeEventListener("wheel", this.onWheel);
    this.target.removeEventListener("contextmenu", this.onContext);
  }

  /** Must be called from a user gesture. */
  requestLock(): void {
    try {
      const p = this.target.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === "function") p.catch(() => undefined);
    } catch {
      // Some browsers throw when the request is rejected; the game still works.
    }
  }

  releaseLock(): void {
    if (document.pointerLockElement === this.target) document.exitPointerLock();
  }

  private onPointerLockChange = (): void => {
    this.locked = document.pointerLockElement === this.target;
    if (!this.locked) {
      this.fireHeld = false;
      this.adsHeld = false;
    }
    this.onLockChange(this.locked);
  };

  private onContext = (e: Event): void => {
    e.preventDefault();
  };

  private onBlur = (): void => {
    this.held.clear();
    this.fireHeld = false;
    this.adsHeld = false;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (code === "Tab" || code === "Space" || code.startsWith("Arrow")) e.preventDefault();
    if (e.repeat) return;
    this.held.add(code);

    if (code === "KeyF") this.kickEdge = true;
    else if (code === "KeyQ" || code === "KeyU") this.c4Edge = true;
    else if (code === "KeyK") this.adsLatched = !this.adsLatched;
    else if (code === "Escape" || code === "KeyP") this.onUi("pause");
    else if (code === "KeyM") this.onUi("mute");
    else if (code === "KeyE") this.cycleEdge = 1;
    else if (code.startsWith("Digit")) {
      const n = Number(code.slice(5));
      if (n >= 0 && n <= 7) this.slotEdge = n as WeaponSlot;
    }
    // Every keyboard-only combat key opts the player into keyboard mode, so the
    // match starts without asking for a mouse.
    if (KEYBOARD_KEYS.has(code)) this.onUi("keyboard");
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.held.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.locked) return;
    // Ignore the occasional huge delta some browsers emit on lock acquisition.
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    this.lookYaw -= e.movementX * BASE_SENSITIVITY * this.sensitivity;
    this.lookPitch -= e.movementY * BASE_SENSITIVITY * this.sensitivity * (this.invertY ? -1 : 1);
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button === 0) this.fireHeld = true;
    if (e.button === 2) this.adsHeld = true;
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.fireHeld = false;
    if (e.button === 2) this.adsHeld = false;
  };

  private onWheel = (e: WheelEvent): void => {
    this.cycleEdge = e.deltaY > 0 ? 1 : -1;
  };

  /** Build this tick's frame and clear the one-shot edges. */
  sample(): InputFrame {
    const f = this.frame;
    const h = this.held;
    f.forward = h.has("KeyW");
    f.back = h.has("KeyS");
    f.left = h.has("KeyA");
    f.right = h.has("KeyD");
    f.sprint = h.has("ShiftLeft") || h.has("ShiftRight");
    f.jump = h.has("Space");
    f.crouch = h.has("KeyC") || h.has("ControlLeft") || h.has("ControlRight");
    // V is the fire key; J stays as the second keyboard fire key.
    f.fire = this.fireHeld || h.has("KeyV") || h.has("KeyJ");
    f.ads = this.adsHeld || this.adsLatched;
    f.selectSlot = this.slotEdge;
    f.kickPressed = this.kickEdge;
    f.fragHeld = h.has("KeyG") || h.has("KeyL");
    f.c4Pressed = this.c4Edge;
    f.cycle = this.cycleEdge;
    f.lookYaw = this.lookYaw;
    // I and O raise and lower the view. sample() runs once per fixed 60 Hz
    // step, so this is the angle for one step.
    f.lookPitch = this.lookPitch + ((h.has("KeyI") ? 1 : 0) - (h.has("KeyO") ? 1 : 0)) * (1.4 / 60);
    // The arrow keys no longer steer: the view is turned with the mouse, or with
    // I / O for pitch. turnYaw stays on the frame so the simulation still reads it.
    f.turnYaw = 0;

    this.slotEdge = null;
    this.kickEdge = false;
    this.c4Edge = false;
    this.cycleEdge = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
    return f;
  }

  /** Drop any half-pressed state, used when the game is paused. */
  reset(): void {
    this.held.clear();
    this.fireHeld = false;
    this.adsHeld = false;
    this.adsLatched = false;
    this.cycleEdge = 0;
    this.slotEdge = null;
    this.kickEdge = false;
    this.c4Edge = false;
    this.lookYaw = 0;
    this.lookPitch = 0;
  }
}
