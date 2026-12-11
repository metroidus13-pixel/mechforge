import * as THREE from 'three';
import type { Mech } from '../game/Mech';
import type { Input } from '../engine/Input';
import type { ExpeditionArena } from '../arena/ExpeditionArena';
import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';
import { audio } from '../engine/AudioEngine';
import type { EnemyDef } from './layout';
import { REGIONS } from './regions';
import { LINKS, PLACED, WORLD_BEACONS, WORLD_GATES, WORLD_START, regionAt, worldWalkable, zoneAtWorld, type Placed, type WorldBeacon } from './world';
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
}
export const EMPTY_EXPEDITION: ExpeditionSave = { beacon: null, lit: [], gates: [], drop: null, scrap: 0, inv: structuredClone(EMPTY_INVENTORY), taken: [], visited: ['rustgate'] };

export interface ExpeditionHooks {
  state: ExpeditionSave;
  save(s: ExpeditionSave): void;
  /** Scrap banked at a beacon becomes credits right away. */
  bank(credits: number): void;
  /** Regions whose boss has fallen. */
  cleared: string[];
  /** A boss fell: pay the region bounty and its rare part. Returns a line for the HUD. */
  bossDefeated(region: string): string;
}

export interface ExpeditionHost {
  readonly scene: THREE.Scene;
  readonly input: Input;
  player(): Mech;
  spawn(arch: ArchetypeId, pos: THREE.Vector3, heading: number, o: { leash: number; aggro: number; elite?: boolean; power?: number; level?: number }): Mech;
  remove(m: Mech): void;
  respawnPlayer(pos: THREE.Vector3, heading: number): void;
  setBossEngaged(m: Mech, on: boolean): void;
  message(text: string, kind: 'info' | 'warn' | 'good' | 'kill'): void;
  explosion(pos: THREE.Vector3, size: number): void;
  /** Freeze or resume the world for a menu (map, beacon). */
  setMenuPause(on: boolean): void;
}

export type ExpeditionMenu = 'beacon' | 'map' | 'craft' | null;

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
}

const KITS = 3;
const REST_RANGE = 7;
const GATE_RANGE = 8;
const PICK_RANGE = 3.5;

interface Pickup { id: string; mat: MaterialId; x: number; z: number; obj: THREE.Object3D | null }

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Runs the souls-like loop across the whole world: beacons, scrap, kits, gates, bosses, materials, items, travel. */
export class ExpeditionDirector {
  scrap = 0;
  kits = KITS;
  menu: ExpeditionMenu = null;
  private state: ExpeditionSave;
  private enemies: { def: EnemyDef; mech: Mech | null; region: string }[] = [];
  private bosses: { region: Placed; mech: Mech; engaged: boolean }[] = [];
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

