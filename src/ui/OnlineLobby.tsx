import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PVP_BOSSES, pvpBoss, ABILITY_NAMES, ABILITY_TEXT } from '../net/bossvs';
import { ARCHETYPES } from '../data/archetypes';
import { cleanCode, MAX_PARTY, type PartyNet, type StartInfo } from '../net/PartyNet';
import { MODES, MODE_ORDER, MODE_READY, type ModeId } from '../net/modes';
import { ARENA_NAMES } from '../data/missions';
import { battleLoadout, duelLoadout, duelSandbox, fromDuelSandbox, stripRare, validLoadout, type Profile } from '../save/storage';
import { Garage } from './Garage';
import { computeMechStats } from '../mech/stats';
import type { Loadout } from '../mech/types';
import { MechPreview } from './MechPreview';
import { audio } from '../engine/AudioEngine';

/** Where the online-capable build is hosted (claude.ai previews block peer-to-peer connections). */
export const HOSTED_URL = 'https://metroidus13-pixel.github.io/mechforge/';

interface Props {
  net: PartyNet;
  profile: Profile;
  onStart: (info: StartInfo) => void;
  onProfile: (p: Profile) => void;
  onExit: () => void;
}

/** ONLINE: make or join a party of up to four, pick a mode and an arena, ready up. */
export function OnlineLobby({ net, profile, onStart, onProfile, onExit }: Props) {
  const version = useSyncExternalStore((cb) => net.onStatus(cb), () => net.version);
  void version;
  const [friend, setFriend] = useState('');
  const [tried, setTried] = useState('');
  const [copied, setCopied] = useState(false);
  const [building, setBuilding] = useState(false);
  const duel = useMemo(() => duelLoadout(profile), [profile]);
  const main = useMemo(() => battleLoadout(profile), [profile]);
  const mode = MODES[net.mode];
  const [bossPick, setBossPick] = useState(() => localStorage.getItem('mechforge.bossPick') ?? PVP_BOSSES[0].id);
  const bossRef = useRef(bossPick);
  const bossLoadout = useMemo(() => ARCHETYPES[pvpBoss(bossPick).id].loadout, [bossPick]);
  const mine: Loadout = mode.frame === 'main' ? main : mode.frame === 'boss' ? bossLoadout : duel;
  const myIssues = useMemo(() => computeMechStats(mine).issues, [mine]);
  const me = net.roster.find((r) => r.slot === net.mySlot);
  const ready = !!me?.ready;

  // open our party code with the broker; what we tell the party is always our latest builds
  useEffect(() => {
    net.open(() => ({ name: duel.name || 'Pilot', duel, main, boss: bossRef.current }));
    net.updatePilot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel, main]);

  useEffect(() => net.onMessage((m) => {
    if (m.t === 'start' && !net.isHost) onStart({ mode: m.mode, arena: m.arena, players: m.players, seed: m.seed });
  }), [net, onStart]);

  // the host starts the match as soon as everyone is ready
  useEffect(() => {
    if (net.canStart) {
      const info = net.start();
      if (info) onStart(info);
    }
  }, [version, net, onStart]);

  // typing a full code joins that party
  useEffect(() => {
    if (friend.length === 6 && friend !== tried && net.status === 'waiting' && !building) {
      setTried(friend);
      audio.resume();
      net.join(friend);
    }
  }, [friend, tried, net, net.status, building, version]);

  const click = () => { audio.resume(); audio.play('ui'); };
  const pickBoss = (id: string) => { click(); setBossPick(id); bossRef.current = id; localStorage.setItem('mechforge.bossPick', id); net.updatePilot(); };
  const pb = pvpBoss(bossPick);
  const playable = MODE_READY[net.mode];
  const need = mode.players - net.roster.length;
  const teamsOk = !mode.teams || [0, 1].every((t) => net.roster.filter((r) => r.team === t).length === mode.players / 2);

  if (building) {
    return (
      <Garage
        sandbox
        profile={duelSandbox(profile)}
        onChange={(s) => onProfile(fromDuelSandbox(profile, s))}
        onExit={() => { setBuilding(false); net.setReady(false); }}
      />
    );
  }

  return (
    <div className="duel-root online-root">
      <header className="menu-header">
        <div className="logo">
          <span className="logo-mark">◢◤</span>
          <span className="logo-text">MECH<b>FORGE</b></span>
          <span className="logo-sub">ONLINE</span>
        </div>
        <div className="header-stats">
          <div><span>PVP RECORD</span><b className="mono">{profile.duelWins}W · {profile.duelLosses}L</b></div>
          <button className="btn small" onClick={() => { net.leave(); onExit(); }}>BACK TO BASE</button>
        </div>
      </header>

      <main className="duel-main">
        <section className={`panel duel-side ${mode.frame === 'boss' ? 'boss-mode' : ''}`}>
          <div className="panel-head"><span>{mode.frame === 'main' ? 'YOUR EXPEDITION FRAME' : mode.frame === 'boss' ? 'YOUR BOSS' : 'YOUR DUEL FRAME'}</span>{ready && <span className="ready-tag">READY</span>}</div>
          <div className="duel-name">{mode.frame === 'boss' ? ARCHETYPES[pb.id].label : mine.name}</div>
          <div className="duel-preview"><MechPreview loadout={mine} /></div>
          {mode.frame === 'duel' && (
            <>
              <button className="btn primary build-btn" onClick={() => { click(); net.setReady(false); setBuilding(true); }}>⚙ BUILD DUEL MECH</button>
              <div className="dim small-note">Duel garage: every part, weapon and module unlocked except boss rewards; all weapons at Mk IV. Your expedition frame is not changed.</div>
              {profile.duelDesigns.length > 0 && (
                <div className="hangar-strip">
                  <span className="hs-label">DUEL HANGAR</span>
                  {profile.duelDesigns.map((d) => (
                    <button key={d.name} className={`hs-chip ${d.name === duel.name ? 'on' : ''}`} onClick={() => onProfile({ ...profile, duelLoadout: stripRare(d) })}>
                      <i style={{ background: d.paint.primary, borderColor: d.paint.glow }} />{d.name}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {mode.frame === 'boss' && (
            <>
              <div className="boss-kit">{pb.blurb}<br />{pb.kit.map((a, i) => <span key={a}><b>{i + 1} · {ABILITY_NAMES[a]}</b>: {ABILITY_TEXT[a]}<br /></span>)}</div>
              <div className="boss-pick">
                {PVP_BOSSES.map((b) => (
                  <button key={b.id} className={b.id === bossPick ? 'on' : ''} onClick={() => pickBoss(b.id)}>
                    <b>{ARCHETYPES[b.id].label}</b><small>{ARCHETYPES[b.id].boss?.title}</small>
                  </button>
                ))}
              </div>
              <div className="dim small-note">Every boss is tuned to the same structure and damage output for this mode. Abilities fire at your aim point with keys 1, 2 and 3.</div>
            </>
          )}
          {mode.frame === 'main' && <div className="dim small-note">Co-op uses your expedition frame with its refits and cores. Change it in the garage from the title screen.</div>}
          {myIssues.length > 0 && <div className="issues">Your build has problems ({myIssues[0]}). Fix it first.</div>}
        </section>

        <section className="panel duel-center">
          <div className="panel-head"><span>PARTY {net.roster.length}/{MAX_PARTY}</span><span className={`link-status ${net.status}`}>{statusText(net.status)}</span></div>
          {net.isHost ? (
            <div className="code-box">
              <span>YOUR PARTY CODE</span>
              <b className="mono">{net.status === 'registering' || net.status === 'offline' ? '······' : net.code}</b>
              <button className="btn small" disabled={net.status !== 'waiting' && net.status !== 'connected'}
                onClick={() => { void navigator.clipboard?.writeText(net.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>
                {copied ? 'COPIED' : 'COPY'}
              </button>
              <small>Send this code to up to three friends. Everyone who enters it joins your party.</small>
            </div>
          ) : (
            <div className="code-box"><span>IN A FRIEND'S PARTY</span><b className="mono small">{net.roster[0]?.name ?? 'Host'}</b><small>The host picks the mode and the arena.</small></div>
          )}

          {net.isHost && net.roster.length === 1 && (
            <div className="join-box">
              <span>OR TYPE A FRIEND'S PARTY CODE TO JOIN THEM</span>
              <div className="join-row">
                <input className="mono" value={friend} maxLength={6} placeholder="ABC123"
                  onChange={(e) => { const c = cleanCode(e.target.value); setFriend(c); if (c.length < 6) setTried(''); }}
                  onPaste={(e) => { e.preventDefault(); const c = cleanCode(e.clipboardData.getData('text')).slice(0, 6); setFriend(c); setTried(''); }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && friend.length === 6) setTried(''); }} />
                <button className="btn primary" disabled={friend.length !== 6 || net.status !== 'waiting'} onClick={() => { click(); setTried(''); }}>
                  {net.status === 'connecting' ? 'JOINING…' : 'JOIN'}
                </button>
              </div>
            </div>
          )}

          <div className="roster">
            {net.roster.map((r) => (
              <div key={r.slot} className={`roster-row ${r.slot === net.mySlot ? 'me' : ''} ${mode.teams ? `team${r.team}` : ''}`}>
                {mode.teams && <span className="team-tag">{r.team ? 'BRAVO' : 'ALPHA'}</span>}
                <b>{r.name}{r.slot === 0 ? ' · host' : ''}{r.slot === net.mySlot ? ' (you)' : ''}</b>
                <span className={r.ready ? 'ready-tag' : 'dim'}>{r.ready ? 'READY' : 'not ready'}</span>
              </div>
            ))}
            {need > 0 && Array.from({ length: need }, (_, i) => <div key={`e${i}`} className="roster-row empty">Waiting for a pilot…</div>)}
          </div>

          {net.error && (
            <div className="link-error">
              {net.error}
              {net.status === 'error' && <><br /><br />Play online on the hosted version instead: <a href={HOSTED_URL} target="_blank" rel="noreferrer">{HOSTED_URL}</a> (your friends open the same link). Your progress there is separate from this preview.</>}
            </div>
          )}

          <div className="match-box">
            {mode.teams && <button className="btn small" onClick={() => { click(); net.setTeam(me?.team ? 0 : 1); }}>SWITCH TO {me?.team ? 'ALPHA' : 'BRAVO'}</button>}
            <button className={`btn ${ready ? '' : 'primary'} ready-btn`} disabled={myIssues.length > 0 || !playable || net.roster.length < 2} onClick={() => { click(); net.setReady(!ready); }}>
              {ready ? 'CANCEL READY' : 'READY'}
            </button>
            <div className="dim small-note">
              {!playable ? `${mode.name} is coming in the next update.`
                : net.roster.length > mode.players ? `${mode.name} is for ${mode.players} pilots and your party has ${net.roster.length}. The host can pick another mode.`
                : need > 0 ? `${mode.name} needs ${need} more pilot${need > 1 ? 's' : ''}. Share the party code.`
                : !teamsOk ? 'Teams must be two and two. Someone switch teams.'
                : net.roster.every((r) => r.ready) ? 'Starting…' : 'Everyone presses READY to start.'}
            </div>
          </div>
        </section>

        <section className="panel duel-side">
          <div className="panel-head"><span>MODE {net.isHost ? '(you choose)' : '(host chooses)'}</span></div>
          <div className="mode-list">
            {MODE_ORDER.map((id: ModeId) => (
              <button key={id} className={`mode-btn ${net.mode === id ? 'on' : ''}`} disabled={!net.isHost} onClick={() => { click(); net.setMode(id); }}>
                <b>{MODES[id].name}</b><span className="mono">{MODES[id].players}P</span>
                <small>{MODE_READY[id] ? MODES[id].text : 'Coming in the next update.'}</small>
              </button>
            ))}
          </div>
          {mode.arenas.length > 1 && (
            <>
              <div className="mb-title">ARENA</div>
              <div className="arena-pick">
                {mode.arenas.map((a) => (
                  <button key={a} className={net.arena === a ? 'on' : ''} disabled={!net.isHost} onClick={() => { click(); net.setArena(a); }}>{ARENA_NAMES[a]}</button>
                ))}
              </div>
            </>
          )}
          {mode.pvp && <div className="dim small-note">PvP matches are for bragging rights: no credits, repairs or salvage.</div>}
          {net.roster.filter((r) => r.slot !== net.mySlot && validLoadout(structuredClone(r.duel))).length > 0 && mode.frame === 'duel' && (
            <div className="dim small-note">Opponent frames: {net.roster.filter((r) => r.slot !== net.mySlot).map((r) => `${r.name} (${r.duel?.name ?? '?'})`).join(', ')}</div>
          )}
        </section>
      </main>
    </div>
  );
}

function statusText(s: PartyNet['status']): string {
  switch (s) {
    case 'registering': return 'CONNECTING TO MATCHMAKING…';
    case 'waiting': return 'ONLINE · WAITING';
    case 'connecting': return 'JOINING…';
    case 'connected': return 'LINKED';
    case 'error': return 'OFFLINE';
    default: return 'OFFLINE';
  }
}
