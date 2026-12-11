import * as THREE from 'three';
import { softParticleTexture } from '../engine/materials';
import { isUltra } from '../engine/gfxTier';

/**
 * Atmosphere layer for High / Ultra: a drifting cloud deck, rolling ground haze and floating
 * particles (dust by day, embers at night). Everything is a handful of draw calls.
 */
export interface AtmosphereOpts {
  kind: 'day' | 'night' | 'mesa' | 'snow' | 'storm' | 'deep';
  fogColor: string;
  sunDir: THREE.Vector3;
  /** Light-tower positions: soft light shafts under them at night. */
  shafts?: { x: number; y: number; z: number }[];
}

const NOISE = `
  float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n2(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
`;

export function buildAtmosphere(group: THREE.Group, o: AtmosphereOpts): { update(dt: number, focus: THREE.Vector3): void; dispose(): void; flash(): number } {
  const disposables: { dispose(): void }[] = [];
  const ultra = isUltra();
  const P = {
    day: { cloud: '#fff0dc', shade: '#8a7c70', cover: 0.47, particle: '#fff1d6', psize: 0.06, rise: 0.15 },
    night: { cloud: '#2a3444', shade: '#0b1018', cover: 0.6, particle: '#ff9a4a', psize: 0.07, rise: 0.8 },
    mesa: { cloud: '#fff0dc', shade: '#b07a5a', cover: 0.5, particle: '#e8b48a', psize: 0.07, rise: 0.25 },
    // falling snow: big soft flakes drifting down
    snow: { cloud: '#dfe8f2', shade: '#6a7a8e', cover: 0.42, particle: '#ffffff', psize: 0.13, rise: -1.6 },
    // storm: heavy dark deck and fast falling rain, lit by lightning
    storm: { cloud: '#3a3f55', shade: '#0d0f18', cover: 0.3, particle: '#9fb4e8', psize: 0.035, rise: -9 },
    // underground / flooded: no sky to speak of, slow rising silt
    deep: { cloud: '#16302e', shade: '#050b0b', cover: 0.75, particle: '#7fffe0', psize: 0.06, rise: 0.35 },
  }[o.kind];
  const additive = o.kind === 'night' || o.kind === 'deep';

  // ── cloud deck: a dome of slowly drifting fbm clouds lit from the sun side ──
  const cloudMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
    uniforms: { t: { value: 0 }, flash: { value: 0 }, c: { value: new THREE.Color(P.cloud) }, s: { value: new THREE.Color(P.shade) }, cover: { value: P.cover }, sun: { value: o.sunDir } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float t; uniform float flash; uniform vec3 c; uniform vec3 s; uniform float cover; uniform vec3 sun; varying vec3 vDir; ${NOISE}
      void main(){
        if (vDir.y < 0.0) discard;
        vec2 uv = vDir.xz / (vDir.y + 0.12) * 1.6 + vec2(t * 0.012, t * 0.004);
        float d = fbm(uv);
        float a = smoothstep(cover - 0.1, cover + 0.25, d) * smoothstep(0.0, 0.18, vDir.y);
        float lit = 0.6 + 0.4 * max(0.0, dot(normalize(vDir), sun));
        // sun-side rims glow warm
        float rim = pow(max(0.0, dot(normalize(vDir), sun)), 6.0) * (1.0 - smoothstep(cover, cover + 0.3, d));
        vec3 col = mix(s, c, clamp((d - cover) * 2.2 + 0.35, 0.0, 1.0)) * lit + vec3(1.0, 0.75, 0.45) * rim * 0.6;
        col += vec3(0.75, 0.8, 1.0) * flash * (0.4 + d);
        gl_FragColor = vec4(col, a * 0.92);
      }`,
  });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(860, 32, 16), cloudMat);
  clouds.renderOrder = -9;
  clouds.userData.dynamic = true;
  group.add(clouds);
  disposables.push(clouds.geometry, cloudMat);

  // ── ground haze: two slow, noisy mist sheets that thin out close to the camera ──
  const hazeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { t: { value: 0 }, col: { value: new THREE.Color(o.fogColor) }, cam: { value: new THREE.Vector3() }, strength: { value: o.kind === 'night' ? 0.5 : 0.42 } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float t; uniform vec3 col; uniform vec3 cam; uniform float strength; varying vec3 vW; ${NOISE}
      void main(){
        float n = fbm(vW.xz * 0.018 + vec2(t * 0.02, -t * 0.013));
        float d = distance(vW.xz, cam.xz);
        float a = smoothstep(0.35, 0.8, n) * smoothstep(12.0, 60.0, d) * (1.0 - smoothstep(320.0, 520.0, d)) * strength;
        gl_FragColor = vec4(col, a);
      }`,
  });
  const hazeGeo = new THREE.PlaneGeometry(1100, 1100);
  hazeGeo.rotateX(-Math.PI / 2);
  // low ground mist only: higher sheets would cut visible lines across walls and rocks
  for (const y of ultra ? [0.5, 1.5] : [0.8]) {
    const h = new THREE.Mesh(hazeGeo, hazeMat);
    h.position.y = y;
    h.userData.dynamic = true;
    h.renderOrder = 5;
    group.add(h);
  }
  disposables.push(hazeGeo, hazeMat);

  // ── floating particles around the camera (wrapped in a box so they never run out) ──
  const N = (ultra ? 1800 : 1000) * (o.kind === 'night' ? 0.6 : o.kind === 'storm' ? 1.6 : 1), BOX = 90;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * BOX; pos[i * 3 + 1] = Math.random() * 30; pos[i * 3 + 2] = (Math.random() - 0.5) * BOX; seed[i] = Math.random(); }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const pMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { t: { value: 0 }, focus: { value: new THREE.Vector3() }, map: { value: softParticleTexture() }, color: { value: new THREE.Color(P.particle) }, size: { value: P.psize }, rise: { value: P.rise }, scale: { value: 500 } },
    vertexShader: `uniform float t; uniform vec3 focus; uniform float size; uniform float rise; uniform float scale; attribute float seed; varying float vA;
      void main(){
        vec3 p = position;
        p.x += sin(t * 0.3 + seed * 40.0) * 2.0 + t * 0.6;
        p.z += cos(t * 0.23 + seed * 30.0) * 2.0 + t * 0.25;
        p.y = mod(p.y + t * rise * (0.5 + seed), 30.0);
        // wrap the box around the focus point
        p.xz = mod(p.xz - focus.xz + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + focus.xz;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        gl_PointSize = clamp(size * scale / max(dist, 0.5) * (0.6 + seed * 0.8), 0.0, 7.0);
        // fade out right in front of the lens and far away so it reads as fine dust, not snow
        vA = (0.35 + 0.65 * fract(seed * 7.0 + t * 0.1)) * smoothstep(0.0, 3.0, p.y) * (1.0 - smoothstep(22.0, 30.0, p.y))
           * smoothstep(3.0, 10.0, dist) * (1.0 - smoothstep(35.0, 45.0, dist));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 color; varying float vA;
      void main(){ vec4 tx = texture2D(map, gl_PointCoord); gl_FragColor = vec4(color, tx.a * vA * 0.7); }`,
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  points.userData.dynamic = true;
  group.add(points);
  disposables.push(pGeo, pMat);

  // ── light shafts under the night floodlights ──
  if (o.kind === 'night' && o.shafts) {
    const shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { col: { value: new THREE.Color('#ffd9a0') } },
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 col; varying float vY; varying vec3 vN; varying vec3 vV;
        void main(){ float rim = pow(clamp(1.0 - abs(dot(vN, vV)), 0.0, 1.0), 1.5); float a = clamp(vY * vY * 0.22 * (1.0 - rim * 0.7), 0.0, 1.0); gl_FragColor = vec4(col * a, 1.0); }`,
    });
    const shaftGeo = new THREE.ConeGeometry(9, 17, 24, 1, true);
    for (const s of o.shafts) {
      const m = new THREE.Mesh(shaftGeo, shaftMat);
      m.position.set(s.x, s.y - 8.5, s.z + 2.5);
      m.rotation.x = -0.12;
      m.userData.dynamic = true;
      group.add(m);
    }
    disposables.push(shaftGeo, shaftMat);
  }

  let t = 0, nextBolt = 4 + Math.random() * 6, flash = 0;
  return {
    flash: () => flash,
    update(dt, focus) {
      t += dt;
      cloudMat.uniforms.t.value = t;
      if (o.kind === 'storm') {
        // lightning: a double flicker every few seconds
        nextBolt -= dt;
        if (nextBolt <= 0) { nextBolt = 5 + Math.random() * 9; flash = 1; }
        flash = Math.max(0, flash - dt * 2.4);
        cloudMat.uniforms.flash.value = flash > 0.55 || (flash > 0.2 && flash < 0.35) ? flash : 0;
      }
      hazeMat.uniforms.t.value = t;
      hazeMat.uniforms.cam.value.copy(focus);
      pMat.uniforms.t.value = t;
      pMat.uniforms.focus.value.copy(focus);
    },
    dispose() { disposables.forEach((d) => d.dispose()); },
  };
}
