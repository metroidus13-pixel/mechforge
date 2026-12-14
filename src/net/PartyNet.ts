import Peer, { type DataConnection } from 'peerjs';
import type { Loadout } from '../mech/types';
import type { ArenaId } from '../data/missions';
import { MODES, type ModeId } from './modes';

/**
 * Online party link for up to four pilots. The host registers a short code with the PeerJS broker;
 * friends who type it open a WebRTC data channel to the host. The host relays every message to the
 * other guests (a star), so nobody needs more than one connection.
 *
 * No game server: in PvP each pilot simulates their own frame and is the authority on its health.
 * In co-op the host also runs the enemies.
 */

export const PROTOCOL = 2;
const PREFIX = 'mechforge-party-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I confusion
export const MAX_PARTY = 4;

export function makeCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export function cleanCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

/** What one pilot brings to the party. */
export interface PilotInfo {
  name: string;
  /** Duel build (PvP modes). */
  duel: Loadout;
  /** Expedition frame (co-op modes). */
  main: Loadout;
  /** Boss vs Boss pick. */
  boss: string;
}

export interface RosterEntry extends PilotInfo {
  slot: number;
  ready: boolean;
  /** 0 or 1 in team modes; ignored otherwise. */
  team: number;
}

/** Per-tick state of a pilot's frame, sent ~20 times a second. */
export interface NetState {
  t: 's';
  p: [number, number, number]; // position (feet)
  v: [number, number, number]; // velocity
  h: number; // leg heading
  a: [number, number, number]; // aim point
  b: boolean; // boosting
  g: boolean; // grounded
  f1: boolean; // firing primary group
  f2: boolean; // firing secondary group
  r: boolean; // reload pressed
  lk: number; // slot this pilot has a missile lock on (-1 none)
  hp: number; // structure
  ar: number; // armour
  en: number; // energy
}

/** Co-op: the host's snapshot of every enemy (id, arch, pos, heading, aim, fire, hp, armour). */
export interface NetEnemy { i: number; k: string; p: [number, number, number]; h: number; a: [number, number, number]; f1: boolean; f2: boolean; hp: number; hm: number; ar: number; am: number; tg: number; c?: string; s?: number; pa?: { primary: string; secondary: string; glow: string }; om?: number; lv?: number; b?: number;
  /** Weapons fired in the last moment (bit per weapon index); the guest fires them too. */
  w?: number;
  /** Wind-up tell: weapon index + progress (0..0.99). */
  tl?: number;
  /** Ram: wind-up progress (0..1) or 2 while charging; `ry` its lane yaw. */
  rm?: number;
  ry?: number;
  /** Support: id of the ally its aegis link is on. */
  ln?: number;
  /** Boss: phase index, and 1 during a recovery window. */
  ph?: number;
  bx?: number }

export type StartInfo = { mode: ModeId; arena: ArenaId; players: RosterEntry[]; seed: number };

export type NetMsg =
  | { t: 'hello'; v: number; pilot: PilotInfo }
  | { t: 'roster'; players: RosterEntry[]; mode: ModeId; arena: ArenaId; you?: number }
  | { t: 'ready'; ready: boolean }
  | { t: 'team'; team: number }
  | { t: 'pilot'; pilot: PilotInfo }
  | ({ t: 'start' } & StartInfo)
  | { t: 'engaged' }
  | NetState
  | { t: 'dead'; by: number }
  | { t: 'ability'; id: string; x: number; y: number; z: number; i?: number; s?: number; tg?: number }
  // co-op
  | { t: 'en'; list: NetEnemy[]; left?: number }
  | { t: 'hit'; i: number; amt: number }
  | { t: 'ev'; e: string; d?: unknown }
  | { t: 'kick'; reason: string }
  | { t: 'bye' };

export type Envelope = NetMsg & { from: number };

export type LinkStatus = 'offline' | 'registering' | 'waiting' | 'connecting' | 'connected' | 'error';

