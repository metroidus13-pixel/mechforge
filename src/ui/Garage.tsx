import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PARTS, getPart, hasPart } from '../data/parts';
import { WEAPONS, getWeapon, weaponDps, weaponFitsMount } from '../data/weapons';
import { computeMechStats, type MechStats } from '../mech/stats';
import { SLOT_CATEGORY, WEAPON_SLOTS, type Loadout, type ModSlot, type PartDef, type SlotId, type WeaponDef, type WeaponSlot, type WeaponTuning } from '../mech/types';
import { MAX_DESIGNS, battleLoadout, renown, tierRequirement, tierUnlocked, type Profile } from '../save/storage';
import { LEVEL_NAMES, MAX_LEVEL, effectiveWeapon, levelRequirement, modsFor, upgradeCost, type WeaponModDef } from '../data/weaponMods';
import { fireGroup } from '../mech/stats';
import { MechPreview } from './MechPreview';
import { SELL_RATIO } from '../data/progression';
import { DEFAULT_DECAL, EMBLEMS, cleanUnit, drawEmblem, type EmblemId } from '../mech/decals';
import { itemPrice } from '../game/economy';
import { isTouchDevice } from '../engine/Input';

const TOUCH = isTouchDevice();
import { audio } from '../engine/AudioEngine';
import { CoresPanel, RefitPanel } from './GarageProgress';
import { REFIT_NAMES } from '../data/garageProgress';
import { coresAvailable } from '../save/storage';

type Sel = { kind: 'part'; slot: SlotId } | { kind: 'weapon'; slot: WeaponSlot } | { kind: 'paint' } | { kind: 'designs' } | { kind: 'refit' } | { kind: 'cores' };

const SLOT_NAMES: Record<SlotId, string> = {
  head: 'Head', torso: 'Torso', armL: 'Left Arm', armR: 'Right Arm', shoulderL: 'Left Shoulder', shoulderR: 'Right Shoulder',
  legs: 'Legs', feet: 'Feet', engine: 'Engine', power: 'Power System', armor: 'Armour', utility: 'Utility Module',
};
const WSLOT_NAMES: Record<WeaponSlot, string> = { armL: 'Left Arm Weapon', armR: 'Right Arm Weapon', shoulderL: 'Left Shoulder Weapon', shoulderR: 'Right Shoulder Weapon' };
const GROUPS: { title: string; slots: SlotId[] }[] = [
  { title: 'FRAME', slots: ['head', 'torso', 'legs', 'feet'] },
  { title: 'LIMBS', slots: ['armL', 'armR', 'shoulderL', 'shoulderR'] },
  { title: 'SYSTEMS', slots: ['engine', 'power', 'armor', 'utility'] },
];
const SIZE = ['', 'Light', 'Medium', 'Heavy'];
const otherArm = (s: WeaponSlot): WeaponSlot | null => (s === 'armL' ? 'armR' : s === 'armR' ? 'armL' : null);

export const PAINTS: { name: string; primary: string; secondary: string; glow: string }[] = [
  { name: 'Foundry Olive', primary: '#5d6a63', secondary: '#2a2f33', glow: '#ff8a2a' },
  { name: 'Desert Ops', primary: '#a8916a', secondary: '#3a3328', glow: '#ffcc4a' },
  { name: 'Arctic', primary: '#c8ccd0', secondary: '#3c4248', glow: '#4ad8ff' },
  { name: 'Crimson Guard', primary: '#7d2a24', secondary: '#1f1b1a', glow: '#ff4a2a' },
  { name: 'Midnight', primary: '#2a3140', secondary: '#121519', glow: '#7a6bff' },
  { name: 'Hazard Works', primary: '#c99a1c', secondary: '#24221e', glow: '#ff6a1a' },
  { name: 'Harbor Steel', primary: '#46647d', secondary: '#1f262d', glow: '#4fd2ff' },
  { name: 'Gunmetal', primary: '#4a4f55', secondary: '#1c1e21', glow: '#3affb0' },
];

function partLines(p: PartDef): [string, string][] {
  const s = p.stats;
  const l: [string, string][] = [['Weight', `${p.weight} t`]];
  if (p.structure) l.push(['Structure', `${p.structure}`]);
  if (s.speed) l.push(['Speed', `${(s.speed * 3.6).toFixed(0)} km/h base`], ['Capacity', `${s.capacity} t`], ['Mobility', s.mobility === 'jump' ? 'Jump jets' : 'Evasive dash'], ['Turn', `${s.turnRate?.toFixed(1)} rad/s`]);
  if (s.traction) l.push(['Traction', `×${s.traction}`], ['Stability', `${Math.round((s.stability ?? 0) * 100)}%`]);
  if (s.power) l.push(['Output', `${s.power} kW`], ['Cooling', `${s.cooling}/s`], ['Boost', `×${s.boostThrust}`], ['Boost cost', `${s.boostCost} EN/s`]);
  if (s.energyCapacity) l.push(['Capacity', `${s.energyCapacity} EN`], ['Regen', `${s.energyRegen} EN/s`]);
  if (s.armorPoints) l.push(['Armour', `${s.armorPoints}`], ['Resist', `${Math.round((s.resist ?? 0) * 100)}%`]);
  if (s.sensorRange) l.push(['Sensors', `${s.sensorRange} m`], ['Lock', `${s.lockTime}s`], ['Spread', `×${s.accuracy}`]);
  if (s.hardpoint) l.push(['Hardpoint', SIZE[s.hardpoint]]);
  if (s.meleeBonus && s.meleeBonus !== 1) l.push(['Melee', `×${s.meleeBonus}`]);
  if (s.twistLimit) l.push(['Twist', `${Math.round((s.twistLimit * 180) / Math.PI)}°`]);
  if (p.category === 'torso' && s.cooling) l.push(['Cooling', `${s.cooling}/s`]);
  if (p.energyDraw) l.push(['Draw', `${p.energyDraw} EN/s`]);
  return l;
}

