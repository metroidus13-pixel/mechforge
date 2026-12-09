import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { DuelNet } from '../net/DuelNet';
import { cleanCode } from '../net/DuelNet';
import { ARENA_NAMES, type ArenaId } from '../data/missions';
import { battleLoadout, validLoadout, type Profile } from '../save/storage';
import { computeMechStats } from '../mech/stats';
import type { Loadout } from '../mech/types';
import { MechPreview } from './MechPreview';
import { audio } from '../engine/AudioEngine';

/** Where the duel-capable build is hosted (claude.ai previews block peer-to-peer connections). */
export const HOSTED_URL = 'https://metroidus13-pixel.github.io/mechforge/';

interface Props {
  net: DuelNet;
  profile: Profile;
  onStart: (arena: ArenaId, remoteName: string, remoteLoadout: Loadout, host: boolean) => void;
  onSelectDesign: (l: Loadout) => void;
  onExit: () => void;
}

const ARENAS: ArenaId[] = ['industrial', 'industrial_night', 'mesa'];

export function DuelLobby({ net, profile, onStart, onSelectDesign, onExit }: Props) {
  // re-render on any link status change
  const version = useSyncExternalStore(
    (cb) => net.onStatus(cb),
    () => `${net.status}|${net.error}|${net.remoteName}|${net.code}|${net.remoteLoadout ? 1 : 0}`,
  );
  const [friend, setFriend] = useState('');
  const [arena, setArena] = useState<ArenaId>('industrial');
  const [ready, setReady] = useState(false);
  const [remoteReady, setRemoteReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const mine = useMemo(() => battleLoadout(profile), [profile]);
  const myIssues = useMemo(() => computeMechStats(mine).issues, [mine]);
  const remote = net.remoteLoadout && validLoadout(structuredClone(net.remoteLoadout)) ? net.remoteLoadout : null;
  void version;

  // open our code with the broker
  useEffect(() => {
    net.open(profile.loadout.name || 'Pilot', () => battleLoadout(profile));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the opponent up to date with our build
  useEffect(() => {
    if (net.connected) net.updateLoadout(profile.loadout.name || 'Pilot', mine);
    setReady(false);
  }, [mine, net, profile.loadout.name]);

  useEffect(() => {
    const off = net.onMessage((m) => {
      if (m.t === 'ready') setRemoteReady(m.ready);
      if (m.t === 'arena') setArena(m.arena);
      if (m.t === 'hello') { setRemoteReady(false); setReady(false); }
      if (m.t === 'bye') { setRemoteReady(false); setReady(false); }
      if (m.t === 'start' && !net.isHost && net.remoteLoadout) onStart(m.arena, net.remoteName, net.remoteLoadout, false);
    });
    return off;
  }, [net, onStart]);

  // host starts the match as soon as both pilots are ready
  useEffect(() => {
    if (net.isHost && ready && remoteReady && remote) {
      net.send({ t: 'start', arena, hostSpawn: 0 });
      onStart(arena, net.remoteName, remote, true);
    }
  }, [ready, remoteReady, remote, arena, net, onStart]);

  const connected = net.status === 'connected' && !!remote;
  const toggleReady = () => {
    const r = !ready;
    setReady(r);
    net.send({ t: 'ready', ready: r });
    audio.resume();
    audio.play('ui');
  };
  const pickArena = (a: ArenaId) => {
    setArena(a);
    net.send({ t: 'arena', arena: a });
    setReady(false);
    setRemoteReady(false);
    net.send({ t: 'ready', ready: false });
  };

  return (
    <div className="duel-root">
      <header className="menu-header">
        <div className="logo">
          <span className="logo-mark">◢◤</span>
          <span className="logo-text">MECH<b>FORGE</b></span>
          <span className="logo-sub">1V1 DUEL LINK</span>
        </div>
        <div className="header-stats">
          <div><span>DUEL RECORD</span><b className="mono">{profile.duelWins}W · {profile.duelLosses}L</b></div>
          <button className="btn small" onClick={() => { net.leave(); onExit(); }}>BACK TO BASE</button>
        </div>
      </header>

      <main className="duel-main">
        <section className="panel duel-side">
          <div className="panel-head"><span>YOUR FRAME</span>{ready && <span className="ready-tag">READY</span>}</div>
          <div className="duel-name">{profile.loadout.name}</div>
          <div className="duel-preview"><MechPreview loadout={mine} /></div>
          {profile.designs.length > 0 && (
            <div className="hangar-strip">
              <span className="hs-label">HANGAR</span>
              {profile.designs.map((d) => (
                <button key={d.name} className={`hs-chip ${d.name === profile.loadout.name ? 'on' : ''}`} onClick={() => onSelectDesign(structuredClone(d))}>
                  <i style={{ background: d.paint.primary, borderColor: d.paint.glow }} />{d.name}
                </button>
              ))}
            </div>
          )}
          {myIssues.length > 0 && <div className="issues">Your build has problems ({myIssues[0]}). Fix it in the garage first.</div>}
        </section>

        <section className="panel duel-center">
          <div className="panel-head"><span>LINK</span><span className={`link-status ${net.status}`}>{statusText(net.status)}</span></div>
          <div className="code-box">
            <span>YOUR DUEL CODE</span>
            <b className="mono">{net.status === 'registering' || net.status === 'offline' ? '······' : net.code}</b>
            <button className="btn small" disabled={net.status !== 'waiting' && net.status !== 'connected'}
              onClick={() => { void navigator.clipboard?.writeText(net.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>
              {copied ? 'COPIED' : 'COPY'}
            </button>
            <small>Send this code to a friend. When they enter it, you are linked.</small>
          </div>

          {!connected && (
            <div className="join-box">
              <span>OR ENTER YOUR FRIEND'S CODE</span>
              <div className="join-row">
                <input className="mono" value={friend} maxLength={6} placeholder="ABC123" onChange={(e) => setFriend(cleanCode(e.target.value))}
                  onKeyDown={(e) => { if (e.key === 'Enter' && friend.length === 6) net.connect(friend, profile.loadout.name || 'Pilot', () => battleLoadout(profile)); }} />
                <button className="btn primary" disabled={friend.length !== 6 || net.status !== 'waiting'}
                  onClick={() => { audio.resume(); audio.play('ui'); net.connect(friend, profile.loadout.name || 'Pilot', () => battleLoadout(profile)); }}>
                  LINK UP
                </button>
              </div>
            </div>
          )}

          {net.error && (
            <div className="link-error">
              {net.error}
              {net.status === 'error' && <><br /><br />Play duels on the hosted version instead: <a href={HOSTED_URL} target="_blank" rel="noreferrer">{HOSTED_URL}</a> (your friend opens the same link). Your progress there is separate from this preview.</>}
            </div>
          )}

          {connected && (
            <div className="match-box">
              <div className="mb-title">ARENA {net.isHost ? '(you choose)' : '(your friend chooses)'}</div>
              <div className="arena-pick">
                {ARENAS.map((a) => (
                  <button key={a} className={arena === a ? 'on' : ''} disabled={!net.isHost} onClick={() => pickArena(a)}>{ARENA_NAMES[a]}</button>
                ))}
              </div>
              <button className={`btn ${ready ? '' : 'primary'} ready-btn`} disabled={myIssues.length > 0} onClick={toggleReady}>
                {ready ? 'CANCEL READY' : 'READY'}
              </button>
              <div className="dim small-note">
                {ready && !remoteReady ? 'Waiting for your friend to ready up…' : !ready && remoteReady ? 'Your friend is ready!' : ready && remoteReady ? 'Starting…' : 'Both pilots press READY to start.'}
              </div>
              <div className="dim small-note">Duels are for bragging rights: no credits, repairs or salvage.</div>
            </div>
          )}
        </section>

        <section className="panel duel-side">
          <div className="panel-head"><span>OPPONENT</span>{remoteReady && <span className="ready-tag">READY</span>}</div>
          {remote ? (
            <>
              <div className="duel-name">{net.remoteName}</div>
              <div className="duel-preview"><MechPreview loadout={remote} /></div>
              <OpponentStats loadout={remote} />
            </>
          ) : (
            <div className="duel-empty">{net.status === 'connecting' ? 'Linking…' : 'No opponent linked yet.'}</div>
          )}
        </section>
      </main>
    </div>
  );
}

function OpponentStats({ loadout }: { loadout: Loadout }) {
  const s = computeMechStats(loadout);
  return (
    <div className="loadout-list">
      <div className="lo-row"><span className="dim">STRUCTURE</span><span>{s.structure}</span></div>
      <div className="lo-row"><span className="dim">ARMOUR</span><span>{s.armor}</span></div>
      <div className="lo-row"><span className="dim">SPEED</span><span>{(s.speed * 3.6).toFixed(0)} km/h</span></div>
      <div className="lo-row"><span className="dim">FIREPOWER</span><span>{s.firepower.toFixed(0)} dps</span></div>
    </div>
  );
}

function statusText(s: DuelNet['status']): string {
  switch (s) {
    case 'registering': return 'CONNECTING TO MATCHMAKING…';
    case 'waiting': return 'ONLINE · WAITING';
    case 'connecting': return 'LINKING…';
    case 'connected': return 'LINKED';
    case 'error': return 'OFFLINE';
    default: return 'OFFLINE';
  }
}
