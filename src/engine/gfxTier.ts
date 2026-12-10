/**
 * Visual tier. Ultra uses the detailed look (panel normal maps, lacquered paint, extra greebles,
 * city skyline, colour grade, AO). Low / Medium / High keep the original, lighter look.
 * Set before building materials, models and arenas; caches are keyed by tier.
 */
let ultra = false;
export const isUltra = (): boolean => ultra;
export function setUltra(v: boolean): void { ultra = v; }
