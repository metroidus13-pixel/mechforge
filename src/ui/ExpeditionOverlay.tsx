import { useEffect, useState } from 'react';
import type { Battle } from '../game/Battle';
import type { ExpeditionHud } from '../expedition/Director';
import { WORLD_BEACONS } from '../expedition/world';
import { ITEMS, MATERIALS, canCraft, type MaterialId } from '../expedition/crafting';
import { ECHO_LOGS } from '../expedition/story';
import { REGIONS } from '../expedition/regions';
import { CHAMPIONS } from '../expedition/champions';
import { optionalSpots } from '../expedition/optional';
import { WorldMap } from './WorldMap';
import { audio } from '../engine/AudioEngine';

interface Props {
  battle: Battle;
  x: ExpeditionHud;
  onMenu: () => void;
  onGarage: () => void;
}

/** Play time as "1 h 05 min" (or "12 min"). */
export function playTime(sec: number): string {
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  return h > 0 ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

/** Expedition menus over the frozen world: the map (M), the beacon rest menu and crafting. */
export function ExpeditionOverlay({ battle, x, onMenu, onGarage }: Props) {
  const exp = battle.exp!;
  const [mapZoom, setMapZoom] = useState<'region' | 'world'>('region');
  const click = () => { audio.resume(); audio.play('ui'); };
  const resting = x.restingAt ? WORLD_BEACONS.find((b) => b.gid === x.restingAt) : null;
  const refresh = () => battle.publishHud(true);
  const resume = () => { exp.closeMenu(); battle.requestLock(); };
  /** Back from map or craft: to the beacon menu when resting, else back into the world. */
  const back = () => { if (resting) { exp.openMenu('beacon'); refresh(); } else resume(); };
  const leave = (then: () => void) => { exp.leave(); then(); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || (e.code === 'KeyM' && x.menu === 'map')) { e.preventDefault(); if (x.menu === 'beacon') resume(); else back(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const mats = Object.keys(MATERIALS) as MaterialId[];
  return (
    <div className="xo-root">
      {x.menu === 'map' && (
        <div className="xo-panel map">
          <div className="xo-head">
            <span>MAP</span><b>{x.region}</b>
            <button className={`xo-x xo-zoom first ${mapZoom === 'region' ? 'on' : ''}`} onClick={() => { click(); setMapZoom('region'); }}>REGION</button>
            <button className={`xo-x xo-zoom ${mapZoom === 'world' ? 'on' : ''}`} onClick={() => { click(); setMapZoom('world'); }}>WORLD</button>
            <button className="xo-x" onClick={() => { click(); back(); }}>{resting ? '◂ BEACON' : 'CLOSE · M'}</button>
          </div>
          <div className="xo-mapwrap">
            <WorldMap save={{ lit: x.lit, beacon: x.beaconId, drop: x.drop ? { ...x.drop, amount: 0 } : null }} visited={x.visited} cleared={x.cleared} gates={x.gates} player={x.player}
              travelBlocked={x.inCombat} champions={x.champions.seen} caches={x.caches} zoom={mapZoom}
              onBeacon={(gid) => { click(); if (exp.travel(gid)) battle.requestLock(); else refresh(); }} />
          </div>
          <div className="xo-foot">
            {x.inCombat ? <span className="warn">You are in combat: fast travel is blocked until no enemy is hunting you.</span> : <span>Click a lit beacon (◆) to travel there. Regions you have not set foot in stay under smoke.</span>}
            <span className="legend"><i className="lg-you" /> You <i className="lg-lit" /> Lit beacon <i className="lg-unlit" /> Unlit <i className="lg-drop" /> Dropped scrap <i className="lg-champ" /> Champion <i className="lg-cache" /> Opened cache</span>
          </div>
        </div>
      )}
      {x.menu === 'beacon' && (
        <div className="xo-panel beacon">
          <div className="xo-kicker">BEACON{x.time >= 60 ? ` · ${playTime(x.time)} in the Belt` : ""}</div>
          <h2>{resting?.name ?? x.beacon}</h2>
          <div className="xo-sub">Frame restored. Kits refilled. Scrap banked. Enemies have returned.</div>
          <div className="xo-threat" title="Enemies grow tougher as your frame gets stronger (refits, cores, better parts), but slower than you do.">
            Frame rating <b>{x.threat.rating.toFixed(2)}</b> · enemies <b>+{Math.round((x.threat.hp - 1) * 100)}%</b> structure, <b>+{Math.round((x.threat.dmg - 1) * 100)}%</b> damage
          </div>
          <div className="xo-buttons">
            <button className="title-btn main small" onClick={() => { click(); resume(); }}><span>CONTINUE</span></button>
            <button className="title-btn small" onClick={() => { click(); exp.openMenu('map'); refresh(); }}><span>TRAVEL</span><small>{x.lit.length} beacon{x.lit.length === 1 ? '' : 's'} lit</small></button>
            <button className="title-btn small" onClick={() => { click(); exp.openMenu('craft'); refresh(); }}><span>CRAFT</span><small>Items from materials</small></button>
            <button className="title-btn small" onClick={() => { click(); exp.openMenu('archive'); refresh(); }}><span>ARCHIVE</span><small>{x.logs.length}/{ECHO_LOGS.length} logs · {x.champions.felled.length}/{CHAMPIONS.length} champions · {x.caches.length}/{optionalSpots().caches.length} caches</small></button>
            <button className="title-btn small" onClick={() => { click(); leave(onGarage); }}><span>EDIT AT GARAGE</span><small>Refit parts, spend Frame Cores · you return here</small></button>
            <button className="title-btn small" onClick={() => { click(); leave(onMenu); }}><span>RETURN TO MENU</span><small>Progress is saved here</small></button>
          </div>
        </div>
      )}
      {x.menu === 'archive' && (
        <div className="xo-panel archive">
          <div className="xo-head"><span>ARCHIVE</span><b>Echo logs {x.logs.length}/{ECHO_LOGS.length} · Champions {x.champions.felled.length}/{CHAMPIONS.length} · Caches {x.caches.length}/{optionalSpots().caches.length}</b><button className="xo-x" onClick={() => { click(); back(); }}>◂ BEACON</button></div>
          <div className="xo-logs">
            {REGIONS.map((r) => (
              <div key={r.id} className="xo-logregion">
                <div className="xo-logtitle">{x.visited.includes(r.id) ? r.name.toUpperCase() : 'UNCHARTED'}
                  <span className="xo-extras">
                    <em className={x.champions.felled.includes(CHAMPIONS.find((c) => c.region === r.id)?.id ?? '') ? 'got' : ''}>{x.champions.felled.includes(CHAMPIONS.find((c) => c.region === r.id)?.id ?? '') ? `Champion felled: ${CHAMPIONS.find((c) => c.region === r.id)!.name}` : 'Champion: at large'}</em>
                    <em className={x.caches.filter((c) => c.id.startsWith(r.id + ':')).length >= 2 ? 'got' : ''}>Caches {x.caches.filter((c) => c.id.startsWith(r.id + ':')).length}/2</em>
                  </span>
                </div>
                {ECHO_LOGS.filter((l) => l.region === r.id).map((l) => x.logs.includes(l.id) ? (
                  <div key={l.id} className="xo-log"><b>{l.title}</b><p>{l.text}</p></div>
                ) : (
                  <div key={l.id} className="xo-log missing"><b>Unrecovered log</b><p>Look for a blue light rising from the ground.</p></div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
      {x.menu === 'craft' && (
        <div className="xo-panel craft">
          <div className="xo-head"><span>CRAFT</span><b>{resting?.name ?? ''}</b><button className="xo-x" onClick={() => { click(); back(); }}>◂ BEACON</button></div>
          <div className="xo-mats">
            {mats.map((m) => (
              <div key={m} className="xo-mat" title={MATERIALS[m].text}>
                <i style={{ background: MATERIALS[m].color }} />{MATERIALS[m].name}<b>{x.inv.materials[m] ?? 0}</b>
              </div>
            ))}
          </div>
          <div className="xo-recipes">
            {ITEMS.map((it) => {
              const have = x.inv.items[it.id] ?? 0;
              const ok = canCraft(x.inv, it);
              return (
                <div key={it.id} className={`xo-recipe ${ok ? '' : 'off'}`}>
                  <div className="xo-key">{it.key}</div>
                  <div className="xo-info">
                    <b>{it.name}</b><span>{it.text}</span>
                    <span className="xo-cost">{Object.entries(it.cost).map(([m, n]) => (
                      <em key={m} className={(x.inv.materials[m as MaterialId] ?? 0) >= (n ?? 0) ? '' : 'short'}><i style={{ background: MATERIALS[m as MaterialId].color }} />{n} {MATERIALS[m as MaterialId].name}</em>
                    ))}</span>
                  </div>
                  <div className="xo-have">{have}/{it.max}</div>
                  <button className="btn small primary" disabled={!ok} onClick={() => { click(); exp.craftItem(it.id); refresh(); }}>CRAFT</button>
                </div>
              );
            })}
          </div>
          <div className="xo-foot"><span>Materials glow on the ground in every region and drop from kills. Use items in the field with keys 1 to 5.</span></div>
        </div>
      )}
    </div>
  );
}
