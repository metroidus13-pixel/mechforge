import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cachedGeo } from '../engine/materials';
import { isExtra, isUltra } from '../engine/gfxTier';

// Procedural geometry primitives used to build mechanical forms.

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Medium and up: rounder cylinders and spheres (6-sided shapes such as hex prisms are kept). */
function hiSeg(seg: number): number { return isUltra() && seg >= 8 ? Math.min(isExtra() ? 64 : 48, Math.round(seg * (isExtra() ? 2.25 : 1.75))) : seg; }

export function rbox(w: number, h: number, d: number, radius = 0.06): THREE.BufferGeometry {
  // bigger blocks get a bigger edge roll (2026-12-13, mete: "less blocky"): at least 11% of the smallest side,
  // up to 13 cm, so a 1 m housing no longer has a 5 cm knife edge
  const rr = Math.min(Math.max(radius, Math.min(0.13, Math.min(w, h, d) * 0.11)), w / 2.2, h / 2.2, d / 2.2);
  // slats, trims and lugs: a bevel this small cannot be seen, so a plain box (12 triangles, not ~300)
  if (radius <= 0.02 || Math.min(w, h, d) <= 0.05) return cachedGeo(`box:${r3(w)}:${r3(h)}:${r3(d)}`, () => worldUV(new THREE.BoxGeometry(w, h, d)));
  // Ultra: smoother bevels and world-scaled panel UVs; otherwise the original lighter box
  if (isUltra()) return cachedGeo(`rboxU:${r3(w)}:${r3(h)}:${r3(d)}:${r3(rr)}`, () => worldUV(new RoundedBoxGeometry(w, h, d, 4, Math.max(rr, Math.min(0.045, w / 4, h / 4, d / 4)))));
  return cachedGeo(`rbox:${r3(w)}:${r3(h)}:${r3(d)}:${r3(rr)}`, () => new RoundedBoxGeometry(w, h, d, 2, rr));
}

/**
 * Box-projected UVs at world scale (same density as plate()), so armour panel textures keep
 * the same size on every part instead of stretching one tile over each face.
 */
export function worldUV(g: THREE.BufferGeometry, k = 0.35): THREE.BufferGeometry {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
    uv[i * 2] = u * k + 0.5;
    uv[i * 2 + 1] = v * k + 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/**
 * Chamfered armour plate: an octagonal profile in X/Y extruded along Z, with a small bevel.
 * `taper` shrinks the top edge (0..0.5) to make sloped plates.
 */
export function plate(w: number, h: number, d: number, chamfer = 0.15, taper = 0): THREE.BufferGeometry {
  return cachedGeo(`plateR${isUltra() ? 'U' : ''}:${r3(w)}:${r3(h)}:${r3(d)}:${r3(chamfer)}:${r3(taper)}`, () => {
    const c = Math.min(chamfer, w / 3, h / 3);
    const hw = w / 2, hh = h / 2, tw = hw * (1 - taper);
    // Rounded corners (2026-12-13, mete: "less blocky"): each chamfer became a curve, so plates read as
    // pressed armour instead of cut octagons. The top corners follow the taper.
    const s = new THREE.Shape();
    s.moveTo(-hw + c, -hh);
    s.lineTo(hw - c, -hh);
    s.quadraticCurveTo(hw, -hh, hw, -hh + c);
    s.lineTo(tw, hh - c);
    s.quadraticCurveTo(tw, hh, tw - c, hh);
    s.lineTo(-tw + c, hh);
    s.quadraticCurveTo(-tw, hh, -tw, hh - c);
    s.lineTo(-hw, -hh + c);
    s.quadraticCurveTo(-hw, -hh, -hw + c, -hh);
    const hi = isUltra();
    // a rounder edge roll: a deeper bevel in more steps, shaded smooth below
    const bev = hi ? Math.min(0.06, d / 3) : Math.min(0.06, d / 3);
    let g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, d - bev * 2), bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.85, bevelSegments: hi ? 3 : 1, curveSegments: hi ? 5 : 3 });
    g.translate(0, 0, -(d - bev * 2) / 2);
    if (hi) {
      // Medium and up: sculpted armour. Subdivide the plate, then bow it into a shallow shell (highest in the
      // middle, flatter towards the top edge).
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      const tess = new TessellateModifier(Math.max(0.2, Math.min(w, h) / 5), 4).modify(g); // extrusions are already non-indexed
      g.dispose();
      const tp = tess.attributes.position as THREE.BufferAttribute;
      const bulge = Math.min(w, h) * 0.055;
      for (let i = 0; i < tp.count; i++) {
        const nx = THREE.MathUtils.clamp(tp.getX(i) / hw, -1, 1), ny = THREE.MathUtils.clamp(tp.getY(i) / hh, -1, 1);
        tp.setZ(i, tp.getZ(i) + bulge * (1 - nx * nx) * (1 - 0.55 * ny * ny));
      }
      tess.deleteAttribute('normal');
      g = tess;
    } else {
      g.deleteAttribute('normal');
    }
    // smooth across the rounded corners and the edge roll; only the sharp back edge stays creased
    g = toCreasedNormals(g, Math.PI / 3.2);
    // Planar UVs scaled to world size so panel textures stay consistent.
    const pos = g.attributes.position as THREE.BufferAttribute;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = (pos.getX(i) + pos.getZ(i) * 0.7) * 0.35;
      uv[i * 2 + 1] = (pos.getY(i) + pos.getZ(i) * 0.3) * 0.35;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.userData.plate = { w, h, d, chamfer: c, taper, bulge: hi ? Math.min(w, h) * 0.055 : 0 };
    return g;
  });
}

