import * as THREE from 'three';
import type { AIProfile, ArchetypeId } from '../data/archetypes';
import type { CombatContext } from '../game/CombatContext';
import { emptyCommand, type Mech, type MechCommand } from '../game/Mech';
import type { WeaponState } from '../weapons/WeaponSystem';
import { LUNGE, TELLS, TOKEN_CAP, type TellSpec } from '../data/telegraphs';

export type AIState = 'patrol' | 'engage' | 'charge' | 'flank' | 'reposition' | 'retreat' | 'search' | 'evade';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
// scratch for the per-frame update (no allocations in the hot path)
const _eye = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _org = new THREE.Vector3();
const _ray = new THREE.Vector3();
const _push = new THREE.Vector3();
const _dirT = new THREE.Vector2();
const _move = new THREE.Vector2();
const _tw = new THREE.Vector2();
const _sep = new THREE.Vector2();

/**
 * Attack tokens: frames that are winding up a big attack on a target. Per kind (0 sight-line shots, 1 shells,
 * 2 lunges) only `tokenCap` of them may do so at once, so big hits come in turns instead of all landing in the
 * same second, and the pilot never has more tells of one kind to read than they can answer.
 */
const tokenHolders = new WeakMap<Mech, AIController[][]>();
const tokenKind = (w: WeaponState | null): number => (!w ? 2 : w.def.projectile === 'artillery' ? 1 : 0);

/**
 * Shared combat brain. Perception (sensor range, FOV, line of sight), a state machine for tactics,
 * steering with obstacle avoidance, predictive aiming with human-like error, and per-weapon fire control.
 * Archetype profiles tune the same machinery into distinct behaviours.
 */
/** Seconds an expedition enemy keeps hunting whoever shot it, ignoring its aggro range and leash. */
export const PROVOKE_TIME = 25;

export class AIController {
  readonly cmd: MechCommand = emptyCommand();
  state: AIState = 'patrol';
  private stateTime = 0;
  target: Mech | null = null;
  private visible = false;
  get canSee(): boolean {
    return this.visible;
  }
  private lastSeen = new THREE.Vector3();
  private lastSeenTime = -100;
  private reaction = 0;
  private perceiveT = 0;
  private thinkT = 0;
  private dest = new THREE.Vector3();
  private hasDest = false;
  private strafeDir = 1;
  private strafeT = 0;
  private stuckT = 0;
  private lastPos = new THREE.Vector3();
  private escape = new THREE.Vector2();
  private escapeT = 0;
  private aimErr = new THREE.Vector3();
  private aimErrTarget = new THREE.Vector3();
  private aimErrT = 0;
  private settle = 1;
  private dodgeCd = 0;
  private retreatCd = 0;
  private spotT = 0;
  private flankSide = Math.random() < 0.5 ? -1 : 1;
  private wanderT = 0;
  /** Heavy shot being wound up (data/telegraphs.ts). */
  private charge: WeaponState | null = null;
  private chargeIdx = -1;
  private chargeT = 0;
  private chargeSpec: TellSpec | null = null;
  private committed = false;
  /** Melee lunge: crouch (lungeT ≥ 0), then rush (rushT ≥ 0). */
  private lungeT = -1;
  private rushT = -1;
  private lungeCd = 0;
  private meleeIdx = -1;
  /** Seconds the target has kept its guns on this frame (flankers juke, snipers relocate). */
  private aimedT = 0;
  private evadeCd = 0;
  /** Share of total health lost recently (decays ~55% a second); `hpPrev` is the last sample. */
  private hurt = 0;
  private hpPrev = -1;
  /** True while this frame holds an attack token on its target; `holdStamp` is the last time it confirmed it. */
  holding = false;
  holdKind = 0;
  holdStamp = 0;
  private now = 0;
  /** How many frames may wind up a big attack on one target at once; 0 = no limit (bosses). */
  tokenCap = TOKEN_CAP;
  /** Expedition: only notice enemies this close (unless shot), and forget them past `leash` from `home`. */
  aggroRange = Infinity;
  home: THREE.Vector3 | null = null;
  leash = Infinity;

