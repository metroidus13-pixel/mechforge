import { useEffect, useMemo, useState } from 'react';
import type { MissionDef } from '../data/missions';
import type { Loadout } from '../mech/types';
import { getPart } from '../data/parts';
import { getWeapon } from '../data/weapons';
import { REGIONS } from '../expedition/regions';
import type { ExpeditionSave } from '../expedition/Director';

/**
 * The drop sequence shown while a battle loads: an operations briefing on the left, the frame being deployed
 * on the right, and a telemetry log with a progress bar that follows the real loading stages (Battle.start
 * reports them through onProgress).
 */
export interface DeployProgress { frac: number; stage: string; log: { stage: string; t: number }[] }

const EXP_TIPS = [
  'Resting at a beacon repairs your frame and banks your scrap, but every enemy returns.',
  'Dying drops your carried scrap where you fell. Walk back to it before you die again.',
  'Champions never come back once they fall, and each one is worth a Frame Core.',
  'Shortcuts open from one side only. Look for them after a long climb.',
  'Craft items at a beacon and use them with keys 1 to 5.',
  'Watch heat and energy before a boss gate: you cannot rest once it closes.',
];
const GEN_TIPS = [
  'Missiles home on a locked target. Lock with TAB.',
  'Boost burns energy. Let the blue bar recover between dashes.',
  'Firing too long overheats your weapons. Reload or pause fire early.',
  'Heavier legs carry more but turn slower. Balance the frame for the fight.',
];

export function DeployScreen({ mission, loadout, progress, expedition }: { mission: MissionDef; loadout: Loadout; progress: DeployProgress; expedition?: ExpeditionSave }) {
  const region = useMemo(() => {
    if (!expedition) return null;
    const id = expedition.beacon;
    return (id && REGIONS.find((r) => r.beacons.some((b) => b.id === id))) || REGIONS.find((r) => expedition.visited?.includes(r.id)) || REGIONS[0];
  }, [expedition]);
  const beacon = region && expedition?.beacon ? region.beacons.find((b) => b.id === expedition.beacon)?.name : null;
  const tips = expedition ? [...(region?.tips ?? []), ...EXP_TIPS] : [...(mission.tips ?? []), ...GEN_TIPS];
  const [tip, setTip] = useState(() => Math.floor(Math.random() * tips.length));
  useEffect(() => { const id = setInterval(() => setTip((t) => (t + 1) % tips.length), 4200); return () => clearInterval(id); }, [tips.length]);

  const parts = (['head', 'torso', 'armL', 'legs'] as const).map((s) => {
    const id = (loadout.parts as Record<string, string | undefined>)[s] ?? (loadout.parts as Record<string, string | undefined>)[s === 'armL' ? 'arms' : s];
    try { return { slot: s, name: id ? getPart(id).name : '—' }; } catch { return { slot: s, name: '—' }; }
  });
  const weapons = (['armL', 'armR', 'shoulderL', 'shoulderR'] as const).map((s) => {
    const id = loadout.weapons[s];
    try { return { slot: s, name: id ? getWeapon(id).name : null }; } catch { return { slot: s, name: null }; }
  }).filter((w) => w.name);
  const pct = Math.round(progress.frac * 100);
  const op = expedition ? 'EXPEDITION DEPLOYMENT' : mission.swarm ? 'SWARM RUSH DEPLOYMENT' : 'COMBAT DEPLOYMENT';
  const title = expedition && region ? region.name : mission.name;
  const sub = expedition && region ? region.tagline : mission.briefing;
  const SLOT: Record<string, string> = { armL: 'L ARM', armR: 'R ARM', shoulderL: 'L SHLD', shoulderR: 'R SHLD' };

  return (
    <div className="deploy">
      <div className="deploy-bg" style={{ ['--deploy-tint' as string]: loadout.paint.glow }} />
      <div className="deploy-sweep" />
      <header className="deploy-head">
        <span className="dh-mark">◢</span>
        <span className="dh-op">MECHFORGE <i>//</i> {op}</span>
        <span className="dh-status"><b className="blink">●</b> DROP LINK {pct >= 100 ? 'ESTABLISHED' : 'SYNCING'}</span>
      </header>

      <section className="deploy-brief">
        <div className="db-kicker">{expedition ? 'OPERATIONAL AREA' : 'OPERATION'}</div>
        <h1>{title}</h1>
        <p className="db-sub">{sub}</p>
        {expedition && (
          <div className="db-grid">
            <div><small>INSERTION POINT</small><b>{beacon ?? 'Region entry'}</b></div>
            <div><small>THREAT LEVEL</small><b>{'▮'.repeat(Math.max(1, Math.min(10, region?.difficulty ?? 1)))}<em>{'▮'.repeat(Math.max(0, 10 - Math.min(10, region?.difficulty ?? 1)))}</em></b></div>
            <div><small>GUARDIAN</small><b>{region?.arena.name}</b></div>
            <div><small>SCRAP CARRIED</small><b>{expedition.scrap ?? 0}</b></div>
          </div>
        )}
        {expedition && <p className="db-text">{mission.briefing}</p>}
      </section>

      <aside className="deploy-frame">
        <div className="df-title">FRAME <span>{loadout.name}</span></div>
        <div className="df-reticle"><div /><div /><div /></div>
        <ul>
          {parts.map((p) => <li key={p.slot}><small>{p.slot === 'armL' ? 'ARMS' : p.slot.toUpperCase()}</small><span>{p.name}</span></li>)}
        </ul>
        <div className="df-title sm">ARMAMENT</div>
        <ul>
          {weapons.map((w) => <li key={w.slot}><small>{SLOT[w.slot]}</small><span>{w.name}</span></li>)}
        </ul>
      </aside>

      <footer className="deploy-foot">
        <div className="dl-log">
          {progress.log.map((l, i) => <div key={i} className="done"><span className="ok">✓</span>{l.stage}<em>{l.t.toFixed(1)}s</em></div>)}
          {pct < 100 && <div className="cur"><span className="ok spin">◌</span>{progress.stage}</div>}
        </div>
        <div className="dl-bar"><div style={{ width: `${Math.max(3, pct)}%` }} /><span>{pct}%</span></div>
        <div className="dl-tip" key={tip}><b>PILOT NOTE</b> {tips[tip % tips.length]}</div>
      </footer>
    </div>
  );
}
