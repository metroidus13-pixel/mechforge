import { getPart } from '../data/parts';
import { CORE_BRANCHES, CORE_NODES, REFIT_MAX, REFIT_NAMES, canRaise, coreRank, refitCost, refitSummary, type CoreId } from '../data/garageProgress';
import { MATERIALS, type MaterialId } from '../expedition/crafting';
import { coresAvailable, type Profile } from '../save/storage';
import type { SlotId } from '../mech/types';

const SLOT_ORDER: SlotId[] = ['torso', 'head', 'legs', 'feet', 'armL', 'armR', 'shoulderL', 'shoulderR', 'engine', 'power', 'armor', 'utility'];
const SHORT: Record<SlotId, string> = {
  head: 'HEAD', torso: 'TORSO', armL: 'L ARM', armR: 'R ARM', shoulderL: 'L SHLD', shoulderR: 'R SHLD',
  legs: 'LEGS', feet: 'FEET', engine: 'ENGINE', power: 'POWER', armor: 'ARMOUR', utility: 'UTILITY',
};

export const partLevel = (p: Profile, id: string) => p.partLevels[id] ?? 0;

function MatCost({ mats, have }: { mats: Partial<Record<MaterialId, number>>; have: Partial<Record<MaterialId, number>> }) {
  return (
    <span className="rf-mats">
      {Object.entries(mats).map(([m, n]) => {
        const def = MATERIALS[m as MaterialId];
        const ok = (have[m as MaterialId] ?? 0) >= (n ?? 0);
        return <span key={m} className={ok ? '' : 'short'} title={def.name}><i style={{ background: def.color }} />{n} {def.name.split(' ')[1] ?? def.name}</span>;
      })}
    </span>
  );
}

/** Refit bay: raise every equipped part from Mk I to Mk V with credits and expedition materials. */
export function RefitPanel({ profile, onChange, click }: { profile: Profile; onChange: (p: Profile) => void; click: () => void }) {
  const have = profile.expedition.inv.materials;
  const seen = new Set<string>();
  const rows = SLOT_ORDER.map((s) => ({ slot: s, id: profile.loadout.parts[s] })).filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));

  const buy = (id: string) => {
    const part = getPart(id);
    const lv = partLevel(profile, id);
    if (lv >= REFIT_MAX) return;
    const cost = refitCost(part, lv);
    if (profile.credits < cost.credits) return;
    if (!Object.entries(cost.materials).every(([m, n]) => (have[m as MaterialId] ?? 0) >= (n ?? 0))) return;
    click();
    const materials = { ...have };
    for (const [m, n] of Object.entries(cost.materials)) materials[m as MaterialId] = (materials[m as MaterialId] ?? 0) - (n ?? 0);
    onChange({
      ...profile,
      credits: profile.credits - cost.credits,
      partLevels: { ...profile.partLevels, [id]: lv + 1 },
      expedition: { ...profile.expedition, inv: { ...profile.expedition.inv, materials } },
    });
  };

  return (
    <>
      <div className="panel-head"><span>REFIT BAY</span><span className="dim">Mk I → Mk V</span></div>
      <div className="rf-stock">
        {(Object.keys(MATERIALS) as MaterialId[]).map((m) => (
          <span key={m} className={(have[m] ?? 0) > 0 ? '' : 'none'} title={`${MATERIALS[m].name}: ${MATERIALS[m].text}`}>
            <i style={{ background: MATERIALS[m].color }} />{have[m] ?? 0}
          </span>
        ))}
      </div>
      <div className="dim small-note rf-note">Refits are kept by the part, on every frame that uses it. Materials come from the Expedition. Duels ignore refits.</div>
      <div className="catalog-list">
        {rows.map(({ slot, id }) => {
          const part = getPart(id);
          const lv = partLevel(profile, id);
          const maxed = lv >= REFIT_MAX;
          const cost = maxed ? null : refitCost(part, lv);
          const okMats = !!cost && Object.entries(cost.materials).every(([m, n]) => (have[m as MaterialId] ?? 0) >= (n ?? 0));
          const ok = !!cost && okMats && profile.credits >= cost.credits;
          return (
            <div key={id} className={`cat-item rf-row ${maxed ? 'maxed' : ''}`} data-part={id}>
              <div className="cat-top">
                <b>{part.name}</b>
                <span className="rf-slot">{SHORT[slot]}</span>
              </div>
              <div className="rf-pips">
                {REFIT_NAMES.map((n, i) => <i key={n} className={i <= lv ? 'on' : ''} title={n} />)}
                <span className="rf-mk">{REFIT_NAMES[lv]}</span>
              </div>
              {cost ? (
                <>
                  <div className="dim rf-sum">Next: {refitSummary(part)}</div>
                  <div className="rf-buy">
                    <span className={`mono ${profile.credits >= cost.credits ? '' : 'short'}`}>₵ {cost.credits.toLocaleString()}</span>
                    <MatCost mats={cost.materials} have={have} />
                    <button className="btn small primary rf-btn" disabled={!ok} onClick={() => buy(id)}>REFIT → {REFIT_NAMES[lv + 1]}</button>
                  </div>
                </>
              ) : (
                <div className="rf-sum gold">Fully refitted</div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Frame Core tree: three branches of passive upgrades bought with Frame Cores. */
export function CoresPanel({ profile, onChange, click }: { profile: Profile; onChange: (p: Profile) => void; click: () => void }) {
  const avail = coresAvailable(profile);
  const raise = (id: CoreId) => {
    if (!canRaise(profile.cores, id, avail)) return;
    click();
    onChange({ ...profile, cores: { ...profile.cores, [id]: coreRank(profile.cores, id) + 1 } });
  };
  const reset = () => { click(); onChange({ ...profile, cores: {} }); };
  return (
    <>
      <div className="panel-head"><span>FRAME CORES</span><span className="mono core-count">{avail} free</span></div>
      <div className="dim small-note rf-note">Cores come from Expedition bosses (2 each), champions (1 each) and complete echo-log sets (1 each). They apply to every frame. Resetting is free.</div>
      <div className="core-tree">
        {CORE_BRANCHES.map((b) => (
          <div key={b.id} className={`core-branch ${b.id}`}>
            <div className="core-bt"><b>{b.name}</b><span className="dim">{b.text}</span></div>
            {CORE_NODES.filter((n) => n.branch === b.id).map((n) => {
              const r = coreRank(profile.cores, n.id);
              const locked = !!n.requires && coreRank(profile.cores, n.requires) < 1;
              const can = canRaise(profile.cores, n.id, avail);
              return (
                <button key={n.id} data-core={n.id} className={`core-node ${r > 0 ? 'owned' : ''} ${locked ? 'locked' : ''} ${r >= n.max ? 'max' : ''}`} disabled={!can} onClick={() => raise(n.id)}
                  title={locked ? `Needs ${CORE_NODES.find((x) => x.id === n.requires)!.name}` : n.per}>
                  <span className="cn-name">{n.name}</span>
                  <span className="cn-per">{n.per}{n.max > 1 ? ' per rank' : ''}</span>
                  <span className="cn-pips">{Array.from({ length: n.max }, (_, i) => <i key={i} className={i < r ? 'on' : ''} />)}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="design-actions"><button className="btn small" onClick={reset} disabled={Object.values(profile.cores).every((v) => !v)}>RESET CORES</button></div>
    </>
  );
}
