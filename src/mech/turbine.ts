import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cachedGeo } from '../engine/materials';
import { isDetailed, isExtra, isUltra } from '../engine/gfxTier';

/*
 * Rotating machinery for engines and reactor cores: twisted, swept and cambered blades with real
 * thickness, lathe-turned spinners, hubs and duct lips, stator vane rings, finger guards, centrifugal
 * impellers and segmented containment rings.
 * Every part is one cached BufferGeometry, so a rotor with all its blades is a single mesh (one draw call).
 * Axial parts spin about +Z, impellers and rings about +Y. Detail scales with the graphics tier.
 */

const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** Detail level: 0 Performance, 1 Low, 2 Medium and High, 3 Ultra. */
const q = () => (isExtra() ? 3 : isUltra() ? 2 : isDetailed() ? 1 : 0);
const tierKey = () => `q${q()}`;

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => {
    if (!g.index) return g;
    const n = g.toNonIndexed();
    g.dispose();
    return n;
  });
  for (const g of flat) {
    // every part needs the same attribute set for the merge
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  const m = mergeGeometries(flat, false)!;
  flat.forEach((g) => g.dispose());
  m.computeBoundingSphere();
  return m;
}

export interface BladeSpec {
  blades: number;
  /** blade root and tip radius */
  rIn: number;
  rOut: number;
  /** chord at the root; the tip is `taper` times as long */
  chord: number;
  taper?: number;
  thick: number;
  /** blade pitch (rad) at root and tip: 0 = flat in the disc, PI/2 = edge-on (axial) */
  pitchRoot: number;
  pitchTip: number;
  /** tangential lean of the tip (m), sweeping the blade back against the spin */
  sweep?: number;
  /** airfoil camber as a fraction of chord */
  camber?: number;
  /** cap on the detail level, for dense compressor stages */
  maxLevel?: number;
}

/** One blade: a cambered airfoil section extruded root to tip, then twisted, tapered and swept. Radial axis = +Y, spin axis = Z. */
function bladeGeometry(b: BladeSpec): THREE.BufferGeometry {
  const lvl = Math.min(q(), b.maxLevel ?? 3);
  const c = b.chord, t = b.thick, cam = (b.camber ?? 0.08) * c;
  const sh = new THREE.Shape();
  // section in (x = chord, y = thickness): blunt leading edge (-x), thin trailing edge (+x), curved mean line
  sh.moveTo(-c / 2, 0);
  sh.bezierCurveTo(-c / 2, t * 0.9 + cam, c * 0.1, t * 0.8 + cam * 1.6, c / 2, cam * 0.4);
  sh.bezierCurveTo(c * 0.1, cam * 1.4 - t * 0.15, -c / 2, cam - t * 0.5, -c / 2, 0);
  const L = b.rOut - b.rIn;
  const g0 = new THREE.ExtrudeGeometry(sh, { depth: L, steps: [1, 2, 4, 5][lvl], curveSegments: [2, 3, 4, 5][lvl], bevelEnabled: false });
  const p = g0.attributes.position as THREE.BufferAttribute;
  const taper = b.taper ?? 0.7, sweep = b.sweep ?? 0;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i);
    const z = p.getZ(i), u = z / L;
    x *= 1 - (1 - taper) * u;
    y *= 1 - 0.45 * u; // thinner towards the tip
    const a = b.pitchRoot + (b.pitchTip - b.pitchRoot) * u;
    const ca = Math.cos(a), sa = Math.sin(a);
    const xr = x * ca - y * sa, yr = x * sa + y * ca;
    // radial out along +Y, chord tangential (X), pitch turns it into the axial direction (Z).
    // (x, y, z) -> (x, z, -y) is a proper rotation, so the triangle winding (and front faces) survive.
    p.setXYZ(i, xr + sweep * u * u, b.rIn + z, -yr);
  }
  g0.deleteAttribute('normal');
  // smooth over the airfoil's curved faces, hard at the leading/trailing edges and the tip cap
  const g = lvl >= 1 ? toCreasedNormals(g0, Math.PI / 3.2) : (g0.computeVertexNormals(), g0);
  if (g !== g0) g0.dispose();
  return g;
}