  constructor(private host: ExpeditionHost, private arena: ExpeditionArena, private hooks: ExpeditionHooks) {
    this.state = { ...structuredClone(EMPTY_EXPEDITION), ...structuredClone(hooks.state ?? EMPTY_EXPEDITION) };
    this.scrap = this.state.scrap ?? 0;
    this.cleared = [...hooks.cleared];
    host.scene.add(this.pickupGroup);
  }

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
    this.placeDrop();
    this.buildPickups();
    const b = WORLD_BEACONS.find((x) => x.gid === this.state.beacon);
    return b ? { pos: this.beaconSpot(b), heading: b.heading } : { pos: new THREE.Vector3(WORLD_START.x, 0, WORLD_START.z), heading: WORLD_START.heading };
  }

  private beaconSpot(b: { x: number; z: number; heading: number }): THREE.Vector3 {
    return new THREE.Vector3(b.x + Math.sin(b.heading) * 5, 0, b.z + Math.cos(b.heading) * 5);
  }

  private spawnAll(): void {
    for (const e of this.enemies) if (e.mech) this.host.remove(e.mech);
    for (const b of this.bosses) this.host.remove(b.mech);
    this.enemies = [];
    this.bosses = [];
    for (const p of PLACED) {
      if (!this.isOpen(p.region.id)) continue;
      const lvl = Math.min(3, Math.floor((p.region.difficulty - 2) / 2));
      for (const def of p.region.enemies) {
        const w = { ...def, x: def.x + p.ox, z: def.z + p.oz, level: lvl };
        this.enemies.push({ def: w, region: p.region.id, mech: this.host.spawn(def.arch, new THREE.Vector3(w.x, 0, w.z), def.heading, w) });
      }
      if (!this.cleared.includes(p.region.id)) {
        const B = p.region.boss;
        const m = this.host.spawn(B.arch, new THREE.Vector3(B.x + p.ox, 0, B.z + p.oz), B.heading, { ...B, level: lvl });
        this.host.setBossEngaged(m, false);
        this.bosses.push({ region: p, mech: m, engaged: false });
      }
    }
    for (const l of LINKS) {
      if (!this.cleared.includes(l.from)) continue;
      const lvl = Math.min(3, Math.floor((REGIONS.find((r) => r.id === l.to)!.difficulty - 2) / 2));
      for (const def of l.enemies) this.enemies.push({ def, region: l.to, mech: this.host.spawn(def.arch, new THREE.Vector3(def.x, 0, def.z), def.heading, { ...def, level: lvl }) });
    }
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
      }
      this.saveNow();
      return;
    }
    const e = this.enemies.find((x) => x.mech === m);
    const gain = Math.round(260 * (ARCHETYPES[e?.def.arch ?? 'scout']?.threat ?? 1) * (e?.def.elite ? 2 : 1));
    this.scrap += gain;
    this.host.message(`+${gain} scrap`, 'good');
    // kills sometimes leave materials
    if (e && Math.random() < (e.def.elite ? 1 : 0.4)) {
      const mat = (Object.keys(MATERIALS) as MaterialId[]).find((k) => MATERIALS[k].region === e.region) ?? 'alloy';
      const n = e.def.elite ? 2 : 1;
      this.addMaterial(mat, n);
    }
  }

  private spawnNew(region: string, link: (typeof LINKS)[number]): void {
    const p = PLACED.find((x) => x.region.id === region)!;
    const lvl = Math.min(3, Math.floor((p.region.difficulty - 2) / 2));
    for (const def of [...link.enemies]) this.enemies.push({ def, region, mech: this.host.spawn(def.arch, new THREE.Vector3(def.x, 0, def.z), def.heading, { ...def, level: lvl }) });
    for (const def of p.region.enemies) {
      const w = { ...def, x: def.x + p.ox, z: def.z + p.oz, level: lvl };
      this.enemies.push({ def: w, region, mech: this.host.spawn(def.arch, new THREE.Vector3(w.x, 0, w.z), def.heading, w) });
    }
    const B = p.region.boss;
    const m = this.host.spawn(B.arch, new THREE.Vector3(B.x + p.ox, 0, B.z + p.oz), B.heading, { ...B, level: lvl });
    this.host.setBossEngaged(m, false);
    this.bosses.push({ region: p, mech: m, engaged: false });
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
    this.kits = KITS;
    this.buffs.clear();
    this.host.respawnPlayer(this.beaconSpot(b), b.heading);
    this.spawnAll();
    this.state.taken = [];
    this.buildPickups();
    this.saveNow();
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
    return true;
  }

  craftItem(id: ItemId): boolean {
    const def = itemDef(id);
    if (!canCraft(this.state.inv, def)) return false;
    this.state.inv = craft(this.state.inv, def);
    this.saveNow();
    this.host.message(`${def.name} crafted: press ${def.key} to use it`, 'good');
    return true;
  }

  private useItem(id: ItemId): void {
    const n = this.state.inv.items[id] ?? 0;
    const def = itemDef(id);
    if (n <= 0) { this.host.message(`No ${def.name} left. Craft more at a beacon.`, 'warn'); return; }
    const p = this.host.player();
    this.state.inv.items[id] = n - 1;
    if (id === 'gel') {
      p.structure = Math.min(p.stats.structure, p.structure + p.stats.structure * 0.35);
      p.armor = Math.min(p.stats.armor, p.armor + p.stats.armor * 0.35);
    }
    if (id === 'coolant') { p.heat = 0; p.overheated = false; }
    if (def.duration > 0) this.buffs.set(id, def.duration);
    this.host.explosion(p.center.clone(), 0.5);
    audio.play('reload', p.position, 1);
    this.host.message(`${def.name} used`, 'good');
    this.saveNow();
  }

  private inCombat(): boolean {
    if (this.bossActive) return true;
    const pos = this.host.player().position;
    return this.enemies.some((e) => e.mech && e.mech.alive && e.mech.lockTarget === this.host.player() && e.mech.position.distanceTo(pos) < 90);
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
    for (const pk of this.pickups) if (pk.obj) pk.obj.children[0].rotation.y += dt * 1.5;

    if (this.deadT > 0) {
      this.deadT -= dt;
      this.prompt = null;
      if (this.deadT <= 0) {
        const b = WORLD_BEACONS.find((x) => x.gid === this.state.beacon);
        this.kits = KITS;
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
    const pos = p.position;

    // buffs: tick down and apply to the frame every step (a respawn makes a fresh frame)
    for (const [id, left] of this.buffs) { if (left - dt <= 0) { this.buffs.delete(id); this.host.message(`${itemDef(id).name} wore off`, 'info'); } else this.buffs.set(id, left - dt); }
    p.outMult = this.buffs.has('overcharge') ? 1.3 : 1;
    p.takenMult = this.buffs.has('aegis') ? 0.65 : 1;
    p.speedMult = this.buffs.has('phase') ? 1.25 : 1;
    p.coolMult = this.buffs.has('coolant') ? 2 : 1;

    if (input.wasPressed('KeyM')) { this.openMenu('map'); return; }
    for (const it of ITEMS) if (input.wasPressed(`Digit${it.key}`)) this.useItem(it.id);

    const here = regionAt(pos.x, pos.z).region.id;
    if (worldWalkable(pos.x, pos.z) && !this.state.visited.includes(here)) {
      this.state.visited.push(here);
      this.host.message(`Map updated: ${regionAt(pos.x, pos.z).region.name}`, 'info');
      this.saveNow();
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
      };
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
      kitsMax: KITS,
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
    };
  }

  dispose(): void { this.pickupGroup.removeFromParent(); }
}
