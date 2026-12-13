import * as THREE from 'three';

/*
 * Photographed PBR texture sets (Poly Haven, CC0; see src/assets/tex/CREDITS.md), shipped as small WebP files
 * inlined into the bundle so the single-file build keeps working offline.
 *
 * Each set has _col (colour, or for mech armour a luminance detail map that the paint colour multiplies),
 * _rough (roughness) and _nor (OpenGL normal map). Mech armour also has 512px versions for the Low tier.
 */
const FILES = import.meta.glob('../assets/tex/*.webp', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;
const URLS: Record<string, string> = {};
for (const [k, v] of Object.entries(FILES)) URLS[k.replace(/^.*\//, '').replace(/\.webp$/, '')] = v;

export type TexSet = 'armour' | 'concrete' | 'rock' | 'sand' | 'corrugated' | 'tread';
export type TexMap = 'col' | 'rough' | 'nor' | 'lum';

const cache = new Map<string, THREE.Texture>();
const images = new Map<string, Promise<HTMLImageElement>>();
/** Images already decoded (filled by preloadRealTextures). */
const decoded = new Map<string, HTMLImageElement>();

/**
 * Decode every texture before the first renderer starts. three 0.187 allocates immutable texture storage
 * at the first upload, so a texture first uploaded as a 1x1 stand-in can never grow to the real image:
 * the later upload fails ("offset overflows texture dimensions") and the surface stays blank. Decoding up
 * front means realTex() can hand out textures that already hold their real pixels.
 */
export function preloadRealTextures(): Promise<void> {
  return Promise.all(Object.keys(URLS).map((key) => {
    const [set, map, size] = key.split('_');
    return realImage(set as TexSet, map as TexMap, Number(size)).then((im) => im.decode?.().catch(() => undefined).then(() => { decoded.set(key, im); }));
  })).then(() => undefined, () => undefined);
}

/** The decoded image of one map (for compositing on a canvas). */
export function realImage(set: TexSet, map: TexMap, size = 1024): Promise<HTMLImageElement> {
  const key = `${set}_${map}_${size}`;
  let p = images.get(key);
  if (!p) {
    const url = URLS[key] ?? URLS[`${set}_${map}_1024`];
    p = new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
    images.set(key, p);
  }
  return p;
}

/**
 * A repeating texture from a set. Returned at once; the pixels arrive a moment later (decoding an inlined
 * WebP takes a few milliseconds), so materials can be built synchronously.
 */
export function realTex(set: TexSet, map: TexMap, size = 1024): THREE.Texture {
  const key = `${set}_${map}_${size}`;
  let t = cache.get(key);
  if (t) return t;
  const ready = decoded.get(key) ?? (URLS[key] ? undefined : decoded.get(`${set}_${map}_1024`));
  if (ready) {
    const tx = new THREE.Texture(ready);
    tx.needsUpdate = true;
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    tx.anisotropy = 8;
    tx.colorSpace = map === 'col' && set !== 'armour' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tx.userData.shared = true;
    cache.set(key, tx);
    return tx;
  }
  // fallback if preloading was skipped or failed: a 1x1 neutral stand-in until the image is decoded (white colour, mid roughness, flat normal)
  const ph = document.createElement('canvas'); ph.width = ph.height = 1;
  const g = ph.getContext('2d')!;
  g.fillStyle = map === 'nor' ? 'rgb(128,128,255)' : map === 'rough' ? 'rgb(180,180,180)' : set === 'armour' || map === 'lum' ? '#e6e6e6' : '#8a8580';
  g.fillRect(0, 0, 1, 1);
  const tex = new THREE.Texture(ph);
  tex.needsUpdate = true;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = map === 'col' && set !== 'armour' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.userData.shared = true;
  realImage(set, map, size).then((im) => { (tex as THREE.Texture<unknown>).image = im; tex.needsUpdate = true; }).catch(() => { /* keep the blank texture */ });
  cache.set(key, tex);
  t = tex;
  return t;
}

/** A view of a set's map with its own tiling (shares the image with every other view). */
export function realTexRepeat(set: TexSet, map: TexMap, rx: number, ry: number, size = 1024): THREE.Texture {
  const t = realTex(set, map, size).clone();
  t.repeat.set(rx, ry);
  t.userData.shared = true;
  return t;
}