  constructor(readonly mech: Mech, readonly profile: AIProfile, readonly archetype: ArchetypeId, private navPoints: THREE.Vector3[], private arenaHalf: number) {
    this.lastPos.copy(mech.position);
    this.reaction = profile.reaction;
    this.meleeIdx = mech.weapons.states.findIndex((w) => w.def.projectile === 'melee');
  }

  private enemiesOf(ctx: CombatContext): Mech[] {
    return ctx.mechs.filter((m) => m.alive && m.team !== this.mech.team);
  }

  private hasLOS(ctx: CombatContext, from: THREE.Vector3, to: THREE.Vector3): boolean {
    tmpA.subVectors(to, from);
    const d = tmpA.length();
    if (d < 0.1) return true;
    tmpA.divideScalar(d);
    return !ctx.physics.raycast(from, tmpA, d - 1, undefined, true);
  }

  private eye(out: THREE.Vector3): THREE.Vector3 {
    const m = this.mech;
    return out.set(m.position.x, m.position.y + m.model.height * 0.85, m.position.z);
  }

  private setState(s: AIState): void {
    if (this.state !== s) {
      this.state = s;
      this.stateTime = 0;
      this.hasDest = false;
    }
  }

  /* ───────── perception ───────── */

  private perceive(ctx: CombatContext): void {
    const m = this.mech;
    const eye = this.eye(_eye);
    let best: Mech | null = null;
    let bestScore = Infinity;
    let seenAny = false;
    for (const e of this.enemiesOf(ctx)) {
      const c = e.center;
      const d = c.distanceTo(m.position);
      const attackedByIt = m.lastAttacker === e && ctx.time - m.lastDamageTime < 3;
      // shot from any range: the frame turns on its attacker at once and hunts it for a while
      const provoked = m.lastAttacker === e && ctx.time - m.lastDamageTime < PROVOKE_TIME;
      if (attackedByIt) { this.lastSeen.copy(e.position); this.lastSeenTime = ctx.time; }
      if (d > Math.min(m.stats.sensorRange, this.aggroRange) && !provoked) continue;
      const ang = Math.abs(wrap(Math.atan2(c.x - m.position.x, c.z - m.position.z) - m.torsoYaw));
      const los = this.hasLOS(ctx, eye, c);
      const sees = los && (ang < this.profile.fov || d < 45 || provoked || e.boosting && d < 120);
      if (!sees && !provoked) continue;
      seenAny = seenAny || los;
      const score = d + (e === this.target ? -30 : 0) + (attackedByIt ? -40 : 0);
      if (score < bestScore) { bestScore = score; best = e; }
      if (los) {
        if (e === this.target || !this.target) { this.lastSeen.copy(e.position); this.lastSeenTime = ctx.time; }
      }
    }
    if (best && best !== this.target) {
      if (!this.target) this.reaction = this.profile.reaction;
      this.target = best;
      this.settle = 1;
      this.lastSeen.copy(best.position);
      this.lastSeenTime = ctx.time;
    }
    this.visible = !!this.target && this.target.alive && seenAny && this.hasLOS(ctx, eye, this.target.center);
    if (this.target && !this.target.alive) { this.target = null; this.visible = false; }
    // leashed (expedition) enemies give up once you leave their patch and walk back home
    const hunting = !!this.target && m.lastAttacker === this.target && ctx.time - m.lastDamageTime < PROVOKE_TIME;
    if (this.home && this.target && !hunting && this.target.position.distanceTo(this.home) > this.leash) {
      this.target = null; this.visible = false; this.lastSeenTime = -100;
    }
    m.lockTarget = this.target;
  }

  /* ───────── decision making ───────── */

