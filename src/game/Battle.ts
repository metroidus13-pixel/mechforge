import * as THREE from 'three';
import { applyTier, type QualityName } from '../engine/gfxTier';
import { Renderer } from '../engine/Renderer';
import { Input } from '../engine/Input';
import { enemyScale, frameRating } from './powerCurve';
import { audio } from '../engine/AudioEngine';
import { Physics, initPhysics } from '../physics/Physics';
import { Effects } from '../effects/Effects';
import { Telegraphs } from '../effects/Telegraphs';
import { LUNGE, TELLS, TOKEN_CAP } from '../data/telegraphs';
import { ProjectileSystem } from '../weapons/ProjectileSystem';
import { buildArena, type Arena } from '../arena';
import { DIFFICULTY } from '../data/difficulty';
import { ARCHETYPES, type ArchetypeId, type BossAbility } from '../data/archetypes';
import type { MissionDef } from '../data/missions';
import type { Loadout } from '../mech/types';
import { fireGroup } from '../mech/stats';
import { Mech, emptyCommand, warmUpObjects } from './Mech';
import type { PartyNet, Envelope, RosterEntry, NetEnemy } from '../net/PartyNet';
import { MODES, onlineFrame, type ModeId } from '../net/modes';
import { CameraRig } from './CameraRig';
import { PlayerController } from './PlayerController';
import { PROVOKE_TIME, AIController } from '../ai/AIController';
import { worldWalkable, regionAt } from '../expedition/world';
import { ScenePlayer, type SceneDef } from './Scene';
import { BossController, PVP_MANUAL, PVP_CD, BOSS_RAM } from '../ai/BossController';
import { Squad } from '../ai/Squad';
import { ROLE_LABEL, ROLE_OF } from '../data/roles';
import { Hazards } from '../ai/Hazards';
import { RoleFx } from '../effects/RoleFx';
import { ramImpact } from '../ai/AIController';
import { pvpInfo, pvpScale, tunePvpBoss, ABILITY_NAMES } from '../net/bossvs';
import { DMG_BREACH, DMG_HULL, DMG_LETHAL, type CombatContext } from './CombatContext';
import type { WeaponDef } from '../mech/types';
import { Store, initialHud, type HudMessage, type HudState } from './hudStore';
import { STAR_ENEMY } from '../data/contracts';
import { waveSpec, rollDrop, rollWaveBonus, SWARM_BREAK, SWARM_KITS, SWARM_REGEN, SWARM_REGEN_TIME, type SwarmHooks, type SwarmHud, type WaveSpec } from './swarm';
import { MATERIALS, type MaterialId } from '../expedition/crafting';
import { ExpeditionDirector, type ExpeditionHooks, type ExpeditionHost } from '../expedition/Director';
import type { ExpeditionArena } from '../arena/ExpeditionArena';

export interface BattleResult {
  victory: boolean;
  kills: number;
  damageDealt: number;
  damageTaken: number;
  time: number;
  credits: number;
  /** Archetypes of the enemies destroyed (for salvage). */
  killed: ArchetypeId[];
  breakdown: { label: string; amount: number }[];
  /** Online: placement and who won. */
  online?: { victory: boolean; place: number; winners: string[] };
  /** Swarm Rush: the last wave cleared and the materials banked. */
  swarm?: { wave: number; mats: Partial<Record<string, number>> };
}

/** An online match: the party link, the mode, every pilot (with their slot and team) and which slot is ours. */
export interface OnlineSetup { net: PartyNet; mode: ModeId; players: RosterEntry[]; slot: number; seed: number }

/** Another pilot's frame, driven by their game's state stream. */
interface Remote { slot: number; name: string; mech: Mech; cmd: ReturnType<typeof emptyCommand>; engaged: boolean; dead: boolean; ally: boolean; team: number; gone?: boolean }

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Where each pilot starts in an online match (the same on every machine). */
export function onlineSpawn(arena: Arena, mode: ModeId, players: RosterEntry[], slot: number): { pos: THREE.Vector3; heading: number } {
  const face = (pos: THREE.Vector3) => ({ pos, heading: Math.atan2(-pos.x, -pos.z) });
  const P = arena.playerSpawn.pos, E = arena.enemySpawns;
  // co-op expedition: everyone starts where the host is (the guest is pulled to the host once it streams)
  if (mode === 'coop_exp' || E.length < 4) return { pos: P.clone().add(new THREE.Vector3(slot * 6, 0, 0)), heading: arena.playerSpawn.heading };
  const me = players.find((p) => p.slot === slot);
  if (MODES[mode].teams && me) {
    const mates = players.filter((p) => p.team === me.team);
    const k = mates.indexOf(me);
    const base = me.team === 0 ? P : E[0].pos;
    return face(base.clone().add(new THREE.Vector3(k ? 9 : -9, 0, 0)));
  }
  const i = Math.max(0, players.findIndex((p) => p.slot === slot));
  const spots = [P, E[0].pos, E[3]?.pos ?? E[1].pos, E[1].pos];
  return face(spots[i % spots.length].clone());
}
export interface BattleOptions { sensitivity: number; bloom: boolean; quality: QualityName; invertY: boolean; shake: boolean; babyMode?: boolean; keyFire?: boolean; online?: OnlineSetup; expedition?: ExpeditionHooks; swarm?: SwarmHooks; /** Loading stages for the deploy screen (0..1, label of the stage now starting). */ onProgress?: (frac: number, stage: string) => void }

interface FloatText { el: HTMLDivElement; pos: THREE.Vector3; t: number }

/** View punch per round fired by the pilot's own weapons (rad/s into the camera's spring), by weapon category. */
const RECOIL_KICK: Record<WeaponDef['category'], number> = {
  machinegun: 0.12, autocannon: 0.38, shotgun: 0.95, sniper: 1.45, energyRifle: 0.2, laser: 0.55, missile: 0.12, rocket: 0.1, artillery: 1.25, melee: 0,
  assaultRifle: 0.2, smg: 0.07,
};
const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const _ov = new THREE.Vector3();
interface HitIndicator { el: HTMLDivElement; from: THREE.Vector3; t: number }

/**
 * Owns one battle: renderer, physics world, arena, mechs, AI, effects, camera and the game loop.
 * React only mounts it and reads the HUD store.
 */
export class Battle {
  readonly hud = new Store<HudState>(initialHud());
  private renderer!: Renderer;
  input!: Input;
  private physics!: Physics;
  private effects!: Effects;
  private tells!: Telegraphs;
  /** Enemy squad blackboard (only where the AI runs: solo or the co-op host). */
  private squad = new Squad(() => this.ais, (m) => this.mechs.includes(m));
  private hazards!: Hazards;
  private roleFx!: RoleFx;
  private projectiles!: ProjectileSystem;
  private arena!: Arena;
  private rig!: CameraRig;
  private player!: Mech;
  private playerCtl!: PlayerController;
  private mechs: Mech[] = [];
  private ais: AIController[] = [];
  private bosses: BossController[] = [];
  /** Souls-like expedition run, when the mission is one. */
  exp: ExpeditionDirector | null = null;
  private nextId = 1;
  private archOf = new Map<Mech, ArchetypeId>();
  // online state
  private remotes = new Map<number, Remote>();
  private selfDead = false;
  private outcome: { victory: boolean; place: number; winners: string[] } | null = null;
  private deathOrder: number[] = [];
  private spectate: Mech | null = null;
  private sendT = 0;
  private unsubNet: (() => void) | null = null;
  private waitingMsgShown = false;
  private reloadPending = false;
  private ctx!: CombatContext;
  private raf = 0;
  private last = 0;
  private time = 0;
  private phase: HudState['phase'] = 'loading';
  private countdown = 3;
  private endTimer = 0;
  private hudTimer = 0;
  private messages: HudMessage[] = [];
  private msgId = 0;
  private damageTaken = 0;
  private overlay!: HTMLDivElement;
  private bracket!: HTMLDivElement;
  private markers = new Map<number, HTMLDivElement>();
  /** Bar elements of each marker, looked up once instead of every frame. */
  private markerBars = new Map<number, { armor: HTMLDivElement; struct: HTMLDivElement; targeted: boolean; shown: boolean }>();
  /** Where the torso (and so the guns) actually points while it is still turning toward the crosshair. */
  private torsoMark!: HTMLDivElement;
  private aimClamped = false;
  private floats: FloatText[] = [];
  private indicators: HitIndicator[] = [];
  private hitmarker!: HTMLDivElement;
  private paused = true; // until the pilot clicks to engage
  private started = false;
  private disposed = false;
  private frames = 0;
  private fpsT = 0;
  private fps = 0;
  private timeScale = 1;
  private resultSent = false;

  constructor(
    private container: HTMLElement,
    private mission: MissionDef,
    private loadout: Loadout,
    private opts: BattleOptions,
    private onEnd: (r: BattleResult) => void,
  ) {}

