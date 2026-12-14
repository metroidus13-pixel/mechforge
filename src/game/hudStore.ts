import type { ExpeditionHud } from '../expedition/Director';
import type { SceneHud } from './Scene';
import type { SwarmHud } from './swarm';
import type { WeaponCategory, WeaponSlot, MobilityMode } from '../mech/types';

export interface HudWeapon {
  slot: WeaponSlot;
  name: string;
  category: WeaponCategory;
  ammo: number;
  magazine: number;
  reloading: boolean;
  readiness: number;
  group: 'LMB' | 'RMB';
  level: number;
  mods: number;
  heat: number;
  energy: number;
  range: number;
  inRange: boolean;
}

export interface HudTarget {
  name: string;
  archetype: string;
  structure: number;
  structureMax: number;
  armor: number;
  armorMax: number;
  distance: number;
  lockProgress: number; // 0..1
  ai: string;
}

export interface HudMessage {
  id: number;
  text: string;
  kind: 'info' | 'warn' | 'kill' | 'good';
  t: number;
}

export interface HudState {
  phase: 'loading' | 'intro' | 'fighting' | 'victory' | 'defeat';
  countdown: number;
  paused: boolean;
  started: boolean;
  locked: boolean;
  mechName: string;
  structure: number;
  structureMax: number;
  armor: number;
  armorMax: number;
  energy: number;
  energyMax: number;
  heat: number;
  heatMax: number;
  overheated: boolean;
  boosting: boolean;
  speed: number;
  mobility: MobilityMode;
  airborne: boolean;
  weapons: HudWeapon[];
  target: HudTarget | null;
  enemiesLeft: number;
  enemiesTotal: number;
  missionName: string;
  time: number;
  messages: HudMessage[];
  aimDistance: number;
  fps: number;
  expedition: ExpeditionHud | null;
  swarm: SwarmHud | null;
  /** Boss vs Boss ability bar. */
  abilities: { key: number; name: string; cd: number; max: number; active: boolean }[] | null;
  /** A cutscene is playing (letterbox and subtitles). */
  scene: SceneHud | null;
  boss: HudBoss | null;
  babyMode: boolean;
  keyFire: boolean;
  lockOn: boolean;
}

export interface HudBoss { name: string; title: string; structure: number; structureMax: number; armor: number; armorMax: number; shielded: boolean; exposed?: boolean; phase?: number; phases?: number; marks?: number[] }

export function initialHud(): HudState {
  return {
    phase: 'loading', countdown: 0, paused: false, started: false, locked: false, mechName: '',
    structure: 1, structureMax: 1, armor: 1, armorMax: 1, energy: 1, energyMax: 1, heat: 0, heatMax: 100,
    overheated: false, boosting: false, speed: 0, mobility: 'jump', airborne: false, weapons: [], target: null,
    enemiesLeft: 0, enemiesTotal: 0, missionName: '', time: 0, messages: [], aimDistance: 0, fps: 0, expedition: null, swarm: null, abilities: null, scene: null, boss: null, babyMode: false, keyFire: false, lockOn: false,
  };
}

/** Minimal external store consumed by React via useSyncExternalStore. */
export class Store<T> {
  private listeners = new Set<() => void>();
  constructor(private state: T) {}
  get = (): T => this.state;
  set(next: T): void {
    this.state = next;
    this.listeners.forEach((l) => l());
  }
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
}
