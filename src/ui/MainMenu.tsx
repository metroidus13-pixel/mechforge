import { Fragment, useEffect, useMemo, useState } from 'react';
import { MISSIONS, ARENA_NAMES, MODIFIER_INFO, HANDLER, EXPEDITION, type MissionDef } from '../data/missions';
import type { Loadout } from '../mech/types';
import { REFRESH_COST } from '../data/contracts';
import { itemName } from '../game/economy';
import { rankProgress } from '../data/progression';
import { ARCHETYPES } from '../data/archetypes';
import { computeMechStats } from '../mech/stats';
import { resolveParts, resolveWeapons } from '../mech/stats';
import { WEAPON_SLOTS } from '../mech/types';
import { battleLoadout, type Profile, type Quality } from '../save/storage';
import { MechPreview } from './MechPreview';
import { audio } from '../engine/AudioEngine';

interface Props {
  profile: Profile;
  onDeploy: (m: MissionDef) => void;
  onSettings: (s: Profile['settings']) => void;
  onReset: () => void;
  onGarage: () => void;
  onRefreshBoard: () => void;
  onSelectDesign: (l: Loadout) => void;
  onDuel: () => void;
}

const MAX_DIFF = 8;
const fmtTime = (t: number) => `${Math.floor(t / 60)}:${Math.floor(t % 60).toString().padStart(2, '0')}`;

const SLOT_LABEL: Record<string, string> = { armL: 'L-ARM', armR: 'R-ARM', shoulderL: 'L-SHLD', shoulderR: 'R-SHLD' };

