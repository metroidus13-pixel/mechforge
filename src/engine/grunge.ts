import * as THREE from 'three';

/**
 * World-space wear for map props on Medium and up (2026-12-12, mete: "everything looks brand new and boring").
 * Needs no UVs, so it works on every box, cylinder and merged mesh the arenas build:
 * - colour drift and dark grime blotches, so no two surfaces are the same flat colour;
 * - rain streaks running down vertical faces, rust bleeding from the tops of metal;
 * - rust patches with pitted bump and rough, non-metal response on metal;
 * - stamped panel seams and rivet lines on metal walls;
 * - dirt and damp build-up near the ground, dust settled on top faces;
 * - fine pitting bump everywhere, so lights pick out the surface.
 */
export interface GrungeOpts {
  amount?: number; // 0..1 overall strength
  rust?: number; // 0..1 rust on metal
  dust?: THREE.ColorRepresentation; // colour that settles on top faces and at the base
  dustAmount?: number;
  wet?: number; // 0..1 damp darkening at the base
  metal?: number; // override how metal the surface is (0..1); default from metalness
}

let noiseTex: THREE.DataTexture | null = null;
/** 256 px tiling noise, a different frequency in each channel (R 8, G 16, B 48, A 5 cells per tile, two octaves). */
function grungeNoise(): THREE.DataTexture {
  if (noiseTex) return noiseTex;
  const N = 256, data = new Uint8Array(N * N * 4);
  const hash = (x: number, y: number, c: number) => { const h = Math.sin(x * 127.1 + y * 311.7 + c * 74.7) * 43758.5453; return h - Math.floor(h); };
  const vnoise = (u: number, v: number, per: number, c: number) => {
    const x = u * per, y = v * per, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const H = (i: number, j: number) => hash(((ix + i) % per + per) % per, ((iy + j) % per + per) % per, c + per);
    return (H(0, 0) * (1 - sx) + H(1, 0) * sx) * (1 - sy) + (H(0, 1) * (1 - sx) + H(1, 1) * sx) * sy;
  };
  const PER = [8, 16, 48, 5];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    for (let c = 0; c < 4; c++) data[(y * N + x) * 4 + c] = Math.round((vnoise(u, v, PER[c], c) * 0.65 + vnoise(u, v, PER[c] * 2, c + 9) * 0.35) * 255);
  }
  noiseTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.needsUpdate = true;
  return noiseTex;
}

const PARS = /* glsl */ `
varying vec3 vGWorld;
varying vec3 vGNormal;
uniform float gAmt, gRust, gMetal, gDustAmt, gWet;
uniform vec3 gDust;
uniform sampler2D gNoiseTex;
float gH;
float gRustM;
vec3 gPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = normalize(dFdx(surf_pos.xyz));
  vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
  vec3 R1 = cross(vSigmaY, surf_norm);
  vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
`;

const FRAG = /* glsl */ `
  {
    vec3 P = vGWorld;
    vec3 N = normalize(vGNormal);
    float vert = 1.0 - abs(N.y);
    vec2 tg = normalize(vec2(-N.z, N.x) + 1e-4);
    float along = dot(P.xz, tg);
    // project onto the face's dominant plane: floors use xz, walls use (along, y)
    vec2 uv = abs(N.y) > 0.6 ? P.xz : vec2(along, P.y);
    vec4 s1 = texture2D(gNoiseTex, uv * 0.006 + 0.13);  // ~170 m tile: R 21 m, G 10 m, B 3.5 m, A 34 m blotches
    vec4 s2 = texture2D(gNoiseTex, uv * 0.03 + 0.61);   // ~33 m tile: R 4 m, G 2 m, B 0.7 m, A 6.6 m
    vec4 s3 = texture2D(gNoiseTex, uv * 0.14 + 0.29);   // ~7 m tile: R 0.9 m, G 0.45 m, B 0.15 m
    vec4 sk = texture2D(gNoiseTex, vec2(along * 0.035, P.y * 0.0035) + 0.41); // stretched for streaks

    // 1. colour drift and grime blotches
    float macro = s1.r * 0.55 + s1.g * 0.45;
    diffuseColor.rgb *= mix(1.0, mix(0.8, 1.12, macro), gAmt);
    float grime = smoothstep(0.52, 0.8, s2.r * 0.6 + s3.r * 0.4);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.46, 0.4), grime * 0.55 * gAmt);

    // 2. rain streaks down vertical faces
    float streak = smoothstep(0.55, 0.85, sk.b * 0.6 + sk.g * 0.4) * vert;
    diffuseColor.rgb *= 1.0 - streak * 0.32 * gAmt;

    // 3. rust on metal
    gRustM = 0.0;
    if (gMetal > 0.0) {
      float rn = s2.g * 0.6 + s3.g * 0.4;
      gRustM = smoothstep(0.66 - gRust * 0.08, 0.74 - gRust * 0.06, rn) * gMetal;
      float lumB = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
      vec3 rustC = mix(vec3(0.17, 0.085, 0.045), vec3(0.32, 0.16, 0.07), s3.b) * clamp(lumB * 2.2 + 0.25, 0.35, 1.0);
      float bleed = streak * gRust * 0.4 * gMetal;
      diffuseColor.rgb = mix(diffuseColor.rgb, rustC, clamp(gRustM * 0.85 * gAmt + bleed * 0.35, 0.0, 1.0));
    }

    // 4. stamped panel seams on metal walls
    float seam = 0.0;
    if (gMetal > 0.5 && vert > 0.6) {
      vec2 pc = vec2(along, P.y) / vec2(4.2, 3.2);
      vec2 fw = fwidth(pc);
      vec2 gd = abs(fract(pc) - 0.5);
      vec2 ln = smoothstep(vec2(0.5) - fw * 1.2 - 0.003, vec2(0.5), gd);
      seam = max(ln.x, ln.y) * (1.0 - smoothstep(0.03, 0.12, max(fw.x, fw.y)));
      diffuseColor.rgb *= 1.0 - seam * 0.35 * gMetal;
    }

    // 5. dirt and damp at the base, dust settled on tops
    float base = 1.0 - smoothstep(0.1, 1.4 + s2.a * 1.6, P.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, gDust * 0.55, base * 0.55 * gAmt);
    diffuseColor.rgb *= 1.0 - base * gWet * 0.35;
    float top = smoothstep(0.6, 0.92, N.y) * smoothstep(0.35, 0.65, s2.b);
    diffuseColor.rgb = mix(diffuseColor.rgb, gDust, top * gDustAmt * gAmt);

    // height for the bump: pitting, grime edges, rust crust, seams
    gH = s3.b * 0.35 + grime * 0.25 + gRustM * (0.4 + s3.b * 0.6) - seam * 0.9 + top * 0.2;
  }
`;

