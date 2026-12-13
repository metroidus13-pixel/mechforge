import * as THREE from 'three';
import { isExtra, isUltra } from '../engine/gfxTier';
import { canvasTexture, markShared, weatherPaint } from '../engine/materials';

/*
 * Materials for mech hulls: matte military paint over steel, dark structural steel, brushed and bare metal.
 *
 * The armour panels themselves are real geometry (separate plates with gaps over a dark frame), so the
 * paint textures carry no panel grid: only what a painted steel plate in service has. That is a slightly
 * mottled matte coat, fine grain, small chips down to bare metal, light scratches and a little grime.
 */

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

interface PaintSet { color: THREE.Texture; rough: THREE.Texture; normal: THREE.Texture | null }
const _paint: { x: PaintSet | null; u: PaintSet | null; n: PaintSet | null } = { x: null, u: null, n: null };

/** Colour multiplier, roughness and (Medium and up) a fine normal map for painted armour. */
function paintSet(): PaintSet {
  const hi = isUltra();
  const ex = hi && isExtra();
  const hit = ex ? _paint.x : hi ? _paint.u : _paint.n;
  if (hit) return hit;
  const S = ex ? 2048 : hi ? 1024 : 512;
  const k = S / 512;
  const chips: [number, number, number][] = [];
  const scratches: [number, number, number, number][] = [];
  {
    const r = rng(9001);
    for (let i = 0; i < 70; i++) chips.push([r() * S, r() * S, (0.5 + r() * r() * 2.2) * k]);
    for (let i = 0; i < 90; i++) { const x = r() * S, y = r() * S, a = r() * Math.PI, l = (6 + r() * 34) * k; scratches.push([x, y, x + Math.cos(a) * l, y + Math.sin(a) * l * 0.35]); }
  }
  // Ultra: scribed service panels and rivet lines. They are sparse and small, so they read as access covers
  // and repair doublers on the plates, not as a grid laid over the whole hull.
  const panels: [number, number, number, number][] = [];
  const rivets: [number, number][] = [];
  if (ex) {
    const r = rng(4242);
    for (let i = 0; i < 16; i++) {
      const w = (60 + r() * 150) * k, h = (40 + r() * 110) * k;
      const x = r() * (S - w), y = r() * (S - h);
      panels.push([x, y, w, h]);
      if (r() < 0.35) {
        const n = Math.max(3, Math.round(w / (26 * k)));
        for (let j = 0; j < n; j++) { const t = (j + 0.5) / n; rivets.push([x + w * t, y + 6 * k], [x + w * t, y + h - 6 * k]); }
      } else for (const [cx, cy] of [[x + 6 * k, y + 6 * k], [x + w - 6 * k, y + 6 * k], [x + 6 * k, y + h - 6 * k], [x + w - 6 * k, y + h - 6 * k]]) rivets.push([cx, cy]);
    }
    for (let i = 0; i < 5; i++) {
      // long rivet seams where plates were joined
      const vert = r() < 0.5, x = r() * S, y = r() * S, len = (200 + r() * 400) * k, n = Math.round(len / (30 * k));
      for (let j = 0; j < n; j++) rivets.push(vert ? [x, y + j * 30 * k] : [x + j * 30 * k, y]);
    }
  }
  const color = canvasTexture(S, (g, s) => {
    const r = rng(77);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, s, s);
    // large, soft mottling: the paint coat is never perfectly even
    for (let i = 0; i < 70; i++) {
      const x = r() * s, y = r() * s, rad = (40 + r() * 120) * k;
      const v = r() < 0.5 ? 'rgba(232,230,224,0.35)' : 'rgba(255,255,252,0.3)';
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, v); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // fine grain
    for (let i = 0; i < 9000 * k; i++) {
      const v = 225 + r() * 30;
      g.fillStyle = `rgba(${v},${v},${v - 4},0.35)`;
      g.fillRect(r() * s, r() * s, 1 * k, 1 * k);
    }
    // faint rain / oil streaks
    for (let i = 0; i < 40; i++) {
      const x = r() * s, y = r() * s, len = (30 + r() * 90) * k;
      const gr = g.createLinearGradient(x, y, x, y + len);
      gr.addColorStop(0, 'rgba(90,82,70,0.16)'); gr.addColorStop(1, 'rgba(90,82,70,0)');
      g.fillStyle = gr; g.fillRect(x, y, (1 + r() * 2) * k, len);
    }
    // chips down to bare steel, with a darker primer ring
    for (const [x, y, rad] of chips) {
      g.fillStyle = 'rgba(70,66,60,0.55)'; g.beginPath(); g.arc(x, y, rad + 0.9 * k, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(190,190,186,0.9)'; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(205,205,200,0.55)'; g.lineWidth = 0.8 * k;
    for (const [a, b, c, d] of scratches) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); }
    if (ex) {
      // dirt collects in the scribe lines; rivet heads are slightly worn bright on top
      g.strokeStyle = 'rgba(60,56,50,0.35)'; g.lineWidth = 1.2 * k;
      for (const [x, y, w, h] of panels) g.strokeRect(x, y, w, h);
      for (const [x, y] of rivets) { g.fillStyle = 'rgba(70,66,60,0.22)'; g.beginPath(); g.arc(x, y, 2.4 * k, 0, Math.PI * 2); g.fill(); }
    }
  });
  const rough = canvasTexture(S, (g, s) => {
    const r = rng(78);
    g.fillStyle = 'rgb(200,200,200)'; // matte coat; the material's roughness scales this
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 60; i++) {
      const x = r() * s, y = r() * s, rad = (40 + r() * 120) * k;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, r() < 0.5 ? 'rgba(170,170,170,0.4)' : 'rgba(230,230,230,0.4)'); gr.addColorStop(1, 'rgba(200,200,200,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 7000 * k; i++) { const v = 180 + r() * 60; g.fillStyle = `rgba(${v},${v},${v},0.3)`; g.fillRect(r() * s, r() * s, k, k); }
    // bare metal is much smoother than the paint
    for (const [x, y, rad] of chips) { g.fillStyle = 'rgba(60,60,60,0.95)'; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(90,90,90,0.6)'; g.lineWidth = 0.8 * k;
    for (const [a, b, c, d] of scratches) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); }
    if (ex) {
      g.strokeStyle = 'rgba(245,245,245,0.6)'; g.lineWidth = 1.6 * k; // grime-filled scribes are rougher
      for (const [x, y, w, h] of panels) g.strokeRect(x, y, w, h);
      for (const [x, y] of rivets) { g.fillStyle = 'rgba(120,120,120,0.7)'; g.beginPath(); g.arc(x, y, 2.6 * k, 0, Math.PI * 2); g.fill(); }
    }
  }, false);
  let normal: THREE.Texture | null = null;
  if (hi) {
    // chips are shallow dents, scratches thin grooves, plus a whisper of orange-peel in the coat
    const c = document.createElement('canvas'); c.width = c.height = S;
    const h = c.getContext('2d')!;
    const r = rng(79);
    h.fillStyle = 'rgb(128,128,128)'; h.fillRect(0, 0, S, S);
    for (let i = 0; i < 16000 * k * k; i++) { const v = 118 + r() * 20; h.fillStyle = `rgba(${v},${v},${v},0.5)`; h.fillRect(r() * S, r() * S, 2 * k, 2 * k); }
    for (const [x, y, rad] of chips) { h.fillStyle = 'rgb(96,96,96)'; h.beginPath(); h.arc(x, y, rad, 0, Math.PI * 2); h.fill(); }
    h.strokeStyle = 'rgb(100,100,100)'; h.lineWidth = 1.2 * k;
    for (const [a, b, cc, d] of scratches) { h.beginPath(); h.moveTo(a, b); h.lineTo(cc, d); h.stroke(); }
    if (ex) {
      // scribe lines are cut grooves, rivets are domed heads
      h.strokeStyle = 'rgb(70,70,70)'; h.lineWidth = 2.2 * k;
      for (const [x, y, w, hh] of panels) h.strokeRect(x, y, w, hh);
      for (const [x, y] of rivets) {
        const gr = h.createRadialGradient(x, y, 0, x, y, 2.6 * k);
        gr.addColorStop(0, 'rgb(200,200,200)'); gr.addColorStop(1, 'rgba(128,128,128,0)');
        h.fillStyle = gr; h.beginPath(); h.arc(x, y, 2.6 * k, 0, Math.PI * 2); h.fill();
      }
    }
    const hd = h.getImageData(0, 0, S, S).data;
    const out = h.createImageData(S, S);
    const H = (x: number, y: number) => hd[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = H(x + 1, y) - H(x - 1, y), dy = H(x, y + 1) - H(x, y - 1);
      let nx = -dx * 2.2, ny = dy * 2.2, nz = 1;
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const i = (y * S + x) * 4;
      out.data[i] = (nx * 0.5 + 0.5) * 255; out.data[i + 1] = (ny * 0.5 + 0.5) * 255; out.data[i + 2] = (nz * 0.5 + 0.5) * 255; out.data[i + 3] = 255;
    }
    h.putImageData(out, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    normal = markShared(t);
  }
  const set = { color, rough, normal };
  if (ex) _paint.x = set; else if (hi) _paint.u = set; else _paint.n = set;
  return set;
}