export function MainMenu({ profile, onDeploy, onSettings, onReset, onGarage, onRefreshBoard, onSelectDesign, onDuel }: Props) {
  const [sel, setSel] = useState<MissionDef>(MISSIONS.find((m) => !profile.completed.includes(m.id)) ?? MISSIONS[0]);
  const [showSettings, setShowSettings] = useState(false);
  const [hintFor, setHintFor] = useState<string | null>(null);
  const [tab, setTab] = useState<'campaign' | 'board'>('campaign');
  const rank = rankProgress(profile.xp);
  // keep the selected operation visible in the scrolling list
  useEffect(() => {
    document.querySelector('.mission-item.sel')?.scrollIntoView({ block: 'nearest' });
  }, [tab]);
  const boardOpen = profile.completed.length >= 1;
  // keep the selection valid when the board is refreshed or a contract is replaced
  const selValid = MISSIONS.includes(sel) || profile.contracts.some((c) => c.id === sel.id);
  const cur = selValid ? (profile.contracts.find((c) => c.id === sel.id) ?? sel) : MISSIONS[0];
  const loadout = useMemo(() => battleLoadout(profile), [profile]);
  const stats = useMemo(() => computeMechStats(loadout), [loadout]);
  const parts = useMemo(() => resolveParts(loadout), [loadout]);
  const weapons = useMemo(() => resolveWeapons(loadout), [loadout]);
  const unlocked = (i: number) => i === 0 || profile.completed.includes(MISSIONS[i - 1].id) || profile.completed.includes(MISSIONS[i].id);

  return (
    <div className="menu-root">
      <header className="menu-header">
        <div className="logo">
          <span className="logo-mark">◢◤</span>
          <span className="logo-text">MECH<b>FORGE</b></span>
          <span className="logo-sub">FRAME COMBAT OPERATIONS</span>
        </div>
        <div className="header-stats">
          <div className="rank-box" title={rank.next ? `${rank.span - rank.into} XP to ${rank.next}` : 'Highest rank'}>
            <span>RANK</span>
            <b>{rank.title.toUpperCase()}</b>
            <div className="rank-bar"><div style={{ width: `${rank.span ? (rank.into / rank.span) * 100 : 100}%` }} /></div>
          </div>
          <div><span>CREDITS</span><b className="mono credits">₵ {profile.credits.toLocaleString()}</b></div>
          <div><span>RECORD</span><b className="mono">{profile.wins}W · {profile.losses}L</b></div>
          <div><span>KILLS</span><b className="mono">{profile.kills}</b></div>
          <button className="btn small exp-btn" title={EXPEDITION.briefing} onClick={() => { audio.resume(); audio.play('ui'); onDeploy(EXPEDITION); }}>🜂 EXPEDITION{profile.expedition.beacon ? ' · CONTINUE' : ''}</button>
          <button className="btn small duel-btn" onClick={() => { audio.resume(); audio.play('ui'); onDuel(); }}>⚔ 1V1 DUEL</button>
          <button className="btn small" onClick={() => setShowSettings((v) => !v)}>SETTINGS</button>
        </div>
      </header>

      <main className="menu-main">
        <section className="panel frame-panel">
          <div className="panel-head"><span>ACTIVE FRAME</span><button className="btn small primary" onClick={() => { audio.resume(); audio.play('ui'); onGarage(); }}>OPEN GARAGE ▶</button></div>
          <div className="frame-name">{profile.loadout.name}</div>
          <MechPreview loadout={loadout} />
          <div className="hangar-strip">
            <span className="hs-label">HANGAR</span>
            {profile.designs.length === 0 && <span className="dim hs-empty">Save builds in the garage (Saved Designs) to switch between them here.</span>}
            {profile.designs.map((d) => {
              const issues = computeMechStats(battleLoadout(profile, d)).issues.length > 0;
              const active = JSON.stringify({ ...d, name: '' }) === JSON.stringify({ ...profile.loadout, name: '' });
              return (
                <button key={d.name} className={`hs-chip ${active ? 'on' : ''} ${issues ? 'bad' : ''}`} title={issues ? 'This build has problems: fix it in the garage' : `Switch to ${d.name}`}
                  onClick={() => { audio.resume(); audio.play('ui'); onSelectDesign(structuredClone(d)); }}>
                  <i style={{ background: d.paint.primary, borderColor: d.paint.glow }} />{d.name}
                </button>
              );
            })}
          </div>
          <div className="loadout-list">
            {WEAPON_SLOTS.map((s) => (
              <div key={s} className="lo-row"><span className="dim">{SLOT_LABEL[s]}</span><span>{weapons[s]?.name ?? '— empty —'}</span></div>
            ))}
            <div className="lo-row"><span className="dim">LEGS</span><span>{parts.legs.name}</span></div>
            <div className="lo-row"><span className="dim">ENGINE</span><span>{parts.engine.name}</span></div>
          </div>
        </section>

        <section className="panel stats-panel">
          <div className="panel-head"><span>FRAME TELEMETRY</span></div>
          <Stat label="Weight" value={`${stats.totalWeight.toFixed(1)} / ${stats.maxWeight} t`} pct={stats.totalWeight / stats.maxWeight} warn={stats.overweight} />
          <Stat label="Structure" value={stats.structure} pct={stats.structure / 2200} />
          <Stat label="Armour" value={`${stats.armor} (${Math.round(stats.armorResist * 100)}% resist)`} pct={stats.armor / 600} />
          <Stat label="Top speed" value={`${(stats.speed * 3.6).toFixed(0)} km/h`} pct={stats.speed / 16} />
          <Stat label="Boost" value={`${(stats.boostSpeed * 3.6).toFixed(0)} km/h`} pct={stats.boostSpeed / 32} />
          <Stat label="Energy" value={`${stats.energyCapacity} · +${stats.energyRegen.toFixed(0)}/s`} pct={stats.energyCapacity / 180} />
          <Stat label="Cooling" value={`${stats.cooling.toFixed(0)} heat/s`} pct={stats.cooling / 35} />
          <Stat label="Firepower" value={`${stats.firepower.toFixed(0)} dps`} pct={stats.firepower / 400} />
          <Stat label="Sensors" value={`${stats.sensorRange} m · lock ${stats.lockTime.toFixed(1)}s`} pct={stats.sensorRange / 450} />
          <div className="mobility-tag">Mobility: <b>{stats.mobility === 'jump' ? 'JUMP JETS' : 'EVASIVE DASH'}</b></div>
          {stats.issues.length > 0 && <div className="issues">{stats.issues.map((i) => <div key={i}>⚠ {i}</div>)}</div>}
        </section>

        <section className="panel mission-panel">
          <div className="panel-head mission-tabs">
            <button className={tab === 'campaign' ? 'on' : ''} onClick={() => setTab('campaign')}>CAMPAIGN</button>
            <button className={tab === 'board' ? 'on' : ''} onClick={() => setTab('board')}>BOUNTY BOARD{!boardOpen && ' 🔒'}</button>
          </div>
          {tab === 'board' ? (
            <div className="mission-list">
              {!boardOpen && <div className="board-locked">Clear <b>Proving Grounds</b> to open the bounty board: repeatable contracts for credits, XP and salvage.</div>}
              {boardOpen && profile.contracts.map((m) => (
                <div key={m.id} className="mission-row">
                  <button className={`mission-item ${cur.id === m.id ? 'sel' : ''}`} onClick={() => { setSel(m); audio.resume(); audio.play('ui'); }}>
                    <span className="mi-num mono">₵</span>
                    <span className="mi-name">{m.name}<small className="mi-sub">{ARENA_NAMES[m.arena]}{m.modifier ? ` · ${MODIFIER_INFO[m.modifier].label}` : ''}</small></span>
                    <span className="mi-diff">{'▮'.repeat(m.difficulty)}<span className="dim">{'▮'.repeat(Math.max(0, MAX_DIFF - m.difficulty))}</span></span>
                    <span className="mi-state mono">{(m.reward / 1000).toFixed(1)}k</span>
                  </button>
                  <button className={`hint-btn ${hintFor === m.id ? 'on' : ''}`} title="Tactics" aria-label={`Hints for ${m.name}`} onClick={() => setHintFor(hintFor === m.id ? null : m.id)}>?</button>
                  {hintFor === m.id && <div className="hint-panel"><div className="hint-title">TACTICS</div><ul>{m.tips.map((t, k) => <li key={k}>{t}</li>)}</ul></div>}
                </div>
              ))}
              {boardOpen && (
                <div className="board-foot">
                  <span>Win a contract and a new one replaces it.</span>
                  <button className="btn small" disabled={profile.credits < REFRESH_COST} onClick={() => { audio.play('ui'); onRefreshBoard(); }}>NEW CONTRACTS · ₵ {REFRESH_COST}</button>
                </div>
              )}
            </div>
          ) : (
          <div className="mission-list">
            {MISSIONS.map((m, i) => {
              const open = unlocked(i);
              const chapterStart = m.chapter && m.chapter !== MISSIONS[i - 1]?.chapter;
              return (<Fragment key={m.id}>
                {chapterStart && <div className="chapter-head">CHAPTER {m.chapter}</div>}
                <div className={`mission-row ${m.boss ? 'boss' : ''}`}>
                <button
                  className={`mission-item ${cur.id === m.id ? 'sel' : ''} ${!open ? 'locked' : ''} ${profile.completed.includes(m.id) ? 'done' : ''}`}
                  disabled={!open}
                  onClick={() => { setSel(m); audio.resume(); audio.play('ui'); }}
                >
                  <span className="mi-num mono">{String(i + 1).padStart(2, '0')}</span>
                  <span className="mi-name">{m.boss && <em className="boss-tag">☠ BOSS</em>}{m.boss ? m.name.replace('BOSS: ', '') : m.name}<small className="mi-sub">{ARENA_NAMES[m.arena]}{profile.bestTimes[m.id] ? ` · best ${fmtTime(profile.bestTimes[m.id])}` : ''}</small></span>
                  <span className="mi-diff">{'▮'.repeat(m.difficulty)}<span className="dim">{'▮'.repeat(Math.max(0, MAX_DIFF - m.difficulty))}</span></span>
                  <span className="mi-state">{!open ? 'LOCKED' : profile.completed.includes(m.id) ? 'CLEARED' : ''}</span>
                </button>
                <button
                  className={`hint-btn ${hintFor === m.id ? 'on' : ''}`}
                  title="Tactics: how to beat this mission"
                  aria-label={`Hints for ${m.name}`}
                  aria-expanded={hintFor === m.id}
                  onClick={() => { setHintFor(hintFor === m.id ? null : m.id); audio.resume(); audio.play('ui'); }}
                >?</button>
                {hintFor === m.id && (
                  <div className="hint-panel">
                    <div className="hint-title">TACTICS · {m.name.toUpperCase()}</div>
                    <ul>{m.tips.map((t, k) => <li key={k}>{t}</li>)}</ul>
                  </div>
                )}
                </div>
              </Fragment>);
            })}
          </div>
          )}
          <div className="briefing">
            <div className="brief-title">{cur.name}</div>
            <div className="brief-arena">{ARENA_NAMES[cur.arena]}</div>
            <p>{cur.briefing}</p>
            {cur.story && (
              <div className="transmission"><span>▶ TRANSMISSION · {HANDLER.toUpperCase()}</span><p>{cur.story}</p></div>
            )}
            {cur.boss && (() => {
              const b = cur.enemies.map((e) => ARCHETYPES[e].boss).find(Boolean);
              return b ? <div className="boss-reward">Boss reward: <b>{itemName(b.reward)}</b>{profile.owned.includes(b.reward) ? ' (owned: pays ₵ 6,000 instead)' : ', a rare part you can\'t buy'}</div> : null;
            })()}
            {cur.modifier && <div className="brief-mod"><b>{MODIFIER_INFO[cur.modifier].label}</b> {MODIFIER_INFO[cur.modifier].text}</div>}
            <div className="brief-enemies">
              {cur.enemies.map((e, i) => (
                <div key={i} className={`enemy-chip ${e}`}>
                  <b>{ARCHETYPES[e].label}</b>
                  <span>{ARCHETYPES[e].description}</span>
                </div>
              ))}
            </div>
            <div className="brief-reward">Contract: <b className="mono credits">₵ {cur.reward.toLocaleString()}</b> + kill and performance bonuses</div>
            {stats.issues.length > 0 && <div className="issues">Frame is not combat ready. Fix the build in the garage before deploying.</div>}
            <button className="btn primary deploy" disabled={stats.issues.length > 0} onClick={() => { audio.resume(); onDeploy(cur); }}>DEPLOY ▶</button>
          </div>
        </section>
      </main>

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
            {(['low', 'medium', 'high', 'ultra'] as Quality[]).map((q) => (
              <button key={q} className={profile.settings.quality === q ? 'on' : ''} onClick={() => onSettings({ ...profile.settings, quality: q })}>{q.toUpperCase()}</button>
            ))}
          </div>
          <div className="quality-note">Ultra adds ambient occlusion and soft shadows (needs a strong graphics card). Low turns off shadows and bloom. Resolution also drops automatically during battle if the frame rate falls.</div>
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

function Stat({ label, value, pct, warn }: { label: string; value: string | number; pct: number; warn?: boolean }) {
  return (
    <div className={`stat-row ${warn ? 'warn' : ''}`}>
      <div className="stat-top"><span>{label}</span><b className="mono">{value}</b></div>
      <div className="stat-track"><div style={{ width: `${Math.min(1, Math.max(0, pct)) * 100}%` }} /></div>
    </div>
  );
}