/** Adds the grunge uniforms and shader code to a standard-material shader (also used by terrainize). */
export function injectGrunge(sh: THREE.WebGLProgramParametersWithUniforms, o: GrungeOpts, metalness: number): void {
  const metal = o.metal ?? THREE.MathUtils.clamp((metalness - 0.2) / 0.3, 0, 1);
  Object.assign(sh.uniforms, {
    gAmt: { value: o.amount ?? 1 }, gRust: { value: o.rust ?? 0.5 }, gMetal: { value: metal },
    gDust: { value: new THREE.Color(o.dust ?? '#8a7d6a') }, gNoiseTex: { value: grungeNoise() }, gDustAmt: { value: o.dustAmount ?? 0.35 }, gWet: { value: o.wet ?? 0.3 },
  });
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vGWorld;\nvarying vec3 vGNormal;`)
    .replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 gw = vec4(transformed, 1.0);
    vec3 gn = objectNormal;
    #ifdef USE_INSTANCING
      gw = instanceMatrix * gw;
      gn = mat3(instanceMatrix) * gn;
    #endif
    gw = modelMatrix * gw;
    vGWorld = gw.xyz;
    vGNormal = normalize(mat3(modelMatrix) * gn);
  }`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\n${PARS}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = clamp(mix(roughnessFactor, 0.95, gRustM) + (gH - 0.3) * 0.15 * gAmt, 0.04, 1.0);`)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor = mix(metalnessFactor, 0.1, gRustM);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  normal = gPerturb(-vViewPosition, normal, vec2(dFdx(gH), dFdy(gH)) * 1.6 * gAmt, faceDirection);`);
}

export function grunge(mat: THREE.MeshStandardMaterial, o: GrungeOpts = {}): void {
  mat.onBeforeCompile = (sh) => injectGrunge(sh, o, mat.metalness);
  mat.customProgramCacheKey = () => 'grunge';
  mat.userData.grunge = true;
  mat.needsUpdate = true;
}

/** Applies grunge to every plain lit material under root (skips ones with their own shader hooks, glass, lights and glow). */
export function grungeScene(root: THREE.Object3D, o: GrungeOpts = {}, skip?: Set<THREE.Object3D>): number {
  let n = 0;
  const seen = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (skip?.has(obj)) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      const sm = m as THREE.MeshStandardMaterial;
      if (!sm.isMeshStandardMaterial || sm.userData.grunge || sm.userData.noGrunge) continue;
      if (Object.prototype.hasOwnProperty.call(sm, 'onBeforeCompile')) continue; // terrain / weatherPaint / custom
      if (sm.transparent || sm.opacity < 1 || sm.alphaTest > 0) continue;
      if (sm.emissiveIntensity > 0.3 && (sm.emissive.r + sm.emissive.g + sm.emissive.b) > 0.3) continue; // lamps, glow
      if (sm.roughness < 0.3 && sm.metalness > 0.3) continue; // glass and polished panes
      grunge(sm, o);
      n++;
    }
  });
  return n;
}
