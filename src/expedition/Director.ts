import * as THREE from 'three';
import type { Mech } from '../game/Mech';
import type { Input } from '../engine/Input';
import type { ExpeditionArena } from '../arena/ExpeditionArena';
import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';
import { audio } from '../engine/AudioEngine';
import { zoneAt, type BeaconDef, type EnemyDef, type RegionDef } from './layout';

/** What survives between sessions of one expedition run (saved in the profile). */
export interface ExpeditionSave {
  beacon: string | null;
  lit: string[];
  gates: string[];
  drop: { x: number; z: number; amount: number } | null;
}
export const EMPTY_EXPEDITION: ExpeditionSave = { beacon: null, lit: [], gates: [], drop: null };

export interface ExpeditionHooks {
  state: ExpeditionSave;
  save(s: ExpeditionSave): void;
  /** Scrap banked at a beacon becomes credits right away. */
  bank(credits: number): void;
}

export interface ExpeditionHost {
  readonly scene: THREE.Scene;
  readonly input: Input;
  player(): Mech;
  spawn(arch: ArchetypeId, pos: THREE.Vector3, heading: number, o: { leash: number; aggro: number; elite?: boolean; power?: number }): Mech;
  remove(m: Mech): void;
  respawnPlayer(pos: THREE.Vector3, heading: number): void;
  setBossEngaged(m: Mech, on: boolean): void;
  message(text: string, kind: 'info' | 'warn' | 'good' | 'kill'): void;
  explosion(pos: THREE.Vector3, size: number): void;
  win(): void;
}

export interface ExpeditionHud {
  scrap: number;
  kits: number;
  kitsMax: number;
  prompt: string | null;
  banner: string | null;
  dropDist: number | null;
  dead: boolean;
  beacon: string;
}

const KITS = 3;
const REST_RANGE = 7;
const GATE_RANGE = 8;

/** Runs the souls-like loop: beacons, scrap, repair kits, shortcuts and the Crucible boss. */
export class ExpeditionDirector {
  scrap = 0;
  kits = KITS;
  private state: ExpeditionSave;
  private enemies: { def: EnemyDef; mech: Mech | null }[] = [];
  private boss: Mech | null = null;
  private bossEngaged = false;
  private deadT = -1;
  private healCd = 0;
  private prompt: string | null = null;
  private banner: string | null = null;
  private bannerT = 0;
  private zone = '';
  private dropMarker: THREE.Group | null = null;
  private won = false;

  constructor(private host: ExpeditionHost, private arena: ExpeditionArena, private hooks: ExpeditionHooks, readonly region: RegionDef) {
    this.state = structuredClone(hooks.state ?? EMPTY_EXPEDITION);
  }

  /** Spawn the run: player at the last beacon rested at (or the start), every enemy, the boss. */
  init(): { pos: THREE.Vector3; heading: number } {
    for (const id of this.state.gates) this.arena.openGate(id);
    for (const b of this.arena.beacons) b.setLit(this.state.lit.includes(b.def.id));
    this.spawnAll();
    this.placeDrop();
    const b = this.region.beacons.find((x) => x.id === this.state.beacon);
    const st = this.region.start;
    return b ? { pos: this.beaconSpot(b), heading: b.heading } : { pos: new THREE.Vector3(st.x, 0, st.z), heading: st.heading };
  }

  private beaconSpot(b: { x: number; z: number; heading: number }): THREE.Vector3 {
    return new THREE.Vector3(b.x + Math.sin(b.heading) * 5, 0, b.z + Math.cos(b.heading) * 5);
  }

  private spawnAll(): void {
    for (const e of this.enemies) if (e.mech) this.host.remove(e.mech);
    this.enemies = this.region.enemies.map((def) => ({ def, mech: this.host.spawn(def.arch, new THREE.Vector3(def.x, 0, def.z), def.heading, def) }));
    if (this.boss) this.host.remove(this.boss);
    const B = this.region.boss;
    this.boss = this.host.spawn(B.arch, new THREE.Vector3(B.x, 0, B.z), B.heading, B);
    this.bossEngaged = false;
    this.host.setBossEngaged(this.boss, false);
  }

  get isBoss(): (m: Mech) => boolean { return (m) => m === this.boss; }
  get bossActive(): boolean { return this.bossEngaged; }
  /** Enemies far from the player sleep (no AI, no physics) to keep the frame rate up. */
  dormant(m: Mech): boolean {
    if (m === this.boss) return !this.bossEngaged;
    return m.position.distanceTo(this.host.player().position) > 150;
  }

  onKill(m: Mech): void {
    if (m === this.boss) {
      this.scrap += this.region.bossScrap;
      this.host.message(`${ARCHETYPES[this.region.boss.arch].label.toUpperCase()} DESTROYED`, 'good');
      this.won = true;
      this.hooks.save(structuredClone(EMPTY_EXPEDITION));
      this.host.win();
      return;
    }
    const e = this.enemies.find((x) => x.mech === m);
    const gain = Math.round(260 * (ARCHETYPES[e?.def.arch ?? 'scout']?.threat ?? 1) * (e?.def.elite ? 2 : 1));
    this.scrap += gain;
    this.host.message(`+${gain} scrap`, 'good');
  }

  onPlayerDeath(): void {
    const p = this.host.player();
    this.deadT = 4.5;
    if (this.state.drop) this.host.message('Your dropped scrap was lost', 'warn');
    this.state.drop = this.scrap > 0 ? { x: p.position.x, z: p.position.z, amount: this.scrap } : null;
    if (this.scrap > 0) this.host.message(`${this.scrap} scrap dropped. Return here to recover it.`, 'warn');
    this.scrap = 0;
    this.hooks.save(this.state);
    this.placeDrop();
  }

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