function weaponLines(w: WeaponDef): [string, string][] {
  return [
    ['Damage', `${w.damage}${w.pellets ? ` ×${w.pellets}` : ''}${w.burst ? ` ×${w.burst}` : ''}`],
    ['Fire rate', `${w.fireRate}/s`],
    ['DPS', weaponDps(w).toFixed(0)],
    ['Range', `${w.range} m`],
    ['Accuracy', `${Math.round(w.accuracy * 100)}%`],
    ['Velocity', w.projectileSpeed ? `${w.projectileSpeed} m/s` : 'Instant'],
    ['Magazine', w.magazine ? `${w.magazine} · ${w.reloadTime}s reload` : 'None'],
    ['Heat', `${w.heat}/shot`],
    ['Energy', `${w.energy}/shot`],
    ['Weight', `${w.weight} t`],
    ['Mount', `${w.mount === 'any' ? 'Arm/Shoulder' : w.mount === 'arm' ? 'Arm' : 'Shoulder'} · ${SIZE[w.size]}`],
    ...(w.mount !== 'shoulder' ? [['Grip', w.twoHanded ? 'Two-handed (both arms)' : w.held ? 'Held in the hand' : 'Built into the forearm'] as [string, string]] : []),
    ...(w.splash ? [['Blast', `${w.splash} m`] as [string, string]] : []),
    ...(w.homing ? [['Guidance', 'Homing (lock)'] as [string, string]] : []),
  ];
}

interface Props {
  profile: Profile;
  onChange: (p: Profile) => void;
  onExit: () => void;
  /** Label for the exit button when the garage was opened from somewhere other than the menu. */
  backLabel?: string;
  /** Duel builder mode: the profile is a stand-in with every non-boss item unlocked. */
  sandbox?: boolean;
}

/** Garage: modular construction, armory/shop, paint, saved designs and live telemetry. */
/** True in the duel builder: everything is free and unlocked, so prices, selling and filters are hidden. */
const SandboxCtx = createContext(false);

export function Garage(props: Props) {
  return <SandboxCtx.Provider value={!!props.sandbox}><GarageInner {...props} /></SandboxCtx.Provider>;
}