/** All blades of a rotor in one geometry, spinning about +Z. */
export function bladedRotor(b: BladeSpec): THREE.BufferGeometry {
  const key = `rotor:${Math.min(q(), b.maxLevel ?? 3)}:${b.blades}:${r3(b.rIn)}:${r3(b.rOut)}:${r3(b.chord)}:${r3(b.taper ?? 0.7)}:${r3(b.thick)}:${r3(b.pitchRoot)}:${r3(b.pitchTip)}:${r3(b.sweep ?? 0)}:${r3(b.camber ?? 0.08)}`;
  return cachedGeo(key, () => {
    const one = bladeGeometry(b);
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < b.blades; i++) parts.push(one.clone().rotateZ((i / b.blades) * Math.PI * 2));
    one.dispose();
    return mergeAll(parts);
  });
}

/**
 * Lathe-turned solid: profile points [radius, height] revolved about +Y (or +Z). Corners sharper than
 * ~35 degrees get a duplicated point, so machined edges stay crisp instead of smearing the shading.
 * A profile that runs upward on its outer side faces outward.
 */
export function lathe(key: string, pts: [number, number][], opts: { axis?: 'y' | 'z'; seg?: number; phiStart?: number; phiLength?: number } = {}): THREE.BufferGeometry {
  const axis = opts.axis ?? 'z';
  const s = Math.max(opts.seg ?? 0, [12, 18, 24, 32][q()]);
  return cachedGeo(`lathe:${tierKey()}:${axis}:${s}:${r3(opts.phiStart ?? 0)}:${r3(opts.phiLength ?? Math.PI * 2)}:${key}`, () => {
    const v = pts.map(([r, h]) => new THREE.Vector2(Math.max(0.0005, r), h));
    const out: THREE.Vector2[] = [v[0]];
    for (let i = 1; i < v.length; i++) {
      if (i < v.length - 1) {
        const a = v[i].clone().sub(v[i - 1]).normalize(), b = v[i + 1].clone().sub(v[i]).normalize();
        if (a.dot(b) < 0.82) out.push(v[i].clone()); // crease
      }
      out.push(v[i]);
    }
    const g = new THREE.LatheGeometry(out, Math.round(s * (opts.phiLength ?? Math.PI * 2) / (Math.PI * 2)) || 1, opts.phiStart ?? 0, opts.phiLength ?? Math.PI * 2);
    if (axis === 'z') g.rotateX(Math.PI / 2); // lathe axis +Y -> +Z (a proper rotation: winding preserved)
    return g;
  });
}

/** Ogive spinner cone on a rotor nose: base disc at z = 0, tip at z = len. */
export function spinner(r: number, len: number): THREE.BufferGeometry {
  const pts: [number, number][] = [[0, 0], [r, 0]];
  const n = 9;
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    pts.push([r * Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.12 * u), len * u]);
  }
  return lathe(`spin:${r3(r)}:${r3(len)}`, pts);
}

/** Hub drum the blades sit in: a short cylinder with chamfered rims, centred on z = 0. */
export function hub(r: number, len: number): THREE.BufferGeometry {
  const c = Math.min(len * 0.2, r * 0.15);
  return lathe(`hub:${r3(r)}:${r3(len)}`, [[0, -len / 2], [r - c, -len / 2], [r, -len / 2 + c], [r, len / 2 - c], [r - c, len / 2], [0, len / 2]]);
}

/** Duct with a rounded intake lip at z = 0, inner radius rIn, wall out to rOut, running back to z = -depth. */
export function ductLip(rIn: number, rOut: number, depth: number): THREE.BufferGeometry {
  const w = rOut - rIn;
  const pts: [number, number][] = [[rOut, -depth]];
  const n = [4, 6, 8, 10][q()];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI;
    pts.push([rIn + w / 2 + (Math.cos(a) * w) / 2, Math.sin(a) * w * 0.5]);
  }
  pts.push([rIn, -depth]);
  return lathe(`duct:${r3(rIn)}:${r3(rOut)}:${r3(depth)}`, pts, { seg: 24 });
}

