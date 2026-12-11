import { LINKS, PLACED, WORLD_BEACONS, WORLD_GATES, regionAt } from '../expedition/world';
import type { ExpeditionSave } from '../expedition/Director';

interface Props {
  save: Pick<ExpeditionSave, 'lit' | 'beacon' | 'drop'>;
  /** Regions you have set foot in; the rest of the world is drawn under smoke. */
  visited: string[];
  cleared: string[];
  /** Open gates (global ids). */
  gates?: string[];
  player: { x: number; z: number; heading: number } | null;
  /** Click a lit beacon to travel there. */
  onBeacon?: (gid: string) => void;
  travelBlocked?: boolean;
  /** Champions you have seen and not yet felled. */
  champions?: { id: string; name: string; x: number; z: number }[];
  /** Lamplighter caches you have opened. */
  caches?: { id: string; x: number; z: number }[];
  /** 'region' frames the region you stand in (and its neighbours' edges); 'world' shows everything. */
  zoom?: 'region' | 'world';
}

const PAD = 40;

/** Top-down map of the regions you have reached. North is up (svg y = -z). */
export function WorldMap({ save, visited, cleared, gates = [], player, onBeacon, travelBlocked, champions = [], caches = [], zoom = 'world' }: Props) {
  const shown = PLACED;
  const links = LINKS;
  const known = (id: string) => visited.includes(id);
  const fogged = PLACED.filter((p) => !known(p.region.id));
  const xs = [...shown.flatMap((p) => [p.bounds.x0, p.bounds.x1]), ...links.flatMap((l) => l.rects.flatMap((r) => [r.x0, r.x1]))];
  const zs = [...shown.flatMap((p) => [p.bounds.z0, p.bounds.z1]), ...links.flatMap((l) => l.rects.flatMap((r) => [r.z0, r.z1]))];
  let x0 = Math.min(...xs) - PAD, x1 = Math.max(...xs) + PAD, z0 = Math.min(...zs) - PAD, z1 = Math.max(...zs) + PAD;
  if (zoom === 'region' && player) {
    // frame the region you are in, square, centred between it and you
    const b = regionAt(player.x, player.z).bounds;
    const size = Math.max(b.x1 - b.x0, b.z1 - b.z0) + 160;
    const cx = ((b.x0 + b.x1) / 2) * 0.7 + player.x * 0.3, cz = ((b.z0 + b.z1) / 2) * 0.7 + player.z * 0.3;
    x0 = cx - size / 2; x1 = cx + size / 2; z0 = cz - size / 2; z1 = cz + size / 2;
  }
  const k = Math.max(x1 - x0, z1 - z0) / 600; // label/marker scale in metres per "pixel"
  return (
    <svg className="world-map" viewBox={`${-x1} ${-z1} ${x1 - x0} ${z1 - z0}`} preserveAspectRatio="xMidYMid meet">
      <defs>
        <filter id="wm-smoke" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.007" numOctaves="3" seed="7" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.33  0 0 0 0 0.31  0 0 0 0 0.29  0 0 0 0.9 -0.2" result="smoke" />
          <feGaussianBlur in="SourceAlpha" stdDeviation="18" result="soft" />
          <feComposite in="smoke" in2="soft" operator="in" result="cloud" />
          <feFlood floodColor="#2e2b28" floodOpacity="0.96" />
          <feComposite in2="soft" operator="in" result="base" />
          <feMerge><feMergeNode in="base" /><feMergeNode in="cloud" /></feMerge>
        </filter>
        <pattern id="wm-grid" width="50" height="50" patternUnits="userSpaceOnUse"><path d="M50 0H0V50" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={k} /></pattern>
      </defs>
      {/* x is mirrored: in the game +x lies to your left when you face north (+z), so the map matches what you see */}
      <g transform="scale(-1 1)">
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
          </g>
        );
      })}
      {WORLD_GATES.filter((g) => known(g.region) || (g.link && known(g.link.to))).map((g) => (
        <rect key={g.gid} x={g.x - g.w / 2} y={-(g.z + g.d / 2)} width={Math.max(g.w, 3 * k)} height={Math.max(g.d, 3 * k)} className={`wm-gate ${gates.includes(g.gid) ? 'open' : ''}`} />
      ))}
      {WORLD_BEACONS.filter((b) => known(b.region)).map((b) => {
        const lit = save.lit.includes(b.gid);
        const here = save.beacon === b.gid;
        const can = lit && !!onBeacon && !travelBlocked;
        return (
          <g key={b.gid} className={`wm-beacon ${lit ? 'lit' : ''} ${here ? 'here' : ''} ${can ? 'can' : ''}`} onClick={can ? () => onBeacon!(b.gid) : undefined}>
            <circle cx={b.x} cy={-b.z} r={9 * k} className="hit" />
            <path d={`M${b.x} ${-b.z - 7 * k}L${b.x + 5 * k} ${-b.z}L${b.x} ${-b.z + 7 * k}L${b.x - 5 * k} ${-b.z}Z`} />
            <title>{lit ? (can ? `Travel to ${b.name}` : b.name) : 'Unlit beacon'}</title>
          </g>
        );
      })}
      {fogged.map((p) => {
        const b = p.bounds, m = 45;
        return (
          <g key={`fog-${p.region.id}`} className="wm-fog">
            <rect x={b.x0 - m} y={-(b.z1 + m)} width={b.x1 - b.x0 + 2 * m} height={b.z1 - b.z0 + 2 * m} rx={60} filter="url(#wm-smoke)" />
          </g>
        );
      })}
      {LINKS.filter((l) => !known(l.to)).map((l) => l.rects.map((r, i) => (
        <rect key={`lf-${l.to}-${i}`} x={r.x0 - 20} y={-(r.z1 + 20)} width={r.x1 - r.x0 + 40} height={r.z1 - r.z0 + 40} rx={30} filter="url(#wm-smoke)" className="wm-fog-rect" />
      )))}
      {caches.map((c) => (
        <rect key={`c-${c.id}`} x={c.x - 3.5 * k} y={-c.z - 3.5 * k} width={7 * k} height={7 * k} className="wm-cache"><title>Lamplighter cache (opened)</title></rect>
      ))}
      {champions.map((c) => (
        <g key={`ch-${c.id}`} className="wm-champ">
          <circle cx={c.x} cy={-c.z} r={9 * k} />
          <path d={`M${c.x} ${-c.z - 6 * k}L${c.x + 5 * k} ${-c.z + 4 * k}L${c.x - 5 * k} ${-c.z + 4 * k}Z`} />
          <title>Champion: {c.name}</title>
        </g>
      ))}
      {save.drop && <circle cx={save.drop.x} cy={-save.drop.z} r={5 * k} className="wm-drop" />}
      {player && (
        <g transform={`translate(${player.x} ${-player.z}) rotate(${(player.heading * 180) / Math.PI})`}>
          <path d={`M0 ${-11 * k}L${7 * k} ${8 * k}L0 ${4 * k}L${-7 * k} ${8 * k}Z`} className="wm-player" />
        </g>
      )}
      </g>
      {shown.filter((p) => known(p.region.id)).map((p) => {
        const A = p.region.arena;
        return <text key={`s-${p.region.id}`} x={-(A.x + p.ox)} y={-(A.z + p.oz) + 4 * k} className="wm-skull" fontSize={14 * k}>{cleared.includes(p.region.id) ? '✓' : '☠'}</text>;
      })}
      {WORLD_BEACONS.filter((b) => known(b.region) && save.lit.includes(b.gid)).map((b) => (
        <text key={`bl-${b.gid}`} className="wm-blabel" x={-b.x + 9 * k} y={-b.z + 4 * k} fontSize={11 * k}>{b.name}</text>
      ))}
      {shown.map((p) => (
        <text key={`n-${p.region.id}`} x={-(p.bounds.x0 + p.bounds.x1) / 2} y={-p.bounds.z1 + 10 * k} className={`wm-region ${known(p.region.id) ? '' : 'unknown'}`} fontSize={15 * k}>
          {known(p.region.id) ? p.region.name.toUpperCase() : 'UNCHARTED'}
        </text>
      ))}
    </svg>
  );
}
