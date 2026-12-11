import { useMemo, useState } from 'react';
import { ARENA_NAMES, MODIFIER_INFO, type MissionDef } from '../data/missions';
import { ARCHETYPES } from '../data/archetypes';
import { REFRESH_COST, STAR_INFO, starsOf } from '../data/contracts';

const Stars = ({ n }: { n: number }) => <span className={`stars s${n}`} aria-label={`${n} of 5 stars`}>{'★'.repeat(n)}<i>{'★'.repeat(5 - n)}</i></span>;
import { computeMechStats } from '../mech/stats';
import { battleLoadout, type Profile } from '../save/storage';
import { MenuBackdrop } from './MenuBackdrop';
import { audio } from '../engine/AudioEngine';

interface Props {
  profile: Profile;
  onDeploy: (m: MissionDef) => void;
  onRefresh: () => void;
  onBack: () => void;
}

/** Bounty board: three repeatable arena contracts. Win one and a new one takes its place. */
export function BountiesScreen({ profile, onDeploy, onRefresh, onBack }: Props) {
  const [selId, setSelId] = useState<string | null>(null);
  const loadout = useMemo(() => battleLoadout(profile), [profile]);
  const stats = useMemo(() => computeMechStats(loadout), [loadout]);
  const cur = profile.contracts.find((c) => c.id === selId) ?? profile.contracts[0];
  const click = () => { audio.resume(); audio.play('ui'); };

  return (
    <div className="title-root">
      <MenuBackdrop loadout={loadout} />
      <div className="title-shade" />
      <div className="xp-wrap">
        <div className="xp-list">
          <button className="xp-back" onClick={() => { click(); onBack(); }}>◂ BACK</button>
          <h2 className="xp-head">BOUNTIES</h2>
          {profile.contracts.map((m) => (
            <button key={m.id} className={`xp-region ${cur?.id === m.id ? 'sel' : ''}`} onClick={() => { click(); setSelId(m.id); }}>
              <span className="xp-num">₵</span>
              <span className="xp-name">{m.name.replace('Bounty: ', '')} <Stars n={starsOf(m)} /><small>{ARENA_NAMES[m.arena]}{m.modifier ? ` · ${MODIFIER_INFO[m.modifier].label}` : ''}</small></span>
              <span className="xp-state mono">{(m.reward / 1000).toFixed(1)}k</span>
            </button>
          ))}
          <button className="xp-refresh" disabled={profile.credits < REFRESH_COST} onClick={() => { click(); onRefresh(); setSelId(null); }}>New contracts · ₵ {REFRESH_COST}</button>
          <div className="xp-note">Each bounty won adds 1 renown.</div>
        </div>
        {cur && (
          <div className="xp-detail">
            <div className="xp-num big">{ARENA_NAMES[cur.arena].toUpperCase()}</div>
            <h3>{cur.name.replace('Bounty: ', '')}</h3>
            <div className="bounty-stars"><Stars n={starsOf(cur)} /> <b>{STAR_INFO[starsOf(cur)].label}</b> <small>{STAR_INFO[starsOf(cur)].text}</small></div>
            <p>{cur.briefing}</p>
            {cur.modifier && <div className="xp-resume"><b>{MODIFIER_INFO[cur.modifier].label}</b> {MODIFIER_INFO[cur.modifier].text}</div>}
            <div className="xp-facts">
              {Array.from(new Set(cur.enemies)).map((e) => {
                const n = cur.enemies.filter((x) => x === e).length;
                return <div key={e}><span>TARGET</span><b>{ARCHETYPES[e].label}{n > 1 ? ` ×${n}` : ''}</b>{cur.enemies.length <= 3 && <small>{ARCHETYPES[e].description}</small>}</div>;
              })}
              <div><span>PAY</span><b className="mono">₵ {cur.reward.toLocaleString()}</b><small>+ kill and performance bonuses</small></div>
            </div>
            {cur.tips.filter(Boolean).length > 0 && <ul className="xp-tips">{cur.tips.filter(Boolean).map((t, k) => <li key={k}>{t}</li>)}</ul>}
            {stats.issues.length > 0 && <div className="issues">Your frame is not combat ready: {stats.issues[0]}</div>}
            <div className="xp-actions">
              <button className="title-btn main small" disabled={stats.issues.length > 0} onClick={() => { audio.resume(); onDeploy(cur); }}><span>DEPLOY ▸</span></button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