  async start(): Promise<void> {
    // report a stage, then give the browser a frame to paint the deploy screen before the next heavy step
    const stage = async (frac: number, label: string) => {
      this.opts.onProgress?.(frac, label);
      await new Promise<void>((res) => requestAnimationFrame(() => setTimeout(res, 0)));
    };
    await stage(0.04, 'Initialising physics core');
    await initPhysics();
    if (this.disposed) return;
    await stage(0.14, 'Powering render systems');
    if (this.disposed) return;
    const q = this.opts.quality;
    const T = applyTier(q);
    this.renderer = new Renderer(this.container, {
      bloom: this.opts.bloom && T.bloom,
      shadows: T.shadows,
      shadowMapSize: T.shadowMap,
      pixelRatioCap: T.pixelRatioCap,
      ao: T.ao,
      msaa: T.msaa,
      grade: T.grade,
      shafts: T.shafts,
      sharpen: T.sharpen,
      lens: T.lens,
      skyEnv: T.skyEnv,
      postAA: T.postAA,
    });
    const canvas = this.renderer.renderer.domElement;
    this.input = new Input(canvas);
    this.input.sensitivity = 0.0022 * this.opts.sensitivity;
    this.input.invertY = this.opts.invertY;
    this.input.onLockChange = (locked) => {
      // Escape during a cutscene skips it (and pauses, since the mouse was released)
      if (!locked && this.scene) this.endScene();
      if (!locked && (this.phase === 'fighting' || this.phase === 'intro')) this.paused = true;
      if (locked) {
        if (!this.started && this.opts.online) this.opts.online.net.send({ t: 'engaged' });
        this.paused = false;
        this.started = true;
      }
      this.publishHud(true);
    };
    this.physics = new Physics();
    const scene = this.renderer.scene;
    this.effects = new Effects(scene);
    this.effects.shakeScale = this.opts.shake ? 1 : 0;
    this.projectiles = new ProjectileSystem(scene);
    this.tells = new Telegraphs(scene);
    this.hazards = new Hazards(scene);
    // co-op host: every denial field goes to the guest too (each game burns its own pilot)
    this.hazards.onAdd = (h, owner) => {
      if (this.coopHost) this.opts.online!.net.send({ t: 'ev', e: 'hz', d: { ...h, i: owner?.id ?? -1 } });
    };
    this.roleFx = new RoleFx(scene);
    let jamMsgT = -10;
    this.projectiles.onJam = (target, shooter) => {
      const now = performance.now() / 1000;
      if (now - jamMsgT < 2.5) return;
      if (target === this.player) { jamMsgT = now; this.pushMessage('Jammer: incoming missile lost lock', 'good'); }
      else if (shooter === this.player) { jamMsgT = now; this.pushMessage(`${target.callsign} ECM jammed your missile`, 'warn'); }
    };
    await stage(0.24, 'Surveying terrain and structures');
    if (this.disposed) return;
    this.arena = buildArena(this.mission.arena, scene, this.physics, this.opts.quality);
    await stage(0.62, 'Assembling frames and hostiles');
    if (this.disposed) return;
    // softer penumbrae up the presets (radius is in shadow-map texels)
    this.arena.sun.shadow.radius = T.shadowSoft;
    if (T.shadowMap >= 4096) {
      // Ultra: a tighter sun shadow box around the player for crisp contact shadows
      const sc = this.arena.sun.shadow.camera;
      sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55;
      sc.updateProjectionMatrix();
      this.arena.sun.shadow.normalBias = 0.3;
    }
    this.rig = new CameraRig(this.renderer.camera);

    const self = this;
    this.ctx = {
      physics: this.physics,
      effects: this.effects,
      projectiles: this.projectiles,
      mechs: this.mechs,
      get time() { return self.time; },
      onDamage: (t, amt, attacker, point, flags) => this.onDamage(t, amt, attacker, point, flags ?? 0),
      onDestroyed: (t, attacker) => this.onDestroyed(t, attacker),
      onNetHit: (t, amt) => { if (t.netId >= 0) this.opts.online?.net.send({ t: 'hit', i: t.netId, amt: Math.round(amt * 10) / 10 }); },
    };
    this.projectiles.bind(this.ctx);

    // player
    const online = this.opts.online;
    const ps = online ? onlineSpawn(this.arena, online.mode, online.players, online.slot) : this.arena.playerSpawn;
    this.makePlayer(ps.pos, ps.heading);
    this.playerCtl = new PlayerController(this.input, this.rig);
    // touch screens always get the lock-on button (aiming by finger is hard)
    this.playerCtl.babyMode = !!this.opts.babyMode || this.input.touch;
    this.playerCtl.keyFire = !!this.opts.keyFire;

    // online: every other pilot is a puppet driven by their own game
    if (online) {
      const me = online.players.find((p) => p.slot === online.slot);
      for (const pl of online.players) {
        if (pl.slot === online.slot) continue;
        const sp = onlineSpawn(this.arena, online.mode, online.players, pl.slot);
        const ally = !MODES[online.mode].pvp || (!!MODES[online.mode].teams && !!me && pl.team === me.team);
        const lo = onlineFrame(online.mode, pl);
        const bossvs = online.mode === 'bossvs';
        const m = new Mech(this.nextId++, ally ? 0 : 1, lo, pl.name || 'Pilot', false, this.physics, sp.pos, sp.heading, bossvs ? pvpScale(pl.boss) : 1);
        m.remote = true;
        m.netPos.copy(sp.pos);
        m.netHeading = sp.heading;
        const cmd = emptyCommand();
        cmd.aimPoint.copy(this.player.center);
        this.remotes.set(pl.slot, { slot: pl.slot, name: pl.name, mech: m, cmd, engaged: false, dead: false, ally, team: pl.team });
        this.addMech(m);
        if (bossvs) this.makePvpBoss(m, pl.boss);
        if (ally) { this.addMarker(m); this.markers.get(m.id)?.classList.add('ally'); }
        m.model.onFootstep = () => audio.play(m.stats.totalWeight > 75 ? 'heavyStep' : 'step', m.position, 0.6);
      }
      this.unsubNet = online.net.onMessage((m) => this.onNet(m));
      if (online.mode === 'bossvs') this.makePvpBoss(this.player, me?.boss ?? '');
    }

    // enemies (missions with maxActive keep the rest in reserve until one goes down)
    const maxActive = this.mission.maxActive ?? this.mission.enemies.length;
    this.coop = online && !MODES[online.mode].pvp ? { host: online.slot === 0, sendT: 0, seen: new Map() } : null;
    if (this.mission.expedition && this.opts.expedition) {
      this.exp = new ExpeditionDirector(this.expeditionHost(), this.arena as ExpeditionArena, this.opts.expedition);
      const sp = this.exp.init();
      this.respawnPlayer(sp.pos, sp.heading);
    }
    if (this.mission.swarm && this.opts.swarm) {
      this.swarm = { hooks: this.opts.swarm, wave: 0, state: 'break', breakT: 4, kits: SWARM_KITS, credits: 0, kills: 0, waveBonus: 0, killCredits: 0, regenT: 0, mats: {}, spec: waveSpec(1), total: 0, healCd: 0 };
    }
    if (!this.exp && !this.swarm) this.mission.enemies.forEach((arch, i) => {
      if (i >= maxActive) this.reserve.push(() => this.spawnEnemy(arch, i, true));
      else this.spawnEnemy(arch, i, false);
    });

    this.buildOverlay();
    // compile every material's shaders now, behind the deploy screen, instead of stalling the first frames
    await stage(0.8, 'Calibrating optics (compiling shaders)');
    if (this.disposed) return;
    // every projectile look and the wreck material join in, and the start region's sky lighting is built now:
    // anything first drawn mid-fight would otherwise compile right then and freeze the game for a moment
    this.projectiles.warmup();
    const warm = warmUpObjects();
    scene.add(warm.root);
    this.renderer.updateSkyEnvironment((scene.fog as THREE.Fog | null)?.color ?? '#3a3530');
    await this.renderer.prewarm();
    warm.dispose();
    if (this.disposed) return;
    this.opts.onProgress?.(1, 'Drop link established');
    this.phase = 'intro';
    this.countdown = 3;
    this.pushMessage(`Mission: ${this.mission.name}`, 'info');
    if (online) this.pushMessage(`${MODES[online.mode].name}: ${MODES[online.mode].text}`, 'warn');
    else if (this.exp) this.pushMessage('Rest at beacons (E). Repair kits: H. Dying drops your scrap.', 'info');
    else if (this.swarm) this.pushMessage('Survive the waves. Repair kits: H. Kills drop materials.', 'warn');
    else if (this.reserve.length) this.pushMessage(`${maxActive} hostile frame${maxActive > 1 ? 's' : ''} detected, ${this.reserve.length} more in reserve`, 'warn');
    else this.pushMessage(`${this.mission.enemies.length} hostile frame${this.mission.enemies.length > 1 ? 's' : ''} detected`, 'warn');
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Enemies waiting to join the fight (missions with maxActive). */
  private reserve: Array<() => void> = [];
  private reserveTimer = -1;

  private spawnEnemy(arch: ArchetypeId, i: number, late: boolean, at?: { pos: THREE.Vector3; heading: number }, cfg?: { leash?: number; aggro?: number; elite?: boolean; power?: number; level?: number; champion?: { name: string; paint: { primary: string; secondary: string; glow: string }; dmg: number } }): Mech {
      const def = ARCHETYPES[arch];
      let sp = at ?? this.arena.enemySpawns[i % this.arena.enemySpawns.length];
      if (late) {
        // reinforcements arrive at the spawn point farthest from the player
        let best = -1;
        for (const s of this.arena.enemySpawns) {
          const d = s.pos.distanceTo(this.player.position);
          if (d > best) { best = d; sp = s; }
        }
      }
      const name = def.callsign[Math.floor(Math.random() * def.callsign.length)];
      // harder operations field upgraded enemy weapons
      const lvl = cfg?.level ?? (this.swarm ? this.swarm.spec.level : undefined) ?? this.mission.enemyLevel ?? Math.min(3, Math.floor((this.mission.difficulty - 2) / 2) + (this.mission.modifier === 'veteran' ? 1 : 0));
      const levels = Object.fromEntries(Object.values(def.loadout.weapons).filter((w): w is string => !!w).map((w) => [w, lvl]));
      const bossInfo = def.boss;
      const champ = cfg?.champion;
      const callsign = champ ? champ.name : bossInfo ? def.label : `${cfg?.elite ? 'Elite ' : ''}${def.label} "${name}"`;
      const m = new Mech(this.nextId++, 1, { ...def.loadout, levels, ...(champ ? { paint: { ...def.loadout.paint, ...champ.paint } } : {}) }, callsign, false, this.physics, sp.pos, sp.heading, bossInfo?.scale ?? (champ ? 1.18 : 1));
      this.archOf.set(m, arch);
      if (cfg?.elite) m.reinforce(1.8);
      if (cfg?.power) m.reinforce(cfg.power);
      if (bossInfo) {
        m.reinforce(bossInfo.structureMult * DIFFICULTY.bossStructure);
        const bc = new BossController(m, bossInfo, this.renderer.scene, (text) => this.pushMessage(text, 'warn'));
        if (this.coopHost) bc.onAiCast = (a, at, seed, tg) => this.opts.online!.net.send({ t: 'ability', id: a, x: r2(at.x), y: r2(at.y), z: r2(at.z), i: m.id, s: seed, tg: tg ? this.slotOf(tg) : -1 });
        bc.hazards = this.hazards;
        this.bosses.push(bc);
      }
      if (this.mission.modifier === 'armoured') m.reinforce(1.25);
      const star = this.mission.stars ? STAR_ENEMY[this.mission.stars] : undefined;
      if (star && !bossInfo) { m.reinforce(star.hp); m.armor *= star.hp; (m.stats as { armor: number }).armor = m.armor; m.outMult *= star.dmg; }
      if (this.opts.expedition && !bossInfo) {
        // the expedition fields many frames at once, so each one is softer than a mission enemy
        m.reinforce(DIFFICULTY.expeditionHealth);
        m.armor *= DIFFICULTY.expeditionHealth;
        (m.stats as { armor: number }).armor = m.armor;
        m.outMult = DIFFICULTY.expeditionDamage * (champ?.dmg ?? 1);
      }
      if (this.swarm && !bossInfo) {
        // swarms field many frames at once: each starts as soft as an expedition enemy, then the wave hardens it
        const sp = this.swarm.spec;
        const hp = DIFFICULTY.expeditionHealth * sp.hp;
        m.reinforce(hp);
        m.armor *= hp;
        (m.stats as { armor: number }).armor = m.armor;
        m.outMult = DIFFICULTY.expeditionDamage * sp.dmg * (champ?.dmg ?? 1);
        // co-op Swarm Rush: two pilots face a little more
        if (this.coop) { m.reinforce(1.1); m.armor *= 1.1; (m.stats as { armor: number }).armor = m.armor; m.outMult *= 1.1; }
      }
      if (this.opts.expedition || this.swarm) {
        // enemies keep pace with your frame (refits, cores, better parts)
        const sc = enemyScale(frameRating(this.player.stats), !!bossInfo);
        if (sc.hp > 1.001) { m.reinforce(sc.hp); m.armor *= sc.hp; (m.stats as { armor: number }).armor = m.armor; }
        m.outMult *= sc.dmg;
        // co-op expedition: two pilots, so every enemy carries 75% more structure and armour
        if (this.opts.expedition && this.coop) { m.reinforce(1.75); m.armor *= 1.75; (m.stats as { armor: number }).armor = m.armor; }
      }
      this.addMech(m);
      m.model.onFootstep = () => audio.play(def.id === 'heavy' ? 'heavyStep' : 'step', m.position, 0.6);
      // expedition enemies keep to their own patch of the route and only notice you up close
      const leash = cfg?.leash;
      const nav = leash ? this.arena.navPoints.filter((p) => p.distanceTo(sp.pos) < leash) : this.arena.navPoints;
      const ai = new AIController(m, { ...def.ai, aimError: def.ai.aimError * DIFFICULTY.aimError, reaction: def.ai.reaction + DIFFICULTY.reactionDelay }, def.id, nav.length ? nav : [sp.pos.clone()], this.arena.half);
      if (leash) { ai.home = sp.pos.clone(); ai.leash = leash * 1.8; ai.aggroRange = cfg?.aggro ?? ai.aggroRange; }
      // big attacks come in turns; later Swarm waves and 4-5 star bounties let a third frame join in. Bosses are exempt.
      ai.tokenCap = bossInfo ? 0 : TOKEN_CAP + ((this.swarm && this.swarm.spec.level >= 2) || (this.mission.stars ?? 0) >= 4 ? 1 : 0);
      ai.squad = this.squad;
      ai.hazards = this.hazards;
      this.ais.push(ai);
      if (bossInfo) { const bc = this.bosses.find((b) => b.mech === m); if (bc) bc.ai = ai; }
      if (late) { this.addMarker(m); this.pushMessage(`Reinforcement inbound: ${m.callsign}`, 'warn'); }
      if (at) this.addMarker(m);
      if (champ) this.markers.get(m.id)?.classList.add('champion');
      return m;
  }

  /** Take a mech out of the world entirely (expedition resets). */
  private removeMech(m: Mech): void {
    const i = this.mechs.indexOf(m);
    if (i >= 0) this.mechs.splice(i, 1);
    for (const a of this.ais) if (a.mech === m) this.squad.forget(a);
    this.ais = this.ais.filter((a) => a.mech !== m);
    const b = this.bosses.find((x) => x.mech === m);
    if (b) { b.dispose(); this.bosses = this.bosses.filter((x) => x !== b); }
    this.markers.get(m.id)?.remove();
    this.markers.delete(m.id);
    this.markerBars.delete(m.id);
    this.archOf.delete(m);
    if (this.player && this.player.lockTarget === m) this.player.lockTarget = null;
    m.model.root.removeFromParent();
    m.dispose(this.physics);
  }

  private makePlayer(pos: THREE.Vector3, heading: number): void {
    const on = this.opts.online;
    const bossId = on && on.mode === 'bossvs' ? on.players.find((p) => p.slot === on.slot)?.boss ?? '' : '';
    this.player = new Mech(0, 0, this.loadout, this.loadout.name || 'Player', true, this.physics, pos, heading, bossId ? pvpScale(bossId) : 1);
    this.addMech(this.player);
    this.player.model.onFootstep = () => {
      const heavy = this.player.stats.totalWeight > 75;
      audio.play(heavy ? 'heavyStep' : 'step', this.player.position, 0.7);
      if (heavy) this.effects.addShake(0.08);
    };
    // the pilot's own weapons kick the view (visual only: the aim ray ignores the punch)
    this.player.onShot = (def) => {
      const k = RECOIL_KICK[def.category] ?? 0;
      if (k > 0 && this.rig) this.rig.kick(k * (0.85 + Math.random() * 0.3), (Math.random() - 0.5) * k * 0.35);
    };
    this.player.onStagger = () => {
      audio.play('stagger', undefined, 0.8);
      this.effects.addShake(0.45);
      this.pushMessage('Staggered', 'warn');
    };
  }

  private respawnPlayer(pos: THREE.Vector3, heading: number): void {
    const old = this.player;
    const i = this.mechs.indexOf(old);
    if (i >= 0) this.mechs.splice(i, 1);
    old.model.root.removeFromParent();
    old.dispose(this.physics);
    this.makePlayer(pos, heading);
    for (const m of this.mechs) if (m.lockTarget === old) m.lockTarget = null;
    for (const a of this.ais) if (a.target === old) a.target = null;
    this.playerCtl.lockOn = false;
  }

  private expeditionHost(): ExpeditionHost {
    const self = this;
    return {
      get scene() { return self.renderer.scene; },
      get input() { return self.input; },
      player: () => self.player,
      spawn: (arch, pos, heading, o) => self.spawnEnemy(arch, 0, false, { pos, heading }, o),
      remove: (m) => self.removeMech(m),
      pilots: () => [self.player.position, ...[...self.remotes.values()].filter((r) => r.mech.alive).map((r) => r.mech.position)],
      respawnPlayer: (pos, heading) => self.respawnPlayer(pos, heading),
      setBossEngaged: (m, on) => { const b = self.bosses.find((x) => x.mech === m); if (b) b.engaged = on; m.bossShield = !on; },
      message: (t, k) => self.pushMessage(t, k),
      explosion: (pos, size) => self.effects.explosion(pos, size),
      setMenuPause: (on) => self.setMenuPause(on),
      playScene: (def) => self.playScene(def),
      get camera() { return self.renderer.camera; },
    };
  }

  private addMech(m: Mech): void {
    // expedition: invisible walls keep every frame inside the world, even over the cliffs with jump jets
    if (this.mission.expedition) m.confine = (x, z) => worldWalkable(x, z, 0);
    if (!m.isPlayer) m.onStagger = (t) => {
      audio.play('stagger', t.center, 0.9);
      if (t.lastAttacker === this.player) this.floatText('STAGGER', t.center, 'dmg-number tag');
    };
    this.mechs.push(m);
    this.renderer.scene.add(m.model.root);
  }

  requestLock(): void {
    audio.resume();
    this.input.requestLock();
  }

  /* ───────── cutscenes ───────── */
  scene: ScenePlayer | null = null;
  playScene(def: SceneDef): void {
    if (this.scene) this.endScene();
    this.scene = new ScenePlayer(def);
    this.rig?.resetFov();
    this.input.releaseVirtual();
    this.overlay?.classList.add('hidden');
    this.publishHud(true);
  }
  /** Next subtitle line (also used by clicks and taps on the cutscene). */
  advanceScene(): void { this.scene?.next(); }
  endScene(): void {
    const s = this.scene;
    if (!s) return;
    this.scene = null;
    this.overlay?.classList.remove('hidden');
    s.def.onEnd?.();
    this.publishHud(true);
  }

  /** Expedition menus (map, beacon) freeze the world without the pause screen. */
  menuOpen = false;
  setMenuPause(on: boolean): void {
    this.menuOpen = on;
    this.paused = on;
    if (on) { this.input.releaseVirtual(); this.input.exitLock(); }
    this.publishHud(true);
  }

  setPaused(p: boolean): void {
    this.paused = p;
    if (p) { this.input.releaseVirtual(); this.input.exitLock(); }
    this.publishHud(true);
  }

  restartRequested = false;

  /* ───────── overlay (per-frame DOM elements) ───────── */

  private buildOverlay(): void {
    const o = document.createElement('div');
    o.className = 'world-overlay';
    this.container.appendChild(o);
    this.overlay = o;
    this.bracket = document.createElement('div');
    this.bracket.className = 'target-bracket';
    this.bracket.innerHTML = '<span class="tl"></span><span class="tr"></span><span class="bl"></span><span class="br"></span><div class="lock-ring"></div><div class="bracket-label"></div>';
    o.appendChild(this.bracket);
    this.hitmarker = document.createElement('div');
    this.hitmarker.className = 'hitmarker';
    o.appendChild(this.hitmarker);
    this.torsoMark = document.createElement('div');
    this.torsoMark.className = 'torso-mark';
    o.appendChild(this.torsoMark);
    for (const m of this.mechs) if (m.team !== 0) this.addMarker(m);
  }

  /** Health bar and marker over an enemy. Also used for reinforcements that arrive mid-battle. */
  private addMarker(m: Mech): void {
    if (!this.overlay || this.markers.has(m.id)) return;
    const el = document.createElement('div');
    el.className = 'enemy-marker';
    el.style.display = 'none';
    el.innerHTML = '<div class="em-diamond"></div><div class="em-bar"><div class="em-armor"></div><div class="em-struct"></div></div>';
    this.overlay.appendChild(el);
    this.markers.set(m.id, el);
    this.markerBars.set(m.id, { armor: el.querySelector('.em-armor') as HTMLDivElement, struct: el.querySelector('.em-struct') as HTMLDivElement, targeted: false, shown: false });
  }

  private projV = new THREE.Vector3();
  private projTop = new THREE.Vector3();
  private projOut = { x: 0, y: 0, behind: false };
  private project(p: THREE.Vector3, out: { x: number; y: number; behind: boolean }) {
    const v = this.projV.copy(p).project(this.renderer.camera);
    const w = this.container.clientWidth, h = this.container.clientHeight;
    out.x = (v.x * 0.5 + 0.5) * w;
    out.y = (-v.y * 0.5 + 0.5) * h;
    out.behind = v.z > 1;
    return out;
  }

  private updateOverlay(dt: number): void {
    const pr = this.projOut;
    const cam = this.renderer.camera;
    // enemy markers
    for (const m of this.mechs) {
      const el = this.markers.get(m.id);
      const bars = this.markerBars.get(m.id);
      if (!el || !bars) continue;
      const hide = () => { if (bars.shown) { el.style.display = 'none'; bars.shown = false; } };
      if (!m.alive) { hide(); continue; }
      const top = this.projTop.copy(m.position).setY(m.position.y + m.model.height + 1.2);
      this.project(top, pr);
      const d = m.position.distanceTo(this.player.position);
      if (pr.behind || d > this.player.stats.sensorRange || (this.exp && d > 70 && m.lockTarget !== this.player && this.player.lockTarget !== m)) { hide(); continue; }
      if (!bars.shown) { el.style.display = 'block'; bars.shown = true; }
      el.style.transform = `translate(${pr.x}px, ${pr.y}px)`;
      bars.armor.style.width = `${(m.armor / m.stats.armor) * 100}%`;
      bars.struct.style.width = `${m.healthFraction * 100}%`;
      const tg = this.player.lockTarget === m;
      if (tg !== bars.targeted) { el.classList.toggle('targeted', tg); bars.targeted = tg; }
    }
    // torso aim marker: while the torso is still swinging round to the crosshair, show where the guns really point.
    // Past the 0.5 rad firing cone the shots are clamped to it, so the crosshair dims to say "not yet".
    const p = this.player;
    let off = 0;
    if (p.alive && !this.spectate && !this.scene) off = wrapA(Math.atan2(p.aimPoint.x - p.position.x, p.aimPoint.z - p.position.z) - p.torsoYaw);
    if (Math.abs(off) > 0.06) {
      const reach = Math.max(12, Math.hypot(p.aimPoint.x - p.position.x, p.aimPoint.z - p.position.z));
      _ov.set(p.position.x + Math.sin(p.torsoYaw) * reach, p.aimPoint.y, p.position.z + Math.cos(p.torsoYaw) * reach);
      this.project(_ov, pr);
      this.torsoMark.style.display = pr.behind ? 'none' : 'block';
      this.torsoMark.style.transform = `translate(${pr.x}px, ${pr.y}px)`;
    } else this.torsoMark.style.display = 'none';
    const clamped = Math.abs(off) > 0.5;
    if (clamped !== this.aimClamped) { this.aimClamped = clamped; this.container.classList.toggle('aim-clamped', clamped); this.torsoMark.classList.toggle('clamped', clamped); }
    // target bracket
    const t = this.player.lockTarget;
    if (t && t.alive) {
      const c = t.center;
      this.project(c, pr);
      const dist = c.distanceTo(cam.position);
      const size = THREE.MathUtils.clamp((t.model.height * 900) / Math.max(1, dist) / Math.tan((cam.fov * Math.PI) / 360) / 10, 36, 360);
      if (!pr.behind) {
        this.bracket.style.display = 'block';
        this.bracket.style.transform = `translate(${pr.x - size / 2}px, ${pr.y - size / 2}px)`;
        this.bracket.style.width = this.bracket.style.height = `${size}px`;
        const lock = this.player.lockProgress / this.player.stats.lockTime;
        this.bracket.classList.toggle('locked', lock >= 1);
        (this.bracket.querySelector('.lock-ring') as HTMLDivElement).style.setProperty('--lock', `${Math.min(1, lock) * 360}deg`);
        (this.bracket.querySelector('.bracket-label') as HTMLDivElement).textContent = `${t.callsign} · ${Math.round(t.position.distanceTo(this.player.position))}m${lock >= 1 ? ' · LOCK' : ''}`;
      } else this.bracket.style.display = 'none';
    } else this.bracket.style.display = 'none';

    // floating damage numbers
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      f.pos.y += dt * 3;
      this.project(f.pos, pr);
      f.el.style.transform = `translate(${pr.x}px, ${pr.y}px)`;
      f.el.style.opacity = String(Math.max(0, 1 - f.t / 1.1));
      if (f.t > 1.1 || pr.behind) { f.el.remove(); this.floats.splice(i, 1); }
    }
    // incoming damage direction indicators (rotate with the camera)
    for (let i = this.indicators.length - 1; i >= 0; i--) {
      const h = this.indicators[i];
      h.t += dt;
      const a = Math.atan2(h.from.x - this.player.position.x, h.from.z - this.player.position.z);
      const rel = a - this.rig.yaw;
      h.el.style.transform = `translate(-50%, -50%) rotate(${-rel}rad)`;
      h.el.style.opacity = String(Math.max(0, 1 - h.t / 1.4));
      if (h.t > 1.4) { h.el.remove(); this.indicators.splice(i, 1); }
    }
  }

