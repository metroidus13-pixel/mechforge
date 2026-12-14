import { ITEMS, itemDef, MATERIALS, type MaterialId } from '../expedition/crafting';
import type { HudState, HudWeapon } from '../game/hudStore';

const CAT_ICON: Record<string, string> = {
  machinegun: 'MG', autocannon: 'AC', shotgun: 'SG', sniper: 'RL', energyRifle: 'ER', laser: 'LZ',
  missile: 'MS', rocket: 'RP', artillery: 'HA', melee: 'ML', assaultRifle: 'AR', smg: 'MP',
};

function Bar({ value, max, cls, label, warn }: { value: number; max: number; cls: string; label: string; warn?: boolean }) {
  const pct = Math.max(0, Math.min(1, value / Math.max(1, max))) * 100;
  return (
    <div className={`hud-bar ${cls} ${warn ? 'warn' : ''}`}>
      <div className="hud-bar-label">
        <span>{label}</span>
        <span className="mono">{Math.round(value)}<small>/{Math.round(max)}</small></span>
      </div>
      <div className="hud-bar-track">
        <div className="hud-bar-fill" style={{ width: `${pct}%` }} />
        <div className="hud-bar-ticks" />
      </div>
    </div>
  );
}

function WeaponRow({ w }: { w: HudWeapon }) {
  const status = w.reloading ? 'RELOADING' : w.magazine > 0 ? `${w.ammo}/${w.magazine}` : w.energy > 0 ? `${w.energy} EN` : 'READY';
  return (
    <div className={`hud-weapon ${w.reloading ? 'reloading' : ''} ${w.readiness >= 1 && !w.reloading ? 'ready' : ''}`}>
      <div className="hw-key">{w.group}</div>
      <div className="hw-icon">{CAT_ICON[w.category]}</div>
      <div className="hw-body">
        <div className="hw-name">{w.name} <span className="hw-mk">{['Mk I', 'Mk II', 'Mk III', 'Mk IV'][w.level]}{w.mods ? ` · ${w.mods} mod${w.mods > 1 ? 's' : ''}` : ''}</span></div>
        <div className="hw-track"><div className="hw-fill" style={{ width: `${Math.min(1, w.readiness) * 100}%` }} /></div>
      </div>
      <div className={`hw-status mono ${w.inRange ? 'in-range' : 'out-range'}`}>
        {status}
        <small>{w.range}m</small>
      </div>
    </div>
  );
}

