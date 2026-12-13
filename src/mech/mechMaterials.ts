import * as THREE from 'three';
import { isDetailed, isExtra, isUltra } from '../engine/gfxTier';
import { realImage, realTex } from '../engine/realTex';
import { canvasTexture, markShared, panelColor, panelNormal, panelRoughness, weatherPaint } from '../engine/materials';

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
const _paint: { u: PaintSet | null; n: PaintSet | null } = { u: null, n: null };

/** Colour multiplier, roughness and (Medium and up) a fine normal map for painted armour. */
function paintSet(): PaintSet {
  const hi = isUltra();
  const hit = hi ? _paint.u : _paint.n;
  if (hit) return hit;
  const S = hi ? 1024 : 512;
  const k = S / 512;
  const chips: [number, number, number][] = [];
  const scratches: [number, number, number, number][] = [];
  {
    const r = rng(9001);
    for (let i = 0; i < 70; i++) chips.push([r() * S, r() * S, (0.5 + r() * r() * 2.2) * k]);
    for (let i = 0; i < 90; i++) { const x = r() * S, y = r() * S, a = r() * Math.PI, l = (6 + r() * 34) * k; scratches.push([x, y, x + Math.cos(a) * l, y + Math.sin(a) * l * 0.35]); }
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
  }, false);
  let normal: THREE.Texture | null = null;
  if (hi) {
    // chips are shallow dents, scratches thin grooves, plus a whisper of orange-peel in the coat
    const c = document.createElement('canvas'); c.width = c.height = S;
    const h = c.getContext('2d')!;
    const r = rng(79);
    h.fillStyle = 'rgb(128,128,128)'; h.fillRect(0, 0, S, S);
    for (let i = 0; i < 16000; i++) { const v = 118 + r() * 20; h.fillStyle = `rgba(${v},${v},${v},0.5)`; h.fillRect(r() * S, r() * S, 2, 2); }
    for (const [x, y, rad] of chips) { h.fillStyle = 'rgb(96,96,96)'; h.beginPath(); h.arc(x, y, rad, 0, Math.PI * 2); h.fill(); }
    h.strokeStyle = 'rgb(100,100,100)'; h.lineWidth = 1.2;
    for (const [a, b, cc, d] of scratches) { h.beginPath(); h.moveTo(a, b); h.lineTo(cc, d); h.stroke(); }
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
  if (hi) _paint.u = set; else _paint.n = set;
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

/**
 * Ultra: the photographed painted-steel plate (scuffs, abrasion, seams) composited with the armour panel layout
 * (scribed seams, hatches, vent slots, rivets, stencils, grime streaks). The panel maps show at once; the photo
 * layer is blended in as soon as it has decoded.
 */
let _ultraSet: { col: THREE.CanvasTexture; rough: THREE.CanvasTexture; nor: THREE.CanvasTexture } | null = null;
function ultraArmourSet() {
  if (_ultraSet) return _ultraSet;
  const S = 1024;
  const mk = (src: THREE.Texture, srgb: boolean) => {
    const c = document.createElement('canvas'); c.width = c.height = S;
    c.getContext('2d')!.drawImage(src.image as CanvasImageSource, 0, 0, S, S);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return markShared(t);
  };
  const pc = panelColor(), pr = panelRoughness(), pn = panelNormal();
  const set = { col: mk(pc, pc.colorSpace === THREE.SRGBColorSpace), rough: mk(pr, false), nor: mk(pn, false) };
  _ultraSet = set;
  Promise.all([realImage('armour', 'col'), realImage('armour', 'rough'), realImage('armour', 'nor')]).then(([ic, ir, inr]) => {
    const gc = (set.col.image as HTMLCanvasElement).getContext('2d')!;
    gc.globalCompositeOperation = 'multiply'; gc.drawImage(ic, 0, 0, S, S); gc.globalCompositeOperation = 'source-over';
    const gr = (set.rough.image as HTMLCanvasElement).getContext('2d')!;
    gr.globalAlpha = 0.6; gr.drawImage(ir, 0, 0, S, S); gr.globalAlpha = 1;
    // normals: whiteout blend of the panel relief and the photographed surface
    const gn = (set.nor.image as HTMLCanvasElement).getContext('2d')!;
    const a = gn.getImageData(0, 0, S, S);
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = S;
    const gt = tmp.getContext('2d')!; gt.drawImage(inr, 0, 0, S, S);
    const b = gt.getImageData(0, 0, S, S).data, d = a.data;
    for (let i = 0; i < d.length; i += 4) {
      const ax = d[i] / 127.5 - 1, ay = d[i + 1] / 127.5 - 1, az = d[i + 2] / 127.5 - 1;
      const bx = (b[i] / 127.5 - 1) * 1.6, by = (b[i + 1] / 127.5 - 1) * 1.6, bz = b[i + 2] / 127.5 - 1;
      let x = ax + bx, y = ay + by, z = az * bz;
      const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
      d[i] = (x * 0.5 + 0.5) * 255; d[i + 1] = (y * 0.5 + 0.5) * 255; d[i + 2] = (z * 0.5 + 0.5) * 255;
    }
    gn.putImageData(a, 0, 0);
    set.col.needsUpdate = set.rough.needsUpdate = set.nor.needsUpdate = true;
  }).catch(() => { /* panel layout alone */ });
  return set;
}

const paintCache = new Map<string, THREE.MeshStandardMaterial>();
/**
 * Matte military paint for armour. 'armour' is the main coat, 'trim' the secondary colour on frames,
 * inner plates and accents (a touch more metallic and worn).
 */
export function armourPaint(color: string, finish: PaintFinish = 'armour'): THREE.MeshStandardMaterial {
  const hi = isUltra();
  const ex = hi && isExtra();
  const det = isDetailed();
  const key = `${color}|${finish}|${hi ? 'u' : ''}${ex ? 'x' : ''}${det ? 'd' : ''}`;
  let m = paintCache.get(key);
  if (m) return m;
  if (ex) {
    // Ultra: the full armour finish. Panel lines, inset hatches, vent slots, rivets, stencils, chipped edges and
    // grime streaks in the maps, a deep normal map, a thin lacquer coat and heavier wear on every edge.
    const metal = finish === 'armour' ? 0.3 : 0.45;
    const rough = finish === 'armour' ? 0.68 : 0.56;
    const U = ultraArmourSet();
    m = markShared(new THREE.MeshPhysicalMaterial({
      color, metalness: metal, roughness: rough, map: U.col, roughnessMap: U.rough,
      normalMap: U.nor, normalScale: new THREE.Vector2(1.1, 1.1),
      clearcoat: 0.12, clearcoatRoughness: 0.6,
    }));
    weatherPaint(m, finish === 'armour' ? 0.5 : 0.6);
    paintCache.set(key, m);
    return m;
  }
  const metal = finish === 'armour' ? 0.22 : 0.35;
  const rough = finish === 'armour' ? 0.72 : 0.62;
  if (det) {
    // Low, Medium and High: the photographed painted-steel plate (512 px on Low, 1024 px above)
    const sz = hi ? 1024 : 512;
    m = markShared(new THREE.MeshStandardMaterial({
      color, metalness: metal, roughness: rough, map: realTex('armour', 'col', sz), roughnessMap: realTex('armour', 'rough', sz),
      normalMap: realTex('armour', 'nor', sz), normalScale: new THREE.Vector2(hi ? 0.9 : 0.7, hi ? 0.9 : 0.7),
    }));
    if (hi) weatherPaint(m, finish === 'armour' ? 0.3 : 0.38);
    paintCache.set(key, m);
    return m;
  }
  const P = paintSet();
  m = markShared(new THREE.MeshStandardMaterial({
    color, metalness: metal, roughness: rough, map: P.color, roughnessMap: P.rough,
    ...(P.normal ? { normalMap: P.normal, normalScale: new THREE.Vector2(0.55, 0.55) } : {}),
  }));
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

const _mm = new Map<string, MechMats>();
export function mechMats(): MechMats {
  const hi = isUltra();
  const ex = hi && isExtra();
  const mk = ex ? 'x' : hi ? 'u' : isDetailed() ? 'd' : 'n';
  const hit = _mm.get(mk);
  if (hit) return hit;
  const P = paintSet();
  const brushed = brushedTexture();
  const m: MechMats = {
    frame: markShared(new THREE.MeshStandardMaterial({ color: '#2b2e31', metalness: 0.78, roughness: 0.58, roughnessMap: P.rough })),
    // Medium and up: machined and brushed metals are physical materials with anisotropic highlights (light
    // streaks along the machining direction), so bare steel reads clearly apart from painted armour
    gunmetal: markShared(hi
      ? new THREE.MeshPhysicalMaterial({ color: '#43474b', metalness: 0.92, roughness: 0.4, roughnessMap: brushed, anisotropy: 0.45, envMapIntensity: 1.2 })
      : new THREE.MeshStandardMaterial({ color: '#43474b', metalness: 0.9, roughness: 0.42, roughnessMap: brushed })),
    steel: markShared(hi
      ? new THREE.MeshPhysicalMaterial({ color: '#9aa0a6', metalness: 1.0, roughness: 0.3, roughnessMap: brushed, anisotropy: 0.75, envMapIntensity: 1.3 })
      : new THREE.MeshStandardMaterial({ color: '#8d9297', metalness: 1.0, roughness: 0.36, roughnessMap: brushed })),
    chrome: markShared(hi
      ? new THREE.MeshPhysicalMaterial({ color: '#d2d6da', metalness: 1.0, roughness: 0.1, anisotropy: 0.3, envMapIntensity: 1.5 })
      : new THREE.MeshStandardMaterial({ color: '#c4c8cc', metalness: 1.0, roughness: 0.16 })),
    // rubber and recesses: dull, faintly grained, hardly reflective
    rubber: markShared(new THREE.MeshStandardMaterial({ color: '#17181a', metalness: 0.02, roughness: 0.9, envMapIntensity: 0.35,
      ...(isDetailed() ? { normalMap: realTex('concrete', 'nor', 1024), normalScale: new THREE.Vector2(0.35, 0.35) } : {}) })),
    void: null as unknown as THREE.MeshStandardMaterial,
    // sensor glass: a hard clear coat over a dark tinted lens
    glass: markShared(hi
      ? new THREE.MeshPhysicalMaterial({ color: '#0b1014', metalness: 0.2, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.4 })
      : new THREE.MeshStandardMaterial({ color: '#0b1014', metalness: 0.6, roughness: 0.06 })),
    hazard: markShared(new THREE.MeshStandardMaterial({ map: wornHazard(), metalness: 0.25, roughness: 0.66 })),
    bolt: null as unknown as THREE.MeshStandardMaterial,
  };
  m.void = m.rubber; // recesses and hoses are both near-black matte: one draw call per bone
  m.bolt = m.gunmetal; // fasteners share the machined finish (and its draw call)
  if (isDetailed() && !ex) {
    m.frame.normalMap = realTex('armour', 'nor', hi ? 1024 : 512); m.frame.normalScale.set(0.8, 0.8);
    m.frame.roughnessMap = realTex('armour', 'rough', hi ? 1024 : 512);
  }
  if (ex) {
    // Ultra: the structure is textured too: plated, riveted frames and machined housings with a surface normal
    m.frame.normalMap = panelNormal(); m.frame.normalScale.set(0.8, 0.8); m.frame.roughnessMap = panelRoughness();
  }
  if (hi) for (const k of ['frame', 'gunmetal', 'steel'] as const) weatherPaint(m[k], ex ? 0.4 : 0.25);
  _mm.set(mk, m);
  return m;
}