export class PartyNet {
  code = makeCode();
  status: LinkStatus = 'offline';
  error = '';
  /** The host owns the party code, the roster, the mode and the arena. */
  isHost = true;
  mySlot = 0;
  roster: RosterEntry[] = [];
  mode: ModeId = 'duel';
  arena: ArenaId = 'industrial';
  private peer: Peer | null = null;
  /** Host: one link per guest slot. Guest: the link to the host under slot 0. */
  private links = new Map<number, DataConnection>();
  private listeners = new Set<(m: Envelope) => void>();
  private statusListeners = new Set<() => void>();
  private me: () => PilotInfo = () => ({ name: 'Pilot', duel: null as unknown as Loadout, main: null as unknown as Loadout, boss: 'boss_goliath' });
  private retries = 0;

  onMessage(fn: (m: Envelope) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onStatus(fn: () => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  /** Bumps on every status or roster change (for React). */
  version = 0;
  private changed(): void {
    this.version++;
    this.statusListeners.forEach((f) => f());
  }

  private setStatus(s: LinkStatus, error = ''): void {
    this.status = s;
    this.error = error;
    this.changed();
  }

  get partySize(): number { return this.roster.length; }
  get connected(): boolean { return this.roster.length > 1 && this.status === 'connected'; }
  get inParty(): boolean { return this.isHost ? this.links.size > 0 : this.status === 'connected'; }

  /** Register with the broker. Until someone joins (or we join someone), we host a party of one. */
  open(me: () => PilotInfo): void {
    this.me = me;
    if (!this.roster.length) this.resetSolo();
    if (this.peer) return;
    if (typeof RTCPeerConnection === 'undefined') {
      this.setStatus('error', 'Online play can\'t run inside the claude.ai preview, because it blocks peer-to-peer connections.');
      return;
    }
    this.setStatus('registering');
    // ?peerhost=host:port points at a self-hosted PeerJS broker (used for local testing)
    const override = new URLSearchParams(location.search).get('peerhost');
    const opts = override
      ? { debug: 0, host: override.split(':')[0], port: Number(override.split(':')[1] || 9000), path: '/', secure: false, config: { iceServers: [] } }
      : { debug: 0 };
    const peer = new Peer(PREFIX + this.code, opts);
    this.peer = peer;
    peer.on('open', () => this.setStatus(this.links.size ? 'connected' : 'waiting'));
    peer.on('connection', (c) => this.onIncoming(c));
    peer.on('disconnected', () => {
      if (peer.destroyed || this.status === 'error') return;
      if (this.retries++ < 3) window.setTimeout(() => !peer.destroyed && peer.reconnect(), 1500 * this.retries);
    });
    peer.on('error', (e: Error & { type?: string }) => {
      if (e.type === 'unavailable-id') {
        this.peer?.destroy();
        this.peer = null;
        this.code = makeCode();
        this.open(me);
        return;
      }
      if (e.type === 'peer-unavailable') {
        const host = this.links.get(0);
        if (!this.isHost && host && !host.open) { this.links.delete(0); host.close(); this.becomeHost(); }
        this.setStatus('waiting', 'No party found with that code. Check it, and make sure your friend has the ONLINE screen open on the same version (both reload the page).');
        return;
      }
      if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' || e.type === 'browser-incompatible') { this.retries = 99; this.peer?.destroy(); this.peer = null; }
      this.setStatus('error', e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error'
        ? 'Could not reach the matchmaking server. Online play needs the hosted version of the game (claude.ai previews block it) and an internet connection.'
        : e.type === 'browser-incompatible'
          ? 'Online play can\'t run here, because this page blocks peer-to-peer connections (the claude.ai preview does).'
          : `Connection problem: ${e.type ?? e.message}`);
    });
  }

  private resetSolo(): void {
    this.isHost = true;
    this.mySlot = 0;
    this.roster = [{ ...this.me(), slot: 0, ready: false, team: 0 }];
  }

  private becomeHost(): void {
    this.isHost = true;
    this.resetSolo();
    this.changed();
  }

  /* ───────── host side ───────── */

  private onIncoming(c: DataConnection): void {
    const refuse = (why: string) => { c.on('open', () => { c.send({ t: 'kick', reason: why, from: 0 }); window.setTimeout(() => c.close(), 300); }); };
    if (!this.isHost) { refuse('That pilot has joined another party. Ask for the new code.'); return; }
    if (this.roster.length >= MAX_PARTY) { refuse('That party is full (4 pilots).'); return; }
    let slot = 1;
    while (this.links.has(slot)) slot++;
    this.links.set(slot, c);
    c.on('data', (d) => this.hostReceive(slot, d as NetMsg));
    c.on('close', () => this.hostDrop(slot));
    c.on('error', () => this.hostDrop(slot));
  }

  private hostReceive(slot: number, m: NetMsg): void {
    if (!m || typeof m !== 'object' || typeof (m as { t?: unknown }).t !== 'string') return;
    switch (m.t) {
      case 'hello': {
        if (m.v !== PROTOCOL) { this.links.get(slot)?.send({ t: 'kick', reason: 'You are on a different version of the game from the host. Both of you reload the page.', from: 0 }); return; }
        const teams = [0, 1].map((t) => this.roster.filter((r) => r.team === t).length);
        const entry: RosterEntry = { ...sanitizePilot(m.pilot), slot, ready: false, team: teams[0] <= teams[1] ? 0 : 1 };
        this.roster = [...this.roster.filter((r) => r.slot !== slot), entry].sort((a, b) => a.slot - b.slot);
        this.unready();
        this.status = 'connected';
        this.broadcastRoster();
        return;
      }
      case 'ready': this.patch(slot, { ready: !!m.ready }); return;
      case 'team': this.patch(slot, { team: m.team ? 1 : 0, ready: false }); return;
      case 'pilot': this.patch(slot, { ...sanitizePilot(m.pilot), ready: false }); return;
      case 'bye': this.hostDrop(slot); return;
      default: {
        // gameplay: deliver here and pass it on to the other guests
        const env = { ...m, from: slot } as Envelope;
        for (const [s, c] of this.links) if (s !== slot && c.open) c.send(env);
        this.deliver(env);
      }
    }
  }

  private hostDrop(slot: number): void {
    const c = this.links.get(slot);
    if (!c) return;
    this.links.delete(slot);
    c.close();
    const was = this.roster.find((r) => r.slot === slot);
    this.roster = this.roster.filter((r) => r.slot !== slot);
    this.unready();
    if (!this.links.size) this.status = this.peer ? 'waiting' : 'offline';
    this.error = was ? `${was.name} left the party.` : '';
    this.broadcastRoster();
    // in a match, everyone treats a dropped pilot as destroyed
    const env = { t: 'bye', from: slot } as Envelope;
    for (const [, l] of this.links) if (l.open) l.send(env);
    this.deliver(env);
  }

  private patch(slot: number, p: Partial<RosterEntry>): void {
    this.roster = this.roster.map((r) => (r.slot === slot ? { ...r, ...p } : r));
    this.broadcastRoster();
  }

  private unready(): void {
    this.roster = this.roster.map((r) => ({ ...r, ready: false }));
  }

  private broadcastRoster(): void {
    for (const [s, c] of this.links) if (c.open) c.send({ t: 'roster', players: this.roster, mode: this.mode, arena: this.arena, you: s, from: 0 });
    this.changed();
  }

  setMode(mode: ModeId): void {
    if (!this.isHost) return;
    this.mode = mode;
    if (!MODES[mode].arenas.includes(this.arena)) this.arena = MODES[mode].arenas[0];
    this.unready();
    this.broadcastRoster();
  }

  setArena(arena: ArenaId): void {
    if (!this.isHost) return;
    this.arena = arena;
    this.unready();
    this.broadcastRoster();
  }

  /** Host: everyone ready and the party is the right size for the mode. */
  get canStart(): boolean {
    return this.isHost && this.roster.length === MODES[this.mode].players && this.roster.every((r) => r.ready)
      && (!MODES[this.mode].teams || [0, 1].every((t) => this.roster.filter((r) => r.team === t).length === MODES[this.mode].players / 2));
  }

  /** Host: launch the match for everyone. Returns the start info for the host's own game. */
  start(): StartInfo | null {
    if (!this.canStart) return null;
    const info: StartInfo = { mode: this.mode, arena: this.arena, players: this.roster, seed: Math.floor(Math.random() * 1e9) };
    for (const [, c] of this.links) if (c.open) c.send({ t: 'start', ...info, from: 0 });
    this.unready();
    this.changed();
    return info;
  }

  /* ───────── guest side ───────── */

  /** Join a friend's party by their code. */
  join(friendCode: string): void {
    const code = cleanCode(friendCode);
    if (!this.peer || code.length !== 6) return;
    if (code === this.code) { this.setStatus(this.status, 'That is your own code. Enter your friend\'s code.'); return; }
    if (this.isHost && this.links.size) { this.setStatus(this.status, 'You are hosting a party with other pilots in it. Leave it first to join another.'); return; }
    if (!this.isHost) return;
    this.isHost = false;
    this.setStatus('connecting');
    const c = this.peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    this.links.set(0, c);
    c.on('open', () => { c.send({ t: 'hello', v: PROTOCOL, pilot: this.me() }); });
    c.on('data', (d) => {
      const m = d as Envelope;
      if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
      if (m.t === 'kick') { this.leaveHost(m.reason); return; }
      if (m.t === 'roster') {
        this.roster = m.players;
        this.mode = m.mode;
        this.arena = m.arena;
        if (typeof m.you === 'number') this.mySlot = m.you;
        this.status = 'connected';
        this.error = '';
        this.changed();
        return;
      }
      if (m.t === 'bye' && m.from === 0) { this.leaveHost('The host closed the party.'); return; }
      this.deliver(m);
    });
    c.on('close', () => { if (this.links.get(0) === c) this.leaveHost('The connection to the host was lost.'); });
    c.on('error', () => { if (this.links.get(0) === c) this.leaveHost('The connection to the host failed.'); });
    window.setTimeout(() => { if (this.status === 'connecting' && this.links.get(0) === c && !c.open) this.leaveHost('No answer from that code. Your friend\'s network may block direct connections; try again, or try from another network.'); }, 12000);
  }

  private leaveHost(reason: string): void {
    const c = this.links.get(0);
    this.links.delete(0);
    c?.close();
    const wasInMatch = !this.isHost;
    this.becomeHost();
    this.setStatus(this.peer && !this.peer.destroyed ? 'waiting' : 'offline', reason);
    if (wasInMatch) this.deliver({ t: 'bye', from: 0 } as Envelope);
  }

  /* ───────── both ───────── */

  private deliver(m: Envelope): void {
    this.listeners.forEach((f) => f(m));
  }

  /** Send to everyone else in the party. */
  send(m: NetMsg): void {
    const env = { ...m, from: this.mySlot };
    if (this.isHost) { for (const [, c] of this.links) if (c.open) c.send(env); }
    else { const c = this.links.get(0); if (c?.open) c.send(m); }
  }

  setReady(ready: boolean): void {
    if (this.isHost) this.patch(0, { ready });
    else this.send({ t: 'ready', ready });
  }

  setTeam(team: number): void {
    if (this.isHost) this.patch(0, { team, ready: false });
    else this.send({ t: 'team', team });
  }

  /** Re-send our pilot info (after changing build or boss pick). */
  updatePilot(): void {
    const pilot = this.me();
    if (this.isHost) this.patch(0, { ...pilot, ready: false });
    else this.send({ t: 'pilot', pilot });
  }

  get me_(): RosterEntry | undefined { return this.roster.find((r) => r.slot === this.mySlot); }

  /** Leave the current party (guests) or close it (host), and go back to an empty party of one. */
  leave(): void {
    if (this.isHost) {
      for (const [, c] of this.links) { if (c.open) c.send({ t: 'bye', from: 0 }); c.close(); }
      this.links.clear();
    } else {
      const c = this.links.get(0);
      if (c?.open) c.send({ t: 'bye' });
      c?.close();
      this.links.delete(0);
    }
    this.becomeHost();
    this.setStatus(this.peer && !this.peer.destroyed ? 'waiting' : 'offline');
  }

  destroy(): void {
    this.leave();
    this.peer?.destroy();
    this.peer = null;
    this.setStatus('offline');
  }
}

function sanitizePilot(p: PilotInfo): PilotInfo {
  return { name: String(p?.name ?? 'Pilot').slice(0, 24), duel: p?.duel, main: p?.main, boss: String(p?.boss ?? 'boss_goliath') };
}
