import * as THREE from 'three';
import type { Mech } from '../game/Mech';
import type { Input } from '../engine/Input';
import type { ExpeditionArena } from '../arena/ExpeditionArena';
import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';
import { audio } from '../engine/AudioEngine';
import type { EnemyDef } from './layout';
import { REGIONS } from './regions';
import { LINKS, PLACED, WORLD_BEACONS, WORLD_GATES, WORLD_START, regionAt, worldWalkable, zoneAtWorld, type Placed, type WorldBeacon } from './world';
import { MechModel } from '../mech/MechModel';
import { enemyScale, frameRating } from '../game/powerCurve';
import { softParticleTexture } from '../engine/materials';
import type { SceneDef } from '../game/Scene';
import { ECHO_LOGS, RADIO, SCENES, SPEAKERS, WREN_RUMOURS, WREN_TALK, lineTime, type Line } from './story';
import { CACHE_REWARDS, type ChampionDef } from './champions';
import { optionalSpots, type CacheSpot } from './optional';
import { EMPTY_INVENTORY, ITEMS, MATERIALS, canCraft, craft, itemDef, type Inventory, type ItemId, type MaterialId } from './crafting';

/** What survives between sessions of the expedition (saved in the profile). Ids are global ("region:id"). */
export interface ExpeditionSave {
  beacon: string | null;
  lit: string[];
  gates: string[];
  drop: { x: number; z: number; amount: number } | null;
  /** Scrap carried but not yet banked (kept when you leave to the menu). */
  scrap: number;
  inv: Inventory;
  /** Material pickups taken since the last rest. */
  taken: string[];
  /** Regions you have set foot in (the map shows the rest under smoke). */
  visited: string[];
  /** Story flags: cutscenes and radio calls already played, Wren talks heard. */
  seen: string[];
  /** Echo logs found. */
  logs: string[];
  /** Wren's gifts already given (by story stage). */
  gifts: number[];
  /** Rumours heard from Wren (cycles). */
  talks: number;
  /** Lamplighter caches opened (ids "region:0|1"). */
  caches: string[];
  /** Seconds spent in the world (menus and cutscenes excluded). */
  time: number;
}
export const EMPTY_EXPEDITION: ExpeditionSave = { beacon: null, lit: [], gates: [], drop: null, scrap: 0, inv: structuredClone(EMPTY_INVENTORY), taken: [], visited: ['rustgate'], seen: [], logs: [], gifts: [], talks: 0, caches: [], time: 0 };

export interface ExpeditionHooks {
  state: ExpeditionSave;
  save(s: ExpeditionSave): void;
  /** Scrap banked at a beacon becomes credits right away. */
  bank(credits: number): void;
  /** Regions whose boss has fallen. */
  cleared: string[];
  /** A boss fell: pay the region bounty and its rare part. Returns a line for the HUD. */
  bossDefeated(region: string): string;
  /** Mimic salvage picked up: grant a humanoid part not yet owned. Returns its name, or null when every one is owned. */
  salvage?(): string | null;
  /** Champions already felled (they never come back). */
  champions?: string[];
  /** A champion fell: record it (worth a Frame Core). */
  championDefeated?(id: string): void;
  /** A Lamplighter relic was found in a cache: grant the part or weapon. Returns its name, or null if already owned. */
  relic?(id: string): string | null;
}

export interface ExpeditionHost {
  readonly scene: THREE.Scene;
  readonly input: Input;
  player(): Mech;
  spawn(arch: ArchetypeId, pos: THREE.Vector3, heading: number, o: { leash: number; aggro: number; elite?: boolean; power?: number; level?: number; champion?: { name: string; paint: { primary: string; secondary: string; glow: string }; dmg: number } }): Mech;
  remove(m: Mech): void;
  /** Where the pilots are (you, and a co-op partner): far frames are only built once a pilot comes near. */
  pilots(): THREE.Vector3[];
  respawnPlayer(pos: THREE.Vector3, heading: number): void;
  setBossEngaged(m: Mech, on: boolean): void;
  message(text: string, kind: 'info' | 'warn' | 'good' | 'kill'): void;
  explosion(pos: THREE.Vector3, size: number): void;
  /** Freeze or resume the world for a menu (map, beacon). */
  setMenuPause(on: boolean): void;
  /** Play a cutscene (the world holds still until it ends). */
  playScene(def: SceneDef): void;
  readonly camera: THREE.PerspectiveCamera;
}

export type ExpeditionMenu = 'beacon' | 'map' | 'craft' | 'archive' | null;

export interface ExpeditionHud {
  scrap: number;
  kits: number;
  kitsMax: number;
  prompt: string | null;
  banner: string | null;
  dropDist: number | null;
  dead: boolean;
  beacon: string;
  beaconId: string | null;
  region: string;
  menu: ExpeditionMenu;
  /** Beacon you are resting at (when the beacon menu is open). */
  restingAt: string | null;
  inCombat: boolean;
  player: { x: number; z: number; heading: number };
  lit: string[];
  open: string[];
  visited: string[];
  cleared: string[];
  gates: string[];
  drop: { x: number; z: number } | null;
  inv: Inventory;
  buffs: { id: ItemId; left: number }[];
  /** Radio call on screen (non-blocking dialogue). */
  radio: { speaker: string; role: string; color: string; text: string } | null;
  logs: string[];
  /** Champions felled (ids) and the ones you have seen but not yet felled, with their map position. */
  champions: { felled: string[]; seen: { id: string; name: string; x: number; z: number }[] };
  /** Lamplighter caches opened, with their map position. */
  caches: { id: string; x: number; z: number }[];
  /** Seconds in the world so far. */
  time: number;
  /** Your frame's rating and how much enemies have grown to match it. */
  threat: { rating: number; hp: number; dmg: number };
}

const KITS = 3;
const REST_RANGE = 7;
const GATE_RANGE = 8;
const PICK_RANGE = 3.5;

interface Pickup { id: string; mat: MaterialId; x: number; z: number; obj: THREE.Object3D | null }

/** A floating name tag (canvas sprite). */
function makeLabel(name: string, role: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 72;
  const g = c.getContext('2d')!;
  g.font = '600 34px Rajdhani, sans-serif';
  g.textAlign = 'center';
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillRect(28, 6, 200, 60);
  g.fillStyle = '#ffb347';
  g.fillText(name, 128, 38);
  g.font = '500 16px Rajdhani, sans-serif';
  g.fillStyle = '#e8d6bc';
  g.fillText(role, 128, 58);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  sp.scale.set(3.2, 0.9, 1);
  return sp;
}

const IDLE = { localVel: new THREE.Vector3(), grounded: true, boost: 0, twist: 0, aimPitch: 0, aimDistance: 40 };

