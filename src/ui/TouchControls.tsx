import { useRef, useState } from 'react';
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

  /** A held button; `aim` buttons also steer the camera while the finger drags (fire-and-aim with one thumb). */
  const hold = (label: string, on: (down: boolean) => void, cls = '', aim = false) => {
    const last = { x: 0, y: 0 };
    return (
      <button
        className={`tc-btn ${cls}`}
        onPointerDown={(e) => { e.stopPropagation(); (e.target as Element).setPointerCapture(e.pointerId); last.x = e.clientX; last.y = e.clientY; on(true); }}
        onPointerMove={(e) => { if (!aim || !e.buttons) return; input.addLook((e.clientX - last.x) * LOOK_GAIN, (e.clientY - last.y) * LOOK_GAIN); last.x = e.clientX; last.y = e.clientY; }}
        onPointerUp={() => on(false)}
        onPointerCancel={() => on(false)}
        onContextMenu={(e) => e.preventDefault()}
      >{label}</button>
    );
  };
  const tap = (label: string, code: string, cls = '') => hold(label, (d) => input.holdKey(code, d), cls);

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
        {tap('TARGET', 'Tab', 'small target')}
        {tap(s.lockOn ? 'UNLOCK' : 'LOCK ON', 'KeyQ', `small lock ${s.lockOn ? 'on' : ''}`)}
      </div>
      <button className="tc-pause" onPointerDown={(e) => { e.stopPropagation(); battle.setPaused(true); }}>❚❚</button>
    </div>
  );
}
