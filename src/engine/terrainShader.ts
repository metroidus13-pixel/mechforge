import * as THREE from 'three';
import { injectGrunge, type GrungeOpts } from './grunge';

/**
 * Terrain shading for Medium and up (graphics pass, 2026-12-11).
 * - triplanar: the colour map is projected in world space (tile size in metres), so huge cliff boxes
 *   no longer show stretched stripes, and a bump from the texture's brightness gives chiselled detail;
 * - macro: low-frequency colour variation that breaks up visible tiling;
 * - top: dust / snow settling on upward-facing surfaces; foot: darker, damp feet at the base of walls.
 */
export interface TerrainOpts {
  triplanar?: number; // metres per texture tile; 0 keeps the mesh UVs
  bump?: number;
  macro?: number; // 0..1 strength of large-scale colour variation
  top?: THREE.ColorRepresentation;
  topAmount?: number;
  foot?: number; // 0..1 darkening at ground level
  footHeight?: number;
  antiTile?: number; // 0..1 blend of a second, rotated sample of the map (UV mode)
  warp?: number; // metres of noise warp on the projected height (wavy rock layers)
  wet?: number; // 0..1 puddles: darker, glossy patches that catch reflections
  grunge?: GrungeOpts; // world-space wear on top (walls and cliffs)
  /** Photographed surface detail (a luminance map from realTex), projected in world space at two scales. */
  detail?: { tex: THREE.Texture; scale: number; amount: number; bump: number };
}

const PARS = /* glsl */ `
varying vec3 vTWorld;
varying vec3 vTNormal;
uniform float tScale, tBump, tMacro, tTopAmt, tFoot, tFootH, tAnti, tWarp, tWet, tDetScale, tDetAmt, tDetBump;
uniform sampler2D tDet;
float tPuddle;
float tDH;
uniform vec3 tTop;
float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 tPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = normalize(dFdx(surf_pos.xyz));
  vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
  vec3 vN = surf_norm;
  vec3 R1 = cross(vSigmaY, vN);
  vec3 R2 = cross(vN, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
`;

