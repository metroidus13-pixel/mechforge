import * as THREE from 'three';
import { isUltra } from './gfxTier';

// Shared materials and procedural textures. Cached resources are flagged `shared`
// so per-battle disposal does not destroy them.

function markShared<T extends { userData: Record<string, unknown> }>(o: T): T {
  o.userData.shared = true;
  return o;
}

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return markShared(t);
}

/* ───────── armour panel texture set ─────────
 * One procedural panel layout (seams, rivets, hatches, vent slots, chipped edges) rendered into
 * matching colour-wear, roughness and normal maps, so every painted part reads as plated armour. */

interface PanelSet { color: THREE.Texture; rough: THREE.Texture; normal: THREE.Texture }
let _panels: PanelSet | null = null;

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function panelSet(): PanelSet {
  if (_panels) return _panels;
  const S = 1024;
  const rand = rng(1337);
  // layout: recursive splits of the tile into armour panels
  const rects: [number, number, number, number][] = [];
  const split = (x: number, y: number, w: number, h: number, depth: number) => {
    if (depth > 3 || (depth > 1 && rand() < 0.3) || w < 120 || h < 120) { rects.push([x, y, w, h]); return; }
    if (w > h ? rand() < 0.8 : rand() < 0.2) {
      const c = Math.round(w * (0.3 + rand() * 0.4));
      split(x, y, c, h, depth + 1); split(x + c, y, w - c, h, depth + 1);
    } else {
      const c = Math.round(h * (0.3 + rand() * 0.4));
      split(x, y, w, c, depth + 1); split(x, y + c, w, h - c, depth + 1);
    }
  };
  split(0, 0, S, S, 0);

  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return [c, c.getContext('2d')!] as const; };
  const [, h] = mk(); // height
  const [cc, col] = mk(); // colour multiplier (white = paint as is)
  const [rc, ro] = mk(); // roughness
  h.fillStyle = 'rgb(128,128,128)'; h.fillRect(0, 0, S, S);
  col.fillStyle = '#ffffff'; col.fillRect(0, 0, S, S);
  ro.fillStyle = 'rgb(118,118,118)'; ro.fillRect(0, 0, S, S);

  // fine paint grain and grime
  for (let i = 0; i < 6000; i++) {
    const v = 110 + rand() * 40;
    ro.fillStyle = `rgba(${v},${v},${v},0.25)`;
    ro.fillRect(rand() * S, rand() * S, 2 + rand() * 6, 1 + rand() * 3);
  }
  for (let i = 0; i < 700; i++) {
    const v = 205 + rand() * 50;
    col.fillStyle = `rgba(${v},${v * 0.98},${v * 0.94},0.3)`;
    col.beginPath(); col.arc(rand() * S, rand() * S, 2 + rand() * 14, 0, Math.PI * 2); col.fill();
  }

  for (const [x, y, w, hh] of rects) {
    // raised plate with a soft bevel, slightly different height per panel
    const lift = 140 + Math.floor(rand() * 30);
    h.fillStyle = `rgb(${lift},${lift},${lift})`;
    h.fillRect(x + 5, y + 5, w - 10, hh - 10);
    h.fillStyle = `rgb(${lift + 8},${lift + 8},${lift + 8})`;
    h.fillRect(x + 9, y + 9, w - 18, hh - 18);
    // seam grooves: dark in colour, rougher
    col.strokeStyle = 'rgba(40,40,40,0.55)'; col.lineWidth = 3; col.strokeRect(x + 2, y + 2, w - 4, hh - 4);
    ro.strokeStyle = 'rgba(200,200,200,0.8)'; ro.lineWidth = 4; ro.strokeRect(x + 2, y + 2, w - 4, hh - 4);
    // worn, shinier edges just inside the seam
    col.strokeStyle = 'rgba(255,250,240,0.28)'; col.lineWidth = 2; col.strokeRect(x + 7, y + 7, w - 14, hh - 14);
    ro.strokeStyle = 'rgba(60,60,60,0.5)'; ro.lineWidth = 2; ro.strokeRect(x + 7, y + 7, w - 14, hh - 14);
    // rivets in the corners
    for (const [rx, ry] of [[x + 16, y + 16], [x + w - 16, y + 16], [x + 16, y + hh - 16], [x + w - 16, y + hh - 16]]) {
      const g = h.createRadialGradient(rx, ry, 0, rx, ry, 6);
      g.addColorStop(0, 'rgb(230,230,230)'); g.addColorStop(1, `rgb(${lift + 8},${lift + 8},${lift + 8})`);
      h.fillStyle = g; h.beginPath(); h.arc(rx, ry, 6, 0, Math.PI * 2); h.fill();
      col.fillStyle = 'rgba(70,70,70,0.35)'; col.beginPath(); col.arc(rx + 1, ry + 1, 5, 0, Math.PI * 2); col.fill();
    }
    const roll = rand();
    if (roll < 0.22 && w > 160 && hh > 90) {
      // vent slots
      const n = 4 + Math.floor(rand() * 4), vw = Math.min(w * 0.5, 160), vx = x + (w - vw) / 2, vy = y + hh * 0.35;
      for (let i = 0; i < n; i++) {
        h.fillStyle = 'rgb(60,60,60)'; h.fillRect(vx, vy + i * 12, vw, 6);
        col.fillStyle = 'rgba(25,25,25,0.7)'; col.fillRect(vx, vy + i * 12, vw, 6);
      }
    } else if (roll < 0.42 && w > 140 && hh > 140) {
      // inset access hatch with handle
      const hw = w * 0.42, hh2 = hh * 0.36, hx = x + w * 0.29, hy = y + hh * 0.32;
      h.fillStyle = `rgb(${lift - 22},${lift - 22},${lift - 22})`; h.fillRect(hx, hy, hw, hh2);
      h.fillStyle = `rgb(${lift - 10},${lift - 10},${lift - 10})`; h.fillRect(hx + 4, hy + 4, hw - 8, hh2 - 8);
      h.fillStyle = 'rgb(200,200,200)'; h.fillRect(hx + hw * 0.35, hy + hh2 * 0.45, hw * 0.3, 6);
      col.strokeStyle = 'rgba(40,40,40,0.4)'; col.lineWidth = 2; col.strokeRect(hx, hy, hw, hh2);
    } else if (roll < 0.55) {
      // stencil/warning block
      col.fillStyle = 'rgba(30,30,30,0.32)'; col.fillRect(x + 22, y + hh - 34, 40 + rand() * 50, 6);
      col.fillRect(x + 22, y + hh - 24, 20 + rand() * 30, 4);
    }
    // chipped paint near a random edge: darker and shinier (bare metal)
    for (let i = 0; i < 5; i++) {
      const ex = rand() < 0.5 ? x + 8 + rand() * (w - 16) : (rand() < 0.5 ? x + 8 : x + w - 8);
      const ey = ex === x + 8 || ex === x + w - 8 ? y + 8 + rand() * (hh - 16) : (rand() < 0.5 ? y + 8 : y + hh - 8);
      const r = 2 + rand() * 6;
      col.fillStyle = 'rgba(120,118,112,0.55)'; col.beginPath(); col.arc(ex, ey, r, 0, Math.PI * 2); col.fill();
      ro.fillStyle = 'rgba(50,50,50,0.7)'; ro.beginPath(); ro.arc(ex, ey, r, 0, Math.PI * 2); ro.fill();
    }
  }
  // grime streaks running down from seams
  for (let i = 0; i < 90; i++) {
    const x = rand() * S, y = rand() * S, len = 30 + rand() * 120;
    const g = col.createLinearGradient(x, y, x, y + len);
    g.addColorStop(0, 'rgba(70,62,52,0.22)'); g.addColorStop(1, 'rgba(70,62,52,0)');
    col.fillStyle = g; col.fillRect(x, y, 2 + rand() * 4, len);
  }

  // height -> tangent-space normal map (Sobel)
  const hd = h.getImageData(0, 0, S, S).data;
  const [nc, n] = mk();
  const out = n.createImageData(S, S);
  const H = (x: number, y: number) => hd[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  const strength = 3.2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
    const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
    let nx = -dx * strength, ny = dy * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * S + x) * 4;
    out.data[i] = (nx * 0.5 + 0.5) * 255; out.data[i + 1] = (ny * 0.5 + 0.5) * 255; out.data[i + 2] = (nz * 0.5 + 0.5) * 255; out.data[i + 3] = 255;
  }
  n.putImageData(out, 0, 0);

  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return markShared(t);
  };
  _panels = { color: tex(cc, true), rough: tex(rc, false), normal: tex(nc, false) };
  return _panels;
}