/** Act II and III frames are sturdier (+4% structure per region after the Citadel), to keep pace with refits and cores. */
function lateHp(region: string): number {
  return 1 + 0.04 * Math.max(0, REGIONS.findIndex((r) => r.id === region) - 3);
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Ordinary enemies get their frame built once a pilot is this close (sleeping frames are drawn within 280 m). */
const BUILD_RANGE = 320;

/** Runs the souls-like loop across the whole world: beacons, scrap, kits, gates, bosses, materials, items, travel. */
export class ExpeditionDirector {
  scrap = 0;
  kits = KITS;
  menu: ExpeditionMenu = null;
  private state: ExpeditionSave;
  private enemies: { def: EnemyDef; mech: Mech | null; region: string }[] = [];
  private bosses: { region: Placed; mech: Mech; engaged: boolean }[] = [];
  /**
   * Frames waiting to be built. Building one takes tens of milliseconds, and the world holds over a hundred,
   * so they are never built all at once: ordinary enemies wait until a pilot comes within BUILD_RANGE
   * (sleeping frames are only drawn within 280 m), bosses and champions are built anyway, and at most one
   * frame is built per frame, nearest first.
   */
  private spawnJobs: { x: number; z: number; always: boolean; run: () => void }[] = [];
  private deadT = -1;
  private healCd = 0;
  private prompt: string | null = null;
  private banner: string | null = null;
  private bannerT = 0;
  private zone = '';
  private dropMarker: THREE.Group | null = null;
  private pickups: Pickup[] = [];
  private pickupGroup = new THREE.Group();
  private restingAt: string | null = null;
  private buffs = new Map<ItemId, number>();
  private cleared: string[];
  // story
  private radioQ: Line[] = [];
  private radioCur: { line: Line; t: number } | null = null;
  private pending: { t: number; play: () => void } | null = null;
  private wren: { model: MechModel; label: THREE.Sprite; x: number; z: number } | null = null;
  private logPickups: { id: string; x: number; z: number; obj: THREE.Object3D | null }[] = [];
  /** Salvage crates dropped by Mimics (humanoid parts). Lost when you rest or leave. */
  private salvage: { x: number; z: number; region: string; obj: THREE.Object3D; t: number }[] = [];
  private logGroup = new THREE.Group();
  private lowWarned = false;
  /** Named elites off the main route (one per open region until felled). */
  private champs: { def: ChampionDef; mech: Mech; x: number; z: number }[] = [];
  private felled: string[];
  private cacheObjs: { spot: CacheSpot; obj: THREE.Group; lid: THREE.Object3D; lamp: THREE.MeshStandardMaterial; light: THREE.Sprite | null; open: boolean }[] = [];
  private cacheGroup = new THREE.Group();
  private haloMat = new THREE.SpriteMaterial({ map: softParticleTexture(), color: '#ffb347', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  /** Caches whose chime you have heard this session. */
  private chimed = new Set<string>();

  constructor(private host: ExpeditionHost, private arena: ExpeditionArena, private hooks: ExpeditionHooks) {
    this.state = { ...structuredClone(EMPTY_EXPEDITION), ...structuredClone(hooks.state ?? EMPTY_EXPEDITION) };
    this.scrap = this.state.scrap ?? 0;
    this.cleared = [...hooks.cleared];
    this.felled = [...(hooks.champions ?? [])];
    host.scene.add(this.cacheGroup);
    host.scene.add(this.pickupGroup);
    host.scene.add(this.logGroup);
  }

  /* ───────── story: radio, cutscenes, Wren, echo logs ───────── */

  private seen(id: string): boolean { return this.state.seen.includes(id); }
  private mark(id: string): void { if (!this.seen(id)) { this.state.seen.push(id); this.saveNow(); } }

  /** A one-time radio call. */
  private say(key: string): void {
    if (this.seen(`radio:${key}`) || !RADIO[key]) return;
    this.mark(`radio:${key}`);
    this.radioQ.push(...RADIO[key]);
  }

  private tickRadio(dt: number): void {
    if (this.radioCur) {
      this.radioCur.t -= dt;
      if (this.radioCur.t <= 0) this.radioCur = null;
    }
    if (!this.radioCur && this.radioQ.length) {
      const line = this.radioQ.shift()!;
      this.radioCur = { line, t: lineTime(line.text) + 1.5 };
    }
  }

  /** Play a cutscene once (by id). Shots end at the gameplay camera so the hand-back is smooth. */
  private once(id: string, def: () => Omit<SceneDef, 'id'>): void {
    if (this.seen(`scene:${id}`)) return;
    this.mark(`scene:${id}`);
    this.radioCur = null;
    this.host.playScene({ id, ...def() });
  }

  private camHome(): THREE.Vector3 { return this.host.camera.position.clone(); }
  private playerLook(): THREE.Vector3 { return this.host.player().position.clone().add(new THREE.Vector3(0, 3.5, 0)); }
  private v(x: number, y: number, z: number) { return new THREE.Vector3(x, y, z); }

  private introScene(): void {
    const S = SCENES.intro;
    const p = this.host.player().position;
    this.once('intro', () => ({
      title: S.title, sub: S.sub, lines: S.lines,
      shots: [
        { from: this.v(p.x + 90, 95, p.z - 40), to: this.v(p.x + 40, 70, p.z + 60), lookFrom: this.v(p.x, 0, p.z + 220), lookTo: this.v(p.x + 20, 0, p.z + 260), dur: 10 },
        { from: this.v(p.x - 50, 45, p.z + 160), to: this.v(p.x - 20, 30, p.z + 60), lookFrom: this.v(p.x + 30, 8, p.z + 200), lookTo: this.v(p.x, 4, p.z), dur: 9 },
        { from: this.v(p.x + 14, 10, p.z + 14), to: this.camHome(), lookFrom: this.playerLook(), lookTo: this.playerLook(), dur: 6 },
      ],
    }));
  }

  private regionScene(id: string): void {
    const S = SCENES.region[id];
    if (!S) return;
    const P = PLACED.find((x) => x.region.id === id)!;
    const A = P.region.arena;
    const ax = A.x + P.ox, az = A.z + P.oz;
    const p = this.host.player().position;
    const cx = (P.bounds.x0 + P.bounds.x1) / 2, cz = (P.bounds.z0 + P.bounds.z1) / 2;
    this.once(`region:${id}`, () => ({
      title: S.title, sub: S.sub, lines: S.lines,
      shots: [
        { from: this.v(p.x - 60, 90, p.z - 60), to: this.v(p.x + 20, 80, p.z + 10), lookFrom: this.v(cx, 0, cz), lookTo: this.v((cx + ax) / 2, 0, (cz + az) / 2), dur: 9 },
        { from: this.v(ax + 90, 55, az + 70), to: this.v(ax + 50, 35, az - 50), lookFrom: this.v(ax, 4, az), lookTo: this.v(ax, 2, az), dur: 8 },
        { from: this.v(p.x + 18, 16, p.z + 18), to: this.camHome(), lookFrom: this.playerLook(), lookTo: this.playerLook(), dur: 5 },
      ],
    }));
  }

  private bossScene(b: { region: Placed; mech: Mech }): void {
    const id = b.region.region.id;
    const S = SCENES.boss[id];
    if (!S) return;
    const info = ARCHETYPES[b.region.region.boss.arch];
    const B = b.mech.position.clone();
    const sc = info.boss?.scale ?? 1.5;
    const head = B.clone().add(this.v(0, 4.5 * sc, 0));
    const p = this.host.player().position;
    const a = Math.atan2(p.x - B.x, p.z - B.z);
    const ring = (ang: number, r: number, y: number) => this.v(B.x + Math.sin(ang) * r, y, B.z + Math.cos(ang) * r);
    this.once(`boss:${id}`, () => ({
      title: info.label, sub: info.boss?.title, lines: S.lines,
      shots: [
        { from: ring(a + 0.9, 26 * sc / 1.5, 14), to: ring(a + 0.2, 20 * sc / 1.5, 9), lookFrom: head, lookTo: head, dur: 6 },
        { from: ring(a - 0.35, 11 * sc / 1.5, 1.6), to: ring(a - 0.6, 9 * sc / 1.5, 1.2), lookFrom: head, lookTo: head.clone().add(this.v(0, 1, 0)), dur: 6 },
        { from: ring(a, 30, 12), to: this.camHome(), lookFrom: head, lookTo: this.playerLook(), dur: 4 },
      ],
    }));
  }

  private fallenScene(id: string, at: THREE.Vector3): void {
    const lines = SCENES.fallen[id];
    if (!lines) return;
    const home = this.camHome();
    const look = at.clone().add(this.v(0, 2, 0));
    const end = id === 'anvil';
    this.once(`fallen:${id}`, () => ({
      title: id === 'citadel' ? 'THE ANVIL WAKES' : end ? 'THE LAMPS STAY LIT' : undefined,
      sub: id === 'citadel' ? 'Under the Iron Throne' : end ? 'Epilogue' : undefined,
      onEnd: end ? () => this.creditsScene(home, look) : undefined,
      lines,
      shots: [
        { from: home.clone().add(this.v(0, 6, 0)), to: home.clone().add(this.v(0, 22, 0)).lerp(look, 0.15), lookFrom: look, lookTo: look, dur: 8 },
        { from: home.clone().add(this.v(0, 22, 0)).lerp(look, 0.15), to: home, lookFrom: look, lookTo: this.playerLook(), dur: 6 },
      ],
    }));
  }

  /** After the final boss: a closing card over a slow crane shot, then free roam. */
  private creditsScene(home: THREE.Vector3, look: THREE.Vector3): void {
    this.musicOverride = 'ending';
    this.once('credits', () => ({
      title: 'MECHFORGE', sub: 'The Foundry Belt is free. Thank you for playing.',
      lines: [
        { who: 'wren', text: 'Every lantern is still yours. Champions and caches are still out there, and your frame can always be better.' },
        { who: 'wren', text: 'Rest when you need to. I\'ll be at whichever lantern you light.' },
      ],
      shots: [
        { from: home.clone().add(this.v(0, 10, 0)), to: home.clone().add(this.v(0, 60, 0)), lookFrom: look, lookTo: look.clone().add(this.v(0, -10, 0)), dur: 12 },
      ],
      onEnd: () => {
        this.mark('ending');
        window.setTimeout(() => { this.musicOverride = null; }, 60000);
        this.showBanner('EXPEDITION COMPLETE');
        this.say('ending');
        this.saveNow();
      },
    }));
  }

  /** Wren, a Lamplighter: camps beside the beacon you last rested at. Talk with E. */
  private placeWren(): void {
    const b = WORLD_BEACONS.find((x) => x.gid === this.state.beacon) ?? null;
    const bx = b ? b.x : WORLD_START.x, bz = b ? b.z : WORLD_START.z, h = b ? b.heading : WORLD_START.heading;
    let spot: [number, number] | null = null;
    for (const d of [13, 11, 16]) for (const side of [1, -1]) {
      const x = bx + Math.cos(h) * d * side + Math.sin(h) * 4, z = bz - Math.sin(h) * d * side + Math.cos(h) * 4;
      if (!spot && worldWalkable(x, z, 4)) spot = [x, z];
    }
    if (!spot) { this.removeWren(); return; }
    if (!this.wren) {
      const base = structuredClone(ARCHETYPES.scout.loadout);
      base.paint = { ...base.paint, primary: '#cdbb93', secondary: '#34302b', glow: '#ffb347' };
      const model = new MechModel(base, 0.95);
      const label = makeLabel('WREN', 'LAMPLIGHTER');
      model.root.add(label);
      label.position.set(0, 8.2, 0);
      this.host.scene.add(model.root);
      this.wren = { model, label, x: 0, z: 0 };
    }
    this.wren.x = spot[0];
    this.wren.z = spot[1];
    this.wren.model.root.position.set(spot[0], 0, spot[1]);
  }

  private removeWren(): void {
    if (!this.wren) return;
    this.wren.model.root.removeFromParent();
    this.wren.model.dispose();
    (this.wren.label.material as THREE.SpriteMaterial).map?.dispose();
    this.wren.label.material.dispose();
    this.wren = null;
  }

  private talkToWren(): void {
    const w = this.wren;
    if (!w) return;
    const stage = Math.min(WREN_TALK.length - 1, this.cleared.length);
    const talk = WREN_TALK[stage];
    const first = !this.seen(`talk:${stage}`);
    const lines: Line[] = first ? talk.lines : [{ who: 'wren', text: WREN_RUMOURS[this.state.talks++ % WREN_RUMOURS.length] }];
    this.mark(`talk:${stage}`);
    const p = this.host.player().position;
    const d = this.v(w.x - p.x, 0, w.z - p.z).normalize();
    const side = this.v(d.z, 0, -d.x);
    // a two-shot from the side: both frames in profile, Wren a little larger
    const mid = this.v((p.x + w.x) / 2, 0, (p.z + w.z) / 2).addScaledVector(d, 1.5);
    const look = mid.clone().add(this.v(0, 4, 0));
    this.radioCur = null;
    this.host.playScene({
      id: 'wren', lines,
      shots: [{ from: mid.clone().addScaledVector(side, 15).addScaledVector(d, 3).add(this.v(0, 5.5, 0)), to: mid.clone().addScaledVector(side, 12).addScaledVector(d, 4).add(this.v(0, 4.5, 0)), lookFrom: look, lookTo: look, dur: 14 }],
      onEnd: () => {
        const g = talk.gift;
        if (!g || this.state.gifts.includes(stage)) return;
        this.state.gifts.push(stage);
        for (const [k, n] of Object.entries(g.items ?? {})) this.state.inv.items[k as ItemId] = Math.min(itemDef(k as ItemId).max, (this.state.inv.items[k as ItemId] ?? 0) + (n ?? 0));
        for (const [k, n] of Object.entries(g.materials ?? {})) this.state.inv.materials[k as MaterialId] = (this.state.inv.materials[k as MaterialId] ?? 0) + (n ?? 0);
        this.host.message(g.text, 'good');
        this.saveNow();
      },
    });
  }

  /** Echo logs: three per open region, in fixed places; once found they stay found. */
  private buildLogs(): void {
    this.logGroup.clear();
    this.logPickups = [];
    for (const P of PLACED) {
      if (!this.isOpen(P.region.id)) continue;
      const logs = ECHO_LOGS.filter((l) => l.region === P.region.id);
      const rand = rng(911 + P.index * 37);
      let n = 0;
      for (let tries = 0; tries < 600 && n < logs.length; tries++) {
        const b = P.region.bounds;
        const x = P.ox + b.x0 + rand() * (b.x1 - b.x0), z = P.oz + b.z0 + rand() * (b.z1 - b.z0);
        if (!worldWalkable(x, z, 5)) continue;
        const A = P.region.arena;
        if (Math.hypot(x - (A.x + P.ox), z - (A.z + P.oz)) < A.r + 8) continue;
        if (WORLD_BEACONS.some((bb) => Math.hypot(bb.x - x, bb.z - z) < 25)) continue;
        if (this.logPickups.some((q) => Math.hypot(q.x - x, q.z - z) < 60)) continue;
        const log = logs[n++];
        if (this.state.logs.includes(log.id)) continue;
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        const holo = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.12), new THREE.MeshStandardMaterial({ color: '#0a1a22', emissive: '#5ad8ff', emissiveIntensity: 2.4, transparent: true, opacity: 0.85 }));
        holo.position.y = 1.6;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.25, 1.1, 8), new THREE.MeshStandardMaterial({ color: '#2a2e33', metalness: 0.8, roughness: 0.4 }));
        post.position.y = 0.55;
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.4, 9, 8, 1, true), new THREE.MeshBasicMaterial({ color: '#5ad8ff', transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }));
        beam.position.y = 4.5;
        g.add(holo, post, beam);
        this.logGroup.add(g);
        this.logPickups.push({ id: log.id, x, z, obj: g });
      }
    }
  }


  /** Repair kits per rest: 3, plus Field Medic cores. */
  private maxKits(): number { return KITS + (this.host.player()?.stats.kitBonus ?? 0); }

  /** Regions you can enter: the first, and each one after a cleared region. */
  private isOpen(id: string): boolean {
    const i = REGIONS.findIndex((r) => r.id === id);
    return i === 0 || this.cleared.includes(REGIONS[i - 1].id);
  }
  get openRegions(): string[] { return REGIONS.filter((r) => this.isOpen(r.id)).map((r) => r.id); }

  init(): { pos: THREE.Vector3; heading: number } {
    for (const id of this.state.gates) this.arena.openGate(id);
    for (const l of LINKS) if (this.cleared.includes(l.from)) this.arena.openGate(l.gate.id);
    for (const b of this.arena.beacons) b.setLit(this.state.lit.includes(b.def.gid));
    this.spawnAll();
    // behind the loading screen: build what is near the start, and the bosses and champions, right away
    const b0 = WORLD_BEACONS.find((x) => x.gid === this.state.beacon);
    this.flushSpawns(b0 ? this.beaconSpot(b0) : new THREE.Vector3(WORLD_START.x, 0, WORLD_START.z));
    this.placeDrop();
    this.buildPickups();
    this.buildLogs();
    this.buildCaches();
    this.placeWren();
    const b = WORLD_BEACONS.find((x) => x.gid === this.state.beacon);
    return b ? { pos: this.beaconSpot(b), heading: b.heading } : { pos: new THREE.Vector3(WORLD_START.x, 0, WORLD_START.z), heading: WORLD_START.heading };
  }

  private beaconSpot(b: { x: number; z: number; heading: number }): THREE.Vector3 {
    return new THREE.Vector3(b.x + Math.sin(b.heading) * 5, 0, b.z + Math.cos(b.heading) * 5);
  }

  private spawnAll(): void {
    for (const e of this.enemies) if (e.mech) this.host.remove(e.mech);
    for (const b of this.bosses) this.host.remove(b.mech);
    for (const c of this.champs) this.host.remove(c.mech);
    this.enemies = [];
    this.bosses = [];
    this.champs = [];
    this.spawnJobs = [];
    for (const p of PLACED) {
      if (!this.isOpen(p.region.id)) continue;
      const lvl = Math.min(3, Math.floor((p.region.difficulty - 2) / 2));
      for (const def of p.region.enemies) {
        const w = { ...def, x: def.x + p.ox, z: def.z + p.oz, level: lvl, power: lateHp(p.region.id) * (def.power ?? 1) };
        this.queueEnemy(w, p.region.id, w);
      }
      if (!this.cleared.includes(p.region.id)) this.queueBoss(p, lvl);
    }
    for (const l of LINKS) {
      if (!this.cleared.includes(l.from)) continue;
      const lvl = Math.min(3, Math.floor((REGIONS.find((r) => r.id === l.to)!.difficulty - 2) / 2));
      for (const def of l.enemies) this.queueEnemy(def, l.to, { ...def, level: lvl, power: lateHp(l.to) });
    }
    for (const p of PLACED) if (this.isOpen(p.region.id)) this.spawnChampion(p.region.id);
  }

  /** An enemy's slot exists at once (kills and combat checks see it); its frame is built when a pilot nears. */
  private queueEnemy(def: EnemyDef, region: string, o: Parameters<ExpeditionHost['spawn']>[3]): void {
    const e: (typeof this.enemies)[number] = { def, region, mech: null };
    this.enemies.push(e);
    this.spawnJobs.push({ x: def.x, z: def.z, always: false, run: () => { e.mech = this.host.spawn(def.arch, new THREE.Vector3(def.x, 0, def.z), def.heading, o); } });
  }

  private queueBoss(p: Placed, lvl: number): void {
    const B = p.region.boss;
    const x = B.x + p.ox, z = B.z + p.oz;
    this.spawnJobs.push({ x, z, always: true, run: () => {
      const m = this.host.spawn(B.arch, new THREE.Vector3(x, 0, z), B.heading, { ...B, level: lvl });
      this.host.setBossEngaged(m, false);
      this.bosses.push({ region: p, mech: m, engaged: false });
    } });
  }

  /** Builds the nearest waiting frame (called once per frame, also while a menu holds the world still). */
  pump(): void {
    if (!this.spawnJobs.length) return;
    const pilots = this.host.pilots();
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.spawnJobs.length; i++) {
      const j = this.spawnJobs[i];
      let d = Infinity;
      for (const p of pilots) d = Math.min(d, Math.hypot(p.x - j.x, p.z - j.z));
      if (d > BUILD_RANGE && !j.always) continue;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0) return;
    const [job] = this.spawnJobs.splice(best, 1);
    job.run();
  }

  /** Builds every waiting frame near `at`, and every boss and champion, right now (behind a loading screen). */
  private flushSpawns(at: THREE.Vector3): void {
    const now = this.spawnJobs.filter((j) => j.always || Math.hypot(at.x - j.x, at.z - j.z) <= BUILD_RANGE);
    this.spawnJobs = this.spawnJobs.filter((j) => !now.includes(j));
    for (const j of now) j.run();
  }

  /** A region's champion, unless it has already been felled (built through the spawn queue). */
  private spawnChampion(region: string): void {
    const spot = optionalSpots().champions.find((c) => c.def.region === region);
    if (!spot || this.felled.includes(spot.def.id) || this.champs.some((c) => c.def.id === spot.def.id)) return;
    const R = REGIONS.find((r) => r.id === region)!;
    const lvl = Math.min(3, Math.floor((R.difficulty - 2) / 2) + 1);
    const d = spot.def;
    this.spawnJobs.push({ x: spot.x, z: spot.z, always: true, run: () => {
      if (this.felled.includes(d.id) || this.champs.some((c) => c.def.id === d.id)) return;
      const m = this.host.spawn(d.arch, new THREE.Vector3(spot.x, 0, spot.z), spot.heading, {
        leash: 30, aggro: 50, elite: true, power: d.power, level: lvl,
        champion: { name: `${d.name}, ${d.title}`, paint: d.paint, dmg: d.dmg },
      });
      this.champs.push({ def: d, mech: m, x: spot.x, z: spot.z });
    } });
  }

  /** Lamplighter caches in every open region: sealed crates with a small amber lamp, tucked against the cliffs. */
  private buildCaches(): void {
    for (const c of this.cacheObjs) c.light?.removeFromParent();
    this.cacheGroup.clear();
    this.cacheObjs = [];
    const body = new THREE.MeshStandardMaterial({ color: '#3a3128', roughness: 0.75, metalness: 0.35 });
    const trim = new THREE.MeshStandardMaterial({ color: '#7a6448', roughness: 0.5, metalness: 0.7 });
    for (const spot of optionalSpots().caches) {
      if (!this.isOpen(spot.region)) continue;
      const open = this.state.caches.includes(spot.id);
      const g = new THREE.Group();
      g.position.set(spot.x, 0, spot.z);
      g.rotation.y = spot.heading;
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 1.4), body);
      box.position.y = 0.55;
      box.castShadow = true;
      const bandA = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.14, 1.46), trim);
      bandA.position.y = 0.3;
      const bandB = bandA.clone();
      bandB.position.y = 0.85;
      // the lid hinges at the back edge
      const hinge = new THREE.Group();
      hinge.position.set(0, 1.1, -0.7);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.22, 1.5), body);
      lid.position.set(0, 0.11, 0.75);
      const sigil = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.5), trim);
      sigil.position.set(0, 0.24, 0.75);
      sigil.rotation.y = Math.PI / 4;
      hinge.add(lid, sigil);
      if (open) hinge.rotation.x = -1.9;
      // a little lantern on a hook: the only tell
      const lamp = new THREE.MeshStandardMaterial({ color: '#2a1a08', emissive: '#ffb347', emissiveIntensity: open ? 0 : 3 });
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.4, 6), trim);
      post.position.set(1.4, 1.2, -0.4);
      const bulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), lamp);
      bulb.position.set(1.4, 2.3, -0.1);
      bulb.scale.y = 1.4;
      g.add(box, bandA, bandB, hinge, post, bulb);
      // a soft additive halo instead of a real light: dozens of point lights would slow every frame down
      let light: THREE.Sprite | null = null;
      if (!open) {
        light = new THREE.Sprite(this.haloMat);
        light.position.set(1.4, 2.3, -0.1);
        light.scale.setScalar(2.2);
        g.add(light);
      }
      this.cacheGroup.add(g);
      this.cacheObjs.push({ spot, obj: g, lid: hinge, lamp, light, open });
    }
  }

  private openCache(c: (typeof this.cacheObjs)[number]): void {
    if (c.open) return;
    c.open = true;
    if (!this.state.caches.includes(c.spot.id)) this.state.caches.push(c.spot.id);
    c.lamp.emissiveIntensity = 0;
    c.light?.removeFromParent();
    c.light = null;
    const reward = CACHE_REWARDS[c.spot.region]?.[c.spot.slot] ?? { scrap: 1000 };
    const pos = this.host.player().position;
    audio.play('reloadDone', pos, 1);
    this.host.explosion(new THREE.Vector3(c.spot.x, 1.6, c.spot.z), 0.4);
    const found = this.state.caches.length;
    if (reward.relic) {
      const name = this.hooks.relic?.(reward.relic) ?? null;
      if (name) {
        this.showBanner('RELIC RECOVERED');
        this.host.message(`Lamplighter relic: ${name} added to your garage`, 'good');
      } else {
        this.scrap += 2500;
        this.host.message('The relic here is one you already carry: +2500 scrap', 'good');
      }
      this.say('firstRelic');
    } else {
      this.showBanner('CACHE OPENED');
      const bits: string[] = [];
      if (reward.scrap) { this.scrap += reward.scrap; bits.push(`+${reward.scrap} scrap`); }
      for (const [k, n] of Object.entries(reward.materials ?? {})) { this.state.inv.materials[k as MaterialId] = (this.state.inv.materials[k as MaterialId] ?? 0) + (n ?? 0); bits.push(`+${n} ${MATERIALS[k as MaterialId].name}`); }
      for (const [k, n] of Object.entries(reward.items ?? {})) { const def = itemDef(k as ItemId); this.state.inv.items[def.id] = Math.min(def.max, (this.state.inv.items[def.id] ?? 0) + (n ?? 0)); bits.push(`+${n} ${def.name}`); }
      this.host.message(`Lamplighter cache: ${bits.join(', ')}`, 'good');
      this.say('firstCache');
    }
    this.host.message(`Caches found: ${found}/${optionalSpots().caches.length}`, 'info');
    this.saveNow();
  }

  /** Material pickups along every open region's route (deterministic places; they return when you rest). */
  private buildPickups(): void {
    this.pickupGroup.clear();
    this.pickups = [];
    const geo = new THREE.OctahedronGeometry(0.45, 0);
    for (const p of PLACED) {
      if (!this.isOpen(p.region.id)) continue;
      const rand = rng(17 + p.index * 101);
      const local = (Object.keys(MATERIALS) as MaterialId[]).find((m) => MATERIALS[m].region === p.region.id)!;
      let n = 0;
      for (let tries = 0; tries < 400 && n < 14; tries++) {
        const b = p.region.bounds;
        const x = p.ox + b.x0 + rand() * (b.x1 - b.x0), z = p.oz + b.z0 + rand() * (b.z1 - b.z0);
        if (!worldWalkable(x, z, 4)) continue;
        const r = p.region.arena;
        if (Math.hypot(x - (r.x + p.ox), z - (r.z + p.oz)) < r.r + 5) continue;
        if (WORLD_BEACONS.some((bb) => Math.hypot(bb.x - x, bb.z - z) < 12)) continue;
        const mat: MaterialId = rand() < 0.7 ? local : 'alloy';
        const id = `${p.region.id}:${n}`;
        n++;
        if (this.state.taken.includes(id)) { this.pickups.push({ id, mat, x, z, obj: null }); continue; }
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        const gem = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#111', emissive: MATERIALS[mat].color, emissiveIntensity: 2.2, roughness: 0.3 }));
        gem.position.y = 1.1;
        gem.scale.set(1, 1.6, 1);
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.25, 8), new THREE.MeshStandardMaterial({ color: '#2a2624', roughness: 0.8 }));
        base.position.y = 0.12;
        g.add(gem, base);
        this.pickupGroup.add(g);
        this.pickups.push({ id, mat, x, z, obj: g });
      }
    }
  }

  /** Which track should play: the credits theme, the engaged boss's track, or the region you stand in. */
  musicTrack(): string {
    if (this.musicOverride) return this.musicOverride;
    const b = this.bosses.find((x) => x.engaged && x.mech.alive);
    if (b) return `boss:${b.region.region.id}`;
    const p = this.host.player();
    return regionAt(p.position.x, p.position.z).region.id;
  }
  musicCombat(): boolean { return this.deadT <= 0 && this.inCombat(); }
  private musicOverride: string | null = null;

  isBoss(m: Mech): boolean { return this.bosses.some((b) => b.mech === m); }
  get bossActive(): boolean { return this.bosses.some((b) => b.engaged && b.mech.alive); }
  /** Enemies far from the player sleep (no AI, no physics) to keep the frame rate up. */
  dormant(m: Mech): boolean {
    const b = this.bosses.find((x) => x.mech === m);
    if (b) return !b.engaged;
    return m.position.distanceTo(this.host.player().position) > 150;
  }

  onKill(m: Mech): void {
    const boss = this.bosses.find((b) => b.mech === m);
    if (boss) {
      const reg = boss.region.region;
      this.scrap += reg.bossScrap;
      boss.engaged = false;
      this.cleared.push(reg.id);
      const line = this.hooks.bossDefeated(reg.id);
      const at = m.position.clone();
      this.pending = { t: 2.2, play: () => this.fallenScene(reg.id, at) };
      this.showBanner(`${ARCHETYPES[reg.boss.arch].label.toUpperCase()} DEFEATED`);
      this.host.message(line, 'good');
      const link = LINKS.find((l) => l.from === reg.id);
      if (link) {
        this.arena.openGate(link.gate.id);
        this.host.message(`${link.name} is open: ${REGIONS.find((r) => r.id === link.to)!.name} lies beyond`, 'info');
        // the next region's enemies and boss wake up in the world
        this.spawnNew(link.to, link);
        this.buildPickups();
      } else {
        this.host.message('The expedition is complete. The war is over.', 'good');
        this.musicOverride = 'ending';
      }
      this.saveNow();
      return;
    }
    const champ = this.champs.find((c) => c.mech === m);
    if (champ) {
      const d = champ.def;
      this.champs = this.champs.filter((c) => c !== champ);
      if (!this.felled.includes(d.id)) this.felled.push(d.id);
      this.hooks.championDefeated?.(d.id);
      const scav0 = this.host.player().stats.scavenge;
      const gain = Math.round((1400 + REGIONS.findIndex((r) => r.id === d.region) * 450) * (1 + scav0));
      this.scrap += gain;
      this.showBanner(`${d.name} FELLED`);
      this.host.message(`Champion felled: +${gain} scrap · +1 Frame Core`, 'good');
      const mat = (Object.keys(MATERIALS) as MaterialId[]).find((k) => MATERIALS[k].region === d.region) ?? 'alloy';
      this.addMaterial(mat, 3);
      this.radioQ.push({ who: 'wren', text: d.felled });
      this.say('firstChampionFelled');
      this.saveNow();
      return;
    }
    const e = this.enemies.find((x) => x.mech === m);
    const scav = this.host.player().stats.scavenge;
    const gain = Math.round(260 * (ARCHETYPES[e?.def.arch ?? 'scout']?.threat ?? 1) * (e?.def.elite ? 2 : 1) * (1 + scav));
    this.scrap += gain;
    this.host.message(`+${gain} scrap`, 'good');
    // kills sometimes leave materials
    if (e && e.def.arch.startsWith('mimic_') && this.hooks.salvage) {
      // Mimics carry humanoid parts: the first one always drops, then 45% (elites always)
      const first = !this.seen('salvage:first');
      if (first || e.def.elite || Math.random() < 0.45 + scav * 0.5) {
        if (first) this.state.seen.push('salvage:first');
        this.dropSalvage(m.position.x, m.position.z, e.region);
        this.say('firstMimic');
      }
    }
    if (e && Math.random() < (e.def.elite ? 1 : 0.4 + scav)) {
      const mat = (Object.keys(MATERIALS) as MaterialId[]).find((k) => MATERIALS[k].region === e.region) ?? 'alloy';
      const n = e.def.elite ? 2 : 1;
      this.addMaterial(mat, n);
    }
  }

  private spawnNew(region: string, link: (typeof LINKS)[number]): void {
    const p = PLACED.find((x) => x.region.id === region)!;
    const lvl = Math.min(3, Math.floor((p.region.difficulty - 2) / 2));
    for (const def of [...link.enemies]) this.queueEnemy(def, region, { ...def, level: lvl, power: lateHp(region) });
    for (const def of p.region.enemies) {
      const w = { ...def, x: def.x + p.ox, z: def.z + p.oz, level: lvl, power: lateHp(p.region.id) * (def.power ?? 1) };
      this.queueEnemy(w, region, w);
    }
    this.queueBoss(p, lvl);
    this.spawnChampion(region);
    this.buildCaches();
  }

  private dropSalvage(x: number, z: number, region: string): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 1.1), new THREE.MeshStandardMaterial({ color: '#d9d4c8', roughness: 0.5, metalness: 0.4 }));
    crate.position.y = 0.75;
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.16, 1.15), new THREE.MeshStandardMaterial({ color: '#111', emissive: '#5ad0ff', emissiveIntensity: 3 }));
    band.position.y = 0.75;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.8, 10, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#5ad0ff', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.position.y = 5;
    g.add(crate, band, beam);
    this.host.scene.add(g);
    this.salvage.push({ x, z, region, obj: g, t: 0 });
  }

  private clearSalvage(): void {
    for (const c of this.salvage) c.obj.removeFromParent();
    this.salvage = [];
  }

  private addMaterial(mat: MaterialId, n: number): void {
    this.state.inv.materials[mat] = (this.state.inv.materials[mat] ?? 0) + n;
    this.host.message(`+${n} ${MATERIALS[mat].name}`, 'good');
  }

  onPlayerDeath(): void {
    const p = this.host.player();
    this.deadT = 4.5;
    this.buffs.clear();
    if (this.state.drop) this.host.message('Your dropped scrap was lost', 'warn');
    this.state.drop = this.scrap > 0 ? { x: p.position.x, z: p.position.z, amount: this.scrap } : null;
    if (this.scrap > 0) this.host.message(`${this.scrap} scrap dropped. Return here to recover it.`, 'warn');
    this.say('firstDeath');
    this.lowWarned = false;
    this.scrap = 0;
    this.saveNow();
    this.placeDrop();
  }

  private saveNow(): void {
    this.state.scrap = this.scrap;
    this.hooks.save(structuredClone(this.state));
  }

  /** Called when leaving to the menu or the garage: keep carried scrap; you return at your last beacon. */
  leave(): void { this.saveNow(); }

  private placeDrop(): void {
    if (this.dropMarker) { this.dropMarker.removeFromParent(); this.dropMarker = null; }
    const d = this.state.drop;
    if (!d) return;
    const g = new THREE.Group();
    g.position.set(d.x, 0, d.z);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.2, 14, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#7fe0ff', transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.position.y = 7;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.7), new THREE.MeshBasicMaterial({ color: '#bff3ff' }));
    core.position.y = 1.4;
    g.add(beam, core);
    this.host.scene.add(g);
    this.dropMarker = g;
  }

  /** Rest at a beacon: heal, refill kits, bank scrap, bring enemies and materials back. */
  private rest(b: WorldBeacon, first: boolean, openMenu: boolean): void {
    if (!this.state.lit.includes(b.gid)) this.state.lit.push(b.gid);
    this.state.beacon = b.gid;
    this.arena.beacons.find((x) => x.def.gid === b.gid)?.setLit(true);
    if (this.scrap > 0) { this.hooks.bank(this.scrap); this.host.message(`${this.scrap} scrap banked as credits`, 'good'); this.scrap = 0; }
    this.kits = this.maxKits();
    this.buffs.clear();
    this.host.respawnPlayer(this.beaconSpot(b), b.heading);
    this.spawnAll();
    this.clearSalvage();
    if (this.cleared.length > 0) this.say('cores');
    this.state.taken = [];
    this.buildPickups();
    this.placeWren();
    this.saveNow();
    if (first) this.say('firstBeacon');
    audio.play('reload', this.host.player().position, 1);
    this.showBanner(first ? 'BEACON LIT' : 'FRAME RESTORED');
    if (openMenu) { this.restingAt = b.gid; this.openMenu('beacon'); }
  }

  openMenu(m: ExpeditionMenu): void {
    this.menu = m;
    this.host.setMenuPause(m !== null);
  }

  closeMenu(): void {
    this.menu = null;
    this.restingAt = null;
    this.host.setMenuPause(false);
  }

  /** Fast travel: allowed when no enemy is hunting you and no boss fight is on. */
  canTravel(): boolean { return !this.inCombat(); }
  travel(gid: string): boolean {
    const b = WORLD_BEACONS.find((x) => x.gid === gid);
    if (!b || !this.state.lit.includes(gid) || !this.canTravel()) return false;
    this.closeMenu();
    this.rest(b, false, false);
    this.host.message(`Travelled to ${b.name}`, 'info');
    this.say('firstTravel');
    return true;
  }

  craftItem(id: ItemId): boolean {
    const def = itemDef(id);
    if (!canCraft(this.state.inv, def)) return false;
    this.state.inv = craft(this.state.inv, def);
    this.saveNow();
    this.host.message(`${def.name} crafted: press ${def.key} to use it`, 'good');
    this.say('firstCraft');
    return true;
  }

  private useItem(id: ItemId): void {
    const n = this.state.inv.items[id] ?? 0;
    const def = itemDef(id);
    if (n <= 0) { this.host.message(`No ${def.name} left. Craft more at a beacon.`, 'warn'); return; }
    const p = this.host.player();
    this.state.inv.items[id] = n - 1;
    if (id === 'gel') {
      const k = 0.35 * p.stats.itemPower;
      p.structure = Math.min(p.stats.structure, p.structure + p.stats.structure * k);
      p.armor = Math.min(p.stats.armor, p.armor + p.stats.armor * k);
    }
    if (id === 'coolant') { p.heat = 0; p.overheated = false; }
    if (def.duration > 0) this.buffs.set(id, def.duration * p.stats.itemPower);
    this.host.explosion(p.center.clone(), 0.5);
    audio.play('reload', p.position, 1);
    this.host.message(`${def.name} used`, 'good');
    this.saveNow();
  }

  private inCombat(): boolean {
    if (this.bossActive) return true;
    const pos = this.host.player().position;
    const hunting = (m: Mech | null) => !!m && m.alive && m.lockTarget === this.host.player() && m.position.distanceTo(pos) < 90;
    return this.enemies.some((e) => hunting(e.mech)) || this.champs.some((c) => hunting(c.mech));
  }

  private showBanner(text: string): void { this.banner = text; this.bannerT = 3; }

  private enemiesNear(pos: THREE.Vector3, r: number): boolean {
    const near = (m: Mech | null) => !!m && m.alive && m.position.distanceTo(pos) < r && m.lockTarget === this.host.player();
    return this.enemies.some((e) => near(e.mech)) || this.champs.some((c) => near(c.mech));
  }

  update(dt: number, live: boolean): void {
    const input = this.host.input;
    this.pump();
    this.tickRadio(dt);
    for (const l of this.logPickups) if (l.obj) l.obj.children[0].rotation.y += dt * 1.2;
    this.healCd -= dt;
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.banner = null; }
    if (this.dropMarker) this.dropMarker.children[1].rotation.y += dt * 2;
    for (const pk of this.pickups) if (pk.obj) pk.obj.children[0].rotation.y += dt * 1.5;

    if (this.deadT > 0) {
      this.deadT -= dt;
      this.prompt = null;
      if (this.deadT <= 0) {
        const b = WORLD_BEACONS.find((x) => x.gid === this.state.beacon);
        this.kits = this.maxKits();
        this.host.respawnPlayer(b ? this.beaconSpot(b) : new THREE.Vector3(WORLD_START.x, 0, WORLD_START.z), b ? b.heading : WORLD_START.heading);
        this.spawnAll();
        this.state.taken = [];
        this.buildPickups();
        this.showBanner((b ? b.name : 'Rustgate Yards').toUpperCase());
      }
      return;
    }
    const p = this.host.player();
    if (!p.alive || !live) { this.prompt = null; return; }
    this.state.time += dt;
    const pos = p.position;

    // buffs: tick down and apply to the frame every step (a respawn makes a fresh frame)
    for (const [id, left] of this.buffs) { if (left - dt <= 0) { this.buffs.delete(id); this.host.message(`${itemDef(id).name} wore off`, 'info'); } else this.buffs.set(id, left - dt); }
    const ip = p.stats.itemPower;
    p.outMult = this.buffs.has('overcharge') ? 1 + 0.3 * ip : 1;
    p.takenMult = this.buffs.has('aegis') ? Math.max(0.4, 1 - 0.35 * ip) : 1;
    p.speedMult = this.buffs.has('phase') ? 1 + 0.25 * ip : 1;
    p.coolMult = this.buffs.has('coolant') ? 2 : 1;

    if (!this.seen('scene:intro')) { this.introScene(); return; }
    if (this.pending) { this.pending.t -= dt; if (this.pending.t <= 0) { const f = this.pending.play; this.pending = null; f(); return; } }
    if (!this.lowWarned && p.structure < p.stats.structure * 0.3) { this.lowWarned = true; this.say('lowHealth'); }
    if (p.structure > p.stats.structure * 0.6) this.lowWarned = false;
    for (let i = this.salvage.length - 1; i >= 0; i--) {
      const c = this.salvage[i];
      c.t += dt;
      c.obj.children[0].rotation.y += dt;
      c.obj.children[0].position.y = 0.75 + Math.sin(c.t * 2) * 0.12;
      if (Math.hypot(pos.x - c.x, pos.z - c.z) > 3.5) continue;
      c.obj.removeFromParent();
      this.salvage.splice(i, 1);
      audio.play('reloadDone', pos, 1);
      const name = this.hooks.salvage?.() ?? null;
      if (name) {
        this.host.message(`Mimic salvage: ${name} added to your garage`, 'good');
        this.showBanner('PART SALVAGED');
        this.say('firstSalvage');
      } else {
        // every humanoid part is already yours: strip it for scrap and material instead
        const bonus = 700;
        this.scrap += bonus;
        this.host.message(`Salvage stripped: +${bonus} scrap`, 'good');
        const mat = (Object.keys(MATERIALS) as MaterialId[]).find((k) => MATERIALS[k].region === c.region) ?? 'alloy';
        this.addMaterial(mat, 2);
      }
    }
    for (const l of this.logPickups) {
      if (!l.obj || Math.hypot(pos.x - l.x, pos.z - l.z) > 4) continue;
      l.obj.removeFromParent();
      l.obj = null;
      const log = ECHO_LOGS.find((x) => x.id === l.id)!;
      if (!this.state.logs.includes(log.id)) this.state.logs.push(log.id);
      this.saveNow();
      audio.play('ui', pos, 1);
      const set = ECHO_LOGS.filter((x) => x.region === log.region);
      const full = set.every((x) => this.state.logs.includes(x.id));
      this.host.message(`Echo log found: ${log.title} (${this.state.logs.length}/${ECHO_LOGS.length})${full ? ' · set complete: +1 Frame Core' : ''}`, full ? 'good' : 'info');
      this.radioQ.unshift({ who: 'log', text: `${log.title}. ${log.text}` });
      this.radioCur = null;
      this.say('firstLog');
    }
    // champions: Wren's hint when you first walk a region, a warning when you first see one
    const regHere = regionAt(pos.x, pos.z).region.id;
    for (const c of this.champs) {
      if (!c.mech.alive) continue;
      if (c.def.region === regHere && !this.seen(`champ:hint:${c.def.id}`) && !this.radioCur && !this.radioQ.length && this.seen(`scene:region:${regHere}`) && worldWalkable(pos.x, pos.z)) {
        this.mark(`champ:hint:${c.def.id}`);
        this.radioQ.push({ who: 'wren', text: c.def.hint });
      }
      if (!this.seen(`champ:seen:${c.def.id}`) && c.mech.position.distanceTo(pos) < 65) {
        this.mark(`champ:seen:${c.def.id}`);
        this.showBanner(c.def.name);
        this.host.message(`${c.def.title}: a champion. Fell it for a Frame Core.`, 'warn');
        this.say('firstChampion');
      }
    }
    // caches: the lamp flickers, and you hear a chime when you get close
    let nearCache: (typeof this.cacheObjs)[number] | null = null;
    for (const c of this.cacheObjs) {
      if (c.open) { if (c.lid.rotation.x > -1.9) c.lid.rotation.x = Math.max(-1.9, c.lid.rotation.x - dt * 3); continue; }
      const dd = Math.hypot(pos.x - c.spot.x, pos.z - c.spot.z);
      if (dd > 60) continue;
      const fl = 2.4 + Math.sin(performance.now() * 0.004 + c.spot.x) * 0.6 + (Math.random() < 0.03 ? -1.5 : 0);
      c.lamp.emissiveIntensity = fl;
      if (c.light) c.light.scale.setScalar(1.6 + fl * 0.25);
      if (dd < 28 && !this.chimed.has(c.spot.id)) {
        this.chimed.add(c.spot.id);
        audio.play('ui', pos, 0.7);
        this.host.message('A Lamplighter chime rings somewhere close…', 'info');
      }
      if (dd < 4.5) nearCache = c;
    }
    if (this.wren) {
      const w = this.wren.model;
      w.root.rotation.y = Math.atan2(pos.x - this.wren.x, pos.z - this.wren.z);
      w.update(dt, IDLE);
    }

    if (input.wasPressed('KeyM')) { this.openMenu('map'); return; }
    for (const it of ITEMS) if (input.wasPressed(`Digit${it.key}`)) this.useItem(it.id);

    const here = regionAt(pos.x, pos.z).region.id;
    if (worldWalkable(pos.x, pos.z) && !this.state.visited.includes(here)) {
      this.state.visited.push(here);
      this.host.message(`Map updated: ${regionAt(pos.x, pos.z).region.name}`, 'info');
      this.saveNow();
      this.regionScene(here);
    }
    const z = zoneAtWorld(pos.x, pos.z);
    if (z && z !== this.zone) { this.zone = z; this.showBanner(z.toUpperCase()); }

    const d = this.state.drop;
    if (d && Math.hypot(pos.x - d.x, pos.z - d.z) < 4.5) {
      this.scrap += d.amount;
      this.host.message(`Recovered ${d.amount} scrap`, 'good');
      this.state.drop = null;
      this.saveNow();
      this.placeDrop();
    }
    for (const pk of this.pickups) {
      if (!pk.obj || Math.hypot(pos.x - pk.x, pos.z - pk.z) > PICK_RANGE) continue;
      pk.obj.removeFromParent();
      pk.obj = null;
      this.state.taken.push(pk.id);
      this.addMaterial(pk.mat, 1);
      this.say('firstMaterial');
      audio.play('reload', pos, 0.6);
    }

    if (input.wasPressed('KeyH') && this.healCd <= 0) {
      if (this.kits <= 0) this.host.message('No repair kits left. Rest at a beacon.', 'warn');
      else if (p.structure >= p.stats.structure && p.armor >= p.stats.armor) this.host.message('Frame already at full strength', 'info');
      else {
        this.kits--;
        this.healCd = 1.2;
        p.structure = Math.min(p.stats.structure, p.structure + p.stats.structure * 0.45);
        p.armor = Math.min(p.stats.armor, p.armor + p.stats.armor * 0.45);
        this.host.explosion(p.center.clone(), 0.6);
        audio.play('reload', pos, 1);
        this.host.message(`Repair kit used (${this.kits} left)`, 'good');
      }
    }

    this.prompt = null;
    let act: (() => void) | null = null;
    for (const b of WORLD_BEACONS) {
      if (Math.hypot(pos.x - b.x, pos.z - b.z) > REST_RANGE) continue;
      if (this.enemiesNear(pos, 45)) { this.prompt = 'Enemies nearby: you cannot rest'; break; }
      const first = !this.state.lit.includes(b.gid);
      this.prompt = `E · ${first ? 'Light' : 'Rest at'} ${b.name}`;
      act = () => this.rest(b, first, true);
    }
    for (const g of WORLD_GATES) {
      if (this.arena.gates.find((x) => x.def.gid === g.gid)?.open) continue;
      const across = (pos.x - g.x) * g.side[0] + (pos.z - g.z) * g.side[1];
      const along = g.side[0] !== 0 ? Math.abs(pos.z - g.z) : Math.abs(pos.x - g.x);
      const half = g.side[0] !== 0 ? g.d / 2 : g.w / 2;
      if (Math.abs(across) > GATE_RANGE || along > half + 4) continue;
      if (g.kind === 'link') { this.prompt = g.label; continue; }
      if (across < 0) { if (g.kind === 'shortcut') this.prompt = 'This gate opens from the other side'; continue; }
      this.prompt = `E · ${g.label}`;
      act = () => {
        this.arena.openGate(g.gid);
        if (!this.state.gates.includes(g.gid)) this.state.gates.push(g.gid);
        this.saveNow();
        this.host.explosion(new THREE.Vector3(g.x, 3, g.z), 1.2);
        const reg = PLACED.find((x) => x.region.id === g.region)!.region;
        this.host.message(g.kind === 'boss' ? `${reg.arena.name} lies ahead…` : 'Shortcut opened', g.kind === 'boss' ? 'warn' : 'good');
        this.say(g.kind === 'boss' ? 'bossGate' : 'shortcut');
      };
    }
    if (!act && nearCache) {
      const c = nearCache;
      this.prompt = 'E · Open Lamplighter cache';
      act = () => this.openCache(c);
    }
    if (!act && this.wren && Math.hypot(pos.x - this.wren.x, pos.z - this.wren.z) < 7) {
      const stage = Math.min(WREN_TALK.length - 1, this.cleared.length);
      this.prompt = `E · Talk to Wren${!this.seen(`talk:${stage}`) ? '  ◆' : ''}`;
      act = () => this.talkToWren();
    }
    if (act && input.wasPressed('KeyE')) act();

    for (const b of this.bosses) {
      if (!b.mech.alive || b.engaged) continue;
      const A = b.region.region.arena;
      if (Math.hypot(pos.x - (A.x + b.region.ox), pos.z - (A.z + b.region.oz)) < A.r - 6) {
        const info = ARCHETYPES[b.region.region.boss.arch];
        b.engaged = true;
        this.host.setBossEngaged(b.mech, true);
        this.showBanner(info.label.toUpperCase());
        this.host.message(`${info.boss?.title ?? info.label} awakens`, 'warn');
        this.bossScene(b);
      }
    }
    // leaving the boss arena calms the boss down again (it heals back up)
    for (const b of this.bosses) {
      if (!b.engaged || !b.mech.alive) continue;
      const A = b.region.region.arena;
      if (Math.hypot(pos.x - (A.x + b.region.ox), pos.z - (A.z + b.region.oz)) > A.r + 40) {
        b.engaged = false;
        this.host.setBossEngaged(b.mech, false);
        b.mech.structure = b.mech.stats.structure;
        b.mech.armor = b.mech.stats.armor;
      }
    }
  }

  hud(): ExpeditionHud {
    const p = this.host.player();
    const d = this.state.drop;
    const b = WORLD_BEACONS.find((x) => x.gid === this.state.beacon);
    return {
      scrap: this.scrap,
      kits: this.kits,
      kitsMax: this.maxKits(),
      prompt: this.menu ? null : this.prompt,
      banner: this.banner,
      dropDist: d ? Math.round(Math.hypot(p.position.x - d.x, p.position.z - d.z)) : null,
      dead: this.deadT > 0,
      beacon: b?.name ?? 'Rustgate Yards entrance',
      beaconId: b?.gid ?? null,
      region: regionAt(p.position.x, p.position.z).region.name,
      menu: this.menu,
      restingAt: this.restingAt,
      inCombat: this.inCombat(),
      player: { x: p.position.x, z: p.position.z, heading: p.heading },
      lit: [...this.state.lit],
      open: this.openRegions,
      visited: [...this.state.visited],
      cleared: [...this.cleared],
      gates: this.arena.gates.filter((g) => g.open).map((g) => g.def.gid),
      drop: d ? { x: d.x, z: d.z } : null,
      inv: structuredClone(this.state.inv),
      buffs: [...this.buffs].map(([id, left]) => ({ id, left: Math.ceil(left) })),
      radio: this.radioCur ? { speaker: SPEAKERS[this.radioCur.line.who].name, role: SPEAKERS[this.radioCur.line.who].role, color: SPEAKERS[this.radioCur.line.who].color, text: this.radioCur.line.text } : null,
      logs: [...this.state.logs],
      champions: {
        felled: [...this.felled],
        seen: this.champs.filter((c) => c.mech.alive && this.seen(`champ:seen:${c.def.id}`)).map((c) => ({ id: c.def.id, name: c.def.name, x: c.x, z: c.z })),
      },
      caches: this.cacheObjs.filter((c) => c.open).map((c) => ({ id: c.spot.id, x: c.spot.x, z: c.spot.z })),
      time: this.state.time,
      threat: (() => { const r = frameRating(p.stats); const e = enemyScale(r); return { rating: r, hp: e.hp, dmg: e.dmg }; })(),
    };
  }

  dispose(): void { this.cacheGroup.removeFromParent(); this.pickupGroup.removeFromParent(); this.logGroup.removeFromParent(); this.removeWren(); }
}
