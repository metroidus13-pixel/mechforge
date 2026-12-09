/** Keyboard + mouse input with pointer lock. Polled once per frame by controllers. */
export class Input {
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
    if (this.freeAim) {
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
    if (this.freeAim) {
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
    return this.keys.has(code);
  }

  /** True only on the frame the key went down. */
  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  mouseDown(button: number): boolean {
    return this.mouseButtons.has(button);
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
    this.mouseButtons.add(e.button);
  };
  private onMouseUp = (e: MouseEvent) => {
    this.mouseButtons.delete(e.button);
  };
  private onMouseMove = (e: MouseEvent) => {
    this.cursorX = e.clientX / Math.max(1, window.innerWidth);
    if (!this.locked) return;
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