/** Brushed-steel roughness: fine streaks along one axis. */
let _brushed: THREE.Texture | null = null;
function brushedTexture(): THREE.Texture {
  if (_brushed) return _brushed;
  _brushed = canvasTexture(256, (g, s) => {
    const r = rng(5);
    g.fillStyle = 'rgb(150,150,150)'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      const v = 110 + r() * 90, y = r() * s;
      g.fillStyle = `rgba(${v},${v},${v},0.5)`;
      g.fillRect(r() * s - 40, y, 40 + r() * 160, 1);
    }
  }, false);
  return _brushed;
}

/** Worn hazard striping (black / signal yellow), for edges that move or pinch. */
let _hazard: THREE.Texture | null = null;
function wornHazard(): THREE.Texture {
  if (_hazard) return _hazard;
  _hazard = canvasTexture(128, (g, s) => {
    const r = rng(11);
    g.fillStyle = '#c89a1c'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#1b1b1b';
    for (let i = -s; i < s * 2; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 16 - s, s); g.lineTo(i - s, s); g.closePath(); g.fill(); }
    for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(120,116,108,${0.3 + r() * 0.5})`; g.beginPath(); g.arc(r() * s, r() * s, 0.5 + r() * 2.5, 0, Math.PI * 2); g.fill(); }
  });
  return _hazard;
}

export type PaintFinish = 'armour' | 'trim';

const paintCache = new Map<string, THREE.MeshStandardMaterial>();
/**
 * Matte military paint for armour. 'armour' is the main coat, 'trim' the secondary colour on frames,
 * inner plates and accents (a touch more metallic and worn).
 */
export function armourPaint(color: string, finish: PaintFinish = 'armour'): THREE.MeshStandardMaterial {
  const hi = isUltra();
  const ex = hi && isExtra();
  const key = `${color}|${finish}|${hi ? 'u' : ''}${ex ? 'x' : ''}`;
  let m = paintCache.get(key);
  if (m) return m;
  const P = paintSet();
  const metal = finish === 'armour' ? 0.22 : 0.35;
  const rough = finish === 'armour' ? 0.72 : 0.62;
  const opts = {
    color, metalness: metal, roughness: rough, map: P.color, roughnessMap: P.rough,
    ...(P.normal ? { normalMap: P.normal, normalScale: new THREE.Vector2(ex ? 0.8 : 0.55, ex ? 0.8 : 0.55) } : {}),
  };
  // Ultra: a thin, satin topcoat (sheen on the plate curvature without turning the matte paint glossy)
  m = markShared(ex ? new THREE.MeshPhysicalMaterial({ ...opts, clearcoat: 0.18, clearcoatRoughness: 0.55 }) : new THREE.MeshStandardMaterial(opts));
  if (hi) weatherPaint(m, finish === 'armour' ? 0.3 : 0.38);
  paintCache.set(key, m);
  return m;
}

export interface MechMats {
  /** Structural frame and inner skeleton: dark, oily steel. */
  frame: THREE.MeshStandardMaterial;
  /** Machined joint housings, bearings and hubs. */
  gunmetal: THREE.MeshStandardMaterial;
  /** Bare, brushed steel: actuator sleeves, exposed plate edges, brackets. */
  steel: THREE.MeshStandardMaterial;
  /** Polished hydraulic rods. */
  chrome: THREE.MeshStandardMaterial;
  /** Hoses, cable jackets, soles. */
  rubber: THREE.MeshStandardMaterial;
  /** Near-black recesses: vents, sockets, slots. */
  void: THREE.MeshStandardMaterial;
  /** Sensor and canopy glass. */
  glass: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  /** Fasteners. */
  bolt: THREE.MeshStandardMaterial;
}

const _mm: { x: MechMats | null; u: MechMats | null; n: MechMats | null } = { x: null, u: null, n: null };
export function mechMats(): MechMats {
  const hi = isUltra();
  const ex = hi && isExtra();
  const hit = ex ? _mm.x : hi ? _mm.u : _mm.n;
  if (hit) return hit;
  const P = paintSet();
  const brushed = brushedTexture();
  const m: MechMats = {
    frame: markShared(new THREE.MeshStandardMaterial({ color: '#2b2e31', metalness: 0.78, roughness: 0.58, roughnessMap: P.rough })),
    gunmetal: markShared(new THREE.MeshStandardMaterial({ color: '#43474b', metalness: 0.9, roughness: 0.42, roughnessMap: brushed })),
    steel: markShared(new THREE.MeshStandardMaterial({ color: '#8d9297', metalness: 1.0, roughness: 0.36, roughnessMap: brushed })),
    chrome: markShared(new THREE.MeshStandardMaterial({ color: '#c4c8cc', metalness: 1.0, roughness: 0.16 })),
    rubber: markShared(new THREE.MeshStandardMaterial({ color: '#161718', metalness: 0.05, roughness: 0.88 })),
    void: null as unknown as THREE.MeshStandardMaterial,
    glass: markShared(new THREE.MeshStandardMaterial({ color: '#0b1014', metalness: 0.6, roughness: 0.06 })),
    hazard: markShared(new THREE.MeshStandardMaterial({ map: wornHazard(), metalness: 0.25, roughness: 0.66 })),
    bolt: null as unknown as THREE.MeshStandardMaterial,
  };
  m.void = m.rubber; // recesses and hoses are both near-black matte: one draw call per bone
  m.bolt = m.gunmetal; // fasteners share the machined finish (and its draw call)
  if (hi) for (const k of ['frame', 'gunmetal', 'steel'] as const) weatherPaint(m[k], 0.25);
  if (ex) _mm.x = m; else if (hi) _mm.u = m; else _mm.n = m;
  return m;
}