export function HUD({ s }: { s: HudState }) {
  const heatPct = s.heat / s.heatMax;
  const struct = s.structure / s.structureMax;
  const mm = Math.floor(s.time / 60), ss = Math.floor(s.time % 60).toString().padStart(2, '0');
  return (
    <div className="hud">
      <div className={`damage-vignette ${struct < 0.3 ? 'critical' : ''}`} />
      {/* crosshair */}
      <div className={`crosshair ${s.overheated ? 'overheated' : ''}`}>
        <div className="ch-ring" />
        <div className="ch-dot" />
        <div className="ch-range mono">{s.aimDistance >= 900 ? '---' : `${Math.round(s.aimDistance)}m`}</div>
        <svg className="ch-heat" viewBox="0 0 100 100">
          <path d="M 18 70 A 38 38 0 0 1 18 30" className="arc-bg" />
          <path d="M 18 70 A 38 38 0 0 1 18 30" className="arc-fill" style={{ strokeDasharray: `${heatPct * 52} 100` }} />
          <path d="M 82 30 A 38 38 0 0 1 82 70" className="arc-bg" />
          <path d="M 82 70 A 38 38 0 0 0 82 30" className="arc-en" style={{ strokeDasharray: `${(s.energy / s.energyMax) * 52} 100` }} />
        </svg>
      </div>

      {/* top bar */}
      <div className="hud-top">
        <div className="ht-block">
          <span className="ht-label">OPERATION</span>
          <span className="ht-value">{s.missionName}</span>
        </div>
        {s.expedition ? (
          <div className="ht-block center">
            <span className="ht-label">SCRAP · KITS</span>
            <span className="ht-value big">{s.expedition.scrap}<small> · {'◆'.repeat(s.expedition.kits)}{'◇'.repeat(s.expedition.kitsMax - s.expedition.kits)}</small></span>
          </div>
) : s.swarm ? (
          <div className="ht-block center">
            <span className="ht-label">{s.swarm.elite ? 'ALPHA WAVE' : 'WAVE'} · HOSTILES</span>
            <span className="ht-value big">{s.swarm.wave || '–'}<small> · {s.swarm.state === 'fight' ? `${s.swarm.left}/${s.swarm.total}` : 'clear'}</small></span>
          </div>
        ) : (
          <div className="ht-block center">
            <span className="ht-label">HOSTILES</span>
            <span className="ht-value big">{s.enemiesLeft}<small>/{s.enemiesTotal}</small></span>
          </div>
        )}
        <div className="ht-block right">
          <span className="ht-label">{s.expedition || s.swarm ? "RUN TIME" : "MISSION TIME"}</span>
          <span className="ht-value mono">{mm}:{ss}</span>
        </div>
      </div>

      {s.boss && (
        <div className={`hud-boss ${s.boss.shielded ? 'shielded' : ''} ${s.boss.exposed ? 'exposed' : ''}`}>
          <div className="hb-name">
            <b>{s.boss.name}</b><span>{s.boss.title}</span>
            {(s.boss.phases ?? 1) > 1 && <i className="hb-phase">PHASE {(s.boss.phase ?? 0) + 1}/{s.boss.phases}</i>}
            {s.boss.shielded ? <em>SHIELDED</em> : s.boss.exposed ? <em className="hb-open">OPENING · HIT IT</em> : null}
          </div>
          <div className="hb-track">
            <div className="hb-armor" style={{ width: `${(s.boss.armor / Math.max(1, s.boss.armorMax)) * 100}%` }} />
            <div className="hb-fill" style={{ width: `${(s.boss.structure / Math.max(1, s.boss.structureMax)) * 100}%` }} />
            {s.boss.marks?.map((at) => <div key={at} className="hb-mark" style={{ left: `${at * 100}%` }} />)}
          </div>
        </div>
      )}

      {s.abilities && (
        <div className="boss-abilities">
          {s.abilities.map((a) => (
            <div key={a.key} className={`ba-slot ${a.cd <= 0 ? 'ready' : ''} ${a.active ? 'active' : ''}`}>
              <div className="ba-fill" style={{ height: `${(1 - Math.min(1, a.cd / a.max)) * 100}%` }} />
              <kbd>{a.key}</kbd>
              <b>{a.name}</b>
              {a.cd > 0 && <span className="mono">{Math.ceil(a.cd)}</span>}
            </div>
          ))}
        </div>
      )}

      {s.swarm && (
        <>
          {s.swarm.state === 'break' && s.phase === 'fighting' && (
            <div className="swarm-next">
              <span>{s.swarm.wave ? `WAVE ${s.swarm.wave} CLEARED` : 'SWARM RUSH'}</span>
              <b>WAVE {s.swarm.wave + 1}{(s.swarm.wave + 1) % 5 === 0 ? ' · ALPHA' : ''} IN {Math.ceil(s.swarm.breakT)}</b>
            </div>
          )}
          <div className="swarm-panel">
            <div><span>REPAIR KITS (H)</span><b>{'◆'.repeat(s.swarm.kits) || '–'}</b></div>
            <div><span>MATERIALS</span><b className="mono">{s.swarm.credits}</b></div>
            <div><span>BEST</span><b className="mono">{s.swarm.best ? `Wave ${s.swarm.best}` : '–'}</b></div>
            {Object.keys(s.swarm.mats).length > 0 && (
              <div className="swarm-mats">
                {Object.entries(s.swarm.mats).map(([k, n]) => <i key={k} style={{ color: MATERIALS[k as MaterialId].color }} title={MATERIALS[k as MaterialId].name}>◆{n}</i>)}
              </div>
            )}
          </div>
        </>
      )}

      {s.expedition && (
        <>
          {s.expedition.banner && <div className="exp-banner" key={s.expedition.banner}>{s.expedition.banner}</div>}
          {s.expedition.prompt && <div className="exp-prompt">{s.expedition.prompt}</div>}
          {s.expedition.radio && (
            <div className="exp-radio" key={s.expedition.radio.text}>
              <div className="exp-radio-head" style={{ color: s.expedition.radio.color }}><i style={{ background: s.expedition.radio.color }} />{s.expedition.radio.speaker}<small>{s.expedition.radio.role}</small></div>
              <p>{s.expedition.radio.text}</p>
            </div>
          )}
          {s.expedition.dropDist !== null && !s.expedition.dead && <div className="exp-drop">◈ Dropped scrap · {s.expedition.dropDist} m</div>}
          <div className="exp-kits">H · Repair kit ({s.expedition.kits}) · M · Map<br />Respawn: {s.expedition.beacon}</div>
          <div className="exp-items">
            <div className="exp-items-head">ITEMS · press the number to use</div>
            <div className="exp-items-row">
              {ITEMS.map((it) => {
                const n = s.expedition!.inv.items[it.id] ?? 0;
                const on = s.expedition!.buffs.find((b) => b.id === it.id);
                return (
                  <div key={it.id} className={`exp-item ${n ? '' : 'empty'} ${on ? 'active' : ''}`} title={`${it.name}: ${it.text}`}>
                    <kbd>{it.key}</kbd>
                    <span className="nm">{it.name.split(" ")[0]}</span>
                    <b>{n}</b>
                    {on && <i className="t">{on.left}s</i>}
                  </div>
                );
              })}
            </div>
          </div>
          {s.expedition.buffs.length > 0 && (
            <div className="exp-buffs">{s.expedition.buffs.map((b) => <span key={b.id}>{itemDef(b.id).name} <b>{b.left}s</b></span>)}</div>
          )}
          {s.expedition.dead && <div className="exp-dead"><b>FRAME LOST</b><span>Returning to {s.expedition.beacon}…</span></div>}
        </>
      )}

      {/* messages */}
      <div className="hud-messages">
        {s.messages.map((m) => (
          <div key={m.id} className={`hud-msg ${m.kind}`}>{m.text}</div>
        ))}
      </div>

      {/* frame status */}
      <div className="hud-panel hud-status">
        <div className="panel-title"><span>{s.mechName}</span><span className="mono dim">{Math.round(s.speed)} km/h</span></div>
        <Bar value={s.armor} max={s.armorMax} cls="armor" label="ARMOUR" />
        <Bar value={s.structure} max={s.structureMax} cls="structure" label="STRUCTURE" warn={struct < 0.3} />
        <Bar value={s.energy} max={s.energyMax} cls="energy" label="ENERGY" />
        <Bar value={s.heat} max={s.heatMax} cls={`heat ${s.overheated ? 'over' : heatPct > 0.75 ? 'hot' : ''}`} label={s.overheated ? 'OVERHEAT — WEAPONS LOCKED' : 'HEAT'} />
        <div className="status-flags">
          <span className={s.boosting ? 'on' : ''}>BOOST</span>
          <span className={s.airborne ? 'on' : ''}>{s.mobility === 'jump' ? 'JUMP JET' : 'EVADE'}</span>
          <span className={s.overheated ? 'on warn' : ''}>COOLING</span>
        </div>
      </div>

      {/* weapons */}
      <div className="hud-panel hud-weapons">
        <div className="panel-title"><span>WEAPON SYSTEMS</span><span className="dim">R · RELOAD</span></div>
        {s.weapons.map((w) => <WeaponRow key={w.slot} w={w} />)}
      </div>

      {/* target */}
      {s.target && (
        <div className="hud-panel hud-target">
          <div className="panel-title"><span>TARGET</span><span className="dim">TAB · CYCLE</span></div>
          {s.babyMode && <div className={`tg-babylock ${s.lockOn ? 'on' : ''}`}>{s.lockOn ? '◎ BABY MODE LOCK-ON · Q TO RELEASE' : 'Q · LOCK ON (BABY MODE)'}</div>}
          <div className="tg-name">{s.target.name}</div>
          <div className="tg-meta mono">
            <span>{s.target.archetype.toUpperCase()}</span>
            <span>{Math.round(s.target.distance)}m</span>
            <span className="tg-ai">{s.target.ai.toUpperCase()}</span>
          </div>
          <Bar value={s.target.armor} max={s.target.armorMax} cls="armor small" label="ARMOUR" />
          <Bar value={s.target.structure} max={s.target.structureMax} cls="structure small" label="STRUCTURE" />
          <div className={`tg-lock ${s.target.lockProgress >= 1 ? 'locked' : ''}`}>
            <div style={{ width: `${s.target.lockProgress * 100}%` }} />
            <span>{s.target.lockProgress >= 1 ? 'MISSILE LOCK' : 'ACQUIRING LOCK'}</span>
          </div>
        </div>
      )}

      <div className="hud-controls">
        <span><b>WASD</b> move</span><span><b>MOUSE</b> aim</span><span><b>LMB</b> primary</span><span><b>RMB</b> secondary</span>
        <span><b>SHIFT</b> boost</span><span><b>SPACE</b> {s.mobility === 'jump' ? 'jump' : 'evade'}</span><span><b>R</b> reload</span>
        <span><b>TAB</b> target</span>{s.babyMode && <span><b>Q</b> lock-on</span>}{s.keyFire && <span><b>F</b>/<b>G</b> fire</span>}<span><b>WHEEL</b> zoom</span><span><b>ESC</b> pause</span>
        <span className="dim">{s.fps} fps</span>
      </div>
    </div>
  );
}
