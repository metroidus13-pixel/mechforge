/** Touch-first device (iPad, tablets). `?touch=1` / `?touch=0` in the URL forces it on or off. */
export function isTouchDevice(): boolean {
  const q = new URLSearchParams(location.search).get('touch');
  if (q === '1') return true;
  if (q === '0') return false;
  return navigator.maxTouchPoints > 0 && window.matchMedia('(pointer: coarse)').matches;
}

/** Keyboard + mouse input with pointer lock. Polled once per frame by controllers. */
export class Input {
  /** On-screen touch controls are in use: no pointer lock, input comes from the virtual sticks and buttons. */
  readonly touch = isTouchDevice();
  private virtualKeys = new Set<string>();
  private virtualButtons = new Set<number>();
  /** Virtual joystick: x = strafe right, y = forward, each -1..1. */
  readonly moveAxis = { x: 0, y: 0 };
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private mouseButtons = new Set<number>();
  private mouseDX = 0;
  private mouseDY = 0;
  private wheel = 0;
  locked = false;
  /** Fallback when pointer lock is unavailable (e.g. sandboxed iframes): cursor aims, screen edges turn. */
  freeAim = false;
  private cursorX = 0.5;
  private lockTimer = 0;
  sensitivity = 0.0022;
  invertY = false;
  onLockChange?: (locked: boolean) => void;

  constructor(private target: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    target.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    target.addEventListener('wheel', this.onWheel, { passive: false });
    target.addEventListener('contextmenu', this.onContext);
    document.addEventListener('pointerlockchange', this.onLock);
    document.addEventListener('pointerlockerror', this.onLockError);
  }

  requestLock(): void {
    if (this.freeAim || this.touch) {
      this.locked = true;
      this.onLockChange?.(true);
      return;
    }
    if (document.pointerLockElement !== this.target) {
      try {
        const p = this.target.requestPointerLock() as unknown as Promise<void> | undefined;
        if (p && typeof p.catch === 'function') p.catch(() => this.onLockError());
      } catch {
        this.onLockError();
        return;
      }
      window.clearTimeout(this.lockTimer);
      this.lockTimer = window.setTimeout(() => {
        if (!this.locked) this.onLockError();
      }, 600);
    }
  }

  exitLock(): void {
    if (this.freeAim || this.touch) {
      if (this.locked) {
        this.locked = false;
        this.onLockChange?.(false);
      }
      return;
    }
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private onLockError = () => {
    if (this.locked) return;
    this.freeAim = true;
    this.locked = true;
    this.target.classList.add('free-aim');
    this.onLockChange?.(true);
  };

  isDown(code: string): boolean {
    return this.keys.has(code) || this.virtualKeys.has(code);
  }

  /* ── virtual (touch) input ── */
  /** Hold or release a virtual key (also counts as a press on the frame it goes down). */
  holdKey(code: string, down: boolean): void {
    if (down) { if (!this.virtualKeys.has(code)) this.pressed.add(code); this.virtualKeys.add(code); } else this.virtualKeys.delete(code);
  }
  holdButton(button: number, down: boolean): void {
    if (down) this.virtualButtons.add(button); else this.virtualButtons.delete(button);
  }
  /** Camera look from a touch drag, in screen pixels. */
  addLook(dx: number, dy: number): void {
    if (!this.locked) return;
    this.mouseDX += dx;
    this.mouseDY += dy;
  }
  releaseVirtual(): void {
    this.virtualKeys.clear();
    this.virtualButtons.clear();
    this.moveAxis.x = this.moveAxis.y = 0;
  }

  /** True only on the frame the key went down. */
  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  mouseDown(button: number): boolean {
    return this.mouseButtons.has(button) || this.virtualButtons.has(button);
  }

  consumeMouse(): { dx: number; dy: number; wheel: number } {
    if (this.freeAim && this.locked) {
      // turn continuously while the cursor rests near a screen edge
      const edge = 0.1;
      if (this.cursorX < edge) this.mouseDX -= ((edge - this.cursorX) / edge) * 14;
      else if (this.cursorX > 1 - edge) this.mouseDX += ((this.cursorX - (1 - edge)) / edge) * 14;
    }
    const r = { dx: this.mouseDX, dy: this.invertY ? -this.mouseDY : this.mouseDY, wheel: this.wheel };
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    return r;
  }

  /** Call at end of frame. */
  endFrame(): void {
    this.pressed.clear();
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    if (e.code === 'Escape' && this.freeAim) this.exitLock();
    if (!this.keys.has(e.code)) this.pressed.add(e.code);
    this.keys.add(e.code);
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private onBlur = () => {
    this.keys.clear();
    this.mouseButtons.clear();
  };
  private onMouseDown = (e: MouseEvent) => {
    e.preventDefault();
    if (this.touch) return; // taps on the canvas are look drags, not shots
    this.mouseButtons.add(e.button);
  };
  private onMouseUp = (e: MouseEvent) => {
    this.mouseButtons.delete(e.button);
  };
  private onMouseMove = (e: MouseEvent) => {
    this.cursorX = e.clientX / Math.max(1, window.innerWidth);
    if (!this.locked || this.touch) return;
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.wheel += Math.sign(e.deltaY);
  };
  private onContext = (e: Event) => e.preventDefault();
  private onLock = () => {
    if (this.freeAim) return;
    window.clearTimeout(this.lockTimer);
    this.locked = document.pointerLockElement === this.target;
    if (!this.locked) this.mouseButtons.clear();
    this.onLockChange?.(this.locked);
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.target.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    this.target.removeEventListener('wheel', this.onWheel);
    this.target.removeEventListener('contextmenu', this.onContext);
    document.removeEventListener('pointerlockchange', this.onLock);
    document.removeEventListener('pointerlockerror', this.onLockError);
    window.clearTimeout(this.lockTimer);
    this.exitLock();
  }
}