let _legacyRough: THREE.Texture | null = null;
/** Roughness map with panel seams, scratches and grime for painted armour. */
function legacyRoughness(): THREE.Texture {
  if (_legacyRough) return _legacyRough;
  _legacyRough = canvasTexture(512, (g, s) => {
    g.fillStyle = 'rgb(120,120,120)';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      const v = 100 + Math.random() * 60;
      g.fillStyle = `rgba(${v},${v},${v},0.25)`;
      g.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 6, 1 + Math.random() * 3);
    }
    // panel seams
    g.strokeStyle = 'rgba(230,230,230,0.9)';
    g.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const p = Math.floor(Math.random() * s);
      g.beginPath();
      if (i % 2) { g.moveTo(p, 0); g.lineTo(p, s); } else { g.moveTo(0, p); g.lineTo(s, p); }
      g.stroke();
    }
    // scratches (shinier)
    g.strokeStyle = 'rgba(40,40,40,0.5)';
    g.lineWidth = 1;
    for (let i = 0; i < 140; i++) {
      const x = Math.random() * s, y = Math.random() * s;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 30, y + (Math.random() - 0.5) * 8);
      g.stroke();
    }
  }, false);
  return _legacyRough;
}

let _legacyColor: THREE.Texture | null = null;
/** Subtle wear and seam darkening multiplied with paint colour. */
function legacyColor(): THREE.Texture {
  if (_legacyColor) return _legacyColor;
  _legacyColor = canvasTexture(512, (g, s) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      const v = 200 + Math.random() * 55;
      g.fillStyle = `rgba(${v},${v * 0.98},${v * 0.95},0.35)`;
      g.beginPath();
      g.arc(Math.random() * s, Math.random() * s, 2 + Math.random() * 12, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(60,60,60,0.55)';
    g.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const p = Math.floor(Math.random() * s);
      g.beginPath();
      if (i % 2) { g.moveTo(p, 0); g.lineTo(p, s); } else { g.moveTo(0, p); g.lineTo(s, p); }
      g.stroke();
    }
    // hazard stencil blocks
    for (let i = 0; i < 6; i++) {
      g.fillStyle = 'rgba(30,30,30,0.35)';
      g.fillRect(Math.random() * s, Math.random() * s, 18 + Math.random() * 30, 4);
    }
  });
  return _legacyColor;
}

