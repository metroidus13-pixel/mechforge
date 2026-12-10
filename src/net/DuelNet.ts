import Peer, { type DataConnection } from 'peerjs';
import type { Loadout } from '../mech/types';
import type { ArenaId } from '../data/missions';

/**
 * Peer-to-peer duel link. Each player registers a short code with the public PeerJS broker;
 * typing a friend's code opens a direct WebRTC data channel between the two browsers.
 * No game server: each side simulates its own mech and streams its state to the other.
 */

export const PROTOCOL = 1;
const PREFIX = 'mechforge-duel-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I confusion

export function makeCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export function cleanCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

/** Per-tick state of a pilot's mech, sent ~20 times a second. */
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
  lk: boolean; // missile lock on the receiver
  hp: number; // structure
  ar: number; // armour
  en: number; // energy
}

export type NetMsg =
  | { t: 'hello'; v: number; name: string; loadout: Loadout }
  | { t: 'ready'; ready: boolean }
  | { t: 'arena'; arena: ArenaId }
  | { t: 'start'; arena: ArenaId; hostSpawn: 0 }
  | { t: 'engaged' }
  | NetState
  | { t: 'dead' }
  | { t: 'rematch' }
  | { t: 'bye' };

export type LinkStatus = 'offline' | 'registering' | 'waiting' | 'connecting' | 'connected' | 'error';

export class DuelNet {
  code = makeCode();
  status: LinkStatus = 'offline';
  error = '';
  /** True for the player who received the connection: they pick the arena and start the match. */
  isHost = false;
  remoteName = '';
  remoteLoadout: Loadout | null = null;
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private listeners = new Set<(m: NetMsg) => void>();
  private statusListeners = new Set<() => void>();