/** Thick cylindrical wall ring (r0..r1, height h, centred), optionally with a gap; axis +Y. */
export function wallRing(r0: number, r1: number, h: number, phiStart = 0, phiLength = Math.PI * 2): THREE.BufferGeometry {
  return lathe(`wall:${r3(r0)}:${r3(r1)}:${r3(h)}`, [[r0, -h / 2], [r1, -h / 2], [r1, h / 2], [r0, h / 2], [r0, -h / 2]], { axis: 'y', seg: 24, phiStart, phiLength });
}

/** Fixed stator vanes between a hub and a duct, leaned against the rotor's swirl. Axis Z. */
export function statorRing(n: number, rIn: number, rOut: number, chord: number, lean = 0.35, thick = 0.12): THREE.BufferGeometry {
  return cachedGeo(`stator:${tierKey()}:${n}:${r3(rIn)}:${r3(rOut)}:${r3(chord)}:${r3(lean)}:${r3(thick)}`, () => {
    const vane = new THREE.BoxGeometry(chord * thick, rOut - rIn, chord);
    vane.translate(0, (rIn + rOut) / 2, 0);
    vane.rotateY(lean);
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < n; i++) parts.push(vane.clone().rotateZ((i / n) * Math.PI * 2));
    vane.dispose();
    return mergeAll(parts);
  });
}

/** Finger guard over a fan face: concentric wire rings and radial spokes in the XY plane. */
export function fingerGuard(r: number, rings: number, spokes: number, wire: number): THREE.BufferGeometry {
  return cachedGeo(`guard:${tierKey()}:${r3(r)}:${rings}:${spokes}:${r3(wire)}`, () => {
    const lvl = q();
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 1; i <= rings; i++) parts.push(new THREE.TorusGeometry(r * (i / rings), wire, [3, 4, 5, 6][lvl], [16, 24, 36, 48][lvl]));
    for (let i = 0; i < spokes; i++) {
      const s = new THREE.CylinderGeometry(wire * 0.9, wire * 0.9, r * 0.92, [3, 4, 5, 6][lvl], 1, true);
      s.translate(0, r * 0.54, 0);
      s.rotateZ((i / spokes) * Math.PI * 2);
      parts.push(s);
    }
    return mergeAll(parts);
  });
}

/**
 * Centrifugal impeller: backward-curved vanes standing on a back plate around an inducer eye,
 * spinning about +Y. r0..r1 radial extent, h vane height at the eye (lower at the rim).
 * A positive rotation.y turns it with the vane tips trailing, as a real blower does.
 */
export function impeller(n: number, r0: number, r1: number, h: number, thick: number): THREE.BufferGeometry {
  return cachedGeo(`imp:${tierKey()}:${n}:${r3(r0)}:${r3(r1)}:${r3(h)}:${r3(thick)}`, () => {
    const lvl = q();
    const parts: THREE.BufferGeometry[] = [];
    const sh = new THREE.Shape();
    const steps = [3, 4, 7, 9][lvl];
    const curve = (u: number, off: number): [number, number] => {
      const r = r0 + (r1 - r0) * u, a = -0.95 * u * u; // backward curve
      return [Math.cos(a) * r - Math.sin(a) * off, Math.sin(a) * r + Math.cos(a) * off];
    };
    sh.moveTo(...curve(0, -thick / 2));
    for (let i = 1; i <= steps; i++) sh.lineTo(...curve(i / steps, (-thick / 2) * (1 - (0.4 * i) / steps)));
    for (let i = steps; i >= 0; i--) sh.lineTo(...curve(i / steps, (thick / 2) * (1 - (0.4 * i) / steps)));
    const vane = new THREE.ExtrudeGeometry(sh, { depth: h, steps: 1, bevelEnabled: false, curveSegments: 1 });
    vane.rotateX(-Math.PI / 2); // extrude axis Z -> +Y, shape plane XY -> XZ
    // vanes get lower towards the rim (the shroud line of a real impeller)
    const p = vane.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = (Math.hypot(p.getX(i), p.getZ(i)) - r0) / (r1 - r0);
      p.setY(i, p.getY(i) * (1 - 0.5 * Math.max(0, Math.min(1, u))));
    }
    vane.computeVertexNormals();
    for (let i = 0; i < n; i++) parts.push(vane.clone().rotateY((i / n) * Math.PI * 2));
    vane.dispose();
    const seg = [12, 18, 28, 36][lvl];
    const plateG = new THREE.CylinderGeometry(r1 * 1.03, r1 * 1.06, thick * 1.2, seg);
    plateG.translate(0, -thick * 0.6, 0);
    parts.push(plateG);
    // inducer eye: a short hub with a rounded nose
    const eye = new THREE.CylinderGeometry(r0 * 0.75, r0 * 0.95, h * 1.05, Math.max(8, seg / 2));
    eye.translate(0, h * 0.52, 0);
    parts.push(eye);
    const nose = new THREE.SphereGeometry(r0 * 0.75, Math.max(8, seg / 2), 6, 0, Math.PI * 2, 0, Math.PI / 2);
    nose.scale(1, 0.5, 1).translate(0, h * 1.05, 0);
    parts.push(nose);
    return mergeAll(parts);
  });
}