/** Roughness map with panel seams and scratches (detailed set on Ultra). */
export function panelRoughness(): THREE.Texture { return isUltra() ? panelSet().rough : legacyRoughness(); }
/** Wear and seam darkening multiplied with paint colour (detailed set on Ultra). */
export function panelColor(): THREE.Texture { return isUltra() ? panelSet().color : legacyColor(); }
/** Normal map with raised plates, recessed seams, rivets, hatches and vents. */
export function panelNormal(): THREE.Texture { return panelSet().normal; }

const paintCache = new Map<string, THREE.MeshStandardMaterial>();
export function paintMaterial(color: string, metalness = 0.55, roughness = 0.5): THREE.MeshStandardMaterial {
  const ultra = isUltra();
  const key = `${color}|${metalness}|${roughness}|${ultra ? 'u' : ''}`;
  let m = paintCache.get(key);
  if (!m) {
    m = markShared(ultra
      ? new THREE.MeshPhysicalMaterial({
        color, metalness, roughness, map: panelColor(), roughnessMap: panelRoughness(),
        normalMap: panelNormal(), normalScale: new THREE.Vector2(0.9, 0.9),
        // thin lacquer coat over the paint: crisp highlights on top of the worn metal
        clearcoat: 0.2, clearcoatRoughness: 0.5,
      })
      : new THREE.MeshStandardMaterial({ color, metalness, roughness, map: panelColor(), roughnessMap: panelRoughness() }));
    if (ultra) weatherPaint(m);
    paintCache.set(key, m);
  }
  return m;
}

