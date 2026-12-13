import { audio } from '../engine/AudioEngine';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Battle, type BattleResult, type OnlineSetup } from '../game/Battle';
import type { Settings } from '../save/storage';
import type { ExpeditionHooks } from '../expedition/Director';
import type { SwarmHooks } from '../game/swarm';
import type { MissionDef } from '../data/missions';
import type { Loadout } from '../mech/types';
import { HUD } from './HUD';
import { ExpeditionOverlay } from './ExpeditionOverlay';
import { TouchControls } from './TouchControls';
import { isTouchDevice } from '../engine/Input';
import { DeployScreen, type DeployProgress } from './DeployScreen';

const TOUCH = isTouchDevice();
import { initialHud, Store, type HudState } from '../game/hudStore';

const emptyStore = new Store<HudState>(initialHud());

interface Props {
  mission: MissionDef;
  loadout: Loadout;
  settings: Settings;
  onTutorialSeen: () => void;
  duel?: OnlineSetup;
  expedition?: ExpeditionHooks;
  swarm?: SwarmHooks;
  onFinish: (r: BattleResult) => void;
  onQuit: () => void;
  /** Expedition: leave to the title menu / the garage (you come back at your last beacon). */
  onMenu?: () => void;
  onGarage?: () => void;
}

export function BattleView({ mission, loadout, settings, onFinish, onQuit, onTutorialSeen, duel, expedition, swarm, onMenu, onGarage }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [battle, setBattle] = useState<Battle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runId, setRunId] = useState(0);
  const [progress, setProgress] = useState<DeployProgress>({ frac: 0, stage: 'Linking drop telemetry', log: [] });
  const store = battle?.hud ?? emptyStore;
  const s = useSyncExternalStore(store.subscribe, store.get);

  useEffect(() => {
    let alive = true;
    const t0 = performance.now();
    setProgress({ frac: 0, stage: 'Linking drop telemetry', log: [] });
    const onProgress = (frac: number, stage: string) => {
      if (!alive) return;
      const t = (performance.now() - t0) / 1000;
      setProgress((p) => ({ frac, stage, log: p.stage && p.frac < frac ? [...p.log, { stage: p.stage, t }].slice(-5) : p.log }));
    };
    const b = new Battle(ref.current!, mission, loadout, { ...settings, online: duel, expedition, swarm, onProgress }, onFinish);
    b.start()
      .then(() => {
        if (alive) setBattle(b);
        (window as unknown as { __battle?: Battle }).__battle = b;
        (window as unknown as { __audio?: unknown }).__audio = audio;
      })
      .catch((e: unknown) => setError(String(e)));
    return () => {
      alive = false;
      b.dispose();
      setBattle(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  const showStart = battle && !s.started;
  return (
    <div className={`battle-root ${TOUCH ? 'touch' : ''}`} ref={ref}>
      {battle && !s.scene && <HUD s={s} />}
      {battle && s.scene && (
        <div className="scene-root" onClick={() => battle.advanceScene()}>
          <div className="scene-bar top" />
          <div className="scene-bar bottom" />
          {s.scene.title && (
            <div className="scene-title" key={s.scene.title}>
              <h1>{s.scene.title}</h1>
              {s.scene.sub && <div>{s.scene.sub}</div>}
            </div>
          )}
          {s.scene.text && (
            <div className="scene-sub" key={s.scene.index}>
              <b style={{ color: s.scene.color }}>{s.scene.speaker}<small>{s.scene.role}</small></b>
              <p>{s.scene.text}</p>
            </div>
          )}
          <div className="scene-hint">{TOUCH ? 'TAP for next line' : 'SPACE next line · ESC skip'}</div>
          <button className="scene-skip" onClick={(e) => { e.stopPropagation(); battle.endScene(); }}>SKIP ▸▸</button>
        </div>
      )}
      {battle && TOUCH && s.started && !s.paused && !s.expedition?.menu && !s.scene && (s.phase === 'intro' || s.phase === 'fighting') && <TouchControls battle={battle} s={s} />}
      {!battle && !error && <DeployScreen mission={mission} loadout={loadout} progress={progress} expedition={expedition?.state} />}
      {error && <div className="overlay-center"><h2>Failed to start</h2><p>{error}</p><button className="btn" onClick={onQuit}>Back</button></div>}
      {battle && s.phase === 'intro' && s.locked && (
        <div className="countdown"><span>{s.countdown}</span><small>SYSTEMS ONLINE</small></div>
      )}
      {showStart && (
        <div className="overlay-center click-start" onClick={() => { battle.requestLock(); if (!settings.tutorialSeen) onTutorialSeen(); }}>
          <div className={`cs-box ${!settings.tutorialSeen ? 'wide' : ''}`}>
            <div className="cs-kicker"><b className="blink">●</b> {expedition ? 'DROP COMPLETE · EXPEDITION' : swarm ? 'DROP COMPLETE · SWARM RUSH' : duel ? 'LINK ESTABLISHED' : 'DROP COMPLETE · SYSTEMS READY'}</div>
            <h2>{mission.name}</h2>
            <p>{mission.briefing}</p>
            {!settings.tutorialSeen && TOUCH && (
              <div className="tutorial">
                <div className="tut-title">FIRST DEPLOYMENT · TOUCH CONTROLS</div>
                <div className="tut-grid">
                  <div><b>LEFT THUMB</b><span>Touch anywhere on the left half and drag to walk.</span></div>
                  <div><b>RIGHT THUMB</b><span>Drag on the right half to aim. Dragging from FIRE aims while shooting.</span></div>
                  <div><b>FIRE / ALT</b><span>Primary / secondary weapon groups (set per weapon in the garage).</span></div>
                  <div><b>BOOST · JUMP</b><span>Boost uses energy. Jump jets or a dash, depending on your legs.</span></div>
                  <div><b>LOCK ON</b><span>Keeps your aim on the target. TARGET switches enemies.</span></div>
                  <div><b>❚❚</b><span>Pause, restart or abandon the mission.</span></div>
                </div>
                <div className="tut-foot">Destroy every hostile frame to win. Damage you take costs credits to repair afterwards.</div>
              </div>
            )}
            {!settings.tutorialSeen && !TOUCH && (
              <div className="tutorial">
                <div className="tut-title">FIRST DEPLOYMENT · PILOT BRIEFING</div>
                <div className="tut-grid">
                  <div><b>W A S D</b><span>Walk the frame. The torso always follows your aim.</span></div>
                  <div><b>MOUSE</b><span>Aim the torso and arms. Scroll to zoom the camera.</span></div>
                  <div><b>LMB / RMB</b><span>Fire primary / secondary weapon groups (set per weapon in the garage).</span></div>
                  <div><b>SHIFT</b><span>Boost. Uses energy, watch the blue bar.</span></div>
                  <div><b>SPACE</b><span>Jump jets or evasive dash, depending on your legs.</span></div>
                  <div><b>TAB</b><span>Lock the next target. Missiles home on a locked target.</span></div>
                  <div><b>R</b><span>Reload. Firing too long overheats your weapons.</span></div>
                  <div><b>ESC</b><span>Pause, restart or abandon the mission.</span></div>
                </div>
                <div className="tut-foot">{expedition ? <>Expedition: <b>E</b> rests at beacons, <b>H</b> uses a repair kit, <b>M</b> opens the map, <b>1 to 5</b> use crafted items. Dying drops your scrap where you fell.</> : swarm ? <>Swarm Rush: survive endless waves. Every wave is bigger and tougher. <b>H</b> uses a repair kit (2 to start, +1 per Alpha wave). Kills drop materials from regions you have opened.</> : <>Destroy every hostile frame to win. Damage you take costs credits to repair afterwards.</>}</div>
              </div>
            )}
            <button className="btn primary">{TOUCH ? 'TAP TO ENGAGE' : 'CLICK TO ENGAGE'}</button>
            <div className="cs-hint">{TOUCH ? 'Left thumb moves, right thumb aims. Tap ❚❚ to pause.' : 'Mouse is captured for aiming (if your browser blocks that, the cursor aims and screen edges turn). Press ESC to pause.'}</div>
          </div>
        </div>
      )}
      {battle && s.expedition?.menu && <ExpeditionOverlay battle={battle} x={s.expedition} onMenu={onMenu ?? onQuit} onGarage={onGarage ?? onQuit} />}
      {battle && s.paused && expedition && (
        <div className="overlay-center pause">
          <div className="cs-box">
            <h2>PAUSED</h2>
            <div className="pause-buttons">
              <button className="btn primary" onClick={() => battle.requestLock()}>RESUME</button>
              <button className="btn" onClick={() => { battle.exp?.openMenu('map'); }}>MAP</button>
              <button className="btn danger" onClick={() => { battle.exp?.leave(); (onMenu ?? onQuit)(); }}>LEAVE TO MENU</button>
              <div className="dim small-note">You will return at your last beacon ({s.expedition?.beacon}). Carried scrap and materials are kept.</div>
            </div>
          </div>
        </div>
      )}
      {battle && s.paused && !expedition && (
        <div className="overlay-center pause">
          <div className="cs-box">
            <h2>{duel ? "MATCH MENU" : "PAUSED"}</h2>
            <div className="pause-buttons">
              <button className="btn primary" onClick={() => battle.requestLock()}>RESUME</button>
              {!duel && !swarm && <button className="btn" onClick={() => setRunId((n) => n + 1)}>RESTART MISSION</button>}
              {swarm && <button className="btn danger" onClick={() => battle.endSwarm()}>END RUN (KEEP REWARDS)</button>}
              {swarm && <div className="dim small-note">Materials are already banked. Ending now pays out kills and cleared waves.</div>}
              {duel && <div className="dim small-note">The match keeps running while this menu is open.</div>}
              {!swarm && <button className="btn danger" onClick={onQuit}>{duel ? (duel.mode.startsWith('coop') ? 'LEAVE SESSION' : 'FORFEIT MATCH') : 'ABANDON (NO REWARD)'}</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