/**
 * Segmented magnetic containment ring for a reactor core: a heavy band with coil blocks and
 * bolted clamps around it, spinning about +Y.
 */
export function containmentRing(r: number, h: number, blocks: number): THREE.BufferGeometry {
  return cachedGeo(`cring:${tierKey()}:${r3(r)}:${r3(h)}:${blocks}`, () => {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(wallRing(r * 0.88, r, h * 0.55).clone()); // closed band (the cached lathe is shared: merge a copy)
    for (let i = 0; i < blocks; i++) {
      const a = (i / blocks) * Math.PI * 2;
      const blk = new THREE.BoxGeometry(((r * Math.PI * 2) / blocks) * 0.62, h, r * 0.16);
      blk.translate(0, 0, r * 1.02);
      blk.rotateY(a);
      parts.push(blk);
    }
    return mergeAll(parts);
  });
}

/** Tapered blade ring for compact axial compressor stages (many short blades on a drum). */
export function compressorStage(n: number, rIn: number, rOut: number, chord: number, pitch: number): THREE.BufferGeometry {
  return bladedRotor({ blades: n, rIn, rOut, chord, thick: chord * 0.14, pitchRoot: pitch * 0.85, pitchTip: pitch * 1.12, taper: 0.85, camber: 0.07, maxLevel: 1 });
}

/** Annulus facing +Z for the translucent motion-blur disc of a fast rotor. */
export function blurDisc(rIn: number, rOut: number): THREE.BufferGeometry {
  return cachedGeo(`blur:${r3(rIn)}:${r3(rOut)}`, () => new THREE.RingGeometry(rIn, rOut, 40, 1));
}

let blurTex: THREE.Texture | null = null;
/** Radial alpha ramp for blur discs: faint at the hub, densest near the tips, soft at the rim. */
export function blurAlpha(): THREE.Texture {
  if (blurTex) return blurTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, '#000');
  gr.addColorStop(0.3, '#333');
  gr.addColorStop(0.78, '#bbb');
  gr.addColorStop(0.9, '#fff');
  gr.addColorStop(1, '#000');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  blurTex = new THREE.CanvasTexture(c);
  blurTex.userData.shared = true;
  return blurTex;
}

const litCache = new Map<string, THREE.MeshStandardMaterial>();
/**
 * Machined metal lit from within by a glowing core: a faint emissive in the core's colour stands in for
 * the light the core throws on blades and coils deep inside a housing (no real light needed).
 */
export function coreLitMetal(color: string, glow: string, strength: number, roughness = 0.38): THREE.MeshStandardMaterial {
  const key = `${color}|${glow}|${strength}|${roughness}`;
  let m = litCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness, emissive: glow, emissiveIntensity: strength });
    m.userData.shared = true;
    litCache.set(key, m);
  }
  return m;
}