  onMessage(fn: (m: NetMsg) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onStatus(fn: () => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private setStatus(s: LinkStatus, error = ''): void {
    this.status = s;
    this.error = error;
    this.statusListeners.forEach((f) => f());
  }

  private meName = 'Pilot';
  private meLoadout: (() => Loadout) | null = null;

  /** Register this browser's code with the broker so a friend can call it. */
  open(name: string, loadout: () => Loadout): void {
    this.meName = name;
    this.meLoadout = loadout;
    if (this.peer) return;
    // claude.ai previews (and some privacy setups) remove WebRTC entirely
    if (typeof RTCPeerConnection === 'undefined') {
      this.setStatus('error', 'Duels can\'t run inside the claude.ai preview, because it blocks peer-to-peer connections.');
      return;
    }
    this.setStatus('registering');
    // ?peerhost=host:port points at a self-hosted PeerJS broker (used for local testing)
    const override = new URLSearchParams(location.search).get('peerhost');
    const opts = override
      ? { debug: 0, host: override.split(':')[0], port: Number(override.split(':')[1] || 9000), path: '/', secure: false, config: { iceServers: [] } }
      : { debug: 0 };
    const peer = new Peer(PREFIX + this.code, opts);
    let retries = 0;
    this.peer = peer;
    peer.on('open', () => this.setStatus('waiting'));
    peer.on('connection', (c) => {
      const busy = () => { c.on('open', () => { c.send({ t: 'bye' }); c.close(); }); };
      if (this.conn?.open) { busy(); return; }
      if (this.conn) {
        // both pilots typed each other's code at once: keep exactly one of the two links (the higher code hosts)
        if (PREFIX + this.code < c.peer) { busy(); return; }
        const mine = this.conn;
        this.conn = null;
        mine.close();
      }
      this.isHost = true;
      this.attach(c);
    });
    peer.on('disconnected', () => {
      // lost the broker (not the friend): retry a few times, then report
      if (peer.destroyed || this.status === 'error') return;
      if (retries++ < 3) window.setTimeout(() => !peer.destroyed && peer.reconnect(), 1500 * retries);
    });
    peer.on('error', (e: Error & { type?: string }) => {
      if (e.type === 'unavailable-id') {
        // code collision: pick another and retry
        this.peer?.destroy();
        this.peer = null;
        this.code = makeCode();
        this.open(name, loadout);
        return;
      }
      if (e.type === 'peer-unavailable') {
        if (this.conn && !this.conn.open) { const c = this.conn; this.conn = null; c.close(); }
        this.setStatus(this.conn ? this.status : 'waiting', 'No pilot found with that code. Check it, and make sure your friend has the 1V1 DUEL screen open on the same version (both reload the page).');
      }
      else {
        if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' || e.type === 'browser-incompatible') { retries = 99; this.peer?.destroy(); this.peer = null; }
        this.setStatus('error', e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error'
        ? 'Could not reach the matchmaking server. Duels need the hosted version of the game (claude.ai previews block it) and an internet connection.'
        : e.type === 'browser-incompatible'
          ? 'Duels can\'t run here, because this page blocks peer-to-peer connections (the claude.ai preview does).'
          : `Connection problem: ${e.type ?? e.message}`);
      }
    });
  }

  /** Call a friend by their code. */
  connect(friendCode: string, name: string, loadout: () => Loadout): void {
    const code = cleanCode(friendCode);
    if (!this.peer || code.length !== 6) return;
    this.meName = name;
    this.meLoadout = loadout;
    // already linking or linked (e.g. the friend's call arrived first): don't open a second link
    if (this.conn) return;
    if (code === this.code) { this.setStatus(this.status, 'That is your own code. Enter your friend\'s code.'); return; }
    this.isHost = false;
    this.setStatus('connecting');
    const c = this.peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    this.attach(c);
    // the broker reports unknown codes as a peer error; also give up after a while
    window.setTimeout(() => { if (this.status === 'connecting' && this.conn === c && !c.open) { this.conn = null; c.close(); this.setStatus('waiting', 'No answer from that code. Your friend\'s network may block direct connections; try again, or try from another network.'); } }, 12000);
  }

  private attach(c: DataConnection): void {
    this.conn = c;
    c.on('open', () => {
      this.setStatus('connected');
      // always the latest build: the lobby may have changed it since the code was opened
      if (this.meLoadout) this.send({ t: 'hello', v: PROTOCOL, name: this.meName, loadout: this.meLoadout() });
    });
    c.on('data', (d) => {
      const m = d as NetMsg;
      if (!m || typeof m !== 'object' || typeof (m as { t?: unknown }).t !== 'string') return;
      if (m.t === 'hello') {
        if (m.v !== PROTOCOL) { this.setStatus('error', 'Your friend is on a different version of the game. Both of you reload the page.'); return; }
        this.remoteName = String(m.name).slice(0, 24);
        this.remoteLoadout = m.loadout;
        this.setStatus('connected');
      }
      if (m.t === 'bye') { this.drop('Your friend left the duel.'); return; }
      this.listeners.forEach((f) => f(m));
    });
    c.on('close', () => { if (this.conn === c) this.drop('The connection to your friend was lost.'); });
    c.on('error', () => { if (this.conn === c) this.drop('The connection to your friend failed.'); });
  }

  private drop(reason: string): void {
    this.conn = null;
    this.remoteLoadout = null;
    this.remoteName = '';
    this.isHost = false;
    this.setStatus(this.peer && !this.peer.destroyed ? 'waiting' : 'offline', reason);
    this.listeners.forEach((f) => f({ t: 'bye' }));
  }

  get connected(): boolean {
    return this.status === 'connected' && !!this.conn?.open;
  }

  send(m: NetMsg): void {
    if (this.conn?.open) this.conn.send(m);
  }

  /** Re-send our build (after switching designs in the lobby). */
  updateLoadout(name: string, loadout: Loadout): void {
    this.meName = name;
    this.meLoadout = () => loadout;
    this.send({ t: 'hello', v: PROTOCOL, name, loadout });
  }

  leave(): void {
    this.send({ t: 'bye' });
    this.conn?.close();
    this.conn = null;
    this.remoteLoadout = null;
    this.setStatus(this.peer ? 'waiting' : 'offline');
  }

  destroy(): void {
    this.leave();
    this.peer?.destroy();
    this.peer = null;
    this.setStatus('offline');
  }
}
