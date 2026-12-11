import * as THREE from 'three';
import type { Input } from '../engine/Input';
import { SPEAKERS, lineTime, type Line } from '../expedition/story';

/** One camera move: position and look-at point each glide from `from` to `to` over `dur` seconds. */
export interface CamShot { from: THREE.Vector3; to: THREE.Vector3; lookFrom: THREE.Vector3; lookTo: THREE.Vector3; dur: number }
export interface SceneDef { id: string; lines: Line[]; shots: CamShot[]; title?: string; sub?: string; onEnd?: () => void }

export interface SceneHud {
  speaker: string;
  role: string;
  color: string;
  text: string;
  title: string | null;
  sub: string | null;
  index: number;
  count: number;
}

const ease = (t: number) => t * t * (3 - 2 * t);
const TITLE_TIME = 3.2;

/** A cutscene: the world holds still, the camera follows scripted shots, and subtitles play line by line. */
export class ScenePlayer {
  private t = 0;
  private line = 0;
  private lineT = 0;
  done = false;
  private look = new THREE.Vector3();
  constructor(readonly def: SceneDef) {}

  next(): void {
    if (this.t < TITLE_TIME && this.def.title && this.line === 0 && this.lineT < 0.4) { this.t = TITLE_TIME; return; }
    this.line++;
    this.lineT = 0;
    if (this.line >= this.def.lines.length) this.done = true;
  }
  skip(): void { this.done = true; }

  update(dt: number, input: Input): void {
    this.t += dt;
    const titled = !!this.def.title && this.t < TITLE_TIME;
    if (!titled) this.lineT += dt;
    if (input.wasPressed('Space') || input.wasPressed('KeyE') || input.wasPressed('Enter')) this.next();
    else if (!titled && this.lineT > lineTime(this.def.lines[this.line]?.text ?? '')) this.next();
    if (!this.def.lines.length && this.t > this.totalShots()) this.done = true;
  }

  private totalShots(): number { return this.def.shots.reduce((a, s) => a + s.dur, 0); }

  applyCamera(cam: THREE.PerspectiveCamera): void {
    let t = this.t;
    let shot = this.def.shots[this.def.shots.length - 1];
    let k = 1;
    for (const s of this.def.shots) {
      if (t <= s.dur) { shot = s; k = t / s.dur; break; }
      t -= s.dur;
    }
    if (!shot) return;
    const e = ease(Math.min(1, k));
    cam.position.lerpVectors(shot.from, shot.to, e);
    this.look.lerpVectors(shot.lookFrom, shot.lookTo, e);
    cam.lookAt(this.look);
    cam.updateMatrixWorld();
  }

  hud(): SceneHud {
    const titled = !!this.def.title && this.t < TITLE_TIME;
    const l = this.def.lines[Math.min(this.line, this.def.lines.length - 1)];
    const sp = l ? SPEAKERS[l.who] : null;
    return {
      speaker: titled || !sp ? '' : sp.name,
      role: titled || !sp ? '' : sp.role,
      color: sp?.color ?? '#fff',
      text: titled || !l ? '' : l.text,
      title: titled ? this.def.title ?? null : null,
      sub: titled ? this.def.sub ?? null : null,
      index: this.line,
      count: this.def.lines.length,
    };
  }
}