export function terrainize(mat: THREE.MeshStandardMaterial, o: TerrainOpts): void {
  const tri = o.triplanar ?? 0;
  if (tri > 0) mat.normalMap = null; // the bump below replaces the UV normal map
  const top = new THREE.Color(o.top ?? '#ffffff');
  mat.defines = { ...(mat.defines ?? {}), ...(tri > 0 ? { T_TRIPLANAR: '' } : {}), ...(o.detail ? { T_DETAIL: '' } : {}) };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tScale: { value: tri > 0 ? 1 / tri : 1 }, tBump: { value: o.bump ?? 0 }, tMacro: { value: o.macro ?? 0 },
      tTop: { value: top }, tTopAmt: { value: o.topAmount ?? 0 }, tFoot: { value: o.foot ?? 0 }, tFootH: { value: o.footHeight ?? 6 }, tAnti: { value: o.antiTile ?? 0 }, tWarp: { value: o.warp ?? 0 }, tWet: { value: o.wet ?? 0 },
      tDet: { value: o.detail?.tex ?? null }, tDetScale: { value: o.detail ? 1 / o.detail.scale : 1 }, tDetAmt: { value: o.detail?.amount ?? 0 }, tDetBump: { value: o.detail?.bump ?? 0 },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vTWorld;\nvarying vec3 vTNormal;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 tw = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      tw = instanceMatrix * tw;
    #endif
    tw = modelMatrix * tw;
    vTWorld = tw.xyz;
    vTNormal = normalize(mat3(modelMatrix) * objectNormal);
  }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <map_fragment>', `
  float tH = 0.5;
  vec3 tN = normalize(vTNormal);
  #ifdef USE_MAP
    #ifdef T_TRIPLANAR
      vec3 bw = pow(abs(tN), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
      vec3 tp = vTWorld;
      tp.y += (tNoise(vTWorld.xz * 0.035) - 0.5) * tWarp + (tNoise(vTWorld.xz * 0.11 + 7.0) - 0.5) * tWarp * 0.35;
      tp *= tScale;
      vec4 tx = texture2D(map, tp.zy) * bw.x + texture2D(map, tp.xz) * bw.y + texture2D(map, tp.xy) * bw.z;
    #else
      vec4 tx = texture2D(map, vMapUv);
      if (tAnti > 0.0) {
        vec2 ru = mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.37 + 0.17;
        tx = mix(tx, texture2D(map, ru), tAnti * smoothstep(0.3, 0.7, tNoise(vTWorld.xz * 0.025)));
      }
    #endif
    diffuseColor *= tx;
    tH = dot(tx.rgb, vec3(0.3, 0.59, 0.11));
  #endif
  tDH = 0.0;
  #ifdef T_DETAIL
  {
    vec3 db = pow(abs(tN), vec3(4.0)); db /= (db.x + db.y + db.z);
    vec3 dp = vTWorld * tDetScale;
    float d1 = texture2D(tDet, dp.zy).r * db.x + texture2D(tDet, dp.xz).r * db.y + texture2D(tDet, dp.xy).r * db.z;
    vec3 dq = vTWorld * tDetScale * 0.29 + 0.37;
    float d2 = texture2D(tDet, dq.zy).r * db.x + texture2D(tDet, dq.xz).r * db.y + texture2D(tDet, dq.xy).r * db.z;
    float dd = d1 * mix(1.0, d2 * 1.11, 0.5);
    diffuseColor.rgb *= mix(1.0, dd * 1.11, tDetAmt);
    tDH = d1;
  }
  #endif
  float tn = tNoise(vTWorld.xz * 0.018) * 0.6 + tNoise(vTWorld.xz * 0.07 + 3.1) * 0.4;
  diffuseColor.rgb *= mix(1.0, mix(0.74, 1.18, tn), tMacro);
  float tUp = smoothstep(0.5, 0.85, tN.y) * (0.55 + 0.45 * tNoise(vTWorld.xz * 0.21));
  diffuseColor.rgb = mix(diffuseColor.rgb, tTop, clamp(tUp * tTopAmt, 0.0, 1.0));
  diffuseColor.rgb *= mix(1.0 - tFoot, 1.0, smoothstep(0.0, tFootH, vTWorld.y));
  tPuddle = 0.0;
  if (tWet > 0.0) {
    // domain-warped so pools follow irregular, elongated low spots instead of round noise peaks;
    // a damp halo darkens the concrete around each pool before the glossy water itself
    vec2 wp = vTWorld.xz;
    wp += (vec2(tNoise(wp * 0.031 + 7.0), tNoise(wp * 0.031 + 19.0)) - 0.5) * 22.0;
    float pn = tNoise(wp * 0.05) * 0.6 + tNoise(wp * 0.17 + 11.0) * 0.28 + tNoise(wp * 0.63 + 5.0) * 0.12;
    float tFlat = smoothstep(0.6, 0.9, tN.y);
    float damp = smoothstep(0.5, 0.6, pn) * tWet * tFlat;
    tPuddle = smoothstep(0.585, 0.61, pn) * tWet * tFlat;
    diffuseColor.rgb *= 1.0 - 0.22 * damp - 0.25 * tPuddle;
  }
`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.3, tPuddle);
`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if (tBump > 0.0) normal = tPerturb(-vViewPosition, normal, vec2(dFdx(tH), dFdy(tH)) * tBump * (1.0 - tPuddle), faceDirection);
  #ifdef T_DETAIL
  normal = tPerturb(-vViewPosition, normal, vec2(dFdx(tDH), dFdy(tDH)) * tDetBump * (1.0 - tPuddle), faceDirection);
  #endif
  normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), tPuddle * 0.6));
`);
    if (o.grunge) injectGrunge(sh, o.grunge, mat.metalness);
  };
  mat.customProgramCacheKey = () => `terrain:${tri > 0 ? 1 : 0}:${o.grunge ? 1 : 0}:${o.detail ? 1 : 0}`;
  mat.needsUpdate = true;
}
