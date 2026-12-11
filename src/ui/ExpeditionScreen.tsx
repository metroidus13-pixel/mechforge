import { useMemo } from 'react';
import { EXPEDITION, type MissionDef } from '../data/missions';
import { REGIONS } from '../expedition/regions';
import { WORLD_BEACONS } from '../expedition/world';
import { ITEMS, MATERIALS, type MaterialId } from '../expedition/crafting';
import { ARCHETYPES } from '../data/archetypes';
import { itemName } from '../game/economy';
import { computeMechStats } from '../mech/stats';
import { battleLoadout, regionOpen, type Profile } from '../save/storage';
import { MenuBackdrop } from './MenuBackdrop';
import { WorldMap } from './WorldMap';
import { playTime } from './ExpeditionOverlay';
import { audio } from '../engine/AudioEngine';

const NUM = ['I', 'II', 'III', 'IV'];

interface Props {
  profile: Profile;
  onDeploy: (m: MissionDef) => void;
  onGarage: () => void;
  onBack: () => void;
}

/** The expedition: one connected world. Shows the regions you have reached, your last beacon and your pack. */
export function ExpeditionScreen({ profile, onDeploy, onGarage, onBack }: Props) {
  const loadout = useMemo(() => battleLoadout(profile), [profile]);
  const stats = useMemo(() => computeMechStats(loadout), [loadout]);
  const save = profile.expedition;
  const beacon = WORLD_BEACONS.find((b) => b.gid === save.beacon);
  const open = REGIONS.filter((_, i) => regionOpen(profile, i)).map((r) => r.id);
  const click = () => { audio.resume(); audio.play('ui'); };
  const mats = (Object.keys(MATERIALS) as MaterialId[]).filter((m) => (save.inv.materials[m] ?? 0) > 0);
  const items = ITEMS.filter((it) => (save.inv.items[it.id] ?? 0) > 0);

  return (
    <div className="title-root">
      <MenuBackdrop loadout={loadout} />
      <div className="title-shade" />
      <div className="xp-wrap">
        <div className="xp-list">
          <button className="xp-back" onClick={() => { click(); onBack(); }}>◂ BACK</button>
          <h2 className="xp-head">EXPEDITION</h2>
          {REGIONS.map((r, i) => {
            const isOpen = open.includes(r.id);
            const done = profile.regionsCleared.includes(r.id);
            const lit = save.lit.filter((g) => g.startsWith(`${r.id}:`)).length;
            const boss = ARCHETYPES[r.boss.arch];
            return (
              <div key={r.id} className={`xp-region static ${isOpen ? '' : 'locked'} ${done ? 'done' : ''}`}>
                <span className="xp-num">{NUM[i]}</span>
                <span className="xp-name">{isOpen ? r.name : 'Uncharted'}<small>{!isOpen ? `Defeat the boss of ${REGIONS[i - 1].name} to open the way` : done ? `${boss.label} defeated · ${lit}/${r.beacons.length} beacons` : `Boss: ${boss.label} · ${lit}/${r.beacons.length} beacons`}</small></span>
                <span className="xp-state">{!isOpen ? '🔒' : done ? '✓' : ''}</span>
              </div>
            );
          })}
        </div>
        <div className="xp-detail">
          <div className="xp-num big">ONE WORLD · {open.length} OF {REGIONS.length} REGIONS REACHED{save.time > 60 ? ` · ${playTime(save.time).toUpperCase()} PLAYED` : ''}</div>
          <h3>{beacon ? beacon.name : 'Rustgate Yards'}</h3>
          <div className="xp-tagline">{beacon ? `Your last beacon, in ${REGIONS.find((r) => r.id === beacon.region)!.name}` : 'The way in'}</div>
          <div className="xp-mapbox"><WorldMap save={save} visited={save.visited} cleared={profile.regionsCleared} player={null} /></div>
          <div className="xp-facts">
            <div><span>CARRIED SCRAP</span><b className="mono">{save.scrap}</b><small>Banked as credits when you rest</small></div>
            <div><span>MATERIALS</span><b>{mats.length ? mats.map((m) => `${save.inv.materials[m]} ${MATERIALS[m].name}`).join(' · ') : '—'}</b><small>Picked up on the ground</small></div>
            <div><span>ITEMS</span><b>{items.length ? items.map((it) => `${save.inv.items[it.id]} ${it.name}`).join(' · ') : '—'}</b><small>Craft them at a beacon</small></div>
            <div><span>NEXT REWARD</span><b>{(() => { const r = REGIONS.find((x) => open.includes(x.id) && !profile.regionsCleared.includes(x.id)); const rw = r && ARCHETYPES[r.boss.arch].boss?.reward; return r && rw ? itemName(rw) : 'All bosses defeated'; })()}</b><small>Rare boss part</small></div>
          </div>
          {save.drop && <div className="xp-resume">{save.drop.amount} scrap is waiting where you fell.</div>}
          {stats.issues.length > 0 && <div className="issues">Your frame is not combat ready: {stats.issues[0]}</div>}
          <div className="xp-actions">
            <button className="title-btn main small" disabled={stats.issues.length > 0} onClick={() => { audio.resume(); onDeploy(EXPEDITION); }}>
              <span>{beacon ? 'CONTINUE' : 'ENTER'} ▸</span>
            </button>
            <button className="title-btn small" onClick={() => { click(); onGarage(); }}><span>GARAGE</span></button>
          </div>
          <div className="xp-hint">In the world: M opens the map, E rests at a beacon, keys 1 to 5 use items.</div>
        </div>
      </div>
    </div>
  );
}
