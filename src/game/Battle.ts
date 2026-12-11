import * as THREE from 'three';
import { setUltra, setDetailed } from '../engine/gfxTier';
import { Renderer } from '../engine/Renderer';
import { Input } from '../engine/Input';
import { enemyScale, frameRating } from './powerCurve';
import { audio } from '../engine/AudioEngine';
import { Physics, initPhysics } from '../physics/Physics';
import { Effects } from '../effects/Effects';
import { ProjectileSystem } from '../weapons/ProjectileSystem';
import { buildArena, type Arena } from '../arena';
import { DIFFICULTY } from '../data/difficulty';
import { ARCHETYPES, type ArchetypeId } from '../data/archetypes';
import type { MissionDef } from '../data/missions';
import type { Loadout } from '../mech/types';
import { fireGroup } from '../mech/stats';
import { Mech, emptyCommand } from './Mech';
import type { DuelNet, NetMsg } from '../net/DuelNet';
import { CameraRig } from './CameraRig';
import { PlayerController } from './PlayerController';
import { PROVOKE_TIME, AIController } from '../ai/AIController';
import { worldWalkable } from '../expedition/world';
import { ScenePlayer, type SceneDef } from './Scene';
import { BossController } from '../ai/BossController';
import type { CombatContext } from './CombatContext';
import { Store, initialHud, type HudMessage, type HudState } from './hudStore';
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
}

export interface DuelSetup { net: DuelNet; host: boolean; remoteName: string; remoteLoadout: Loadout }
export interface BattleOptions { sensitivity: number; bloom: boolean; quality: 'low' | 'medium' | 'high' | 'ultra'; invertY: boolean; shake: boolean; babyMode?: boolean; keyFire?: boolean; duel?: DuelSetup; expedition?: ExpeditionHooks }