function GarageInner({ profile, onChange, onExit, sandbox, backLabel }: Props) {
  const [sel, setSel] = useState<Sel>({ kind: 'part', slot: 'torso' });
  const [hover, setHover] = useState<Loadout | null>(null);
  const [initial] = useState<Loadout>(() => structuredClone(profile.loadout));
  const [weaponTab, setWeaponTab] = useState<'tune' | 'swap'>('tune');
  const [hoverSlot, setHoverSlot] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const loadout = profile.loadout;
  const full = useMemo(() => battleLoadout(profile, loadout), [profile, loadout]);
  const stats = useMemo(() => computeMechStats(full), [full]);
  const hoverFull = useMemo(() => (hover ? battleLoadout(profile, hover) : null), [hover, profile]);
  const cmp = useMemo(() => (hoverFull ? computeMechStats(hoverFull) : null), [hoverFull]);
  const completed = renown(profile);
  const owns = (id: string) => profile.owned.includes(id);

  const setLoadout = (l: Loadout) => onChange({ ...profile, loadout: l });
  const click = () => { audio.resume(); audio.play('ui'); };

  const withPart = (slot: SlotId, id: string): Loadout => ({ ...loadout, parts: { ...loadout.parts, [slot]: id } });
  const withWeapon = (slot: WeaponSlot, id: string | null): Loadout => {
    const tuning = { ...(loadout.tuning ?? {}) };
    delete tuning[slot]; // mods belong to the weapon that was mounted
    const weapons = { ...loadout.weapons, [slot]: id };
    // a two-handed weapon takes both arms: fitting one empties the other arm, and fitting anything to the other arm
    // takes the two-hander off
    const other = otherArm(slot);
    const o = other && weapons[other];
    if (other && o && id && (getWeapon(id).twoHanded || getWeapon(o).twoHanded)) {
      weapons[other] = null;
      delete tuning[other];
    }
    return { ...loadout, weapons, tuning };
  };
  const withTuning = (slot: WeaponSlot, t: WeaponTuning): Loadout => ({ ...loadout, tuning: { ...(loadout.tuning ?? {}), [slot]: t } });

  const acquire = (id: string, price: number, next: Loadout) => {
    click();
    if (owns(id)) { setLoadout(next); return; }
    if (profile.credits < price) return;
    onChange({ ...profile, credits: profile.credits - price, owned: [...profile.owned, id], loadout: next });
  };

  // selling: refunds part of the price; items in use (now, in a saved design, or on revert) are kept
  const usedBy = (id: string): string | null => {
    const uses = (l: Loadout) => Object.values(l.parts).includes(id) || Object.values(l.weapons).includes(id);
    if (uses(loadout)) return 'Equipped on this frame';
    if (uses(initial)) return 'Part of the build REVERT would restore';
    const d = profile.designs.find(uses);
    return d ? `Used by saved design "${d.name}"` : null;
  };
  const sell = (id: string) => {
    const price = itemPrice(id);
    if (!owns(id) || price <= 0 || usedBy(id)) return;
    click();
    onChange({ ...profile, credits: profile.credits + Math.round(price * SELL_RATIO), owned: profile.owned.filter((x) => x !== id) });
  };

  const saveDesign = () => {
    click();
    const name = loadout.name.trim() || 'Unnamed Frame';
    const others = profile.designs.filter((d) => d.name !== name);
    if (others.length >= MAX_DESIGNS) return;
    onChange({ ...profile, designs: [...others, structuredClone({ ...loadout, name })] });
  };

  const selTag = sel.kind === 'part' ? sel.slot : sel.kind === 'weapon' ? `w:${sel.slot}` : null;
  const pickTag = (tag: string) => {
    click();
    if (tag.startsWith('w:')) {
      const ws = tag.slice(2) as WeaponSlot;
      setSel({ kind: 'weapon', slot: ws });
      setWeaponTab(loadout.weapons[ws] ? 'tune' : 'swap');
    } else setSel({ kind: 'part', slot: tag as SlotId });
  };
  const tagLabel = (tag: string) => {
    if (tag.startsWith('w:')) {
      const ws = tag.slice(2) as WeaponSlot;
      const wid = loadout.weapons[ws];
      return `${WSLOT_NAMES[ws]} — ${wid ? getWeapon(wid).name : 'empty'}`;
    }
    const sl = tag as SlotId;
    return `${SLOT_NAMES[sl]} — ${getPart(loadout.parts[sl]).name}`;
  };

  return (
    <div className="garage-root">
      <header className="menu-header garage-header">
        <div className="logo">
          <span className="logo-mark">◢◤</span>
          <span className="logo-text">MECH<b>FORGE</b></span>
          <span className="logo-sub">{sandbox ? 'DUEL BUILDER' : 'ENGINEERING BAY'}</span>
        </div>
        <div className="name-field">
          <span>DESIGNATION</span>
          <input value={loadout.name} maxLength={24} onChange={(e) => setLoadout({ ...loadout, name: e.target.value })} />
        </div>
        <div className="header-stats">
          {sandbox ? (
            <div><span>DUEL RULES</span><b className="mono">ALL UNLOCKED · MK IV</b></div>
          ) : (
            <>
              <div><span>CREDITS</span><b className="mono credits">₵ {profile.credits.toLocaleString()}</b></div>
              <div><span>FRAME VALUE</span><b className="mono">₵ {stats.cost.toLocaleString()}</b></div>
            </>
          )}
          <button className="btn small" onClick={() => { click(); setLoadout(structuredClone(initial)); }}>REVERT</button>
          <button className="btn small primary" disabled={!!backLabel && stats.issues.length > 0} title={backLabel && stats.issues.length > 0 ? stats.issues[0] : undefined} onClick={() => { click(); onExit(); }}>{backLabel ?? 'DONE'}</button>
        </div>
      </header>

      <div className="garage-main">
        {/* slot list */}
        <aside className="panel slot-panel">
          {GROUPS.map((g) => (
            <div key={g.title} className="slot-group">
              <div className="slot-group-title">{g.title}</div>
              {g.slots.map((s) => (
                <button key={s} className={`slot-btn ${sel.kind === 'part' && sel.slot === s ? 'sel' : ''}`} onClick={() => { click(); setSel({ kind: 'part', slot: s }); }}>
                  <span className="slot-name">{SLOT_NAMES[s]}</span>
                  <span className="slot-part">{getPart(loadout.parts[s]).name}{!sandbox && (profile.partLevels[loadout.parts[s]] ?? 0) > 0 && <em className="mk-badge">{REFIT_NAMES[profile.partLevels[loadout.parts[s]]]}</em>}</span>
                </button>
              ))}
            </div>
          ))}
          <div className="slot-group">
            <div className="slot-group-title">WEAPONS</div>
            {WEAPON_SLOTS.map((s) => {
              const wid = loadout.weapons[s];
              const bad = stats.issues.some((i) => wid && i.startsWith(getWeapon(wid).name));
              const o = otherArm(s);
              const both = !wid && o && loadout.weapons[o] && getWeapon(loadout.weapons[o]!).twoHanded ? getWeapon(loadout.weapons[o]!) : null;
              return (
                <button key={s} className={`slot-btn weapon ${sel.kind === 'weapon' && sel.slot === s ? 'sel' : ''} ${bad ? 'bad' : ''}`} onClick={() => { click(); setSel({ kind: 'weapon', slot: s }); setWeaponTab(loadout.weapons[s] ? 'tune' : 'swap'); }}>
                  <span className="slot-name">{WSLOT_NAMES[s]} <em>{fireGroup(loadout, s) === 'primary' ? 'LMB' : 'RMB'}</em></span>
                  <span className="slot-part">{wid ? `${getWeapon(wid).name} ${LEVEL_NAMES[profile.weaponLevels[wid] ?? 0]}` : both ? `— both hands: ${both.name} —` : '— empty —'}</span>
                </button>
              );
            })}
          </div>
          <div className="slot-group">
            <div className="slot-group-title">BAY</div>
            <button className={`slot-btn ${sel.kind === 'paint' ? 'sel' : ''}`} onClick={() => { click(); setSel({ kind: 'paint' }); }}>
              <span className="slot-name">Paint Scheme</span>
              <span className="slot-part"><i className="swatch" style={{ background: loadout.paint.primary }} /><i className="swatch" style={{ background: loadout.paint.glow }} /></span>
            </button>
            {!sandbox && (
              <button className={`slot-btn ${sel.kind === 'refit' ? 'sel' : ''}`} data-bay="refit" onClick={() => { click(); setSel({ kind: 'refit' }); }}>
                <span className="slot-name">Refit Bay</span>
                <span className="slot-part">Upgrade parts to Mk V</span>
              </button>
            )}
            {!sandbox && (
              <button className={`slot-btn ${sel.kind === 'cores' ? 'sel' : ''}`} data-bay="cores" onClick={() => { click(); setSel({ kind: 'cores' }); }}>
                <span className="slot-name">Frame Cores</span>
                <span className="slot-part">{coresAvailable(profile) > 0 ? <b className="core-free">{coresAvailable(profile)} to spend</b> : 'Skill tree'}</span>
              </button>
            )}
            <button className={`slot-btn ${sel.kind === 'designs' ? 'sel' : ''}`} onClick={() => { click(); setSel({ kind: 'designs' }); }}>
              <span className="slot-name">Saved Designs</span>
              <span className="slot-part">{profile.designs.length} / {MAX_DESIGNS}</span>
            </button>
          </div>
        </aside>

        {/* preview + telemetry */}
        <section className="panel garage-center">
          <div className="panel-head"><span>FRAME PREVIEW</span><span className="dim">{TOUCH ? 'drag to rotate · pinch to zoom' : 'drag to rotate · scroll to zoom'}</span></div>
          <MechPreview loadout={hoverFull ?? full} autoRotate={false} onPick={pickTag} onHoverSlot={setHoverSlot} selected={selTag} inspect />
          {hover && <div className="preview-tag">PREVIEWING CHANGE</div>}
          <div className={`pick-hint ${hoverSlot ? 'on' : ''}`}>
            {hoverSlot ? <>Click to edit <b>{tagLabel(hoverSlot)}</b></> : <>{TOUCH ? 'Tip: tap any part of the mech to edit it' : 'Tip: click a part to edit it · double-click to inspect it up close · hover an item to preview it before buying'}</>}
          </div>
          <Telemetry stats={stats} cmp={cmp} />
        </section>

        {/* catalogue */}
        <aside className="panel catalog-panel">
          {sel.kind === 'part' && (
            <PartCatalog
              slot={sel.slot}
              current={loadout.parts[sel.slot]}
              profile={profile}
              completed={completed}
              filter={filter}
              setFilter={setFilter}
              onHover={(id) => setHover(id ? withPart(sel.slot, id) : null)}
              onPick={(p) => acquire(p.id, p.price, withPart(sel.slot, p.id))}
              usedBy={usedBy}
              onSell={sell}
            />
          )}
          {sel.kind === 'weapon' && loadout.weapons[sel.slot] && (
            <div className="cat-tabs">
              <button className={weaponTab === 'tune' ? 'sel' : ''} onClick={() => { click(); setWeaponTab('tune'); }}>TUNING</button>
              <button className={weaponTab === 'swap' ? 'sel' : ''} onClick={() => { click(); setWeaponTab('swap'); }}>SWAP WEAPON</button>
            </div>
          )}
          {sel.kind === 'weapon' && loadout.weapons[sel.slot] && weaponTab === 'tune' && (
            <TuningPanel
              slot={sel.slot}
              loadout={loadout}
              profile={profile}
              onHover={(t) => setHover(t ? withTuning(sel.slot, t) : null)}
              onTune={(t, buy) => {
                click();
                const next = withTuning(sel.slot, t);
                if (buy) {
                  if (profile.credits < buy.price) return;
                  onChange({ ...profile, credits: profile.credits - buy.price, owned: [...profile.owned, buy.id], loadout: next });
                } else setLoadout(next);
                setHover(null);
              }}
              onUpgrade={(wid, cost) => {
                click();
                if (profile.credits < cost) return;
                onChange({ ...profile, credits: profile.credits - cost, weaponLevels: { ...profile.weaponLevels, [wid]: (profile.weaponLevels[wid] ?? 0) + 1 } });
              }}
            />
          )}
          {sel.kind === 'weapon' && (!loadout.weapons[sel.slot] || weaponTab === 'swap') && (
            <WeaponCatalog
              slot={sel.slot}
              loadout={loadout}
              profile={profile}
              completed={completed}
              filter={filter}
              setFilter={setFilter}
              onHover={(id) => setHover(id === undefined ? null : withWeapon(sel.slot, id))}
              usedBy={usedBy}
              onSell={sell}
              onPick={(w) => { if (w) { acquire(w.id, w.price, withWeapon(sel.slot, w.id)); setWeaponTab('tune'); } else { click(); setLoadout(withWeapon(sel.slot, null)); } }}
            />
          )}
          {sel.kind === 'paint' && (
            <>
              <div className="panel-head"><span>PAINT SHOP</span><span className="dim">free</span></div>
              <div className="catalog-list">
                {PAINTS.map((pt) => (
                  <button key={pt.name} className={`cat-item paint ${loadout.paint.primary === pt.primary ? 'equipped' : ''}`}
                    onMouseEnter={() => setHover({ ...loadout, paint: { primary: pt.primary, secondary: pt.secondary, glow: pt.glow } })}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => { click(); setLoadout({ ...loadout, paint: { primary: pt.primary, secondary: pt.secondary, glow: pt.glow } }); }}>
                    <div className="cat-top"><b>{pt.name}</b><span className="swatches"><i className="swatch" style={{ background: pt.primary }} /><i className="swatch" style={{ background: pt.secondary }} /><i className="swatch" style={{ background: pt.glow }} /></span></div>
                  </button>
                ))}
                <div className="custom-paint">
                  <div className="cp-title">CUSTOM COLOURS</div>
                  {(['primary', 'secondary', 'glow'] as const).map((k) => (
                    <label key={k}>
                      <span>{k === 'primary' ? 'Main armour' : k === 'secondary' ? 'Trim' : 'Lights'}</span>
                      <input type="color" value={loadout.paint[k]} onChange={(e) => setLoadout({ ...loadout, paint: { ...loadout.paint, [k]: e.target.value } })} />
                    </label>
                  ))}
                </div>
              </div>
              <div className="panel-head"><span>DECALS</span><span className="dim">free</span></div>
              <div className="decal-shop">
                <label className="unit-field">Unit number
                  <input value={(loadout.decal ?? DEFAULT_DECAL).unit} maxLength={6} placeholder="none"
                    onChange={(e) => setLoadout({ ...loadout, decal: { ...(loadout.decal ?? DEFAULT_DECAL), unit: cleanUnit(e.target.value) } })} />
                </label>
                <div className="emblem-grid">
                  {EMBLEMS.map((em) => (
                    <button key={em.id} title={em.name}
                      className={`emblem-btn ${(loadout.decal ?? DEFAULT_DECAL).emblem === em.id ? 'on' : ''}`}
                      onMouseEnter={() => setHover({ ...loadout, decal: { ...(loadout.decal ?? DEFAULT_DECAL), emblem: em.id } })}
                      onMouseLeave={() => setHover(null)}
                      onClick={() => { click(); setLoadout({ ...loadout, decal: { ...(loadout.decal ?? DEFAULT_DECAL), emblem: em.id } }); }}>
                      <EmblemIcon id={em.id} />
                      <span>{em.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          {sel.kind === 'refit' && <RefitPanel profile={profile} onChange={onChange} click={click} />}
          {sel.kind === 'cores' && <CoresPanel profile={profile} onChange={onChange} click={click} />}
          {sel.kind === 'designs' && (
            <>
              <div className="panel-head"><span>SAVED DESIGNS</span><span className="dim">{profile.designs.length}/{MAX_DESIGNS}</span></div>
              <div className="design-actions">
                <button className="btn small primary" disabled={profile.designs.length >= MAX_DESIGNS && !profile.designs.some((d) => d.name === loadout.name)} onClick={saveDesign}>
                  SAVE "{loadout.name || 'Unnamed Frame'}"
                </button>
                <div className="dim small-note">Saving with an existing name overwrites that design.</div>
              </div>
              <div className="catalog-list">
                {profile.designs.length === 0 && <div className="empty-note">No saved designs yet.</div>}
                {profile.designs.map((d) => {
                  const ds = computeMechStats(battleLoadout(profile, d));
                  return (
                    <div key={d.name} className="cat-item design" onMouseEnter={() => setHover(d)} onMouseLeave={() => setHover(null)}>
                      <div className="cat-top"><b>{d.name}</b><span className="mono dim">{ds.totalWeight.toFixed(0)}t · {ds.firepower.toFixed(0)} dps</span></div>
                      <div className="design-btns">
                        <button className="btn small" onClick={() => { click(); setLoadout(structuredClone(d)); setHover(null); }}>LOAD</button>
                        <button className="btn small danger" onClick={() => { click(); onChange({ ...profile, designs: profile.designs.filter((x) => x !== d) }); setHover(null); }}>DELETE</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function Price({ id, price, profile, unlocked, req, rare }: { id: string; price: number; profile: Profile; unlocked: boolean; req: number; rare?: boolean }) {
  const sandbox = useContext(SandboxCtx);
  if (sandbox) return rare ? <span className="tag rare">BOSS ONLY · NOT IN DUELS</span> : <span className="tag owned">UNLOCKED</span>;
  if (profile.owned.includes(id)) return <span className={`tag owned ${rare ? 'rare' : ''}`}>{rare ? 'RARE · OWNED' : 'OWNED'}</span>;
  if (rare) {
    const def = hasPart(id) ? getPart(id) : WEAPONS.find((w) => w.id === id);
    return <span className="tag rare">{def && 'salvage' in def && def.salvage ? 'MIMIC SALVAGE' : def?.cache ? 'LAMPLIGHTER CACHE' : 'BOSS REWARD'}</span>;
  }
  if (!unlocked) return <span className="tag locked" title="Renown: 6 per region cleared, 1 per beacon lit, 1 per bounty won">LOCKED · RENOWN {req}</span>;
  return <span className={`tag price ${profile.credits < price ? 'short' : ''}`}>₵ {price.toLocaleString()}</span>;
}

function EmblemIcon({ id }: { id: EmblemId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 48, 48);
    if (id === 'none') { g.strokeStyle = '#5c6266'; g.lineWidth = 2; g.beginPath(); g.moveTo(10, 38); g.lineTo(38, 10); g.stroke(); return; }
    drawEmblem(g, id, 48, '#e8e2d4');
  }, [id]);
  return <canvas ref={ref} width={48} height={48} />;
}

function SellLine({ id, price, usedBy, onSell }: { id: string; price: number; usedBy: (id: string) => string | null; onSell: (id: string) => void }) {
  if (useContext(SandboxCtx)) return null;
  const why = usedBy(id);
  const refund = Math.round(price * SELL_RATIO);
  return (
    <div className="sell-line">
      {why ? <span className="dim">Can't sell: {why}</span> : (
        <span role="button" tabIndex={0} className="sell-btn"
          onClick={(e) => { e.stopPropagation(); onSell(id); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); onSell(id); } }}>SELL · +₵ {refund.toLocaleString()}</span>
      )}
    </div>
  );
}

type Filter = 'all' | 'owned' | 'afford';
function passes(f: Filter, id: string, price: number, unlocked: boolean, p: Profile): boolean {
  if (f === 'owned') return p.owned.includes(id);
  if (f === 'afford') return p.owned.includes(id) || (unlocked && p.credits >= price);
  return true;
}
function FilterBar({ filter, setFilter, shown, total }: { filter: Filter; setFilter: (f: Filter) => void; shown: number; total: number }) {
  if (useContext(SandboxCtx)) return null;
  return (
    <div className="filter-bar">
      {(['all', 'owned', 'afford'] as Filter[]).map((f) => (
        <button key={f} className={filter === f ? 'sel' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'owned' ? 'Owned' : 'Can afford'}</button>
      ))}
      <span className="dim">{shown}/{total}</span>
    </div>
  );
}

function PartCatalog({ slot, current, profile, completed, filter, setFilter, onHover, onPick, usedBy, onSell }: {
  slot: SlotId; current: string; profile: Profile; completed: number; filter: Filter; setFilter: (f: Filter) => void; onHover: (id: string | null) => void; onPick: (p: PartDef) => void;
  usedBy: (id: string) => string | null; onSell: (id: string) => void;
}) {
  const cat = SLOT_CATEGORY[slot];
  const all = PARTS.filter((p) => p.category === cat).map((p) => getPart(p.id));
  const items = all.filter((p) => p.id === current || passes(filter, p.id, p.price, tierUnlocked(p.tier, completed) && !p.rare, profile));
  return (
    <>
      <div className="panel-head"><span>ARMORY · {SLOT_NAMES[slot].toUpperCase()}</span><span className="dim">{all.length} items</span></div>
      <FilterBar filter={filter} setFilter={setFilter} shown={items.length} total={all.length} />
      <div className="catalog-list">
        {items.map((p) => {
          const unlocked = tierUnlocked(p.tier, completed);
          const owned = profile.owned.includes(p.id);
          const can = owned || (!p.rare && unlocked && profile.credits >= p.price);
          return (
            <button key={p.id} className={`cat-item ${p.id === current ? 'equipped' : ''} ${!can ? 'disabled' : ''}`} aria-disabled={!can || p.id === current}
              onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)} onClick={() => { if (!can || p.id === current) return; onPick(p); onHover(null); }}>
              <div className="cat-top"><b>{p.name}</b><Price id={p.id} price={p.price} profile={profile} unlocked={unlocked} req={tierRequirement(p.tier)} rare={p.rare} /></div>
              <div className="cat-maker">{p.maker} · Tier {p.tier}{p.id === current ? ' · EQUIPPED' : ''}</div>
              <div className="cat-desc">{p.description}</div>
              <div className="cat-stats">{partLines(p).map(([k, v]) => <span key={k}><i>{k}</i>{v}</span>)}</div>
              {owned && p.price > 0 && <SellLine id={p.id} price={p.price} usedBy={usedBy} onSell={onSell} />}
            </button>
          );
        })}
      </div>
    </>
  );
}

function WeaponCatalog({ slot, loadout, profile, completed, filter, setFilter, onHover, onPick, usedBy, onSell }: {
  slot: WeaponSlot; loadout: Loadout; profile: Profile; completed: number; filter: Filter; setFilter: (f: Filter) => void; onHover: (id: string | null | undefined) => void; onPick: (w: WeaponDef | null) => void;
  usedBy: (id: string) => string | null; onSell: (id: string) => void;
}) {
  const mount = slot.startsWith('arm') ? 'arm' : 'shoulder';
  const hardpoint = getPart(loadout.parts[slot]).stats.hardpoint ?? 2;
  const current = loadout.weapons[slot];
  const other = otherArm(slot);
  const otherHardpoint = other ? getPart(loadout.parts[other]).stats.hardpoint ?? 2 : 0;
  const otherWeapon = other && loadout.weapons[other] ? getWeapon(loadout.weapons[other]!) : null;
  const all = WEAPONS.filter((w) => weaponFitsMount(w, mount));
  const items = all.filter((w) => w.id === current || passes(filter, w.id, w.price, tierUnlocked(w.tier, completed) && !w.rare, profile));
  return (
    <>
      <div className="panel-head"><span>WEAPONS · {WSLOT_NAMES[slot].toUpperCase()}</span><span className="dim">{SIZE[hardpoint]} hardpoint</span></div>
      <FilterBar filter={filter} setFilter={setFilter} shown={items.length} total={all.length} />
      <div className="catalog-list">
        <button className={`cat-item ${current === null ? 'equipped' : ''}`} disabled={current === null} onMouseEnter={() => onHover(null)} onMouseLeave={() => onHover(undefined)} onClick={() => onPick(null)}>
          <div className="cat-top"><b>Remove weapon</b><span className="tag owned">FREE</span></div>
          <div className="cat-desc">Leave this hardpoint empty to save weight and heat.</div>
        </button>
        {items.map((w) => {
          const unlocked = tierUnlocked(w.tier, completed);
          const owned = profile.owned.includes(w.id);
          const bothArms = !w.twoHanded || w.size <= otherHardpoint;
          const fits = w.size <= hardpoint && bothArms;
          const can = fits && (owned || (!w.rare && unlocked && profile.credits >= w.price));
          // what fitting it takes off the other arm
          const displaces = w.id !== current && otherWeapon && (w.twoHanded || otherWeapon.twoHanded) ? otherWeapon : null;
          return (
            <button key={w.id} className={`cat-item ${w.id === current ? 'equipped' : ''} ${!can ? 'disabled' : ''}`} aria-disabled={!can || w.id === current}
              onMouseEnter={() => onHover(w.id)} onMouseLeave={() => onHover(undefined)} onClick={() => { if (!can || w.id === current) return; onPick(w); onHover(undefined); }}>
              <div className="cat-top"><b>{w.name}</b><Price id={w.id} price={w.price} profile={profile} unlocked={unlocked} req={tierRequirement(w.tier)} rare={w.rare} /></div>
              <div className="cat-maker">{w.maker} · Tier {w.tier} · {w.category.replace(/([A-Z])/g, ' $1')}{w.id === current ? ' · EQUIPPED' : ''}</div>
              {w.size > hardpoint && <div className="cat-warn">Requires {SIZE[w.size]} hardpoint — fit a heavier {mount}.</div>}
              {w.size <= hardpoint && !bothArms && <div className="cat-warn">Two-handed: both arms need a {SIZE[w.size]} hardpoint.</div>}
              {fits && displaces && <div className="cat-warn">{w.twoHanded ? `Takes both hands: fitting it removes the ${displaces.name} from your other arm.` : `The ${displaces.name} needs both hands: fitting this takes it off your other arm.`}</div>}
              <div className="cat-desc">{w.description}</div>
              <div className="cat-stats">{weaponLines(w).map(([k, v]) => <span key={k}><i>{k}</i>{v}</span>)}</div>
              {owned && w.price > 0 && <SellLine id={w.id} price={w.price} usedBy={usedBy} onSell={onSell} />}
            </button>
          );
        })}
      </div>
    </>
  );
}

function Telemetry({ stats, cmp }: { stats: MechStats; cmp: MechStats | null }) {
  const rows: { label: string; get: (s: MechStats) => number; fmt: (v: number) => string; max: number; invert?: boolean; limit?: (s: MechStats) => number }[] = [
    { label: 'Weight', get: (s) => s.totalWeight, fmt: (v) => `${v.toFixed(1)} t`, max: 180, invert: true, limit: (s) => s.maxWeight },
    { label: 'Structure', get: (s) => s.structure, fmt: (v) => v.toFixed(0), max: 2400 },
    { label: 'Armour', get: (s) => s.armor, fmt: (v) => v.toFixed(0), max: 600 },
    { label: 'Speed', get: (s) => s.speed * 3.6, fmt: (v) => `${v.toFixed(0)} km/h`, max: 70 },
    { label: 'Boost', get: (s) => s.boostSpeed * 3.6, fmt: (v) => `${v.toFixed(0)} km/h`, max: 140 },
    { label: 'Energy regen', get: (s) => s.energyRegen, fmt: (v) => `${v.toFixed(0)}/s`, max: 40 },
    { label: 'Energy cap', get: (s) => s.energyCapacity, fmt: (v) => v.toFixed(0), max: 180 },
    { label: 'Cooling', get: (s) => s.cooling, fmt: (v) => `${v.toFixed(0)}/s`, max: 36 },
    { label: 'Firepower', get: (s) => s.firepower, fmt: (v) => `${v.toFixed(0)} dps`, max: 450 },
    { label: 'Turn rate', get: (s) => s.turnRate, fmt: (v) => v.toFixed(2), max: 4 },
  ];
  return (
    <div className="telemetry">
      <div className="tele-grid">
        {rows.map((r) => {
          const v = r.get(stats);
          const c = cmp ? r.get(cmp) : v;
          const d = c - v;
          const better = r.invert ? d < 0 : d > 0;
          const lim = r.limit?.(cmp ?? stats);
          return (
            <div key={r.label} className="tele-row">
              <div className="tele-top">
                <span>{r.label}</span>
                <b className="mono">
                  {r.fmt(c)}
                  {lim !== undefined && <small> / {lim}</small>}
                  {Math.abs(d) > 0.01 && <em className={better ? 'up' : 'down'}>{d > 0 ? '+' : ''}{r.fmt(d).replace(/[^\d.\-+]/g, '') || d.toFixed(1)}</em>}
                </b>
              </div>
              <div className="stat-track">
                <div style={{ width: `${Math.min(1, v / r.max) * 100}%` }} />
                {cmp && <div className={`ghost ${better ? 'up' : 'down'}`} style={{ width: `${Math.min(1, c / r.max) * 100}%` }} />}
                {lim !== undefined && <div className="limit" style={{ left: `${Math.min(1, lim / r.max) * 100}%` }} />}
              </div>
            </div>
          );
        })}
      </div>
      <div className="tele-foot">
        <span>Mobility <b>{(cmp ?? stats).mobility === 'jump' ? 'JUMP JETS' : 'EVASIVE DASH'}</b></span>
        <span>Sensors <b>{(cmp ?? stats).sensorRange} m</b></span>
        <span>Lock <b>{(cmp ?? stats).lockTime.toFixed(1)} s</b></span>
        <span>Utility <b>{(cmp ?? stats).utility.toUpperCase()}</b></span>
      </div>
      {(cmp ?? stats).issues.length > 0 ? (
        <div className="issues">{(cmp ?? stats).issues.map((i) => <div key={i}>⚠ {i}</div>)}<div className="dim">Frame cannot deploy until resolved.</div></div>
      ) : (
        <div className="ok-note">✓ All build constraints satisfied — frame is combat ready.</div>
      )}
    </div>
  );
}

const MOD_SLOTS: { slot: ModSlot; label: string }[] = [
  { slot: 'barrel', label: 'BARREL' },
  { slot: 'core', label: 'CORE / AMMUNITION' },
  { slot: 'cooling', label: 'COOLING / FEED' },
];

function TuningPanel({ slot, loadout, profile, onHover, onTune, onUpgrade }: {
  slot: WeaponSlot; loadout: Loadout; profile: Profile;
  onHover: (t: WeaponTuning | null) => void;
  onTune: (t: WeaponTuning, buy?: WeaponModDef) => void;
  onUpgrade: (wid: string, cost: number) => void;
}) {
  const sandbox = useContext(SandboxCtx);
  const wid = loadout.weapons[slot]!;
  const base = getWeapon(wid);
  const tuning = loadout.tuning?.[slot] ?? {};
  const level = profile.weaponLevels[wid] ?? 0;
  const [preview, setPreview] = useState<WeaponTuning | null>(null);
  const eff = effectiveWeapon(base, preview ?? tuning, level);
  const cur = effectiveWeapon(base, tuning, level);
  const group = fireGroup(loadout, slot);
  const cost = level < MAX_LEVEL ? upgradeCost(base, level) : 0;
  const req = levelRequirement(level + 1);
  const reqOk = renown(profile) >= req;
  const hov = (t: WeaponTuning | null) => { setPreview(t); onHover(t); };
  const row = (label: string, a: number, b: number, fmt: (v: number) => string, lowerBetter = false) => {
    const d = b - a;
    const better = lowerBetter ? d < 0 : d > 0;
    return (
      <span key={label}><i>{label}</i>{fmt(b)}{Math.abs(d) > 1e-3 && <em className={better ? 'up' : 'down'}>{d > 0 ? '▲' : '▼'}</em>}</span>
    );
  };
  return (
    <div className="tuning">
      <div className="tune-head">
        <b>{base.name}</b>
        <span className="tag owned">{LEVEL_NAMES[level]}</span>
      </div>
      <div className="cat-stats tune-stats">
        {row('Damage', cur.damage, eff.damage, (v) => v.toFixed(1))}
        {row('DPS', weaponDps(cur), weaponDps(eff), (v) => v.toFixed(0))}
        {row('Fire rate', cur.fireRate, eff.fireRate, (v) => `${v.toFixed(2)}/s`)}
        {row('Range', cur.range, eff.range, (v) => `${v.toFixed(0)} m`)}
        {row('Accuracy', cur.accuracy, eff.accuracy, (v) => `${(v * 100).toFixed(1)}%`)}
        {row('Velocity', cur.projectileSpeed, eff.projectileSpeed, (v) => (v ? `${v.toFixed(0)} m/s` : 'Instant'))}
        {row('Heat', cur.heat, eff.heat, (v) => `${v.toFixed(2)}`, true)}
        {row('Energy', cur.energy, eff.energy, (v) => v.toFixed(1), true)}
        {cur.magazine > 0 && row('Magazine', cur.magazine, eff.magazine, (v) => v.toFixed(0))}
        {cur.magazine > 0 && row('Reload', cur.reloadTime, eff.reloadTime, (v) => `${v.toFixed(2)}s`, true)}
        {cur.splash ? row('Blast', cur.splash, eff.splash ?? 0, (v) => `${v.toFixed(1)} m`) : null}
        {row('Weight', cur.weight, eff.weight, (v) => `${v.toFixed(1)} t`, true)}
      </div>

      <div className="tune-section">
        <div className="tune-label">FIRE GROUP</div>
        <div className="seg">
          <button className={group === 'primary' ? 'sel' : ''} onClick={() => onTune({ ...tuning, group: 'primary' })}>LMB · PRIMARY</button>
          <button className={group === 'secondary' ? 'sel' : ''} onClick={() => onTune({ ...tuning, group: 'secondary' })}>RMB · SECONDARY</button>
        </div>
      </div>

      <div className="tune-section">
        <div className="tune-label">UPGRADE · {LEVEL_NAMES[level]}{level < MAX_LEVEL ? ` → ${LEVEL_NAMES[level + 1]}` : ' (MAX)'}</div>
        <div className="mk-pips">{LEVEL_NAMES.map((n, i) => <span key={n} className={i <= level ? 'on' : ''} />)}</div>
        <div className="dim small-note">Each level: +7% damage, −5% heat, −5% reload. Applies to every {base.name} you mount.</div>
        {level < MAX_LEVEL && (
          <button className="btn small primary" disabled={!reqOk || profile.credits < cost} onClick={() => onUpgrade(wid, cost)}>
            {reqOk ? `UPGRADE · ₵ ${cost.toLocaleString()}` : `NEEDS RENOWN ${req}`}
          </button>
        )}
      </div>

      {MOD_SLOTS.map(({ slot: ms, label }) => {
        const options = modsFor(base, ms);
        const installed = tuning[ms];
        return (
          <div key={ms} className="tune-section">
            <div className="tune-label">{label}</div>
            {options.length === 0 ? (
              <div className="dim small-note">No compatible modules for this weapon.</div>
            ) : (
              <div className="mod-list">
                <button className={`mod ${!installed ? 'equipped' : ''}`} onMouseEnter={() => hov({ ...tuning, [ms]: undefined })} onMouseLeave={() => hov(null)}
                  onClick={() => installed && onTune({ ...tuning, [ms]: undefined })}>
                  <b>None</b><span className="dim">stock</span>
                </button>
                {options.map((m) => {
                  const owned = profile.owned.includes(m.id);
                  const can = owned || profile.credits >= m.price;
                  return (
                    <button key={m.id} className={`mod ${installed === m.id ? 'equipped' : ''} ${!can ? 'disabled' : ''}`} aria-disabled={!can || installed === m.id}
                      onMouseEnter={() => hov({ ...tuning, [ms]: m.id })} onMouseLeave={() => hov(null)}
                      onClick={() => { if (!can || installed === m.id) return; onTune({ ...tuning, [ms]: m.id }, owned ? undefined : m); }}>
                      <b>{m.name}</b>
                      {owned ? <span className="tag owned">{sandbox ? 'UNLOCKED' : 'OWNED'}</span> : <span className={`tag price ${!can ? 'short' : ''}`}>₵ {m.price.toLocaleString()}</span>}
                      <span className="mod-desc">{m.description}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {!sandbox && <div className="dim small-note">Purchased modules are reusable on any compatible weapon.</div>}
    </div>
  );
}
