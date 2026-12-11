import { LINKS, PLACED, WORLD_BEACONS, WORLD_GATES } from '../expedition/world';
import type { ExpeditionSave } from '../expedition/Director';

interface Props {
  save: Pick<ExpeditionSave, 'lit' | 'beacon' | 'drop'>;
  open: string[];
  cleared: string[];
  /** Open gates (global ids). */
  gates?: string[];
  player: { x: number; z: number; heading: number } | null;
  /** Click a lit beacon to travel there. */
  onBeacon?: (gid: string) => void;
  travelBlocked?: boolean;
}

const PAD = 40;

/** Top-down map of the regions you have reached. North is up (svg y = -z). */
export function WorldMap({ save, open, cleared, gates = [], player, onBeacon, travelBlocked }: Props) {
  const shown = PLACED.filter((p) => open.includes(p.region.id));
  const links = LINKS.filter((l) => open.includes(l.to));
  const xs = [...shown.flatMap((p) => [p.bounds.x0, p.bounds.x1]), ...links.flatMap((l) => l.rects.flatMap((r) => [r.x0, r.x1]))];
  const zs = [...shown.flatMap((p) => [p.bounds.z0, p.bounds.z1]), ...links.flatMap((l) => l.rects.flatMap((r) => [r.z0, r.z1]))];
  const x0 = Math.min(...xs) - PAD, x1 = Math.max(...xs) + PAD, z0 = Math.min(...zs) - PAD, z1 = Math.max(...zs) + PAD;
  const k = Math.max(x1 - x0, z1 - z0) / 600; // label/marker scale in metres per "pixel"
  return (
    <svg className="world-map" viewBox={`${x0} ${-z1} ${x1 - x0} ${z1 - z0}`} preserveAspectRatio="xMidYMid meet">
      <defs>
        <pattern id="wm-grid" width="50" height="50" patternUnits="userSpaceOnUse"><path d="M50 0H0V50" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={k} /></pattern>
      </defs>
      <rect x={x0} y={-z1} width={x1 - x0} height={z1 - z0} fill="url(#wm-grid)" />
      {links.map((l) => (
        <g key={l.from}>
          {l.rects.map((r, i) => <rect key={i} x={r.x0} y={-r.z1} width={r.x1 - r.x0} height={r.z1 - r.z0} className="wm-ground link" />)}
        </g>
      ))}
      {shown.map((p) => {
        const t = p.region.theme;
        const A = p.region.arena;
        const done = cleared.includes(p.region.id);
        return (
          <g key={p.region.id} style={{ ['--wm' as string]: t.glow }}>
            {p.region.rects.map((r, i) => <rect key={i} x={r.x0 + p.ox} y={-(r.z1 + p.oz)} width={r.x1 - r.x0} height={r.z1 - r.z0} className="wm-ground" />)}
            <circle cx={A.x + p.ox} cy={-(A.z + p.oz)} r={A.r} className={`wm-arena ${done ? 'done' : ''}`} />
            <text x={A.x + p.ox} y={-(A.z + p.oz) + 4 * k} className="wm-skull" fontSize={14 * k}>{done ? '✓' : '☠'}</text>
            <text x={p.bounds.x0 + 4 * k} y={-p.bounds.z1 + 8 * k} className="wm-region" fontSize={15 * k}>{p.region.name.toUpperCase()}</text>
          </g>
        );
      })}
      {WORLD_GATES.filter((g) => open.includes(g.region)).map((g) => (
        <rect key={g.gid} x={g.x - g.w / 2} y={-(g.z + g.d / 2)} width={Math.max(g.w, 3 * k)} height={Math.max(g.d, 3 * k)} className={`wm-gate ${gates.includes(g.gid) ? 'open' : ''}`} />
      ))}
      {WORLD_BEACONS.filter((b) => open.includes(b.region)).map((b) => {
        const lit = save.lit.includes(b.gid);
        const here = save.beacon === b.gid;
        const can = lit && !!onBeacon && !travelBlocked;
        return (
          <g key={b.gid} className={`wm-beacon ${lit ? 'lit' : ''} ${here ? 'here' : ''} ${can ? 'can' : ''}`} onClick={can ? () => onBeacon!(b.gid) : undefined}>
            <circle cx={b.x} cy={-b.z} r={9 * k} className="hit" />
            <path d={`M${b.x} ${-b.z - 7 * k}L${b.x + 5 * k} ${-b.z}L${b.x} ${-b.z + 7 * k}L${b.x - 5 * k} ${-b.z}Z`} />
            {lit && <text x={b.x + 9 * k} y={-b.z + 4 * k} fontSize={11 * k}>{b.name}</text>}
            <title>{lit ? (can ? `Travel to ${b.name}` : b.name) : 'Unlit beacon'}</title>
          </g>
        );
      })}
      {save.drop && <circle cx={save.drop.x} cy={-save.drop.z} r={5 * k} className="wm-drop" />}
      {player && (
        <g transform={`translate(${player.x} ${-player.z}) rotate(${(player.heading * 180) / Math.PI})`}>
          <path d={`M0 ${-11 * k}L${7 * k} ${8 * k}L0 ${4 * k}L${-7 * k} ${8 * k}Z`} className="wm-player" />
        </g>
      )}
    </svg>
  );
}