interface FloatText { el: HTMLDivElement; pos: THREE.Vector3; t: number }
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
  // duel state
  private opponent: Mech | null = null;
  private opCmd = emptyCommand();
  private remoteEngaged = false;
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
    await initPhysics();
    if (this.disposed) return;
    const q = this.opts.quality;
    setUltra(q === 'ultra');
    setDetailed(q === 'high' || q === 'ultra');
    this.renderer = new Renderer(this.container, {
      bloom: this.opts.bloom && q !== 'low',
      shadows: q !== 'low',
      shadowMapSize: q === 'high' || q === 'ultra' ? 2048 : 1024,
      // Low/Medium/High: the original look and settings. Ultra: AO, MSAA, soft shadows, colour grade.
      softShadows: q === 'ultra',
      pixelRatioCap: q === 'ultra' ? 2 : q === 'high' ? 1.75 : q === 'medium' ? 1.25 : 1,
      ao: q === 'ultra',
      msaa: q === 'ultra' ? 4 : 0,
      grade: q === 'ultra',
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
        if (!this.started && this.opts.duel) this.opts.duel.net.send({ t: 'engaged' });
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
    let jamMsgT = -10;
    this.projectiles.onJam = (target, shooter) => {
      const now = performance.now() / 1000;
      if (now - jamMsgT < 2.5) return;
      if (target === this.player) { jamMsgT = now; this.pushMessage('Jammer: incoming missile lost lock', 'good'); }
      else if (shooter === this.player) { jamMsgT = now; this.pushMessage(`${target.callsign} ECM jammed your missile`, 'warn'); }
    };
    this.arena = buildArena(this.mission.arena, scene, this.physics, this.opts.quality);
    this.rig = new CameraRig(this.renderer.camera);

    const self = this;
    this.ctx = {
      physics: this.physics,
      effects: this.effects,
      projectiles: this.projectiles,
      mechs: this.mechs,
      get time() { return self.time; },
      onDamage: (t, amt, attacker, point) => this.onDamage(t, amt, attacker, point),
      onDestroyed: (t, attacker) => this.onDestroyed(t, attacker),
    };
    this.projectiles.bind(this.ctx);

    // player
    const duel = this.opts.duel;
    const ps = duel && !duel.host ? this.arena.enemySpawns[0] : this.arena.playerSpawn;
    this.makePlayer(ps.pos, ps.heading);
    this.playerCtl = new PlayerController(this.input, this.rig);
    // touch screens always get the lock-on button (aiming by finger is hard)
    this.playerCtl.babyMode = !!this.opts.babyMode || this.input.touch;
    this.playerCtl.keyFire = !!this.opts.keyFire;

    // duel opponent: a puppet driven by the other player's game
    if (duel) {
      const os = duel.host ? this.arena.enemySpawns[0] : this.arena.playerSpawn;
      const op = new Mech(1, 1, duel.remoteLoadout, duel.remoteName || 'Opponent', false, this.physics, os.pos, os.heading);
      op.remote = true;
      op.netPos.copy(os.pos);
      op.netHeading = os.heading;
      this.opCmd.aimPoint.copy(this.player.center);
      this.opponent = op;
      this.addMech(op);
      op.model.onFootstep = () => audio.play(op.stats.totalWeight > 75 ? 'heavyStep' : 'step', op.position, 0.6);
      this.unsubNet = duel.net.onMessage((m) => this.onNet(m));
    }

    // enemies (missions with maxActive keep the rest in reserve until one goes down)
    const maxActive = this.mission.maxActive ?? this.mission.enemies.length;
    if (this.mission.expedition && this.opts.expedition) {
      this.exp = new ExpeditionDirector(this.expeditionHost(), this.arena as ExpeditionArena, this.opts.expedition);
      const sp = this.exp.init();
      this.respawnPlayer(sp.pos, sp.heading);
    }
    if (!this.exp) this.mission.enemies.forEach((arch, i) => {
      if (i >= maxActive) this.reserve.push(() => this.spawnEnemy(arch, i, true));
      else this.spawnEnemy(arch, i, false);
    });

    this.buildOverlay();
    this.phase = 'intro';
    this.countdown = 3;
    this.pushMessage(`Mission: ${this.mission.name}`, 'info');
    if (duel) this.pushMessage(`Duel against ${duel.remoteName}. First frame down loses.`, 'warn');
    else if (this.exp) this.pushMessage('Rest at beacons (E). Repair kits: H. Dying drops your scrap.', 'info');
    else if (this.reserve.length) this.pushMessage(`${maxActive} hostile frame${maxActive > 1 ? 's' : ''} detected, ${this.reserve.length} more in reserve`, 'warn');
    else this.pushMessage(`${this.mission.enemies.length} hostile frame${this.mission.enemies.length > 1 ? 's' : ''} detected`, 'warn');
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Enemies waiting to join the fight (missions with maxActive). */
  private reserve: Array<() => void> = [];
  private reserveTimer = -1;

  private spawnEnemy(arch: ArchetypeId, i: number, late: boolean, at?: { pos: THREE.Vector3; heading: number }, cfg?: { leash: number; aggro: number; elite?: boolean; power?: number; level?: number; champion?: { name: string; paint: { primary: string; secondary: string; glow: string }; dmg: number } }): Mech {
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
      const lvl = cfg?.level ?? this.mission.enemyLevel ?? Math.min(3, Math.floor((this.mission.difficulty - 2) / 2) + (this.mission.modifier === 'veteran' ? 1 : 0));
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
        this.bosses.push(new BossController(m, bossInfo, this.renderer.scene, (text) => this.pushMessage(text, 'warn')));
      }
      if (this.mission.modifier === 'armoured') m.reinforce(1.25);
      if (this.opts.expedition && !bossInfo) {
        // the expedition fields many frames at once, so each one is softer than a mission enemy
        m.reinforce(DIFFICULTY.expeditionHealth);
        m.armor *= DIFFICULTY.expeditionHealth;
        (m.stats as { armor: number }).armor = m.armor;
        m.outMult = DIFFICULTY.expeditionDamage * (champ?.dmg ?? 1);
      }
      if (this.opts.expedition) {
        // enemies keep pace with your frame (refits, cores, better parts)
        const sc = enemyScale(frameRating(this.player.stats), !!bossInfo);
        if (sc.hp > 1.001) { m.reinforce(sc.hp); m.armor *= sc.hp; (m.stats as { armor: number }).armor = m.armor; }
        m.outMult *= sc.dmg;
      }
      this.addMech(m);
      m.model.onFootstep = () => audio.play(def.id === 'heavy' ? 'heavyStep' : 'step', m.position, 0.6);
      // expedition enemies keep to their own patch of the route and only notice you up close
      const nav = cfg ? this.arena.navPoints.filter((p) => p.distanceTo(sp.pos) < cfg.leash) : this.arena.navPoints;
      const ai = new AIController(m, { ...def.ai, aimError: def.ai.aimError * DIFFICULTY.aimError, reaction: def.ai.reaction + DIFFICULTY.reactionDelay }, def.id, nav.length ? nav : [sp.pos.clone()], this.arena.half);
      if (cfg) { ai.home = sp.pos.clone(); ai.leash = cfg.leash * 1.8; ai.aggroRange = cfg.aggro; }
      this.ais.push(ai);
      if (late) { this.addMarker(m); this.pushMessage(`Reinforcement inbound: ${m.callsign}`, 'warn'); }
      if (at) this.addMarker(m);
      if (champ) this.markers.get(m.id)?.classList.add('champion');
      return m;
  }

  /** Take a mech out of the world entirely (expedition resets). */
  private removeMech(m: Mech): void {
    const i = this.mechs.indexOf(m);
    if (i >= 0) this.mechs.splice(i, 1);
    this.ais = this.ais.filter((a) => a.mech !== m);
    const b = this.bosses.find((x) => x.mech === m);
    if (b) { b.dispose(); this.bosses = this.bosses.filter((x) => x !== b); }
    this.markers.get(m.id)?.remove();
    this.markers.delete(m.id);
    this.archOf.delete(m);
    if (this.player && this.player.lockTarget === m) this.player.lockTarget = null;
    m.model.root.removeFromParent();
    m.dispose(this.physics);
  }

  private makePlayer(pos: THREE.Vector3, heading: number): void {
    this.player = new Mech(0, 0, this.loadout, this.loadout.name || 'Player', true, this.physics, pos, heading);
    this.addMech(this.player);
    this.player.model.onFootstep = () => {
      const heavy = this.player.stats.totalWeight > 75;
      audio.play(heavy ? 'heavyStep' : 'step', this.player.position, 0.7);
      if (heavy) this.effects.addShake(0.08);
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
    if (this.opts.expedition) m.confine = (x, z) => worldWalkable(x, z, 0);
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
    for (const m of this.mechs) if (m.team !== 0) this.addMarker(m);
  }

  /** Health bar and marker over an enemy. Also used for reinforcements that arrive mid-battle. */
  private addMarker(m: Mech): void {
    if (!this.overlay || this.markers.has(m.id)) return;
    const el = document.createElement('div');
    el.className = 'enemy-marker';
    el.innerHTML = '<div class="em-diamond"></div><div class="em-bar"><div class="em-armor"></div><div class="em-struct"></div></div>';
    this.overlay.appendChild(el);
    this.markers.set(m.id, el);
  }

  private project(p: THREE.Vector3, out: { x: number; y: number; behind: boolean }) {
    const v = p.clone().project(this.renderer.camera);
    const w = this.container.clientWidth, h = this.container.clientHeight;
    out.x = (v.x * 0.5 + 0.5) * w;
    out.y = (-v.y * 0.5 + 0.5) * h;
    out.behind = v.z > 1;
    return out;
  }

  private updateOverlay(dt: number): void {
    const pr = { x: 0, y: 0, behind: false };
    const cam = this.renderer.camera;
    // enemy markers
    for (const m of this.mechs) {
      const el = this.markers.get(m.id);
      if (!el) continue;
      if (!m.alive) { el.style.display = 'none'; continue; }
      const top = m.position.clone().setY(m.position.y + m.model.height + 1.2);
      this.project(top, pr);
      const d = m.position.distanceTo(this.player.position);
      if (pr.behind || d > this.player.stats.sensorRange || (this.exp && d > 70 && m.lockTarget !== this.player && this.player.lockTarget !== m)) { el.style.display = 'none'; continue; }
      el.style.display = 'block';
      el.style.transform = `translate(${pr.x}px, ${pr.y}px)`;
      (el.querySelector('.em-armor') as HTMLDivElement).style.width = `${(m.armor / m.stats.armor) * 100}%`;
      (el.querySelector('.em-struct') as HTMLDivElement).style.width = `${m.healthFraction * 100}%`;
      el.classList.toggle('targeted', this.player.lockTarget === m);
    }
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

  private onDamage(target: Mech, amount: number, attacker: Mech | null, point: THREE.Vector3): void {
    if (attacker === this.player && target !== this.player) {
      const el = document.createElement('div');
      el.className = 'dmg-number' + (amount >= 60 ? ' big' : '');
      el.textContent = String(Math.round(amount));
      this.overlay.appendChild(el);
      this.floats.push({ el, pos: point.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 1, 0)), t: 0 });
      this.hitmarker.classList.remove('show');
      void this.hitmarker.offsetWidth;
      this.hitmarker.classList.add('show');
      audio.play('hitmarker');
      if (!this.player.lockTarget) this.player.lockTarget = target;
    }
    if (target === this.player) {
      this.damageTaken += amount;
      this.effects.addShake(Math.min(0.5, amount / 120));
      if (attacker && attacker !== this.player) {
        const el = document.createElement('div');
        el.className = 'hit-indicator';
        this.overlay.appendChild(el);
        this.indicators.push({ el, from: attacker.position.clone(), t: 0 });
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
    if (this.exp) {
      if (target === this.player) { this.pushMessage('FRAME LOST', 'warn'); this.exp.onPlayerDeath(); return; }
      this.pushMessage(`${target.callsign} destroyed`, 'kill');
      if (this.player.lockTarget === target) this.player.lockTarget = null;
      this.exp.onKill(target);
      return;
    }
    if (target === this.player) {
      this.opts.duel?.net.send({ t: 'dead' });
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
    const net = this.opts.duel!.net;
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
      lk: !!this.opponent && p.lockTarget === this.opponent && p.lockProgress >= p.stats.lockTime,
      hp: p.structure,
      ar: p.armor,
      en: p.energy,
    });
    this.reloadPending = false;
  }

  private onNet(m: NetMsg): void {
    const op = this.opponent;
    if (!op) return;
    switch (m.t) {
      case 's': {
        if (!op.alive) return;
        op.netPos.set(m.p[0], m.p[1], m.p[2]);
        op.velocity.set(m.v[0], m.v[1], m.v[2]);
        op.netHeading = m.h;
        op.netGrounded = m.g;
        this.opCmd.aimPoint.set(m.a[0], m.a[1], m.a[2]);
        this.opCmd.firePrimary = m.f1;
        this.opCmd.fireSecondary = m.f2;
        this.opCmd.reload = this.opCmd.reload || m.r;
        this.opCmd.boost = m.b;
        if (m.b) this.opCmd.move.set(m.v[0], m.v[2]).normalize(); else this.opCmd.move.set(0, 0);
        op.lockTarget = m.lk ? this.player : null;
        op.lockProgress = m.lk ? op.stats.lockTime : 0;
        op.structure = Math.max(1, m.hp);
        op.armor = m.ar;
        op.energy = m.en;
        break;
      }
      case 'engaged':
        this.remoteEngaged = true;
        break;
      case 'dead':
        op.forceDestroy(this.ctx, this.player);
        break;
      case 'bye':
        if (this.phase !== 'victory' && this.phase !== 'defeat') {
          this.pushMessage('Your opponent disconnected. You win by forfeit.', 'good');
          op.forceDestroy(this.ctx, null);
        }
        break;
      default:
        break;
    }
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
    if (!this.renderer || document.hidden || (this.paused && !this.opts.duel)) return;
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
    } else if (!this.paused || (this.opts.duel && this.started)) {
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
    }
    this.renderer.render();
    this.input.endFrame();
  };

  private step(dt: number): void {
    const ctx = this.ctx;
    if (this.phase === 'intro' && this.opts.duel && !this.remoteEngaged) {
      // both pilots must click in before the countdown runs
      if (!this.waitingMsgShown) { this.waitingMsgShown = true; this.pushMessage('Waiting for your opponent to engage…', 'info'); }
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
        if (this.reserve.length && alive < (this.mission.maxActive ?? 99)) this.reserveTimer = 6;
      }
    }
    const combatLive = this.phase === 'fighting';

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

    // duel: drive the opponent puppet and stream our own state
    if (this.opponent) {
      const op = this.opponent;
      if (op.alive) {
        if (!combatLive) { this.opCmd.firePrimary = this.opCmd.fireSecondary = false; }
        op.update(dt, this.opCmd, ctx);
        this.opCmd.reload = false;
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
    } else {
      audio.musicTrack('arena');
      audio.musicCombat(true);
    }

    // boss special attacks
    for (const b of this.bosses) {
      if (!b.engaged) continue;
      const ai = this.ais.find((a) => a.mech === b.mech);
      b.update(combatLive ? dt : 0, ctx, combatLive ? (ai?.target ?? null) : null, !!ai?.canSee);
    }

    // AI
    for (const ai of this.ais) {
      if (!ai.mech.alive) continue;
      if (this.exp) {
        // a frame you shot never sleeps, however far away it is
        const sleep = this.exp.dormant(ai.mech) && (this.exp.isBoss(ai.mech) || this.ctx.time - ai.mech.lastDamageTime > PROVOKE_TIME);
        ai.mech.model.root.visible = !sleep || ai.mech.position.distanceTo(this.player.position) < 280;
        if (sleep) continue;
      }
      if (combatLive) {
        const cmd = ai.update(dt, ctx);
        ai.mech.update(dt, cmd, ctx);
      } else {
        const cmd = ai.cmd;
        cmd.move.set(0, 0);
        cmd.firePrimary = cmd.fireSecondary = cmd.jump = false;
        cmd.aimPoint.copy(this.player.center);
        ai.mech.update(dt, cmd, ctx);
      }
    }

    this.projectiles.update(dt);
    this.physics.step(dt);
    this.rig.update(dt, this.player, this.physics, this.effects.shake);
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
        return { name: m.callsign, title: b.info.title, structure: m.structure, structureMax: m.stats.structure, armor: m.armor, armorMax: m.stats.armor, shielded: b.shielded };
      })(),
      target: t
        ? {
            name: t.callsign,
            archetype: ARCHETYPES[this.archOf.get(t) ?? 'scout']?.label ?? '',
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
      scene: this.scene ? this.scene.hud() : null,
    });
  }

  /** Debug/test hook: exposes internals for automated testing. */
  debug() {
    return { player: this.player, mechs: this.mechs, ais: this.ais, phase: this.phase, time: this.time, exp: this.exp, arena: this.arena };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    audio.stopLoops();
    if (!this.renderer) return;
    this.input.dispose();
    this.projectiles.clear();
    this.unsubNet?.();
    for (const b of this.bosses) b.dispose();
    for (const m of this.mechs) m.dispose(this.physics);
    this.effects.dispose();
    this.arena.dispose();
    this.overlay?.remove();
    this.renderer.dispose();
    this.physics.dispose();
  }
}
