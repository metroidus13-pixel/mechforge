import * as THREE from 'three';

/** Emblems a pilot can paint on their frame. Each is drawn procedurally onto a canvas. */
export type EmblemId = 'none' | 'skull' | 'star' | 'chevron' | 'crosshair' | 'flame' | 'wings' | 'claw' | 'gear';

export const EMBLEMS: { id: EmblemId; name: string }[] = [
  { id: 'none', name: 'None' },
  { id: 'skull', name: 'Death Head' },
  { id: 'star', name: 'Lone Star' },
  { id: 'chevron', name: 'Chevrons' },
  { id: 'crosshair', name: 'Marksman' },
  { id: 'flame', name: 'Firebrand' },
  { id: 'wings', name: 'Wings' },
  { id: 'claw', name: 'Claw Marks' },
  { id: 'gear', name: 'Foundry Gear' },
];

export interface Decal { emblem: EmblemId; unit: string }

export const DEFAULT_DECAL: Decal = { emblem: 'none', unit: 'MF-07' };

/** Unit numbers: up to 6 characters, letters, digits and dashes. */
export function cleanUnit(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 6);
}

export function validDecal(d: unknown): Decal | undefined {
  if (!d || typeof d !== 'object') return undefined;
  const x = d as Decal;
  if (!EMBLEMS.some((e) => e.id === x.emblem)) return undefined;
  return { emblem: x.emblem, unit: typeof x.unit === 'string' ? cleanUnit(x.unit) : DEFAULT_DECAL.unit };
}

/** Draw an emblem centred in a square canvas of size s. */
export function drawEmblem(g: CanvasRenderingContext2D, id: EmblemId, s: number, color: string): void {
  g.save();
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const c = s / 2;
  switch (id) {
    case 'skull': {
      g.beginPath(); g.arc(c, c * 0.9, s * 0.3, Math.PI * 0.9, Math.PI * 2.1); g.lineTo(c + s * 0.2, c * 1.45); g.lineTo(c - s * 0.2, c * 1.45); g.closePath(); g.fill();
      g.fillRect(c - s * 0.16, c * 1.45, s * 0.32, s * 0.1);
      g.globalCompositeOperation = 'destination-out';
      g.beginPath(); g.arc(c - s * 0.12, c * 0.95, s * 0.08, 0, Math.PI * 2); g.arc(c + s * 0.12, c * 0.95, s * 0.08, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(c, c * 1.12); g.lineTo(c - s * 0.04, c * 1.25); g.lineTo(c + s * 0.04, c * 1.25); g.fill();
      for (let i = -1; i <= 1; i++) g.fillRect(c + i * s * 0.08 - 1.5, c * 1.45, 3, s * 0.1);
      break;
    }
    case 'star': {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? s * 0.17 : s * 0.42, a = -Math.PI / 2 + (i * Math.PI) / 5;
        g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
      }
      g.closePath(); g.fill();
      break;
    }
    case 'chevron': {
      g.lineWidth = s * 0.1;
      for (let i = 0; i < 3; i++) { const y = s * (0.3 + i * 0.2); g.beginPath(); g.moveTo(s * 0.18, y); g.lineTo(c, y + s * 0.15); g.lineTo(s * 0.82, y); g.stroke(); }
      break;
    }
    case 'crosshair': {
      g.lineWidth = s * 0.06;
      g.beginPath(); g.arc(c, c, s * 0.3, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(c, c, s * 0.05, 0, Math.PI * 2); g.fill();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.beginPath(); g.moveTo(c + dx * s * 0.12, c + dy * s * 0.12); g.lineTo(c + dx * s * 0.45, c + dy * s * 0.45); g.stroke(); }
      break;
    }
    case 'flame': {
      g.beginPath();
      g.moveTo(c, s * 0.08);
      g.bezierCurveTo(c + s * 0.38, s * 0.38, c + s * 0.32, s * 0.85, c, s * 0.9);
      g.bezierCurveTo(c - s * 0.32, s * 0.85, c - s * 0.36, s * 0.5, c - s * 0.12, s * 0.35);
      g.bezierCurveTo(c - s * 0.1, s * 0.5, c, s * 0.55, c + s * 0.02, s * 0.45);
      g.bezierCurveTo(c + s * 0.04, s * 0.3, c - s * 0.04, s * 0.2, c, s * 0.08);
      g.fill();
      break;
    }
    case 'wings': {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.moveTo(c + side * s * 0.06, c - s * 0.05 + i * s * 0.06);
          g.quadraticCurveTo(c + side * s * 0.3, c - s * 0.25 + i * s * 0.08, c + side * s * (0.46 - i * 0.07), c - s * 0.18 + i * s * 0.1);
          g.lineTo(c + side * s * 0.06, c + s * 0.02 + i * s * 0.06);
          g.fill();
        }
      }
      g.beginPath(); g.arc(c, c, s * 0.07, 0, Math.PI * 2); g.fill();
      break;
    }
    case 'claw': {
      g.lineWidth = s * 0.07;
      for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(c + i * s * 0.18 - s * 0.1, s * 0.15); g.quadraticCurveTo(c + i * s * 0.18 + s * 0.08, c, c + i * s * 0.18 - s * 0.02, s * 0.85); g.stroke(); }
      break;
    }
    case 'gear': {
      g.beginPath();
      for (let i = 0; i < 24; i++) { const r = i % 2 ? s * 0.32 : s * 0.42, a = (i * Math.PI) / 12; g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); }
      g.closePath(); g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.beginPath(); g.arc(c, c, s * 0.15, 0, Math.PI * 2); g.fill();
      break;
    }
    default:
      break;
  }
  g.restore();
}

const cache = new Map<string, THREE.MeshStandardMaterial>();

function decalMat(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.MeshStandardMaterial {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.7, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
  m.userData.shared = true;
  cache.set(key, m);
  return m;
}

/** Unit-number stencil with a hazard chevron strip underneath. */
export function stencilMaterial(unit: string): THREE.MeshStandardMaterial {
  return decalMat(`unit:${unit}`, 256, 100, (g) => {
    g.fillStyle = 'rgba(235,230,215,0.85)';
    g.font = 'bold 54px monospace';
    g.fillText(unit, 10, 62, 236);
    g.fillRect(10, 74, 236, 6);
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.moveTo(14 + i * 40, 86); g.lineTo(34 + i * 40, 86); g.lineTo(24 + i * 40, 98);
      g.fill();
    }
  });
}

export function emblemMaterial(id: EmblemId, color: string): THREE.MeshStandardMaterial {
  return decalMat(`emblem:${id}:${color}`, 128, 128, (g) => drawEmblem(g, id, 128, color));
}