  /* ───────── combat events ───────── */

  private lastHurtSfx = 0;

  private floatText(text: string, at: THREE.Vector3, cls: string): void {
    if (!this.overlay) return;
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    this.overlay.appendChild(el);
    this.floats.push({ el, pos: at.clone().add(new THREE.Vector3(0, 1.5, 0)), t: 0 });
    // never let a long fight pile up DOM nodes
    while (this.floats.length > 40) this.floats.shift()?.el.remove();
  }

  private flashHitmarker(kind: '' | 'hull' | 'kill'): void {
    const h = this.hitmarker;
    h.classList.remove('show', 'hull', 'kill');
    void h.offsetWidth;
    h.classList.add('show');
    if (kind) h.classList.add(kind);
  }

  private onDamage(target: Mech, amount: number, attacker: Mech | null, point: THREE.Vector3, flags = 0): void {
    const hull = (flags & DMG_HULL) !== 0, breach = (flags & DMG_BREACH) !== 0, lethal = (flags & DMG_LETHAL) !== 0;
    if (attacker === this.player && target !== this.player) {
      // damage number: white on armour, orange once it reaches the hull
      const el = document.createElement('div');
      el.className = 'dmg-number' + (amount >= 60 ? ' big' : '') + (hull ? ' hull' : '');
      el.textContent = String(Math.round(amount));
      this.overlay.appendChild(el);
      this.floats.push({ el, pos: point.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 1, 0)), t: 0 });
      while (this.floats.length > 40) this.floats.shift()?.el.remove();
      this.flashHitmarker(lethal ? 'kill' : hull ? 'hull' : '');
      audio.play(lethal ? 'hitKill' : hull ? 'hitHull' : 'hitmarker');
      if (breach && !lethal) {
        audio.play('armorBreak', point, 0.9);
        this.effects.sparks(point, _ov.set(0, 1, 0), 24, '#ffe2a0', 16);
        this.floatText('ARMOUR BREACHED', target.center, 'dmg-number tag breach');
      }
      if (!this.player.lockTarget) this.player.lockTarget = target;
    }
    if (target === this.player) {
      this.damageTaken += amount;
      const s = this.player.stats;
      const k = Math.min(1, amount / Math.max(1, (s.structure + s.armor) * 0.06));
      this.effects.addShake(Math.min(0.5, amount / 120));
      if (attacker && attacker !== this.player) {
        const el = document.createElement('div');
        el.className = 'hit-indicator' + (hull ? ' hull' : '');
        this.overlay.appendChild(el);
        this.indicators.push({ el, from: attacker.position.clone(), t: 0 });
        // the view flinches away from where the blow came from
        const rel = wrapA(Math.atan2(attacker.position.x - this.player.position.x, attacker.position.z - this.player.position.z) - this.rig.yaw);
        this.rig.kick(0.25 + 0.55 * k, Math.sin(rel) * -0.6 * k);
      }
      // what got hit, by ear: a ringing plate while armour holds, a deep hull thump once it's gone
      const now = this.time;
      if (now - this.lastHurtSfx > 0.09 || k > 0.5) {
        this.lastHurtSfx = now;
        audio.play(hull ? 'hullHit' : 'armorHit', undefined, 0.45 + 0.55 * k);
      }
      if (breach) {
        audio.play('armorBreak', undefined, 1);
        this.pushMessage('Armour breached: structure exposed', 'warn');
      }
      const flash = this.container.querySelector('.damage-vignette') as HTMLDivElement | null;
      if (flash) {
        flash.classList.remove('hit');
        void flash.offsetWidth;
        flash.classList.add('hit');
      }
    }
  }

  private onDestroyed(target: Mech, attacker: Mech | null): void {
    if (this.coop && this.mission.expedition) { if (this.coopExpDestroyed(target, attacker)) return; }
    if (this.exp) {
      if (target === this.player) { this.pushMessage('FRAME LOST', 'warn'); this.exp.onPlayerDeath(); return; }
      this.pushMessage(`${target.callsign} destroyed`, 'kill');
      if (this.player.lockTarget === target) this.player.lockTarget = null;
      this.exp.onKill(target);
      return;
    }
    if (this.swarm) { this.swarmDestroyed(target, attacker); return; }
    if (this.opts.online) { this.onlineDestroyed(target, attacker); return; }
    if (target === this.player) {
      this.pushMessage('CRITICAL: Frame destroyed', 'warn');
      this.endBattle(false);
      return;
    }
    this.pushMessage(`${target.callsign} destroyed${attacker === this.player ? ' — confirmed kill' : ''}`, 'kill');
    if (this.player.lockTarget === target) this.player.lockTarget = null;
    const left = this.mechs.filter((m) => m.team === 1 && m.alive).length + this.reserve.length;
    if (this.reserve.length) this.reserveTimer = 6;
    if (left === 0) this.endBattle(true);
    else this.pushMessage(`${left} hostile${left > 1 ? 's' : ''} remaining`, 'info');
  }

  private endBattle(victory: boolean): void {
    if (this.phase === 'victory' || this.phase === 'defeat') return;
    this.phase = victory ? 'victory' : 'defeat';
    this.endTimer = 3.2;
    this.timeScale = 0.35;
    this.pushMessage(victory ? 'AREA SECURED' : 'MISSION FAILED', victory ? 'good' : 'warn');
  }

  private computeResult(victory: boolean): BattleResult {
    const p = this.player;
    const breakdown: { label: string; amount: number }[] = [];
    if (this.exp) {
      const credits = 0;
      return { victory, killed: [], kills: p.kills, damageDealt: Math.round(p.damageDealt), damageTaken: 0, time: this.time, credits, breakdown };
    }
    if (this.opts.online && MODES[this.opts.online.mode].pvp) {
      return { victory, killed: [], kills: p.kills, damageDealt: Math.round(p.damageDealt), damageTaken: Math.round(this.damageTaken), time: this.time, credits: 0, breakdown, online: this.outcome ?? { victory, place: victory ? 1 : 2, winners: [] } };
    }
    if (this.swarm) {
      const S = this.swarm;
      const reached = S.state === 'break' ? S.wave : S.wave - 1;
      const credits = 0;
      return { victory, killed: [], kills: S.kills, damageDealt: Math.round(p.damageDealt), damageTaken: Math.round(this.damageTaken), time: this.time, credits, breakdown, swarm: { wave: reached, mats: { ...S.mats } } };
    }
    if (victory) breakdown.push({ label: 'Mission contract', amount: this.mission.reward });
    const killValue = this.mechs
      .filter((m) => m.team === 1 && !m.alive)
      .reduce((a, m) => a + Math.round(600 * (ARCHETYPES[this.archOf.get(m) ?? 'scout']?.threat ?? 1)), 0);
    if (killValue) breakdown.push({ label: `Confirmed kills (${p.kills})`, amount: victory ? killValue : Math.round(killValue * 0.5) });
    breakdown.push({ label: 'Damage dealt bonus', amount: Math.round(p.damageDealt * (victory ? 0.5 : 0.3)) });
    if (victory) breakdown.push({ label: 'Frame integrity bonus', amount: Math.round(1500 * p.healthFraction) });
    if (victory && this.time < 120) breakdown.push({ label: 'Rapid response bonus', amount: Math.round((120 - this.time) * 15) });
    const credits = breakdown.reduce((a, b) => a + b.amount, 0);
    const killed = this.mechs.filter((m) => m.team === 1 && !m.alive).map((m) => this.archOf.get(m)).filter((a): a is ArchetypeId => !!a);
    return { victory, killed, kills: p.kills, damageDealt: Math.round(p.damageDealt), damageTaken: Math.round(this.damageTaken), time: this.time, credits, breakdown };
  }

  private sendState(live: boolean): void {
    const p = this.player;
    const net = this.opts.online!.net;
    const cmd = this.playerCtl.cmd;
    net.send({
      t: 's',
      p: [p.position.x, p.position.y, p.position.z],
      v: [p.velocity.x, p.velocity.y, p.velocity.z],
      h: p.heading,
      a: [p.aimPoint.x, p.aimPoint.y, p.aimPoint.z],
      b: p.boosting,
      g: !p.airborne,
      f1: live && !!cmd?.firePrimary,
      f2: live && !!cmd?.fireSecondary,
      r: this.reloadPending,
      lk: p.lockTarget && p.lockProgress >= p.stats.lockTime ? this.slotOf(p.lockTarget) : -1,
      hp: p.structure,
      ar: p.armor,
      en: p.energy,
    });
    this.reloadPending = false;
  }

  private slotOf(m: Mech): number {
    if (m === this.player) return this.opts.online?.slot ?? -1;
    for (const r of this.remotes.values()) if (r.mech === m) return r.slot;
    return -1;
  }

  private mechOfSlot(slot: number): Mech | null {
    if (slot === this.opts.online?.slot) return this.player;
    return this.remotes.get(slot)?.mech ?? null;
  }

  private onNet(m: Envelope): void {
    const r = this.remotes.get(m.from);
    switch (m.t) {
      case 's': {
        if (!r || r.dead) return;
        const op = r.mech;
        op.netPos.set(m.p[0], m.p[1], m.p[2]);
        op.netAge = 0;
        op.velocity.set(m.v[0], m.v[1], m.v[2]);
        op.netHeading = m.h;
        op.netGrounded = m.g;
        r.cmd.aimPoint.set(m.a[0], m.a[1], m.a[2]);
        r.cmd.firePrimary = m.f1;
        r.cmd.fireSecondary = m.f2;
        r.cmd.reload = r.cmd.reload || m.r;
        r.cmd.boost = m.b;
        if (m.b) r.cmd.move.set(m.v[0], m.v[2]).normalize(); else r.cmd.move.set(0, 0);
        const lt = typeof m.lk === 'number' && m.lk >= 0 ? this.mechOfSlot(m.lk) : null;
        op.lockTarget = lt;
        op.lockProgress = lt ? op.stats.lockTime : 0;
        op.structure = Math.max(1, m.hp);
        op.armor = m.ar;
        op.energy = m.en;
        break;
      }
      case 'engaged':
        if (r) r.engaged = true;
        break;
      case 'en':
        if (this.coopGuest) this.coopGuestApply(m.list, m.left ?? 0);
        break;
      case 'ev':
        if (this.coop) this.coopEvent(m.e, (m.d ?? {}) as Record<string, unknown>, m.from);
        break;
      case 'hit': {
        if (!this.coopHost) break;
        const t = this.mechs.find((x) => x.id === m.i && x.team === 1 && x.alive && !x.remote);
        if (t) t.applyDamage(m.amt, r?.mech ?? null, t.center.clone(), this.ctx, true);
        break;
      }
      case 'ability': {
        if (typeof m.i === 'number') {
          const npc = this.npcs.get(m.i);
          const bc = npc && this.bosses.find((b) => b.mech === npc);
          if (bc && npc.alive) {
            if (typeof m.s === 'number') bc.replay(m.id as BossAbility, new THREE.Vector3(m.x, m.y, m.z), this.ctx, m.s, typeof m.tg === 'number' && m.tg >= 0 ? this.mechOfSlot(m.tg) : null);
            else bc.cast(m.id as BossAbility, new THREE.Vector3(m.x, m.y, m.z), this.ctx, true);
          }
          break;
        }
        const c = r && this.pvpBoss.get(r.mech);
        if (c && r.mech.alive) {
          c.cast(m.id as BossAbility, new THREE.Vector3(m.x, m.y, m.z), this.ctx, true);
          this.pushMessage(`${r.name}: ${ABILITY_NAMES[m.id as BossAbility] ?? m.id}!`, 'warn');
        }
        break;
      }
      case 'dead':
        if (!r || r.dead) return;
        r.dead = true;
        this.deathOrder.push(r.slot);
        r.mech.forceDestroy(this.ctx, this.mechOfSlot(m.by));
        break;
      case 'bye':
        if (!r || r.dead) return;
        if (this.phase !== 'victory' && this.phase !== 'defeat') this.pushMessage(`${r.name} disconnected.`, 'warn');
        r.dead = true;
        r.gone = true;
        this.deathOrder.push(r.slot);
        r.mech.forceDestroy(this.ctx, null);
        break;
      default:
        break;
    }
  }

  /** Online PvP: a frame went down here (ours, or a puppet reported dead by its owner). */
  private onlineDestroyed(target: Mech, attacker: Mech | null): void {
    const online = this.opts.online!;
    if (this.player.lockTarget === target) this.player.lockTarget = null;
    if (target === this.player) {
      if (this.selfDead) return;
      this.selfDead = true;
      this.deathOrder.push(online.slot);
      online.net.send({ t: 'dead', by: attacker ? this.slotOf(attacker) : -1 });
      this.pushMessage('Frame destroyed', 'warn');
    } else {
      const r = [...this.remotes.values()].find((x) => x.mech === target);
      if (r && !r.dead) { r.dead = true; this.deathOrder.push(r.slot); }
      const by = attacker === this.player ? 'you' : attacker ? attacker.callsign : null;
      this.pushMessage(`${target.callsign} destroyed${by ? ` by ${by}` : ''}`, 'kill');
    }
    this.checkOutcome();
  }

  /** Decide the match once one pilot (or one team) is left. Every machine reaches the same answer. */
  private checkOutcome(): void {
    if (this.outcome) return;
    const online = this.opts.online!;
    const mode = MODES[online.mode];
    const me = online.players.find((p) => p.slot === online.slot)!;
    const alive = online.players.filter((p) => (p.slot === online.slot ? !this.selfDead : !this.remotes.get(p.slot)?.dead));
    const n = online.players.length;
    if (mode.teams) {
      const teams = new Set(alive.map((p) => p.team));
      if (teams.size > 1) { if (this.selfDead) this.startSpectating(); return; }
      const win = alive[0]?.team ?? -1;
      const winners = online.players.filter((p) => p.team === win).map((p) => p.name);
      this.outcome = { victory: win === me.team, place: win === me.team ? 1 : 2, winners };
    } else {
      if (alive.length > 1) {
        if (this.selfDead) {
          // knocked out of a free-for-all: your place is fixed now
          this.outcome = { victory: false, place: n - this.deathOrder.indexOf(online.slot), winners: [] };
          this.endBattle(false);
        }
        return;
      }
      const winner = alive[0];
      this.outcome = {
        victory: !!winner && winner.slot === online.slot,
        place: winner && winner.slot === online.slot ? 1 : n - this.deathOrder.indexOf(online.slot),
        winners: winner ? [winner.name] : [],
      };
    }
    this.pushMessage(this.outcome.victory ? (mode.teams ? 'YOUR TEAM WINS' : 'VICTORY') : mode.teams ? 'YOUR TEAM LOST' : 'DEFEATED', this.outcome.victory ? 'good' : 'warn');
    this.endBattle(this.outcome.victory);
  }

  /** Boss vs Boss: pilot-driven boss controllers, one per frame. */
  private pvpBoss = new Map<Mech, BossController>();

  private makePvpBoss(m: Mech, bossId: string): void {
    tunePvpBoss(m);
    const c = new BossController(m, pvpInfo(bossId), this.renderer.scene, (text) => this.pushMessage(text, 'info'));
    PVP_MANUAL.add(c);
    this.pvpBoss.set(m, c);
  }

  /** Keys 1 to 3 fire the pilot's boss abilities at the aim point. */
  private pvpBossStep(dt: number, live: boolean): void {
    for (const c of this.pvpBoss.values()) c.update(live ? dt : 0, this.ctx, null, false);
    const mine = this.pvpBoss.get(this.player);
    if (!mine || !live || !this.player.alive) return;
    mine.kit.forEach((a, i) => {
      if (!this.input.wasPressed(`Digit${i + 1}`)) return;
      const aim = this.player.aimPoint.clone();
      if (mine.cast(a, aim, this.ctx)) this.opts.online?.net.send({ t: 'ability', id: a, x: aim.x, y: aim.y, z: aim.z });
      else this.pushMessage(`${ABILITY_NAMES[a]} is cooling down (${Math.ceil(mine.cooldown(a))} s)`, 'info');
    });
  }

  /** Out of a team match while your teammate fights on: the camera follows them. */
  private startSpectating(): void {
    if (this.spectate?.alive) return;
    const mate = [...this.remotes.values()].find((r) => r.ally && !r.dead);
    this.spectate = mate?.mech ?? null;
    if (mate) this.pushMessage(`Spectating ${mate.name}`, 'info');
  }

  private pushMessage(text: string, kind: HudMessage['kind']): void {
    this.messages.push({ id: ++this.msgId, text, kind, t: this.time });
    if (this.messages.length > 6) this.messages.shift();
  }

  /* ───────── automatic resolution scaling ───────── */

  private lowFps = 0;
  private highFps = 0;
  /** Every half second: drop render resolution while the frame rate is low, raise it back when there is headroom. */
  private autoResolution(): void {
    if (!this.renderer || document.hidden || (this.paused && !this.opts.online)) return;
    const r = this.renderer;
    if (this.fps < 50) { this.lowFps++; this.highFps = 0; } else if (this.fps >= 58) { this.highFps++; this.lowFps = 0; } else { this.lowFps = this.highFps = 0; }
    if (this.lowFps >= 2 && r.resolutionScale > 0.5) { r.setResolutionScale(r.resolutionScale - 0.1); this.lowFps = 0; }
    else if (this.highFps >= 8 && r.resolutionScale < 1) { r.setResolutionScale(r.resolutionScale + 0.05); this.highFps = 0; }
  }

  /* ───────── main loop ───────── */

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const realDt = (now - this.last) / 1000;
    let dt = Math.min(0.05, realDt);
    this.last = now;
    this.frames++;
    this.fpsT += realDt;
    if (this.fpsT >= 0.5) { this.fps = Math.round(this.frames / this.fpsT); this.frames = 0; this.fpsT = 0; this.autoResolution(); }

    if (this.scene && this.started && !this.paused) {
      // cutscene: the world holds still while the camera plays its shots
      this.scene.update(dt, this.input);
      if (this.scene.done) this.endScene();
      else this.scene.applyCamera(this.renderer.camera);
      this.publishHud(false);
    } else if (!this.paused || (this.opts.online && this.started)) {
      if (this.phase === 'victory' || this.phase === 'defeat') {
        this.endTimer -= dt;
        this.timeScale = Math.min(1, this.timeScale + dt * 0.25);
        if (this.endTimer <= 0 && !this.resultSent) {
          this.resultSent = true;
          this.input.exitLock();
          this.onEnd(this.computeResult(this.phase === 'victory'));
        }
      }
      dt *= this.timeScale;
      this.step(dt);
    } else if (!this.started) {
      this.rig.update(dt, this.player, this.physics, 0);
      this.publishHud(false);
    } else if (this.menuOpen) {
      // resting at a beacon: keep building the frames that come back, while the world holds still
      this.exp?.pump();
    }
    this.renderer.updateSun(this.arena?.sun);
    if ((this.skyEnvT -= 1) <= 0) { this.skyEnvT = 30; this.renderer.updateSkyEnvironment((this.scene3?.fog as THREE.Fog | null)?.color ?? '#3a3530'); }
    this.renderer.render();
    this.input.endFrame();
  };
  private skyEnvT = 0;
  private get scene3(): THREE.Scene | undefined { return this.renderer?.scene; }

  private step(dt: number): void {
    const ctx = this.ctx;
    if (this.phase === 'intro' && this.opts.online && [...this.remotes.values()].some((r) => !r.engaged && !r.dead)) {
      // every pilot must click in before the countdown runs
      if (!this.waitingMsgShown) { this.waitingMsgShown = true; this.pushMessage('Waiting for the other pilots to engage…', 'info'); }
      this.countdown = 3;
    } else if (this.phase === 'intro') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'fighting';
        this.pushMessage('Weapons free', 'good');
      }
    }
    if (this.phase === 'fighting') this.time += dt;
    if (this.phase === 'fighting' && this.reserveTimer > 0) {
      this.reserveTimer -= dt;
      if (this.reserveTimer <= 0) {
        this.reserve.shift()?.();
        const alive = this.mechs.filter((m) => m.team === 1 && m.alive).length;
        if (this.reserve.length && alive < (this.swarm ? this.swarm.spec.maxActive : this.mission.maxActive ?? 99)) this.reserveTimer = this.swarm ? 1.5 : 6;
      }
    }
    const combatLive = this.phase === 'fighting';
    if (this.swarm && combatLive) this.swarmUpdate(dt);

    // player
    const enemies = this.mechs.filter((m) => m.team === 1);
    if (this.player.alive) {
      const cmd = this.playerCtl.update(this.player, enemies);
      if (cmd.reload) this.reloadPending = true;
      if (!combatLive) { cmd.firePrimary = cmd.fireSecondary = false; }
      if (this.phase === 'victory' || this.phase === 'defeat') cmd.move.set(0, 0);
      this.player.update(dt, cmd, ctx);
    } else {
      this.playerCtl.update(this.player, enemies);
    }

    // online: drive the other pilots' puppets and stream our own state
    if (this.pvpBoss.size) this.pvpBossStep(dt, combatLive);
    if (this.coopHost) this.coopHostTick(dt);
    if (this.coopGuest) this.coopGuestStep(dt, combatLive);
    if (this.coop && this.mission.expedition) this.coopExpStep(dt, combatLive);
    if (this.opts.online) {
      for (const r of this.remotes.values()) {
        if (!r.mech.alive || r.gone) continue;
        if (!combatLive) { r.cmd.firePrimary = r.cmd.fireSecondary = false; }
        r.mech.update(dt, r.cmd, ctx);
        r.cmd.reload = false;
      }
      this.sendT -= dt;
      if (this.sendT <= 0 && this.player.alive) {
        this.sendT = 0.05;
        this.sendState(combatLive);
      }
    }

    this.exp?.update(dt, combatLive);
    // soundtrack: each region has its own theme, bosses their own track; combat brings in the drums
    if (this.exp) {
      audio.musicTrack(this.exp.musicTrack());
      audio.musicCombat(this.exp.musicCombat());
    } else if (this.coopGuest && this.mission.expedition) {
      audio.musicTrack(regionAt(this.player.position.x, this.player.position.z).region.id);
      audio.musicCombat([...this.npcs.values()].some((m) => m.alive && m.position.distanceTo(this.player.position) < 90));
    } else if (this.swarm) {
      audio.musicTrack(this.swarm.spec.elite && this.swarm.state === 'fight' ? 'boss:swarm' : 'swarm');
      audio.musicCombat(this.swarm.state === 'fight');
    } else {
      audio.musicTrack(this.opts.online?.mode === 'bossvs' ? 'boss:anvil' : 'arena');
      audio.musicCombat(true);
    }

    // boss special attacks
    for (const b of this.bosses) {
      if (!b.engaged) continue;
      const ai = this.ais.find((a) => a.mech === b.mech);
      b.update(combatLive ? dt : 0, ctx, combatLive ? (ai?.target ?? null) : null, !!ai?.canSee);
    }

    // AI: the squad blackboard first (shared sightings, slots, the pilot's habits), then every frame
    if (combatLive) this.squad.update(dt, this.ctx.time);
    for (const ai of this.ais) {
      if (!ai.mech.alive) continue;
      if (this.exp) {
        // a frame you shot never sleeps, however far away it is
        const nearGuest = !!this.coop && !this.exp.isBoss(ai.mech) && [...this.remotes.values()].some((r) => r.mech.alive && r.mech.position.distanceTo(ai.mech.position) < 150);
        const sleep = this.exp.dormant(ai.mech) && !nearGuest && (this.exp.isBoss(ai.mech) || this.ctx.time - ai.mech.lastDamageTime > PROVOKE_TIME);
        ai.mech.model.root.visible = !sleep || ai.mech.position.distanceTo(this.player.position) < 280;
        if (sleep) continue;
      }
      if (combatLive) {
        const cmd = ai.update(dt, ctx);
        ai.mech.update(dt, cmd, ctx);
      } else {
        const cmd = ai.cmd;
        ai.cancelTells();
        cmd.move.set(0, 0);
        cmd.firePrimary = cmd.fireSecondary = cmd.jump = false;
        cmd.aimPoint.copy(this.player.center);
        ai.mech.update(dt, cmd, ctx);
      }
    }

    this.projectiles.update(dt);
    this.tells.update(dt, this.renderer.camera.position, this.mechs, this.projectiles, this.physics, this.player);
    this.hazards.update(combatLive ? dt : 0, ctx);
    this.roleFx.update(dt, this.mechs);
    this.physics.step(dt);
    this.rig.update(dt, this.spectate?.alive ? this.spectate : this.player, this.physics, this.effects.shake);
    this.effects.listener.copy(this.renderer.camera.position);
    this.effects.update(dt, this.renderer.camera, this.container.clientHeight);
    this.arena.update(dt, this.player.position, this.effects);
    audio.setListener(this.renderer.camera.position, this.rig.getRight(new THREE.Vector3()));
    audio.setBoost(this.player.alive && this.player.boosting ? 1 : 0);
    this.updateOverlay(dt);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1 / 15;
      this.publishHud(false);
    }
  }

  publishHud(_force: boolean): void {
    const p = this.player;
    if (!p) return;
    const t = p.lockTarget && p.lockTarget.alive ? p.lockTarget : null;
    const tDist = t ? t.position.distanceTo(p.position) : 0;
    const aiOf = (m: Mech) => this.ais.find((a) => a.mech === m);
    this.hud.set({
      phase: this.phase,
      countdown: Math.max(0, Math.ceil(this.countdown)),
      paused: this.paused && this.started && !this.menuOpen,
      started: this.started,
      locked: this.input.locked,
      mechName: this.loadout.name,
      structure: p.structure,
      structureMax: p.stats.structure,
      armor: p.armor,
      armorMax: p.stats.armor,
      energy: p.energy,
      energyMax: p.stats.energyCapacity,
      heat: p.heat,
      heatMax: p.stats.heatCapacity,
      overheated: p.overheated,
      boosting: p.boosting,
      speed: p.horizontalSpeed * 3.6,
      mobility: p.stats.mobility,
      airborne: p.airborne,
      weapons: p.weapons.states.map((w) => ({
        slot: w.slot,
        name: w.def.name,
        category: w.def.category,
        ammo: w.ammo,
        magazine: w.def.magazine,
        reloading: w.reloading,
        readiness: w.readiness,
        group: fireGroup(this.loadout, w.slot) === 'primary' ? 'LMB' : 'RMB',
        level: this.loadout.levels?.[w.def.id] ?? 0,
        mods: [this.loadout.tuning?.[w.slot]?.barrel, this.loadout.tuning?.[w.slot]?.core, this.loadout.tuning?.[w.slot]?.cooling].filter(Boolean).length,
        heat: w.def.heat,
        energy: w.def.energy,
        range: w.def.range,
        inRange: this.rig.aimDistance <= w.def.range,
      })),
      babyMode: this.playerCtl.babyMode,
      keyFire: this.playerCtl.keyFire,
      lockOn: this.playerCtl.lockOn && !!t,
      boss: (() => {
        const b = this.bosses.find((x) => x.mech.alive && x.engaged);
        if (!b) return null;
        const m = b.mech;
        return { name: m.callsign, title: b.info.title, structure: m.structure, structureMax: m.stats.structure, armor: m.armor, armorMax: m.stats.armor, shielded: b.shielded, exposed: m.exposed, phase: b.phase, phases: (b.info.phases?.length ?? 0) + 1, marks: b.info.phases?.map((q) => q.at) };
      })(),
      target: t
        ? {
            name: t.callsign,
            // the label and its combat role (data/roles.ts), so a pilot learns what each frame will do
            archetype: (() => { const id = this.archOf.get(t) ?? 'scout'; const r = ROLE_OF[id]; const l = ARCHETYPES[id]?.label ?? ''; return r && r !== 'boss' && ROLE_LABEL[r] !== l ? `${l} · ${ROLE_LABEL[r]}` : l; })(),
            structure: t.structure,
            structureMax: t.stats.structure,
            armor: t.armor,
            armorMax: t.stats.armor,
            distance: tDist,
            lockProgress: Math.min(1, p.lockProgress / p.stats.lockTime),
            ai: aiOf(t)?.state ?? '',
          }
        : null,
      enemiesLeft: this.mechs.filter((m) => m.team === 1 && m.alive).length + this.reserve.length,
      enemiesTotal: this.mechs.filter((m) => m.team === 1).length + this.reserve.length,
      missionName: this.mission.name,
      time: this.time,
      messages: this.messages.filter((m) => this.time - m.t < 6 || this.phase === 'intro'),
      aimDistance: this.rig.aimDistance,
      fps: this.fps,
      expedition: this.exp ? this.exp.hud() : null,
      swarm: this.swarmHud(),
      abilities: (() => {
        const c = this.pvpBoss.get(this.player);
        if (!c) return null;
        return c.kit.map((a, i) => ({ key: i + 1, name: ABILITY_NAMES[a], cd: c.cooldown(a), max: PVP_CD[a], active: a === 'shield' && c.shielded }));
      })(),
      scene: this.scene ? this.scene.hud() : null,
    });
  }

  /** Swarm Rush run state. */
  private swarm: {
    hooks: SwarmHooks; wave: number; state: 'fight' | 'break'; breakT: number; kits: number; credits: number; kills: number;
    waveBonus: number; killCredits: number; regenT: number; mats: Partial<Record<MaterialId, number>>; spec: WaveSpec; total: number; healCd: number;
  } | null = null;

  private swarmUpdate(dt: number): void {
    const S = this.swarm!;
    S.healCd -= dt;
    if (this.input.wasPressed('KeyH') && S.healCd <= 0 && this.player.alive) {
      const p = this.player;
      if (S.kits <= 0) this.pushMessage('No repair kits left. Clear an Alpha wave for another.', 'warn');
      else if (p.structure >= p.stats.structure && p.armor >= p.stats.armor) this.pushMessage('Frame already at full strength', 'info');
      else {
        S.kits--;
        S.healCd = 1.2;
        p.structure = Math.min(p.stats.structure, p.structure + p.stats.structure * 0.45);
        p.armor = Math.min(p.stats.armor, p.armor + p.stats.armor * 0.45);
        this.effects.explosion(p.center.clone(), 0.6);
        audio.play('reload', p.position, 1);
        this.pushMessage(`Repair kit used (${S.kits} left)`, 'good');
      }
    }
    if (S.state !== 'break') return;
    if (S.regenT > 0 && this.player.alive) {
      const p = this.player, k = Math.min(dt, S.regenT) / SWARM_REGEN_TIME;
      S.regenT -= dt;
      p.structure = Math.min(p.stats.structure, p.structure + p.stats.structure * SWARM_REGEN * k);
      p.armor = Math.min(p.stats.armor, p.armor + p.stats.armor * k);
    }
    const before = Math.ceil(S.breakT);
    S.breakT -= dt;
    if (Math.ceil(S.breakT) !== before && before <= 3 && before > 0) audio.play('ui');
    if (S.breakT <= 0 && !this.coopGuest) this.startWave(S.wave + 1);
  }

  /** Pick a drop point on the arena's nav grid, out of sight range but not across the map. */
  private swarmSpawnPoint(): { pos: THREE.Vector3; heading: number } {
    const pp = this.player.position;
    const pts = this.arena.navPoints.filter((p) => {
      const d = p.distanceTo(pp);
      return d > 65 && d < 150 && !this.mechs.some((m) => m.alive && m.position.distanceTo(p) < 8);
    });
    let pos: THREE.Vector3;
    if (pts.length) pos = pts[Math.floor(Math.random() * pts.length)].clone();
    else {
      let best = -1;
      pos = this.arena.enemySpawns[0].pos.clone();
      for (const s of this.arena.enemySpawns) { const d = s.pos.distanceTo(pp); if (d > best) { best = d; pos = s.pos.clone(); } }
    }
    pos.y = 0;
    return { pos, heading: Math.atan2(pp.x - pos.x, pp.z - pos.z) };
  }

  private swarmSpawn(arch: ArchetypeId, alpha: boolean): void {
    const at = this.swarmSpawnPoint();
    const m = this.spawnEnemy(arch, 0, false, at, alpha ? {
      power: 2.2,
      champion: { name: `Alpha ${ARCHETYPES[arch].label}`, paint: { primary: '#2a0d12', secondary: '#ff3d6e', glow: '#ff2050' }, dmg: 1.25 },
    } : undefined);
    if (alpha) this.markers.get(m.id)?.classList.add('champion');
    // drop-in flare so arrivals read even at range
    this.effects.explosion(at.pos.clone().setY(1.5), 0.7);
    audio.play('dash', at.pos, 0.5);
  }

  private startWave(n: number): void {
    const S = this.swarm!;
    // clear the last wave's wrecks before the next one lands
    for (const m of this.mechs.filter((x) => x.team === 1 && !x.alive)) this.removeMech(m);
    S.wave = n;
    S.state = 'fight';
    S.spec = waveSpec(n);
    S.total = S.spec.enemies.length;
    const list = [...S.spec.enemies];
    const alpha = S.spec.elite ? list.pop()! : null;
    list.forEach((arch, i) => {
      if (i < S.spec.maxActive) this.swarmSpawn(arch, false);
      else this.reserve.push(() => this.swarmSpawn(arch, false));
    });
    if (alpha) this.reserve.unshift(() => { this.swarmSpawn(alpha, true); this.pushMessage(`ALPHA INBOUND: ${ARCHETYPES[alpha].label}`, 'warn'); });
    if (alpha && this.reserve.length) this.reserveTimer = 3;
    this.pushMessage(`WAVE ${n}${S.spec.elite ? ' · ALPHA WAVE' : ''}: ${S.total} hostiles`, 'warn');
    audio.play('lock');
    if (this.coop) this.opts.online!.net.send({ t: 'ev', e: 'wave', d: { wave: n, total: S.total, elite: S.spec.elite } });
  }

  private swarmDestroyed(target: Mech, attacker: Mech | null = null): void {
    const S = this.swarm!;
    if (target === this.player) {
      if (this.coop) {
        this.selfDead = true;
        this.opts.online!.net.send({ t: 'dead', by: -1 });
        if (this.partnerAlive()) {
          this.pushMessage('FRAME DOWN · you are back in when your partner clears the wave', 'warn');
          this.startSpectating();
          return;
        }
      }
      this.pushMessage(`FRAME LOST ON WAVE ${S.wave}`, 'warn');
      this.endBattle(false);
      return;
    }
    const ally = [...this.remotes.values()].find((r) => r.mech === target);
    if (ally) {
      ally.dead = true;
      this.pushMessage(`${ally.name} is down`, 'warn');
      if (this.selfDead) { this.pushMessage(`BOTH FRAMES LOST ON WAVE ${S.wave}`, 'warn'); this.endBattle(false); }
      return;
    }
    if (this.player.lockTarget === target) this.player.lockTarget = null;
    S.kills++;
    const alpha = target.callsign.startsWith('Alpha ');
    if (this.coopHost) this.opts.online!.net.send({ t: 'ev', e: 'kill', d: { id: target.id, by: attacker === this.player ? 0 : 1 } });
    // Swarm Rush pays no credits: it is the best place to farm materials
    const bits = this.swarmLoot(rollDrop(S.hooks.materials, S.wave, alpha));
    this.pushMessage(`${target.callsign} destroyed${bits ? ' · ' + bits : ''}`, 'kill');
    if (this.coopGuest) return; // the host says when the wave is clear
    const left = this.mechs.filter((m) => m.team === 1 && m.alive).length + this.reserve.length;
    if (this.reserve.length) this.reserveTimer = Math.max(this.reserveTimer, 1.5);
    if (left > 0) return;
    if (this.coopHost) this.opts.online!.net.send({ t: 'ev', e: 'clear', d: { wave: S.wave, elite: S.spec.elite } });
    this.swarmCleared();
  }

  /** Wave cleared: a crate of materials, a breather, a big regen, and a downed partner is back in. */
  private swarmCleared(): void {
    const S = this.swarm!;
    const bonusMats = this.swarmLoot(rollWaveBonus(S.hooks.materials, S.wave, S.spec.elite));
    S.state = 'break';
    S.breakT = SWARM_BREAK;
    if (this.coop) this.coopRevive();
    const p = this.player;
    // a big regen over the first seconds of the break: 70% structure and all armour back
    S.regenT = SWARM_REGEN_TIME;
    this.effects.explosion(p.center.clone(), 0.5);
    if (S.spec.elite) S.kits++;
    if (S.wave > S.hooks.best) S.hooks.best = S.wave;
    this.pushMessage(`WAVE ${S.wave} CLEARED${bonusMats ? ' · ' + bonusMats : ''}${S.spec.elite ? ' · +1 repair kit' : ''} · regenerating 70% structure and full armour`, 'good');
    audio.play('ui');
  }

  /* ───────── co-op (host runs the enemies, the guest sees puppets of them) ───────── */

  private coop: { host: boolean; sendT: number; seen: Map<number, number> } | null = null;
  private get coopHost(): boolean { return !!this.coop?.host; }
  private get coopGuest(): boolean { return !!this.coop && !this.coop.host; }
  private npcs = new Map<number, Mech>();
  private coopLeft = 0;

  private partnerAlive(): boolean {
    return [...this.remotes.values()].some((r) => !r.dead && r.mech.alive);
  }

  /** Everyone who is down comes back at their start point with half structure. */
  private coopRevive(): void {
    const online = this.opts.online!;
    if (this.selfDead) {
      const sp = onlineSpawn(this.arena, online.mode, online.players, online.slot);
      this.respawnPlayer(sp.pos, sp.heading);
      this.player.structure = this.player.stats.structure * 0.5;
      this.selfDead = false;
      this.spectate = null;
      this.pushMessage('BACK IN THE FIGHT', 'good');
    }
    for (const r of this.remotes.values()) {
      if (!r.dead || r.gone) continue;
      const pl = online.players.find((p) => p.slot === r.slot)!;
      const sp = onlineSpawn(this.arena, online.mode, online.players, r.slot);
      this.removeMech(r.mech);
      const m = new Mech(this.nextId++, 0, onlineFrame(online.mode, pl), pl.name || 'Pilot', false, this.physics, sp.pos, sp.heading);
      m.remote = true;
      m.netPos.copy(sp.pos);
      m.netHeading = sp.heading;
      this.addMech(m);
      this.addMarker(m);
      this.markers.get(m.id)?.classList.add('ally');
      r.mech = m;
      r.dead = false;
      this.pushMessage(`${r.name} is back in the fight`, 'good');
    }
  }

  /** Host: stream every enemy to the guest ten times a second. */
  private coopHostTick(dt: number): void {
    const c = this.coop!;
    c.sendT -= dt;
    if (c.sendT > 0) return;
    c.sendT = 0.1;
    const list: NetEnemy[] = [];
    const guest = [...this.remotes.values()].find((r) => r.mech.alive)?.mech ?? null;
    for (const m of this.mechs) {
      if (m.team !== 1 || !m.alive || m.remote) continue;
      // the expedition world is big: only stream what is near the guest
      if (this.exp && (!guest || m.position.distanceTo(guest.position) > 260)) continue;
      const ai = this.ais.find((a) => a.mech === m);
      const e: NetEnemy = {
        i: m.id, k: this.archOf.get(m) ?? 'scout', p: [r1(m.position.x), r1(m.position.y), r1(m.position.z)], h: r2(m.heading),
        a: [r1(m.aimPoint.x), r1(m.aimPoint.y), r1(m.aimPoint.z)], f1: !!ai?.cmd.firePrimary, f2: !!ai?.cmd.fireSecondary,
        hp: Math.round(m.structure), hm: m.stats.structure, ar: Math.round(m.armor), am: m.stats.armor, tg: ai?.target ? this.slotOf(ai.target) : -1,
      };
      // the AI fires weapon by weapon (not by trigger group): tell the guest which ones went off, so its puppets shoot too
      let fw = 0;
      const st = m.weapons.states;
      for (let i = 0; i < st.length; i++) if (this.time - st[i].lastFire < 0.3) fw |= 1 << i;
      if (fw) e.w = fw;
      if (m.telegraph > 0 && m.telegraphWeapon >= 0) e.tl = m.telegraphWeapon + Math.min(0.99, Math.round(m.telegraph * 100) / 100);
      // role tells: ram lane (wind-up progress, or 2 while charging) and its direction, the aegis link's ally
      if (m.ramTele > 0 || m.ramRush) { e.rm = m.ramRush ? 2 : Math.round(m.ramTele * 100) / 100; e.ry = r2(m.ramYaw); }
      if (m.linkTo && m.linkTo.alive) e.ln = m.linkTo.id;
      if (m.exposed) e.bx = 1;
      const bc = this.bosses.find((b) => b.mech === m);
      if (bc) e.ph = bc.phase;
      // spawn details the first time (and every few seconds, in case a packet was lost)
      const last = c.seen.get(m.id) ?? -99;
      if (this.time - last > 3) {
        c.seen.set(m.id, this.time);
        e.c = m.callsign;
        e.s = m.model.root.scale.x;
        e.pa = m.loadout.paint;
        e.om = Math.round(m.outMult * 1000) / 1000;
        e.lv = Object.values(m.loadout.levels ?? {})[0] ?? 0;
        if (this.bosses.some((b) => b.mech === m)) e.b = 1;
      }
      list.push(e);
    }
    const left = this.mechs.filter((m) => m.team === 1 && m.alive && !m.remote).length + this.reserve.length;
    this.opts.online!.net.send({ t: 'en', list, left });
  }

  /** Guest: create, move and fire the host's enemies here. */
  private coopGuestApply(list: NetEnemy[], left: number): void {
    this.coopLeft = left;
    for (const e of list) {
      let m = this.npcs.get(e.i);
      if (!m) {
        if (!e.c) continue; // wait for the spawn details
        const def = ARCHETYPES[e.k as ArchetypeId] ?? ARCHETYPES.scout;
        const levels = Object.fromEntries(Object.values(def.loadout.weapons).filter((w): w is string => !!w).map((w) => [w, e.lv ?? 0]));
        const pos = new THREE.Vector3(e.p[0], e.p[1], e.p[2]);
        m = new Mech(this.nextId++, 1, { ...def.loadout, levels, ...(e.pa ? { paint: e.pa } : {}) }, e.c, false, this.physics, pos, e.h, e.s ?? 1);
        m.remote = true;
        m.npc = true;
        m.netId = e.i;
        m.netPos.copy(pos);
        m.netHeading = e.h;
        m.outMult = e.om ?? 1;
        this.archOf.set(m, def.id);
        this.addMech(m);
        this.addMarker(m);
        if (e.c.startsWith('Alpha ')) this.markers.get(m.id)?.classList.add('champion');
        m.model.onFootstep = () => audio.play(def.id === 'heavy' ? 'heavyStep' : 'step', m!.position, 0.6);
        this.npcs.set(e.i, m);
        this.npcCmd.set(m, emptyCommand());
        if (e.b && def.boss) {
          const bc = new BossController(m, def.boss, this.renderer.scene, (text) => this.pushMessage(text, 'warn'));
          bc.grantAll();
          bc.hazards = this.hazards;
          this.bosses.push(bc);
        }
      }
      this.npcSeen.set(m, this.time);
      if (!m.alive) continue;
      // the host doesn't send enemy velocity: estimate it from successive positions, so puppets walk (gait) and can be
      // predicted between packets (no extra traffic)
      const age = m.netAge;
      if (age > 0.03 && age < 0.6) {
        _ov.set((e.p[0] - m.netPos.x) / age, (e.p[1] - m.netPos.y) / age, (e.p[2] - m.netPos.z) / age);
        if (_ov.lengthSq() > 70 * 70) _ov.set(0, 0, 0); // a teleport, not motion
        m.velocity.lerp(_ov, 0.6);
      } else if (age >= 0.6) m.velocity.set(0, 0, 0);
      m.netAge = 0;
      m.netPos.set(e.p[0], e.p[1], e.p[2]);
      m.netHeading = e.h;
      (m.stats as { structure: number; armor: number }).structure = e.hm;
      (m.stats as { armor: number }).armor = e.am;
      m.structure = Math.max(1, e.hp);
      m.armor = e.ar;
      const cmd = this.npcCmd.get(m)!;
      cmd.aimPoint.set(e.a[0], e.a[1], e.a[2]);
      cmd.firePrimary = e.f1;
      cmd.fireSecondary = e.f2;
      cmd.fireMask = e.w ?? 0;
      if (e.tl !== undefined) {
        const idx = Math.floor(e.tl);
        m.telegraphWeapon = idx;
        // keep the locally advanced progress unless the host is further along (or a new tell began)
        const p = e.tl - idx;
        if (m.telegraph <= 0 || p > m.telegraph || m.telegraph - p > 0.5) m.telegraph = Math.max(0.01, p);
      } else m.telegraph = 0;
      m.ramTele = e.rm !== undefined && e.rm < 2 ? e.rm : 0;
      const rush = e.rm === 2;
      if (rush && !m.ramRush) this.ramHitDone.delete(m);
      m.ramRush = rush;
      if (e.ry !== undefined) m.ramYaw = e.ry;
      m.linkTo = e.ln !== undefined ? this.npcs.get(e.ln) ?? null : null;
      m.exposed = !!e.bx;
      if (e.ph !== undefined) this.bosses.find((b) => b.mech === m)?.syncPhase(e.ph, this.ctx);
      m.lockTarget = e.tg >= 0 ? this.mechOfSlot(e.tg) : null;
      m.lockProgress = m.lockTarget ? m.stats.lockTime : 0;
    }
  }
  private npcCmd = new Map<Mech, ReturnType<typeof emptyCommand>>();
  private npcSeen = new Map<Mech, number>();
  /** Guest: puppets whose current ram already hit us. */
  private ramHitDone = new WeakSet<Mech>();

  /** Guest: drive the enemy puppets (their guns fire here, so their shots can hit us). */
  private coopGuestStep(dt: number, live: boolean): void {
    for (const [m, cmd] of this.npcCmd) {
      if (!m.alive) continue;
      if (!live) { cmd.firePrimary = cmd.fireSecondary = false; cmd.fireMask = 0; }
      // wind-up tells run on between packets (and lapse if the host stops streaming this frame)
      if (m.telegraph > 0 && this.time - (this.npcSeen.get(m) ?? 0) > 0.5) m.telegraph = 0;
      if (m.telegraph > 0) {
        const w = m.weapons.states[m.telegraphWeapon];
        const spec = w ? TELLS[w.def.category] : undefined;
        const windup = spec ? spec.windup : LUNGE.windup;
        m.telegraph = Math.min(1, m.telegraph + dt / windup);
        m.telegraphCommit = spec ? spec.commit > 0 && (1 - m.telegraph) * windup <= spec.commit : m.telegraph > 0.7;
      } else m.telegraphCommit = false;
      m.update(dt, cmd, this.ctx);
      // a host juggernaut charging down its lane: this game checks it against our own pilot
      if (live && m.ramRush && !this.ramHitDone.has(m)) {
        const big = m.model.scale > 1.4;
        if (ramImpact(m, this.ctx, big ? BOSS_RAM.damage * DIFFICULTY.bossAbilityDamage : undefined, big ? BOSS_RAM.knock : undefined)) this.ramHitDone.add(m);
      }
    }
    // wrecks of the last wave go when the next lands
  }

  /** Co-op expedition: a frame went down. Returns true when handled here. */
  private coopExpDestroyed(target: Mech, attacker: Mech | null): boolean {
    const r = [...this.remotes.values()].find((x) => x.mech === target);
    if (r) { r.dead = true; this.pushMessage(`${r.name} is down`, 'warn'); return true; }
    if (target === this.player) {
      this.opts.online!.net.send({ t: 'dead', by: -1 });
      if (this.coopGuest) {
        this.selfDead = true;
        this.coopRespawnT = 6;
        this.pushMessage('FRAME DOWN · rejoining your host in 6 s', 'warn');
        this.startSpectating();
        return true;
      }
      this.coopRespawnT = 0.5; // the host's director respawns it at the beacon; tell the guest once it has
      return false;
    }
    if (this.coopHost && target.team === 1) {
      const P = regionAt(target.position.x, target.position.z);
      this.opts.online!.net.send({ t: 'ev', e: 'kill', d: { id: target.id, by: attacker === this.player ? 0 : 1, reg: P.region.id, boss: this.exp?.isBoss(target) ? 1 : 0 } });
      return false;
    }
    if (this.coopGuest && target.npc) {
      if (this.player.lockTarget === target) this.player.lockTarget = null;
      this.pushMessage(`${target.callsign} destroyed`, 'kill');
      return true;
    }
    return false;
  }

  private coopRespawnT = -1;
  private coopTick = 0;
  private coopKits = 3;
  private coopHealCd = 0;
  private hostMenu = false;

  /** Co-op expedition, every frame: leash the guest to the host, respawns, gates, rests, kit use. */
  private coopExpStep(dt: number, live: boolean): void {
    const online = this.opts.online!;
    const net = online.net;
    if (this.coopHost) {
      // after the director respawns us at a beacon, the guest rebuilds our frame
      if (this.coopRespawnT > 0 && this.player.alive && this.player.structure > 0) {
        this.coopRespawnT -= dt;
        if (this.coopRespawnT <= 0) { this.coopRespawnT = -1; net.send({ t: 'ev', e: 'respawn', d: {} }); }
      }
      this.coopTick -= dt;
      if (this.coopTick <= 0) {
        this.coopTick = 3;
        const gates = (this.arena as ExpeditionArena).gates.filter((g) => g.open).map((g) => g.def.gid);
        net.send({ t: 'ev', e: 'gates', d: { ids: gates } });
      }
      const menu = this.exp?.hud().menu === 'beacon';
      if (menu && !this.hostMenu) net.send({ t: 'ev', e: 'rest', d: {} });
      this.hostMenu = menu;
      return;
    }
    // guest
    const host = this.remotes.get(0);
    if (this.selfDead) {
      this.coopRespawnT -= dt;
      if (this.coopRespawnT <= 0 && host?.mech.alive) {
        this.coopRegroup(host.mech, true);
        this.selfDead = false;
        this.spectate = null;
        net.send({ t: 'ev', e: 'respawn', d: {} });
        this.pushMessage('BACK IN THE FIGHT', 'good');
      }
      return;
    }
    // too far from the host (or the host travelled): regroup beside them
    if (host?.mech.alive && this.player.alive && this.player.position.distanceTo(host.mech.position) > 230) this.coopRegroup(host.mech, false);
    // drop enemies the host stopped streaming (out of range or asleep)
    for (const [m, t] of this.npcSeen) {
      if (m.alive && this.time - t > 3) { this.npcs.delete(m.netId); this.npcCmd.delete(m); this.npcSeen.delete(m); this.bosses = this.bosses.filter((b) => { if (b.mech === m) b.dispose(); return b.mech !== m; }); this.removeMech(m); }
    }
    // repair kits (H), refilled when the host rests
    this.coopHealCd -= dt;
    if (live && this.input.wasPressed('KeyH') && this.coopHealCd <= 0) {
      const p = this.player;
      if (this.coopKits <= 0) this.pushMessage('No repair kits left. They refill when your host rests at a beacon.', 'warn');
      else if (p.structure >= p.stats.structure && p.armor >= p.stats.armor) this.pushMessage('Frame already at full strength', 'info');
      else {
        this.coopKits--;
        this.coopHealCd = 1.2;
        p.structure = Math.min(p.stats.structure, p.structure + p.stats.structure * 0.45);
        p.armor = Math.min(p.stats.armor, p.armor + p.stats.armor * 0.45);
        this.effects.explosion(p.center.clone(), 0.6);
        this.pushMessage(`Repair kit used (${this.coopKits} left)`, 'good');
      }
    }
  }

  /** Put the guest's frame next to the host (keeping its damage unless it is a respawn). */
  private coopRegroup(host: Mech, fresh: boolean): void {
    const p = this.player;
    const keep = fresh ? null : { s: p.structure, a: p.armor, e: p.energy };
    const back = new THREE.Vector3(-Math.sin(host.heading), 0, -Math.cos(host.heading)).multiplyScalar(7);
    let pos = host.position.clone().add(back).setY(0);
    if (!worldWalkable(pos.x, pos.z, 1)) pos = host.position.clone().add(new THREE.Vector3(5, 0, 0)).setY(0);
    if (!worldWalkable(pos.x, pos.z, 1)) pos = host.position.clone().setY(0);
    this.respawnPlayer(pos, host.heading);
    if (keep) { this.player.structure = keep.s; this.player.armor = keep.a; this.player.energy = keep.e; }
    if (!fresh) this.pushMessage('Regrouped with your host', 'info');
  }

  /** Rebuild a pilot's frame here after they respawned on their machine. */
  private coopRemoteRespawn(r: Remote): void {
    const online = this.opts.online!;
    const pl = online.players.find((p) => p.slot === r.slot)!;
    const pos = r.mech.netPos.clone();
    this.removeMech(r.mech);
    const m = new Mech(this.nextId++, 0, onlineFrame(online.mode, pl), pl.name || 'Pilot', false, this.physics, pos, r.mech.netHeading);
    m.remote = true;
    m.netPos.copy(pos);
    this.addMech(m);
    this.addMarker(m);
    this.markers.get(m.id)?.classList.add('ally');
    r.mech = m;
    r.dead = false;
  }

  private coopEvent(e: string, d: Record<string, unknown>, from: number): void {
    const S = this.swarm;
    if (e === 'hz') {
      if (!this.coopGuest) return;
      const h = d as unknown as { x: number; y: number; z: number; r: number; w: number; l: number; dps: number; team: number; i: number };
      if (![h.x, h.y, h.z, h.r, h.w, h.l, h.dps].every((v) => typeof v === 'number' && Number.isFinite(v))) return;
      this.hazards.add({ x: h.x, y: h.y, z: h.z, r: Math.min(20, h.r), w: h.w, l: Math.min(12, h.l), dps: h.dps, team: 1 }, this.npcs.get(h.i) ?? null, true);
      return;
    }
    if (e === 'quit') {
      const r = this.remotes.get(from);
      if (!r || r.gone) return;
      r.gone = true;
      r.dead = true;
      this.removeMech(r.mech);
      this.pushMessage(`${r.name} left the session`, 'warn');
      // without the host there is no world to play in: back to the lobby
      if (from === 0 && !this.resultSent) window.setTimeout(() => { if (!this.resultSent && !this.disposed) { this.resultSent = true; this.input.exitLock(); this.onEnd(this.computeResult(false)); } }, 2500);
      else if (this.swarm && this.selfDead) this.endBattle(false);
      return;
    }
    if (e === 'respawn') { const r = this.remotes.get(from); if (r && (r.dead || !r.mech.alive)) { this.coopRemoteRespawn(r); this.pushMessage(`${r.name} is back`, 'good'); } return; }
    if (e === 'gates') { const A = this.arena as ExpeditionArena; for (const id of d.ids as string[]) if (A.gates.some((g) => g.def.gid === id && !g.open)) A.openGate(id); return; }
    if (e === 'rest') {
      const p = this.player;
      if (p.alive) { p.structure = p.stats.structure; p.armor = p.stats.armor; }
      this.coopKits = 3;
      this.pushMessage('Your host rested at a beacon: frame repaired, kits refilled', 'good');
      return;
    }
    if (e === 'kill' && this.mission.expedition && this.coopGuest) {
      const m = this.npcs.get(d.id as number);
      if (m && m.alive) m.forceDestroy(this.ctx, d.by === this.opts.online!.slot ? this.player : this.remotes.get(from)?.mech ?? null);
      // the guest keeps its own loot: materials of the region the kill was in, and credits for the salvage
      const hooks = this.opts.swarm;
      if (hooks) {
        const mat = (Object.keys(MATERIALS) as MaterialId[]).find((k) => MATERIALS[k].region === d.reg) ?? 'alloy';
        const n = d.boss ? 6 : 1 + (Math.random() < 0.5 ? 1 : 0);
        hooks.loot({ [mat]: n });
        hooks.bank?.(d.boss ? 2500 : 60 + Math.round(Math.random() * 60));
        if (d.boss) this.pushMessage(`Boss down! +${n} ${MATERIALS[mat].name} · +₵2,500`, 'good');
      }
      return;
    }
    if (e === 'kill') {
      const m = this.npcs.get(d.id as number);
      if (m && m.alive) m.forceDestroy(this.ctx, d.by === this.opts.online!.slot ? this.player : this.remotes.get(from)?.mech ?? null);
    } else if (e === 'wave' && S) {
      for (const [id, m] of this.npcs) if (!m.alive) { this.removeMech(m); this.npcs.delete(id); this.npcCmd.delete(m); }
      S.wave = d.wave as number;
      S.state = 'fight';
      S.total = d.total as number;
      S.spec = waveSpec(S.wave);
      this.pushMessage(`WAVE ${S.wave}${S.spec.elite ? ' · ALPHA WAVE' : ''}: ${S.total} hostiles`, 'warn');
      audio.play('lock');
    } else if (e === 'clear' && S) {
      S.wave = d.wave as number;
      this.swarmCleared();
    }
  }

  /** Bank a material drop; returns the message text for it. */
  private swarmLoot(drop: Partial<Record<MaterialId, number>>): string {
    const S = this.swarm!;
    const bits: string[] = [];
    for (const [k, n] of Object.entries(drop)) {
      S.mats[k as MaterialId] = (S.mats[k as MaterialId] ?? 0) + (n ?? 0);
      bits.push(`+${n} ${MATERIALS[k as MaterialId].name}`);
    }
    if (bits.length) S.hooks.loot(drop);
    return bits.join(', ');
  }

  /** Swarm Rush: end the run now and keep what you earned. */
  endSwarm(): void {
    if (!this.swarm || this.phase === 'victory' || this.phase === 'defeat') return;
    this.paused = false;
    this.endBattle(false);
    this.endTimer = 0.2;
  }

  private swarmHud(): SwarmHud | null {
    const S = this.swarm;
    if (!S) return null;
    return {
      wave: S.wave, state: S.state, breakT: Math.max(0, S.breakT),
      left: this.coopGuest ? this.coopLeft : this.mechs.filter((m) => m.team === 1 && m.alive).length + this.reserve.length, total: S.total,
      elite: S.spec.elite, kits: S.kits, credits: Object.values(S.mats).reduce((a, b) => a + (b ?? 0), 0), best: S.hooks.best, mats: S.mats,
    };
  }

  /** Debug/test hook: exposes internals for automated testing. */
  debug() {
    return { player: this.player, mechs: this.mechs, ais: this.ais, phase: this.phase, time: this.time, exp: this.exp, arena: this.arena, swarm: this.swarm };
  }

  dispose(): void {
    // co-op: tell the partner we left
    if (this.coop && !this.disposed) this.opts.online?.net.send({ t: 'ev', e: 'quit', d: {} });
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    audio.stopLoops();
    if (!this.renderer) return;
    // start() may still be loading (deploy screen closed mid-drop): only some systems exist yet
    this.input?.dispose();
    this.projectiles?.clear();
    this.unsubNet?.();
    for (const b of this.bosses) b.dispose();
    for (const m of this.mechs) m.dispose(this.physics);
    this.effects?.dispose();
    this.tells?.dispose();
    this.hazards?.dispose();
    this.roleFx?.dispose();
    this.arena?.dispose();
    this.overlay?.remove();
    this.renderer.dispose();
    this.physics?.dispose();
  }
}