  private think(ctx: CombatContext): void {
    const m = this.mech;
    const p = this.profile;
    const t = this.target;
    const hp = m.structure + m.armor;
    this.hurt = this.hurt * 0.82 + (this.hpPrev >= 0 ? Math.max(0, this.hpPrev - hp) : 0) / Math.max(1, m.stats.structure + m.stats.armor);
    this.hpPrev = hp;
    if (!t) {
      this.setState(ctx.time - this.lastSeenTime < 10 && this.lastSeenTime > 0 ? 'search' : 'patrol');
      return;
    }
    if (!this.visible && ctx.time - this.lastSeenTime > 1.5) {
      this.setState(ctx.time - this.lastSeenTime > 12 ? 'patrol' : 'search');
      return;
    }
    const dist = t.position.distanceTo(m.position);
    const hf = m.healthFraction;

    // fall back to cover when badly damaged or overheated (archetypes that care)
    if (this.retreatCd <= 0 && p.retreatHealth > 0 && (hf < p.retreatHealth || (m.overheated && p.aggression < 0.7))) {
      this.setState('retreat');
      this.retreatCd = 18;
      return;
    }
    if (this.state === 'retreat' && this.stateTime < 5) return;

    // juke: a flanker that has been tracked for a moment breaks the line with a boosted sidestep
    if (this.state === 'evade' && this.stateTime < 0.9) return;
    if (p.flanker && this.evadeCd <= 0 && this.aimedT > 0.6 && this.lungeT < 0 && this.rushT < 0 && !this.charge) {
      this.setState('evade');
      this.evadeCd = 3 + Math.random() * 1.5;
      this.strafeDir *= -1;
      this.flankSide *= -1;
      this.cmd.jump = Math.random() < 0.6;
      return;
    }

    if (p.meleeHunter) {
      this.setState('charge');
      return;
    }
    if (this.archetype === 'sniper' || this.archetype === 'spotter' || this.archetype === 'lancer') {
      const tooClose = dist < p.preferredRange[0] * 0.75;
      // taking real punishment at its firing spot, a marksman relocates instead of trading shots
      const pressured = this.stateTime > 2.5 && this.hurt > 0.07;
      if (this.state !== 'reposition' && !this.charge && (tooClose || pressured || this.stateTime > p.repositionAfter || !this.visible)) {
        this.setState('reposition');
        return;
      }
      if (this.state === 'reposition' && (!this.hasDest || this.stateTime > 8)) this.setState('engage');
      if (this.state === 'reposition') return;
      this.setState('engage');
      return;
    }
    if (p.flanker) {
      // exploit an opponent who is overheated or reloading, otherwise alternate flank/engage
      const vulnerable = t.overheated || t.weapons.states.every((w) => w.reloading || w.def.magazine === 0);
      if (vulnerable || (this.state === 'engage' && this.stateTime > 6)) { this.setState('flank'); return; }
      if (this.state === 'flank' && this.stateTime > 7) { this.setState('engage'); this.flankSide *= -1; return; }
      if (this.state !== 'flank') this.setState('engage');
      return;
    }
    this.setState('engage');
  }

  /* ───────── destination selection ───────── */

