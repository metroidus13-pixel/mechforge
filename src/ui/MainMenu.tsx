import { useMemo, useState } from 'react';
import { battleLoadout, renown, type Profile, type Quality } from '../save/storage';
import { rankProgress } from '../data/progression';
import { REGIONS } from '../expedition/regions';
import { WORLD_BEACONS } from '../expedition/world';
import { MenuBackdrop } from './MenuBackdrop';
import { audio } from '../engine/AudioEngine';

interface Props {
  profile: Profile;
  onExpedition: () => void;
  onGarage: () => void;
  onDuel: () => void;
  onBounties: () => void;
  onSwarm: () => void;
  onSettings: (s: Profile['settings']) => void;
  onReset: () => void;
}

/** Title screen: the game's name and four ways in, over a live scene of your own frame. */
export function MainMenu({ profile, onExpedition, onGarage, onDuel, onBounties, onSwarm, onSettings, onReset }: Props) {
  const [showSettings, setShowSettings] = useState(false);
  const loadout = useMemo(() => battleLoadout(profile), [profile]);
  const rank = rankProgress(profile.xp);
  // the furthest open region, for the Expedition button's sub-line
  const all = REGIONS.every((r) => profile.regionsCleared.includes(r.id));
  const go = (f: () => void) => () => { audio.resume(); audio.play('ui'); f(); };
  const resting = profile.expedition.beacon;

  return (
    <div className="title-root">
      <MenuBackdrop loadout={loadout} />
      <div className="title-shade" />
      <div className="title-top">
        <span title={rank.next ? `${rank.span - rank.into} XP to ${rank.next}` : 'Highest rank'}>{rank.title.toUpperCase()}</span>
        <span className="mono">₵ {profile.credits.toLocaleString()}</span>
        <span title="Renown unlocks new parts: 6 per region cleared, 1 per beacon lit, 1 per bounty won">RENOWN {renown(profile)}</span>
        <button className="title-gear" aria-label="Settings" onClick={() => setShowSettings((v) => !v)}>⚙</button>
      </div>
      <div className="title-col">
        <h1 className="title-name">MECH<b>FORGE</b></h1>
        <div className="title-tag">Build your frame. Descend. Endure.</div>
        <nav className="title-nav">
          <button className="title-btn main" onClick={go(onExpedition)}>
            <span>EXPEDITION</span>
            <small>{resting ? `Continue from ${WORLD_BEACONS.find((b) => b.gid === resting)?.name ?? 'your beacon'}` : all ? 'The world is yours' : 'Enter the world'}</small>
          </button>
          <button className="title-btn" onClick={go(onSwarm)}><span>SWARM RUSH</span><small>{profile.swarmBest ? `Endless waves · best wave ${profile.swarmBest}` : 'Endless waves, materials on every kill'}</small></button>
          <button className="title-btn" onClick={go(onGarage)}><span>GARAGE</span><small>{profile.loadout.name}</small></button>
          <button className="title-btn" onClick={go(onDuel)}><span>ONLINE</span><small>Duels, 1v1v1, 2v2, Boss vs Boss and co-op</small></button>
          <button className="title-btn" onClick={go(onBounties)}><span>BOUNTIES</span><small>Contracts from ★ to ★★★★★</small></button>
        </nav>
      </div>
      {showSettings && (
        <div className="settings-pop panel">
          <div className="panel-head"><span>SETTINGS</span></div>
          <label>Mouse sensitivity <b className="mono">{profile.settings.sensitivity.toFixed(2)}</b>
            <input type="range" min={0.3} max={2.5} step={0.05} value={profile.settings.sensitivity} onChange={(e) => onSettings({ ...profile.settings, sensitivity: Number(e.target.value) })} />
          </label>
          <label>Master volume <b className="mono">{Math.round(profile.settings.volume * 100)}%</b>
            <input type="range" min={0} max={1} step={0.05} value={profile.settings.volume} onChange={(e) => onSettings({ ...profile.settings, volume: Number(e.target.value) })} />
          </label>
          <label>Music volume <b className="mono">{Math.round(profile.settings.music * 100)}%</b>
            <input type="range" min={0} max={1} step={0.05} value={profile.settings.music} onChange={(e) => onSettings({ ...profile.settings, music: Number(e.target.value) })} />
          </label>
          <div className="quality-row">
            <span>Graphics quality</span>
            {(['performance', 'low', 'medium', 'high', 'ultra'] as Quality[]).map((q) => (
              <button key={q} className={profile.settings.quality === q ? 'on' : ''} onClick={() => onSettings({ ...profile.settings, quality: q })}>{q.toUpperCase()}</button>
            ))}
          </div>
          <div className="quality-note">Low now looks like the old High (shadows, bloom, detailed maps). High adds ambient occlusion and soft shadows; Ultra adds the newest effects (needs a strong graphics card). Performance is the old lightweight look for weak devices. Resolution also drops automatically during battle if the frame rate falls.</div>
          <label className="check"><input type="checkbox" checked={profile.settings.bloom} onChange={(e) => onSettings({ ...profile.settings, bloom: e.target.checked })} /> Bloom post-processing</label>
          <label className="check"><input type="checkbox" checked={profile.settings.invertY} onChange={(e) => onSettings({ ...profile.settings, invertY: e.target.checked })} /> Invert mouse Y</label>
          <label className="check"><input type="checkbox" checked={profile.settings.shake} onChange={(e) => onSettings({ ...profile.settings, shake: e.target.checked })} /> Camera shake</label>
          <label className="check"><input type="checkbox" checked={profile.settings.babyMode} onChange={(e) => onSettings({ ...profile.settings, babyMode: e.target.checked })} /> Baby mode: press Q in battle to lock your aim onto the target</label>
          <label className="check"><input type="checkbox" checked={profile.settings.keyFire} onChange={(e) => onSettings({ ...profile.settings, keyFire: e.target.checked })} /> Keyboard fire: F fires primary, G fires secondary</label>
          <label className="check"><input type="checkbox" checked={!profile.settings.tutorialSeen} onChange={(e) => onSettings({ ...profile.settings, tutorialSeen: !e.target.checked })} /> Show controls briefing before next battle</label>
          <button className="btn danger small" onClick={() => { if (window.confirm('Erase all progress, credits and designs?')) onReset(); }}>RESET PROGRESS</button>
        </div>
      )}
    </div>
  );
}
