import { useMemo, useState } from 'react';
import type { ArenaId } from '../data/missions';
import { computeMechStats } from '../mech/stats';
import { battleLoadout, type Profile } from '../save/storage';
import { MenuBackdrop } from './MenuBackdrop';
import { audio } from '../engine/AudioEngine';
import { SWARM_ARENAS, swarmMaterials, waveSpec } from '../game/swarm';
import { MATERIALS } from '../expedition/crafting';
import { REGIONS } from '../expedition/regions';
import { enemyScale, frameRating } from '../game/powerCurve';

interface Props {
  profile: Profile;
  onDeploy: (arena: ArenaId) => void;
  onBack: () => void;
}

/** Swarm Rush lobby: pick an arena, see what the waves can drop, deploy. */
export function SwarmScreen({ profile, onDeploy, onBack }: Props) {
  const [arena, setArena] = useState<ArenaId>(SWARM_ARENAS[0].id);
  const loadout = useMemo(() => battleLoadout(profile), [profile]);
  const stats = useMemo(() => computeMechStats(loadout), [loadout]);
  const mats = swarmMaterials(profile.regionsCleared);
  const rating = frameRating(stats);
  const sc = enemyScale(rating, false);
  const click = () => { audio.resume(); audio.play('ui'); };
  const w5 = waveSpec(5, () => 0.5), w10 = waveSpec(10, () => 0.5);
  const lockedRegions = REGIONS.filter((r) => !mats.some((m) => MATERIALS[m].region === r.id));

  return (
    <div className="title-root">
      <MenuBackdrop loadout={loadout} />
      <div className="title-shade" />
      <div className="xp-wrap">
        <div className="xp-list">
          <button className="xp-back" onClick={() => { click(); onBack(); }}>◂ BACK</button>
          <h2 className="xp-head">SWARM RUSH</h2>
          {SWARM_ARENAS.map((a) => (
            <button key={a.id} className={`xp-region ${arena === a.id ? 'sel' : ''}`} onClick={() => { click(); setArena(a.id); }}>
              <span className="xp-num">◎</span>
              <span className="xp-name">{a.name}<small>{a.text}</small></span>
            </button>
          ))}
          <div className="xp-note">Best: {profile.swarmBest ? `wave ${profile.swarmBest}` : 'no waves cleared yet'} · {profile.swarmRuns} run{profile.swarmRuns === 1 ? '' : 's'}</div>
        </div>
        <div className="xp-detail">
          <div className="xp-num big">ENDLESS WAVES</div>
          <h3>{SWARM_ARENAS.find((a) => a.id === arena)?.name}</h3>
          <p>Hold the arena for as long as you can. Every wave brings more frames, tougher plating, harder hits and better weapons. Every fifth wave is led by an Alpha. Swarm Rush pays no credits: it is the best place to farm materials. Every kill drops some, and every cleared wave drops a bigger crate, much bigger after an Alpha. Clearing a wave also regenerates 70% of your structure and all your armour. The run ends when your frame does, and there is no repair bill.</p>
          <div className="xp-facts">
            <div><span>WAVE 1</span><b>{waveSpec(1, () => 0.5).enemies.length} frames</b><small>Scouts, brawlers and raiders</small></div>
            <div><span>WAVE 5</span><b>{w5.enemies.length} frames + Alpha</b><small>+{Math.round((w5.hp - 1) * 100)}% structure, Mk {['I', 'II', 'III', 'IV'][w5.level]} weapons</small></div>
            <div><span>WAVE 10</span><b>{w10.enemies.length} frames + Alpha</b><small>+{Math.round((w10.hp - 1) * 100)}% structure, +{Math.round((w10.dmg - 1) * 100)}% damage, Mimics</small></div>
            <div><span>YOUR FRAME</span><b className="mono">rating {rating.toFixed(2)}</b><small>{sc.hp > 1.001 ? `Enemies scale to match: +${Math.round((sc.hp - 1) * 100)}% structure, +${Math.round((sc.dmg - 1) * 100)}% damage` : 'Starter strength: no extra scaling'}</small></div>
          </div>
          <div className="xp-resume">
            <b>KILLS DROP MATERIALS</b>{' '}
            {mats.map((m) => <span key={m} className="swarm-mat" style={{ color: MATERIALS[m].color }}>◆ {MATERIALS[m].name}</span>)}
          </div>
          {lockedRegions.length > 0 && <div className="xp-note">Open {lockedRegions[0].name} in the Expedition to add its material to the drops.</div>}
          {stats.issues.length > 0 && <div className="issues">Your frame is not combat ready: {stats.issues[0]}</div>}
          <div className="xp-actions">
            <button className="title-btn main small" disabled={stats.issues.length > 0} onClick={() => { audio.resume(); onDeploy(arena); }}><span>DEPLOY ▸</span></button>
          </div>
        </div>
      </div>
    </div>
  );
}
