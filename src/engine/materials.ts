import * as THREE from 'three';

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

let _panelRough: THREE.Texture | null = null;
/** Roughness map with panel seams, scratches and grime for painted armour. */
export function panelRoughness(): THREE.Texture {
  if (_panelRough) return _panelRough;
  _panelRough = canvasTexture(512, (g, s) => {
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
  return _panelRough;
}

let _panelColor: THREE.Texture | null = null;
/** Subtle wear and seam darkening multiplied with paint colour. */
export function panelColor(): THREE.Texture {
  if (_panelColor) return _panelColor;
  _panelColor = canvasTexture(512, (g, s) => {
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
  return _panelColor;
}

const paintCache = new Map<string, THREE.MeshStandardMaterial>();
export function paintMaterial(color: string, metalness = 0.55, roughness = 0.5): THREE.MeshStandardMaterial {
  const key = `${color}|${metalness}|${roughness}`;
  let m = paintCache.get(key);
  if (!m) {
    m = markShared(new THREE.MeshStandardMaterial({
      color, metalness, roughness, map: panelColor(), roughnessMap: panelRoughness(),
    }));
    paintCache.set(key, m);
  }
  return m;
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

let _mats: {
  darkMetal: THREE.MeshStandardMaterial;
  frame: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  barrel: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
} | null = null;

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

export function mats() {
  if (_mats) return _mats;
  _mats = {
    darkMetal: markShared(new THREE.MeshStandardMaterial({ color: '#2a2d30', metalness: 0.85, roughness: 0.42, roughnessMap: panelRoughness() })),
    frame: markShared(new THREE.MeshStandardMaterial({ color: '#3b3f43', metalness: 0.8, roughness: 0.5 })),
    chrome: markShared(new THREE.MeshStandardMaterial({ color: '#c9ced3', metalness: 1.0, roughness: 0.18 })),
    rubber: markShared(new THREE.MeshStandardMaterial({ color: '#151617', metalness: 0.1, roughness: 0.9 })),
    gunmetal: markShared(new THREE.MeshStandardMaterial({ color: '#33373b', metalness: 0.9, roughness: 0.35 })),
    barrel: markShared(new THREE.MeshStandardMaterial({ color: '#1c1e20', metalness: 0.95, roughness: 0.3 })),
    hazard: markShared(new THREE.MeshStandardMaterial({ map: hazardTexture(), metalness: 0.3, roughness: 0.6 })),
    glass: markShared(new THREE.MeshStandardMaterial({ color: '#0a0f14', metalness: 0.9, roughness: 0.08 })),
  };
  return _mats;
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

export { markShared, canvasTexture };
