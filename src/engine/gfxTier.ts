import { ShaderChunk } from 'three';
/**
 * Visual tier. Ultra uses the detailed look (panel normal maps, lacquered paint, extra greebles,
 * city skyline, colour grade, AO). Low / Medium / High keep the original, lighter look.
 * Set before building materials, models and arenas; caches are keyed by tier.
 */
let ultra = false;
export const isUltra = (): boolean => ultra;
export function setUltra(v: boolean): void { ultra = v; }

/** High and Ultra: detailed arena props and the atmosphere layer (clouds, ground haze, drifting particles). */
let detailed = false;
export const isDetailed = (): boolean => detailed;
export function setDetailed(v: boolean): void { detailed = v; }

export type QualityName = 'performance' | 'low' | 'medium' | 'high' | 'ultra';
export interface TierSpec { skyEnv: boolean; shafts: boolean; sharpen: number; lens: boolean; ultraMats: boolean; detailed: boolean; bloom: boolean; shadows: boolean; shadowMap: number; /** PCF filter radius in shadow-map texels (three 0.187 removed PCFSoftShadowMap; softness now comes from shadow.radius) */ shadowSoft: number; pixelRatioCap: number; ao: boolean; msaa: number; grade: boolean; extra: boolean; postAA: 'smaa' | 'fxaa' | 'none' }
/**
 * Quality ladder (mete, 2026-12-11: "make low graphics the current high"). Every tier moved up one step:
 * Performance = the old Low, Low = the old High, Medium = old High + detailed materials,
 * High = the old Ultra, Ultra = old Ultra + the extra effects of the late-2026 graphics pass (`extra`).
 */
export const TIERS: Record<QualityName, TierSpec> = {
  performance: { skyEnv: false, shafts: false, sharpen: 0, lens: false, ultraMats: false, detailed: false, bloom: false, shadows: false, shadowMap: 1024, shadowSoft: 1, pixelRatioCap: 1, ao: false, msaa: 0, grade: false, extra: false, postAA: 'fxaa' },
  low: { skyEnv: false, shafts: false, sharpen: 0, lens: false, ultraMats: false, detailed: true, bloom: true, shadows: true, shadowMap: 2048, shadowSoft: 1, pixelRatioCap: 1.75, ao: false, msaa: 0, grade: false, extra: false, postAA: 'smaa' },
  medium: { skyEnv: true, shafts: false, sharpen: 0.5, lens: false, ultraMats: true, detailed: true, bloom: true, shadows: true, shadowMap: 2048, shadowSoft: 1.6, pixelRatioCap: 1.75, ao: false, msaa: 0, grade: true, extra: false, postAA: 'smaa' },
  high: { skyEnv: true, shafts: true, sharpen: 0.6, lens: false, ultraMats: true, detailed: true, bloom: true, shadows: true, shadowMap: 2048, shadowSoft: 2.6, pixelRatioCap: 2, ao: true, msaa: 4, grade: true, extra: false, postAA: 'none' },
  ultra: { skyEnv: true, shafts: true, sharpen: 0.7, lens: true, ultraMats: true, detailed: true, bloom: true, shadows: true, shadowMap: 4096, shadowSoft: 4, pixelRatioCap: 2, ao: true, msaa: 4, grade: true, extra: true, postAA: 'none' },
};
export const tierOf = (q: string | undefined): TierSpec => TIERS[(q as QualityName)] ?? TIERS.low;

/** Ultra only: extra effects added in the graphics pass. */
let extra = false;
export const isExtra = (): boolean => extra;
/** Darkness of the mechs' soft contact shadows: strongest where there is no shadow map, lightest under GTAO. */
let contact = 0.45;
export const contactShadowStrength = (): number => contact;
/** Apply a quality tier's global switches (materials, detail, extra effects). */
export function applyTier(q: string | undefined): TierSpec {
  const t = tierOf(q);
  ultra = t.ultraMats; detailed = t.detailed; extra = t.extra;
  contact = !t.shadows ? 0.6 : t.ao ? 0.32 : 0.45;
  setHeightFog(t.extra);
  return t;
}

/* Ultra: low-lying haze. Linear fog stays as it was; on top of it, air near the ground thickens with
   distance, so cliff feet and far floors melt into the haze while tops stay crisp. Never thins the fog. */
const FOG_ORIG = { pv: ShaderChunk.fog_pars_vertex, v: ShaderChunk.fog_vertex, pf: ShaderChunk.fog_pars_fragment, f: ShaderChunk.fog_fragment };
function setHeightFog(on: boolean): void {
  ShaderChunk.fog_pars_vertex = on ? `#ifdef USE_FOG\n varying float vFogDepth;\n varying float vFogY;\n#endif` : FOG_ORIG.pv;
  ShaderChunk.fog_vertex = on ? `#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogY = (inverse(viewMatrix) * mvPosition).y;\n#endif` : FOG_ORIG.v;
  ShaderChunk.fog_pars_fragment = on ? FOG_ORIG.pf.replace('varying float vFogDepth;', 'varying float vFogDepth;\n varying float vFogY;') : FOG_ORIG.pf;
  ShaderChunk.fog_fragment = on ? `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    float lowHaze = smoothstep( 0.0, fogFar * 1.15, vFogDepth ) * exp( - max( vFogY, 0.0 ) / 16.0 ) * 0.6;
    fogFactor = max( fogFactor, lowHaze );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif` : FOG_ORIG.f;
}
