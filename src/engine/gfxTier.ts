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