  private pickPoint(score: (p: THREE.Vector3) => number): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bestS = -Infinity;
    // evaluate a random subset for cost and variety
    const n = this.navPoints.length;
    for (let i = 0; i < 70; i++) {
      const p = this.navPoints[Math.floor(Math.random() * n)];
      const s = score(p);
      if (s > bestS) { bestS = s; best = p; }
    }
    return best;
  }

  private chooseDestination(ctx: CombatContext): void {
    const m = this.mech;
    const t = this.target;
    const p = this.profile;
    switch (this.state) {
      case 'patrol': {
        this.wanderT -= 0.25;
        if (!this.hasDest || this.wanderT <= 0 || m.position.distanceTo(this.dest) < 8) {
          const q = this.pickPoint((pt) => -Math.abs(pt.distanceTo(m.position) - 45) + Math.random() * 20);
          if (q) { this.dest.copy(q); this.hasDest = true; this.wanderT = 12; }
        }
        break;
      }
      case 'search':
        this.dest.copy(this.lastSeen);
        this.hasDest = true;
        if (m.position.distanceTo(this.lastSeen) < 10) this.setState('patrol');
        break;
      case 'retreat': {
        if (!this.hasDest && t) {
          const eyeT = t.center;
          const q = this.pickPoint((pt) => {
            const away = pt.distanceTo(t.position);
            const near = pt.distanceTo(m.position);
            const covered = this.hasLOS(ctx, tmpB.set(pt.x, 5, pt.z), eyeT) ? 0 : 60;
            return covered + Math.min(away, 120) * 0.5 - near * 0.6;
          });
          if (q) { this.dest.copy(q); this.hasDest = true; }
        }
        break;
      }
      case 'reposition': {
        if (!this.hasDest && t) {
          const [lo, hi] = p.preferredRange;
          const eyeT = t.center;
          const q = this.pickPoint((pt) => {
            const d = pt.distanceTo(t.position);
            const rangeScore = d < lo ? -(lo - d) * 2 : d > hi ? -(d - hi) : 20;
            const los = this.hasLOS(ctx, tmpB.set(pt.x, 6, pt.z), eyeT) ? 40 : -30;
            const travel = pt.distanceTo(m.position);
            return rangeScore + los - travel * 0.25 + (travel > 20 ? 10 : 0);
          });
          if (q) { this.dest.copy(q); this.hasDest = true; }
        }
        break;
      }
      case 'flank': {
        if (t) {
          const range = (p.preferredRange[0] + p.preferredRange[1]) * 0.4;
          const ang = t.torsoYaw + Math.PI * 0.6 * this.flankSide;
          this.dest.set(t.position.x + Math.sin(ang) * range, 0, t.position.z + Math.cos(ang) * range);
          this.hasDest = true;
        }
        break;
      }
      case 'charge':
        if (t) { this.dest.copy(t.position); this.hasDest = true; }
        break;
      default:
        this.hasDest = false;
    }
    const lim = this.arenaHalf - 8;
    this.dest.x = THREE.MathUtils.clamp(this.dest.x, -lim, lim);
    this.dest.z = THREE.MathUtils.clamp(this.dest.z, -lim, lim);
  }

  /* ───────── main update ───────── */

  update(dt: number, ctx: CombatContext): MechCommand {
    const m = this.mech;
    const p = this.profile;
    const c = this.cmd;
    this.now = ctx.time;
    this.stateTime += dt;
    this.retreatCd -= dt;
    this.dodgeCd -= dt;
    this.evadeCd -= dt;
    this.lungeCd -= dt;
    c.jump = false;
    c.reload = false;
    c.firePrimary = c.fireSecondary = false;

    this.perceiveT -= dt;
    if (this.perceiveT <= 0) { this.perceiveT = 0.2; this.perceive(ctx); }
    this.thinkT -= dt;
    if (this.thinkT <= 0) { this.thinkT = 0.25; this.trackAimedAt(0.25); this.think(ctx); this.chooseDestination(ctx); }
    if (this.target && this.reaction > 0) this.reaction -= dt;

    const t = this.target;
    const toT = t ? tmpA.subVectors(t.position, m.position).setY(0) : null;
    const dist = toT ? toT.length() : Infinity;
    const dirT = toT && dist > 0.01 ? _dirT.set(toT.x / dist, toT.z / dist) : _dirT.set(0, 0);

    /* movement intent */
    const move = _move.set(0, 0);
    let wantBoost = false;
    if (this.state === 'engage' && t) {
      let [lo, hi] = p.preferredRange;
      const vulnerable = t.overheated;
      if (vulnerable) { lo *= 0.6; hi *= 0.6; }
      if (dist > hi) { move.copy(dirT); wantBoost = dist > hi + 40; }
      else if (dist < lo) move.copy(dirT).negate();
      // strafe perpendicular to the target
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        this.strafeT = p.strafeSwitch * (0.6 + Math.random() * 0.8);
        if (Math.random() < 0.7) this.strafeDir *= -1;
      }
      move.x += -dirT.y * this.strafeDir * p.strafe;
      move.y += dirT.x * this.strafeDir * p.strafe;
      if (!this.visible && this.lastSeenTime > 0) move.add(this.towards(this.lastSeen));
      if (p.strafe > 0.8 && m.energy > m.stats.energyCapacity * 0.5) wantBoost = true;
    } else if (this.state === 'charge' && t) {
      move.copy(dirT);
      if (dist < 6) move.set(-dirT.y * this.strafeDir, dirT.x * this.strafeDir).multiplyScalar(0.5);
      wantBoost = dist > 18;
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeT = 2; this.strafeDir *= -1; }
      if (dist > 18 && dist < 90) { move.x += -dirT.y * this.strafeDir * 0.35; move.y += dirT.x * this.strafeDir * 0.35; }
      if (!this.visible) move.copy(this.towards(this.lastSeen));
    } else if (this.state === 'evade' && t) {
      // boosted sidestep, slightly away from the target
      move.set(-dirT.y * this.strafeDir - dirT.x * 0.25, dirT.x * this.strafeDir - dirT.y * 0.25);
      wantBoost = true;
    } else if (this.hasDest) {
      move.copy(this.towards(this.dest));
      const dd = Math.hypot(this.dest.x - m.position.x, this.dest.z - m.position.z);
      if (dd < 4) move.set(0, 0);
      wantBoost = dd > 35 && this.state !== 'patrol';
      if (this.state === 'retreat' || this.state === 'reposition') wantBoost = dd > 12;
    }
    if (move.lengthSq() > 1) move.normalize();

    this.avoid(move, ctx);
    this.unstick(move, dt);
    c.move.copy(move);
    const energyFrac = m.energy / m.stats.energyCapacity;
    c.boost = wantBoost && energyFrac > 1 - p.boostUse * (this.state === 'evade' ? 1 : 0.8) && move.lengthSq() > 0.1;

    /* evasion: react to projectiles heading this way */
    if (this.dodgeCd <= 0 && t && this.reaction <= 0 && this.lungeT < 0) {
      const threats = ctx.projectiles.threatsTo(m, 0.9);
      if (threats > 0) {
        this.dodgeCd = 0.9;
        if (Math.random() < p.dodgeChance) {
          const side = Math.random() < 0.5 ? -1 : 1;
          c.move.set(-dirT.y * side, dirT.x * side);
          c.jump = true;
          this.strafeDir = side;
        }
      }
    }

    /* melee lunge: plant, glow, then rush */
    if (this.lungeT >= 0 || this.rushT >= 0 || (p.meleeHunter && this.state === 'charge')) this.stepLunge(dt, dist, dirT);

    /* aiming */
    this.aim(dt, ctx);
    c.jumpHeld = c.jump || (m.airborne && m.velocity.y > -2 && this.state !== 'patrol' && Math.random() < 0.5);

    /* firing */
    if (this.charge) this.stepCharge(dt, ctx, dist);
    if (t && this.visible && this.reaction <= 0) this.fire(ctx, dist);
    if (!this.charge && this.lungeT < 0) { m.telegraph = 0; m.telegraphCommit = false; }
    if (this.holding && !this.charge && this.lungeT < 0 && this.rushT < 0) this.releaseToken();
    if (this.holding) this.holdStamp = ctx.time;
    return c;
  }

  /** Stop every wind-up at once (stagger, phase change, death). */
  cancelTells(): void {
    this.charge = null;
    this.committed = false;
    if (this.lungeT >= 0) this.lungeCd = 1.2;
    this.lungeT = this.rushT = -1;
    this.mech.telegraph = 0;
    this.mech.telegraphCommit = false;
    this.releaseToken();
  }

  /* ───────── attack tokens ───────── */

  private takeToken(t: Mech, kind: number): boolean {
    if (this.tokenCap <= 0) return true;
    let lists = tokenHolders.get(t);
    if (!lists) tokenHolders.set(t, (lists = [[], [], []]));
    if (this.holding && this.holdKind !== kind) this.releaseToken();
    const list = lists[kind];
    // drop holders that died, moved on, or stopped updating (removed from the battle, asleep)
    for (let i = list.length - 1; i >= 0; i--) {
      const h = list[i];
      if (h !== this && (!h.mech.alive || !h.holding || h.holdKind !== kind || h.target !== t || this.now - h.holdStamp > 0.5)) list.splice(i, 1);
    }
    if (!list.includes(this)) {
      if (list.length >= this.tokenCap) return false;
      list.push(this);
    }
    this.holding = true;
    this.holdKind = kind;
    this.holdStamp = this.now;
    return true;
  }

  private releaseToken(): void {
    if (!this.holding) return;
    this.holding = false;
    const t = this.target;
    const list = t ? tokenHolders.get(t)?.[this.holdKind] : undefined;
    if (list) { const i = list.indexOf(this); if (i >= 0) list.splice(i, 1); }
  }

  /** How long the target has kept its aim on this frame (checked every think tick). */
  private trackAimedAt(step: number): void {
    const t = this.target;
    if (!t || !this.visible) { this.aimedT = 0; return; }
    const m = this.mech;
    // distance from this frame to the target's line of fire (its eye → aim point)
    _org.set(t.position.x, t.position.y + t.model.height * 0.8, t.position.z);
    _ray.subVectors(t.aimPoint, _org);
    const len = _ray.length();
    if (len < 1) { this.aimedT = 0; return; }
    _ray.divideScalar(len);
    const c = m.center;
    tmpB.subVectors(c, _org);
    const along = tmpB.dot(_ray);
    const off = along > 0 ? tmpB.addScaledVector(_ray, -along).length() : Infinity;
    if (off < m.model.radius * 1.8 + 1) this.aimedT += step;
    else this.aimedT = Math.max(0, this.aimedT - step * 2);
  }

  /* ───────── heavy shot wind-up ───────── */

  private beginCharge(w: WeaponState, idx: number, spec: TellSpec): void {
    this.charge = w;
    this.chargeIdx = idx;
    this.chargeT = 0; // starts while the weapon still cools down (fire() waits until cooldown ≤ windup)
    this.chargeSpec = spec;
    this.committed = false;
  }

  private stepCharge(dt: number, ctx: CombatContext, dist: number): void {
    const w = this.charge!;
    const spec = this.chargeSpec!;
    const m = this.mech;
    const t = this.target;
    if (!t || !t.alive || !this.visible || m.staggerT > 0 || m.overheated || w.reloading || dist > w.def.range * 1.15 || this.state === 'evade') {
      this.cancelTells();
      return;
    }
    this.chargeT += dt;
    const left = spec.windup - this.chargeT;
    if (!this.committed && spec.commit > 0 && left <= spec.commit) {
      // lock the aim: lead the target as it moves now; a pilot who changes course at the flash slips the shot
      this.committed = true;
      const speed = w.def.projectileSpeed;
      const flight = speed > 0 ? t.center.distanceTo(m.center) / speed : 0;
      this.cmd.aimPoint.copy(t.center).addScaledVector(t.velocity, (left + flight) * 0.9).add(this.aimErr);
    }
    m.telegraph = Math.min(1, this.chargeT / spec.windup);
    m.telegraphWeapon = this.chargeIdx;
    m.telegraphCommit = this.committed;
    // brace: the frame plants itself for the shot
    this.cmd.move.multiplyScalar(spec.brace);
    this.cmd.boost = false;
    if (left > 0 || w.cooldown > 0) return;
    const aimDir = Math.atan2(this.cmd.aimPoint.x - m.position.x, this.cmd.aimPoint.z - m.position.z);
    // wait (still telegraphed) for the torso to come round, but not for long
    if (Math.abs(wrap(aimDir - m.torsoYaw)) > 0.35 && left > -0.6) return;
    if (Math.abs(wrap(aimDir - m.torsoYaw)) <= 0.35) m.weapons.tryFire(w, ctx);
    this.charge = null;
    this.committed = false;
  }

  /* ───────── melee lunge ───────── */

  private stepLunge(dt: number, dist: number, dirT: THREE.Vector2): void {
    const m = this.mech;
    const t = this.target;
    const c = this.cmd;
    const melee = this.meleeIdx >= 0 ? m.weapons.states[this.meleeIdx] : null;
    if (!t || !t.alive || !melee || m.staggerT > 0) { if (this.lungeT >= 0 || this.rushT >= 0) this.cancelTells(); return; }
    const gap = dist - t.model.radius - m.model.radius;
    if (this.lungeT < 0 && this.rushT < 0) {
      if (this.lungeCd > 0 || !this.visible || this.reaction > 0 || gap < LUNGE.min || gap > LUNGE.max || !m.grounded || this.charge) return;
      if (!this.takeToken(t, 2)) { this.lungeCd = 0.6; return; }
      this.lungeT = 0;
      m.model.land(0.55); // crouch into it
    }
    if (this.lungeT >= 0) {
      this.lungeT += dt;
      c.move.multiplyScalar(0.12);
      c.boost = false;
      c.jump = false;
      m.telegraph = Math.min(1, this.lungeT / LUNGE.windup);
      m.telegraphWeapon = this.meleeIdx;
      m.telegraphCommit = this.lungeT > LUNGE.windup * 0.7;
      if (this.lungeT >= LUNGE.windup) {
        this.lungeT = -1;
        this.rushT = 0;
        m.push(_push.set(dirT.x, 0, dirT.y), LUNGE.push);
        m.telegraph = 0;
        m.telegraphCommit = false;
      }
      return;
    }
    // rush: straight in on boost until the blade is in reach
    this.rushT += dt;
    c.move.set(dirT.x, dirT.y);
    c.boost = true;
    if (gap < melee.def.range * 0.9 || this.rushT > LUNGE.rush) {
      this.rushT = -1;
      this.lungeCd = LUNGE.cooldown * (0.8 + Math.random() * 0.4);
      this.releaseToken();
    }
  }

  private towards(p: THREE.Vector3): THREE.Vector2 {
    const v = _tw.set(p.x - this.mech.position.x, p.z - this.mech.position.z);
    const l = v.length();
    return l > 0.01 ? v.divideScalar(l) : v;
  }

  /** Feeler rays against level geometry + separation from other mechs + arena bounds. */
  private avoid(move: THREE.Vector2, ctx: CombatContext): void {
    const m = this.mech;
    if (move.lengthSq() < 0.01) return;
    const origin = _org.set(m.position.x, m.position.y + 2.2, m.position.z);
    const base = Math.atan2(move.x, move.y);
    const look = 6 + m.horizontalSpeed * 0.6;
    const probe = (a: number) => {
      const h = ctx.physics.raycast(origin, _ray.set(Math.sin(a), 0, Math.cos(a)), look, undefined, true);
      return h ? h.distance : look;
    };
    const f = probe(base);
    if (f < look) {
      const l = probe(base + 0.7), r = probe(base - 0.7);
      const l2 = probe(base + 1.4), r2 = probe(base - 1.4);
      let turn = l + l2 * 0.5 >= r + r2 * 0.5 ? 1 : -1;
      if (Math.max(l, r, l2, r2) < look * 0.4) turn *= 2;
      const strength = 1 - f / look;
      const na = base + turn * (0.7 + strength * 0.9);
      const len = move.length();
      move.set(Math.sin(na) * len, Math.cos(na) * len);
    }
    for (const o of ctx.mechs) {
      if (o === m || !o.alive) continue;
      const dx = m.position.x - o.position.x, dz = m.position.z - o.position.z;
      const d = Math.hypot(dx, dz);
      const minD = (o.model.radius + m.model.radius) * 2.2;
      if (d < minD && d > 0.01) move.add(_sep.set(dx / d, dz / d).multiplyScalar((1 - d / minD) * 1.2));
    }
    const lim = this.arenaHalf - 10;
    if (m.position.x > lim) move.x -= 1;
    if (m.position.x < -lim) move.x += 1;
    if (m.position.z > lim) move.y -= 1;
    if (m.position.z < -lim) move.y += 1;
    if (move.lengthSq() > 1) move.normalize();
  }

  private unstick(move: THREE.Vector2, dt: number): void {
    const m = this.mech;
    if (this.escapeT > 0) {
      this.escapeT -= dt;
      move.copy(this.escape);
      return;
    }
    if (move.lengthSq() > 0.25) {
      this.stuckT += dt;
      if (this.stuckT > 1.2) {
        const moved = m.position.distanceTo(this.lastPos);
        if (moved < 1.5) {
          const a = Math.atan2(move.x, move.y) + (Math.random() < 0.5 ? 1 : -1) * (1.6 + Math.random());
          this.escape.set(Math.sin(a), Math.cos(a));
          this.escapeT = 1.0 + Math.random() * 0.6;
          this.cmd.jump = Math.random() < 0.5;
          this.hasDest = false;
        }
        this.stuckT = 0;
        this.lastPos.copy(m.position);
      }
    } else {
      this.stuckT = 0;
      this.lastPos.copy(m.position);
    }
  }

  /** Lead the target with the primary weapon's projectile speed and add settling aim error. */
  private aim(dt: number, ctx: CombatContext): void {
    const m = this.mech;
    const c = this.cmd;
    const t = this.target;
    if (!t) {
      // look where we're going
      const look = this.hasDest ? this.dest : tmpB.set(m.position.x + Math.sin(m.heading) * 40, 0, m.position.z + Math.cos(m.heading) * 40);
      c.aimPoint.set(look.x, m.position.y + m.model.height * 0.7, look.z);
      return;
    }
    // a locked heavy shot keeps the aim it committed to
    if (this.committed) return;
    const aimAt = this.visible ? _aim.copy(t.center) : _aim.copy(this.lastSeen).setY(t.position.y + t.model.height * 0.55);
    // while winding up a direct-fire heavy shot, lead with that weapon (a beam needs no lead)
    const ch = this.charge && this.charge.def.projectile !== 'artillery' ? this.charge : null;
    const ref = ch ?? this.primaryRef();
    const speed = ref?.def.projectileSpeed ?? 0;
    const dist = aimAt.distanceTo(m.center);
    if (speed > 0 && this.visible) {
      const tFlight = dist / speed;
      aimAt.addScaledVector(t.velocity, tFlight * 0.9);
      if (t.airborne) aimAt.y -= 12 * tFlight * tFlight * 0.5; // anticipate falling
    }
    // human-like error: bigger right after target switches and against fast / airborne targets
    this.settle = Math.max(0, this.settle - dt / this.profile.aimSettle);
    this.aimErrT -= dt;
    if (this.aimErrT <= 0) {
      this.aimErrT = 0.35;
      const mag = dist * Math.tan(this.profile.aimError * (1 + this.settle * 2.5) * (1 + t.horizontalSpeed / 18) * (t.airborne ? 1.3 : 1));
      this.aimErrTarget.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.6, Math.random() - 0.5).normalize().multiplyScalar(mag * Math.random());
    }
    this.aimErr.lerp(this.aimErrTarget, Math.min(1, dt * 4));
    c.aimPoint.copy(aimAt).add(this.aimErr);
    void ctx;
  }

  private primaryRef(): WeaponState | undefined {
    return this.mech.weapons.states.find((w) => w.def.projectileSpeed > 0 && w.def.projectile !== 'artillery' && w.def.projectile !== 'missile');
  }

  /** Fire each weapon individually when its own range, aim and heat conditions are met. */
  private fire(ctx: CombatContext, dist: number): void {
    const m = this.mech;
    const t = this.target!;
    const p = this.profile;
    const aimDir = Math.atan2(this.cmd.aimPoint.x - m.position.x, this.cmd.aimPoint.z - m.position.z);
    const aligned = Math.abs(wrap(aimDir - m.torsoYaw)) < 0.3;
    if (!aligned || m.staggerT > 0) return;
    this.spotT += 0.016;
    const states = m.weapons.states;
    for (let i = 0; i < states.length; i++) {
      const w = states[i];
      const d = w.def;
      if (m.heat + d.heat > p.heatLimit && d.heat > 1) continue;
      if (m.energy - d.energy < m.stats.energyCapacity * 0.15 && d.energy > 0 && d.projectile !== 'melee') continue;
      if (d.projectile === 'melee') {
        if (dist - t.model.radius - m.model.radius < d.range) m.weapons.tryFire(w, ctx);
        continue;
      }
      if (dist > d.range * 1.1) continue;
      if (d.projectile === 'missile' && !m.lockedTarget && dist > 60) continue;
      if (d.projectile === 'artillery' && dist < 35) continue;
      if (d.category === 'shotgun' && dist > d.range * 0.9) continue;
      const tell = TELLS[d.category];
      if (tell) {
        // heavy weapons are announced: wind up (in turns with the other frames on this target), then release
        if (this.charge || this.lungeT >= 0 || this.rushT >= 0 || this.state === 'evade') continue;
        if (w.reloading || w.burstLeft > 0 || w.cooldown > tell.windup) continue;
        if (d.magazine > 0 && w.ammo <= 0) { m.weapons.tryFire(w, ctx); continue; } // starts the reload
        if (m.energy < d.energy || !this.takeToken(t, tokenKind(w))) continue;
        this.beginCharge(w, i, tell);
        continue;
      }
      m.weapons.tryFire(w, ctx);
    }
  }
}