/** Cylinder aligned to Z axis (barrels, pistons). */
export function zcyl(rt: number, rb: number, len: number, seg = 16): THREE.BufferGeometry {
  seg = hiSeg(seg);
  return cachedGeo(`zcyl:${r3(rt)}:${r3(rb)}:${r3(len)}:${seg}`, () => {
    const g = new THREE.CylinderGeometry(rt, rb, len, seg);
    g.rotateX(Math.PI / 2);
    return g;
  });
}

/** Cylinder aligned to X axis (joint axles). */
export function xcyl(r: number, len: number, seg = 16): THREE.BufferGeometry {
  seg = hiSeg(seg);
  return cachedGeo(`xcyl:${r3(r)}:${r3(len)}:${seg}`, () => {
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    g.rotateZ(Math.PI / 2);
    return g;
  });
}

export function ycyl(rt: number, rb: number, len: number, seg = 16): THREE.BufferGeometry {
  seg = hiSeg(seg);
  return cachedGeo(`ycyl:${r3(rt)}:${r3(rb)}:${r3(len)}:${seg}`, () => new THREE.CylinderGeometry(rt, rb, len, seg));
}

export function sphere(r: number, seg = 16): THREE.BufferGeometry {
  seg = hiSeg(seg);
  return cachedGeo(`sph:${r3(r)}:${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(8, seg / 2)));
}

export function torusZ(r: number, tube: number): THREE.BufferGeometry {
  const hi = isUltra();
  return cachedGeo(`torus${hi ? 'U' : ''}${isExtra() ? 'X' : ''}:${r3(r)}:${r3(tube)}`, () => new THREE.TorusGeometry(r, tube, hi ? 12 : 8, hi ? 36 : 20));
}

export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, cast = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

export function group(x = 0, y = 0, z = 0, name = ''): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.name = name;
  return g;
}

/** Flat-shaded copy: every face gets its own normal, for crisp faceted (geometric) parts. */
function faceted(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  return worldUV(n);
}

/** Triangular prism along Y (rBottom, rTop, height); a flat face looks forward (+Z). */
export function triY(rb: number, rt: number, h: number): THREE.BufferGeometry {
  return cachedGeo(`triY:${r3(rb)}:${r3(rt)}:${r3(h)}`, () => {
    const g = new THREE.CylinderGeometry(rt, rb, h, 3);
    g.rotateY(Math.PI);
    return faceted(g);
  });
}

/** Triangular prism along Z (rBack, rFront, length); a flat face looks up (+Y). */
export function triZ(rBack: number, rFront: number, len: number): THREE.BufferGeometry {
  return cachedGeo(`triZ:${r3(rBack)}:${r3(rFront)}:${r3(len)}`, () => {
    const g = new THREE.CylinderGeometry(rFront, rBack, len, 3);
    g.rotateY(Math.PI);
    g.rotateX(Math.PI / 2);
    return faceted(g);
  });
}

/** Square pyramid (4-sided cone) along Y, edges aligned with X/Z; negative h points it down. */
export function pyramid(w: number, h: number, d: number): THREE.BufferGeometry {
  return cachedGeo(`pyr:${r3(w)}:${r3(h)}:${r3(d)}`, () => {
    const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
    g.rotateY(Math.PI / 4);
    g.scale(w, Math.abs(h), d);
    if (h < 0) g.rotateX(Math.PI);
    return faceted(g);
  });
}

/** Stretched octahedron (diamond). */
export function diamond(w: number, h: number, d: number): THREE.BufferGeometry {
  return cachedGeo(`dia:${r3(w)}:${r3(h)}:${r3(d)}`, () => {
    const g = new THREE.OctahedronGeometry(1);
    g.scale(w / 2, h / 2, d / 2);
    return faceted(g);
  });
}

/** Triangle plate facing +Z, apex down (or up), extruded by d. */
export function triPlate(w: number, h: number, d: number, apexDown = true): THREE.BufferGeometry {
  return cachedGeo(`triP:${r3(w)}:${r3(h)}:${r3(d)}:${apexDown}`, () => {
    const s = new THREE.Shape();
    const y = apexDown ? 1 : -1;
    s.moveTo(-w / 2, (y * h) / 2); s.lineTo(w / 2, (y * h) / 2); s.lineTo(0, (-y * h) / 2); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1 });
    g.translate(0, 0, -d / 2);
    return faceted(g);
  });
}