/**
 * Medium and up: weathering on painted armour, computed in the shader so it follows every part's real shape.
 * - edge wear: where the surface normal bends sharply (bevels, plate rims), paint is chipped to bright bare metal;
 * - grime: dirt and soot creeping up from the feet, broken up by noise;
 * - streaks: faint vertical rain/oil streaks on side faces.
 */
export function weatherPaint(m: THREE.MeshStandardMaterial, edge = 0.55): void {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWxPos;\nvarying vec3 vWxNor;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 wp = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      wp = instanceMatrix * wp;
    #endif
    vWxPos = (modelMatrix * wp).xyz;
    vWxNor = normalize(mat3(modelMatrix) * objectNormal);
  }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWxPos;
varying vec3 vWxNor;
float wxHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wxNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wxHash(i), wxHash(i + vec3(1,0,0)), f.x), mix(wxHash(i + vec3(0,1,0)), wxHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wxHash(i + vec3(0,0,1)), wxHash(i + vec3(1,0,1)), f.x), mix(wxHash(i + vec3(0,1,1)), wxHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float wxEdge = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 wn = normalize(vWxNor);
    // tight edges only: a rolled plate edge (radius ~6 cm) should not read as bare metal all round
    float curv = clamp(length(fwidth(wn)) / max(length(fwidth(vWxPos)), 1e-4) * 0.025, 0.0, 1.0);
    float chip = smoothstep(0.35, 0.75, wxNoise(vWxPos * 9.0)) ;
    wxEdge = smoothstep(0.25, 0.7, curv) * (0.35 + 0.65 * chip);
    float n = wxNoise(vWxPos * 1.7) * 0.6 + wxNoise(vWxPos * 5.3) * 0.4;
    float grime = (1.0 - smoothstep(0.2, 2.6 + n * 1.6, vWxPos.y)) * 0.55;
    float streak = smoothstep(0.62, 0.9, wxNoise(vec3(vWxPos.x * 6.0, vWxPos.y * 0.35, vWxPos.z * 6.0))) * (1.0 - abs(wn.y)) * 0.22;
    diffuseColor.rgb *= 1.0 - grime * (0.6 + 0.4 * n) - streak;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.57), wxEdge * ${edge.toFixed(3)});
  }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.32, wxEdge * ${(edge * 1.45).toFixed(3)});`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor = mix(metalnessFactor, 0.95, wxEdge * ${(edge * 1.45).toFixed(3)});`);
  };
  m.customProgramCacheKey = () => `weatherPaint${edge}`;
}

const glowCache = new Map<string, THREE.MeshStandardMaterial>();
export function glowMaterial(color: string, intensity = 3): THREE.MeshStandardMaterial {
  const key = `${color}|${intensity}`;
  let m = glowCache.get(key);
  if (!m) {
    m = markShared(new THREE.MeshStandardMaterial({ color: '#111', emissive: color, emissiveIntensity: intensity, roughness: 0.3 }));
    glowCache.set(key, m);
  }
  return m;
}

type Mats = {
  darkMetal: THREE.MeshStandardMaterial;
  frame: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  barrel: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
};
const _matsByTier: { u: Mats | null; n: Mats | null } = { u: null, n: null };

function hazardTexture(): THREE.Texture {
  return canvasTexture(128, (g, s) => {
    g.fillStyle = '#d9a514';
    g.fillRect(0, 0, s, s);
    g.fillStyle = '#1a1a1a';
    for (let i = -s; i < s * 2; i += 32) {
      g.beginPath();
      g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 16 - s, s); g.lineTo(i - s, s);
      g.closePath();
      g.fill();
    }
  });
}

