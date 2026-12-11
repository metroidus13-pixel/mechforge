import { ITEMS } from '../expedition/crafting';
import { useEffect, useRef, useState } from 'react';
import type { Battle } from '../game/Battle';
import type { HudState } from '../game/hudStore';

/** Pixels of finger travel for a full joystick deflection. */
const STICK_R = 62;
/** Touch drag is slower than a mouse on a big screen: scale it up a little. */
const LOOK_GAIN = 1.6;

/**
 * On-screen controls for tablets: a floating joystick on the left half moves the mech, dragging on the
 * right half aims, and thumb buttons fire, boost, jump, reload, cycle targets and lock on.
 * Everything feeds the same Input the keyboard and mouse use, so the mech behaves identically.
 */
export function TouchControls({ battle, s }: { battle: Battle; s: HudState }) {
  const input = battle.input;
  const stick = useRef<{ id: number; ox: number; oy: number } | null>(null);
  const look = useRef<{ id: number; x: number; y: number } | null>(null);
  const [knob, setKnob] = useState<{ ox: number; oy: number; dx: number; dy: number } | null>(null);

  const onStickDown = (e: React.PointerEvent) => {
    if (stick.current) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    stick.current = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
    setKnob({ ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 });
  };
  const onStickMove = (e: React.PointerEvent) => {
    const st = stick.current;
    if (!st || st.id !== e.pointerId) return;
    let dx = e.clientX - st.ox, dy = e.clientY - st.oy;
    const len = Math.hypot(dx, dy);
    if (len > STICK_R) { dx *= STICK_R / len; dy *= STICK_R / len; }
    const dead = 0.12;
    const ax = dx / STICK_R, ay = -dy / STICK_R;
    input.moveAxis.x = Math.abs(ax) < dead ? 0 : ax;
    input.moveAxis.y = Math.abs(ay) < dead ? 0 : ay;
    setKnob({ ox: st.ox, oy: st.oy, dx, dy });
  };
  const onStickUp = (e: React.PointerEvent) => {
    if (stick.current?.id !== e.pointerId) return;
    stick.current = null;
    input.moveAxis.x = input.moveAxis.y = 0;
    setKnob(null);
  };

  const onLookDown = (e: React.PointerEvent) => {
    if (look.current) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    look.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onLookMove = (e: React.PointerEvent) => {
    const l = look.current;
    if (!l || l.id !== e.pointerId) return;
    input.addLook((e.clientX - l.x) * LOOK_GAIN, (e.clientY - l.y) * LOOK_GAIN);
    l.x = e.clientX;
    l.y = e.clientY;
  };
  const onLookUp = (e: React.PointerEvent) => {
    if (look.current?.id === e.pointerId) look.current = null;
  };

  const btn = (label: string, on: (down: boolean) => void, cls = '', aim = false) => (
    <HoldButton label={label} on={on} cls={cls} aim={aim ? (dx, dy) => input.addLook(dx * LOOK_GAIN, dy * LOOK_GAIN) : undefined} />
  );
  const hold = btn;
  const tap = (label: string, code: string, cls = '') => btn(label, (d) => input.holdKey(code, d), cls);

  return (
    <div className="touch-controls">
      <div className="tc-zone tc-left" onPointerDown={onStickDown} onPointerMove={onStickMove} onPointerUp={onStickUp} onPointerCancel={onStickUp} />
      <div className="tc-zone tc-right" onPointerDown={onLookDown} onPointerMove={onLookMove} onPointerUp={onLookUp} onPointerCancel={onLookUp} />
      {knob ? (
        <div className="tc-stick" style={{ left: knob.ox, top: knob.oy }}>
          <div className="tc-knob" style={{ transform: `translate(${knob.dx}px, ${knob.dy}px)` }} />
        </div>
      ) : (
        <div className="tc-stick idle"><div className="tc-knob" /><span>MOVE</span></div>
      )}
      <div className="tc-hint">DRAG HERE TO AIM</div>
      <div className="tc-cluster">
        {hold('FIRE', (d) => input.holdButton(0, d), 'fire', true)}
        {hold('ALT', (d) => input.holdButton(2, d), 'alt', true)}
        {tap('BOOST', 'ShiftLeft', 'boost')}
        {tap(s.mobility === 'jump' ? 'JUMP' : 'DASH', 'Space', 'jump')}
        {tap('RELOAD', 'KeyR', 'small reload')}
        {s.expedition && tap('USE', 'KeyE', 'small use')}
        {s.expedition && tap('KIT', 'KeyH', 'small kit')}
        {s.expedition && tap('MAP', 'KeyM', 'small map')}
        {tap('TARGET', 'Tab', 'small target')}
        {tap(s.lockOn ? 'UNLOCK' : 'LOCK ON', 'KeyQ', `small lock ${s.lockOn ? 'on' : ''}`)}
      </div>
      {s.expedition && (
        <div className="tc-items">
          {ITEMS.filter((it) => (s.expedition!.inv.items[it.id] ?? 0) > 0).map((it) => (
            <button key={it.id} className="tc-item" onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); input.holdKey(`Digit${it.key}`, true); setTimeout(() => input.holdKey(`Digit${it.key}`, false), 80); }}>
              {it.short}<b>{s.expedition!.inv.items[it.id]}</b>
            </button>
          ))}
        </div>
      )}
      <button className="tc-pause" onPointerDown={(e) => { e.stopPropagation(); battle.setPaused(true); }}>❚❚</button>
    </div>
  );
}

/** Finger travel before a press on an aim-capable button starts steering the camera. */
const AIM_DEADZONE = 10;

/**
 * A press-and-hold thumb button. Its state lives in refs, so the HUD re-rendering 15 times a second
 * never resets it mid-press (that reset made the fire button spin the camera). With `aim`, dragging
 * the finger off its start point also steers the camera, after a small deadzone.
 */
function HoldButton({ label, on, cls, aim }: { label: string; on: (down: boolean) => void; cls: string; aim?: (dx: number, dy: number) => void }) {
  const st = useRef<{ id: number; x: number; y: number; aiming: boolean } | null>(null);
  const onRef = useRef(on);
  onRef.current = on;
  const [held, setHeld] = useState(false);
  const release = (e: React.PointerEvent) => {
    if (st.current?.id !== e.pointerId) return;
    st.current = null;
    setHeld(false);
    onRef.current(false);
  };
  // never leave a weapon firing if the control unmounts mid-press (pause, victory)
  useEffect(() => () => { if (st.current) onRef.current(false); }, []);
  return (
    <button
      className={`tc-btn ${cls} ${held ? 'held' : ''}`}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (st.current) return;
        try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* capture is optional */ }
        st.current = { id: e.pointerId, x: e.clientX, y: e.clientY, aiming: false };
        setHeld(true);
        onRef.current(true);
      }}
      onPointerMove={(e) => {
        const s = st.current;
        if (!aim || !s || s.id !== e.pointerId) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (!s.aiming) {
          if (Math.hypot(dx, dy) < AIM_DEADZONE) return; // thumb jitter while holding: no camera movement
          s.aiming = true;
          s.x = e.clientX; s.y = e.clientY;
          return;
        }
        aim(dx, dy);
        s.x = e.clientX; s.y = e.clientY;
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >{label}</button>
  );
}
