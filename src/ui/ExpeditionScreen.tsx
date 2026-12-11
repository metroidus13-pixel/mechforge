import { useMemo, useState } from 'react';
import { EXPEDITIONS, type MissionDef } from '../data/missions';
import { REGIONS } from '../expedition/regions';
import { ARCHETYPES } from '../data/archetypes';
import { itemName } from '../game/economy';
import { computeMechStats } from '../mech/stats';
import { battleLoadout, regionOpen, type Profile } from '../save/storage';
import { MenuBackdrop } from './MenuBackdrop';
import { audio } from '../engine/AudioEngine';

const NUM = ['I', 'II', 'III', 'IV', 'V', 'VI'];

interface Props {
  profile: Profile;
  onDeploy: (m: MissionDef) => void;
  onGarage: () => void;
  onBack: () => void;
}

/** The expedition route: regions in order, each opened by clearing the one before. */
export function ExpeditionScreen({ profile, onDeploy, onGarage, onBack }: Props) {
  const firstOpen = REGIONS.findIndex((r, i) => regionOpen(profile, i) && !profile.regionsCleared.includes(r.id));
  const [sel, setSel] = useState(firstOpen === -1 ? REGIONS.length - 1 : firstOpen);
  const [tips, setTips] = useState(false);
  const loadout = useMemo(() => battleLoadout(profile), [profile]);
  const stats = useMemo(() => computeMechStats(loadout), [loadout]);
  const region = REGIONS[sel];
  const mission = EXPEDITIONS[sel];
  const save = profile.expedition[region.id];
  const boss = ARCHETYPES[region.boss.arch];
  const reward = boss.boss?.reward;
  const cleared = profile.regionsCleared.includes(region.id);
  const beacon = save?.beacon ? region.beacons.find((b) => b.id === save.beacon) : null;
  const click = () => { audio.resume(); audio.play('ui'); };

  return (
    <div className="title-root">
      <MenuBackdrop loadout={loadout} />
      <div className="title-shade" />
      <div className="xp-wrap">
        <div className="xp-list">
          <button className="xp-back" onClick={() => { click(); onBack(); }}>◂ BACK</button>
          <h2 className="xp-head">EXPEDITION</h2>
          {REGIONS.map((r, i) => {
            const open = regionOpen(profile, i);
            const done = profile.regionsCleared.includes(r.id);
            const lit = profile.expedition[r.id]?.lit.length ?? 0;
            return (
              <button key={r.id} className={`xp-region ${sel === i ? 'sel' : ''} ${open ? '' : 'locked'} ${done ? 'done' : ''}`} disabled={!open} onClick={() => { click(); setSel(i); setTips(false); }}>
                <span className="xp-num">{NUM[i]}</span>
                <span className="xp-name">{r.name}<small>{!open ? `Clear ${REGIONS[i - 1].name} to open` : done ? 'Cleared' : lit ? `${lit} of ${r.beacons.length} beacons lit` : 'Unexplored'}</small></span>
                <span className="xp-state">{!open ? '🔒' : done ? '✓' : ''}</span>
              </button>
            );
          })}
        </div>
        <div className="xp-detail">
          <div className="xp-num big">REGION {NUM[sel]}</div>
          <h3>{region.name}</h3>
          <div className="xp-tagline">{region.tagline}</div>
          <p>{region.briefing}</p>
          <div className="xp-facts">
            <div><span>BOSS</span><b>{boss.label}</b><small>{boss.boss?.title}</small></div>
            <div><span>BOSS REWARD</span><b>{reward ? itemName(reward) : '—'}</b><small>{reward && profile.owned.includes(reward) ? 'Owned: pays ₵ 6,000 instead' : 'Rare, can\'t be bought'}</small></div>
            <div><span>BOUNTY</span><b className="mono">₵ {region.reward.toLocaleString()}</b><small>+ scrap you carry out</small></div>
            <div><span>DANGER</span><b>{'▮'.repeat(region.difficulty)}<i>{'▮'.repeat(8 - region.difficulty)}</i></b><small>{((n) => `${n} elite${n === 1 ? '' : 's'}`)(region.enemies.filter((e) => e.elite).length)}</small></div>
          </div>
          {beacon && <div className="xp-resume">Resting at <b>{beacon.name}</b>{save?.drop ? ` · ${save.drop.amount} scrap waiting where you fell` : ''}</div>}
          {cleared && <div className="xp-resume">Cleared. You can return: the region and its boss reset, and the boss pays again.</div>}
          <button className="xp-tips-btn" onClick={() => setTips((v) => !v)}>{tips ? '▾' : '▸'} Tactics</button>
          {tips && <ul className="xp-tips">{region.tips.map((t, k) => <li key={k}>{t}</li>)}</ul>}
          {stats.issues.length > 0 && <div className="issues">Your frame is not combat ready: {stats.issues[0]}</div>}
          <div className="xp-actions">
            <button className="title-btn main small" disabled={stats.issues.length > 0} onClick={() => { audio.resume(); onDeploy(mission); }}>
              <span>{beacon ? 'CONTINUE' : cleared ? 'RETURN' : 'ENTER'} ▸</span>
            </button>
            <button className="title-btn small" onClick={() => { click(); onGarage(); }}><span>GARAGE</span></button>
          </div>
        </div>
      </div>
    </div>
  );
}