  private rest(b: BeaconDef, first: boolean): void {
    if (!this.state.lit.includes(b.id)) this.state.lit.push(b.id);
    this.state.beacon = b.id;
    this.arena.beacons.find((x) => x.def.id === b.id)?.setLit(true);
    if (this.scrap > 0) { this.hooks.bank(this.scrap); this.host.message(`${this.scrap} scrap banked as credits`, 'good'); this.scrap = 0; }
    this.kits = KITS;
    this.host.respawnPlayer(this.beaconSpot(b), b.heading);
    this.spawnAll();
    this.hooks.save(this.state);
    audio.play('reload', this.host.player().position, 1);
    this.showBanner(first ? 'BEACON LIT' : 'FRAME RESTORED');
    this.host.message(`Rested at ${b.name}. Enemies have returned.`, 'info');
  }

  private showBanner(text: string): void { this.banner = text; this.bannerT = 3; }

  private enemiesNear(pos: THREE.Vector3, r: number): boolean {
    return this.enemies.some((e) => e.mech && e.mech.alive && e.mech.position.distanceTo(pos) < r && e.mech.lockTarget === this.host.player());
  }

  update(dt: number, live: boolean): void {
    const input = this.host.input;
    this.healCd -= dt;
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.banner = null; }
    if (this.dropMarker) this.dropMarker.children[1].rotation.y += dt * 2;
    if (this.won) { this.prompt = null; return; }

    // death: wait, then wake up at the last beacon with the world reset
    if (this.deadT > 0) {
      this.deadT -= dt;
      this.prompt = null;
      if (this.deadT <= 0) {
        const b = this.region.beacons.find((x) => x.id === this.state.beacon);
        const st = this.region.start;
        this.kits = KITS;
        this.host.respawnPlayer(b ? this.beaconSpot(b) : new THREE.Vector3(st.x, 0, st.z), b ? b.heading : st.heading);
        this.spawnAll();
        this.showBanner((b ? b.name : this.region.name).toUpperCase());
      }
      return;
    }
    const p = this.host.player();
    if (!p.alive || !live) { this.prompt = null; return; }
    const pos = p.position;

    // area titles
    const z = zoneAt(this.region, pos.x, pos.z);
    if (z && z !== this.zone) { this.zone = z; this.showBanner(z.toUpperCase()); }

    // recover dropped scrap
    const d = this.state.drop;
    if (d && Math.hypot(pos.x - d.x, pos.z - d.z) < 4.5) {
      this.scrap += d.amount;
      this.host.message(`Recovered ${d.amount} scrap`, 'good');
      this.state.drop = null;
      this.hooks.save(this.state);
      this.placeDrop();
    }

    // repair kit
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

    // interactions: beacons, gates
    this.prompt = null;
    let act: (() => void) | null = null;
    for (const b of this.region.beacons) {
      if (Math.hypot(pos.x - b.x, pos.z - b.z) > REST_RANGE) continue;
      if (this.enemiesNear(pos, 45)) { this.prompt = 'Enemies nearby: you cannot rest'; break; }
      const first = !this.state.lit.includes(b.id);
      this.prompt = `E · ${first ? 'Light' : 'Rest at'} ${b.name}`;
      act = () => this.rest(b, first);
    }
    for (const g of this.region.gates) {
      if (this.arena.gates.find((x) => x.def.id === g.id)?.open) continue;
      // distance across the slab (along its facing) and along it
      const across = (pos.x - g.x) * g.side[0] + (pos.z - g.z) * g.side[1];
      const along = g.side[0] !== 0 ? Math.abs(pos.z - g.z) : Math.abs(pos.x - g.x);
      const half = g.side[0] !== 0 ? g.d / 2 : g.w / 2;
      if (Math.abs(across) > GATE_RANGE || along > half + 4) continue;
      if (across < 0) { if (g.kind === 'shortcut') this.prompt = 'This gate opens from the other side'; continue; }
      this.prompt = `E · ${g.label}`;
      act = () => {
        this.arena.openGate(g.id);
        if (!this.state.gates.includes(g.id)) this.state.gates.push(g.id);
        this.hooks.save(this.state);
        this.host.explosion(new THREE.Vector3(g.x, 3, g.z), 1.2);
        this.host.message(g.kind === 'boss' ? `${this.region.arena.name} lies ahead…` : 'Shortcut opened', g.kind === 'boss' ? 'warn' : 'good');
      };
    }
    if (act && input.wasPressed('KeyE')) act();

    // the boss wakes when you step into its arena
    const A = this.region.arena;
    if (this.boss && this.boss.alive && !this.bossEngaged && Math.hypot(pos.x - A.x, pos.z - A.z) < A.r - 6) {
      const info = ARCHETYPES[this.region.boss.arch];
      this.bossEngaged = true;
      this.host.setBossEngaged(this.boss, true);
      this.showBanner(info.label.toUpperCase());
      this.host.message(`${info.boss?.title ?? info.label} awakens`, 'warn');
    }
  }

  hud(): ExpeditionHud {
    const p = this.host.player();
    const d = this.state.drop;
    const b = this.region.beacons.find((x) => x.id === this.state.beacon);
    return {
      scrap: this.scrap,
      kits: this.kits,
      kitsMax: KITS,
      prompt: this.prompt,
      banner: this.banner,
      dropDist: d ? Math.round(Math.hypot(p.position.x - d.x, p.position.z - d.z)) : null,
      dead: this.deadT > 0,
      beacon: b?.name ?? `${this.region.name} entrance`,
    };
  }
}