export function mats(): Mats {
  const ultra = isUltra();
  const cached = ultra ? _matsByTier.u : _matsByTier.n;
  if (cached) return cached;
  const m: Mats = {
    darkMetal: markShared(new THREE.MeshStandardMaterial(ultra
      ? { color: '#2a2d30', metalness: 0.85, roughness: 0.42, roughnessMap: panelRoughness(), normalMap: panelNormal(), normalScale: new THREE.Vector2(0.6, 0.6) }
      : { color: '#2a2d30', metalness: 0.85, roughness: 0.42, roughnessMap: panelRoughness() })),
    frame: markShared(new THREE.MeshStandardMaterial(ultra
      ? { color: '#3b3f43', metalness: 0.8, roughness: 0.5, roughnessMap: panelRoughness() }
      : { color: '#3b3f43', metalness: 0.8, roughness: 0.5 })),
    chrome: markShared(new THREE.MeshStandardMaterial({ color: '#c9ced3', metalness: 1.0, roughness: 0.18 })),
    rubber: markShared(new THREE.MeshStandardMaterial({ color: '#151617', metalness: 0.1, roughness: 0.9 })),
    gunmetal: markShared(new THREE.MeshStandardMaterial({ color: '#33373b', metalness: 0.9, roughness: 0.35 })),
    barrel: markShared(new THREE.MeshStandardMaterial({ color: '#1c1e20', metalness: 0.95, roughness: 0.3 })),
    hazard: markShared(new THREE.MeshStandardMaterial({ map: hazardTexture(), metalness: 0.3, roughness: 0.6 })),
    glass: markShared(new THREE.MeshStandardMaterial({ color: '#0a0f14', metalness: 0.9, roughness: 0.08 })),
  };
  if (ultra) {
    // Medium and up: worn edges and grime on the bare metal parts too; slightly lighter gunmetal so weapons read in shade
    m.gunmetal.color.set('#3d4246'); m.gunmetal.roughnessMap = panelRoughness();
    m.barrel.color.set('#26292c'); m.barrel.roughnessMap = panelRoughness();
    for (const k of ['darkMetal', 'frame', 'gunmetal', 'barrel'] as const) weatherPaint(m[k]);
  }
  if (ultra) _matsByTier.u = m; else _matsByTier.n = m;
  return m;
}

// ─── Geometry cache ───
const geoCache = new Map<string, THREE.BufferGeometry>();
export function cachedGeo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geoCache.get(key);
  if (!g) {
    g = markShared(make());
    geoCache.set(key, g);
  }
  return g as T;
}

/** Soft radial sprite used by particles. */
let _soft: THREE.Texture | null = null;
export function softParticleTexture(): THREE.Texture {
  if (_soft) return _soft;
  _soft = canvasTexture(64, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.6)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }, false);
  return _soft;
}

/** Tracer streak: soft across its width, fading from a bright white-hot head (v = 1) to a transparent tail (v = 0). */
let _streak: THREE.Texture | null = null;
export function streakTexture(): THREE.Texture {
  if (_streak) return _streak;
  _streak = canvasTexture(128, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const u = Math.abs(x / (s - 1) - 0.5) * 2; // 0 centre .. 1 edge
      const v = 1 - y / (s - 1); // canvas top = texture v 1 = head
      const across = Math.exp(-u * u * 6);
      const core = Math.exp(-u * u * 40);
      const along = Math.pow(v, 1.6) * (v > 0.94 ? 1 - (v - 0.94) / 0.06 * 0.5 : 1);
      const i = (y * s + x) * 4;
      const a = across * along, c = core * along;
      img.data[i] = Math.min(255, (a * 0.85 + c) * 255);
      img.data[i + 1] = Math.min(255, (a * 0.85 + c) * 255);
      img.data[i + 2] = Math.min(255, (a * 0.85 + c) * 255);
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
  _streak.wrapS = _streak.wrapT = THREE.ClampToEdgeWrapping;
  return _streak;
}

/** Two crossed quads along -Z (tail) to 0 (head), so a streak reads as a glowing line from every angle. */
export function crossedStreakGeo(len: number, w: number): THREE.BufferGeometry {
  return cachedGeo(`xstreak:${len}:${w}`, () => {
    const h = w / 2;
    const p = [
      -h, 0, -len, h, 0, -len, h, 0, 0, -h, 0, 0,
      0, -h, -len, 0, h, -len, 0, h, 0, 0, -h, 0,
    ];
    const uv = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    return g;
  });
}

export { markShared, canvasTexture };
