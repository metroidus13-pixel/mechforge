import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

/**
 * Hides everything that must not cast ambient occlusion (glows, tracers, particles, sky: anything without
 * depth write, and sprites) for the passes between a `hide` and the matching `restore` pass. Uses only public
 * API, so the AO pass needs no patching of three.js internals.
 */
class AOVisibilityPass extends Pass {
  constructor(private scene: THREE.Scene, private hidden: THREE.Object3D[], private hide: boolean) {
    super();
    this.needsSwap = false;
  }
  render(): void {
    if (!this.hide) { for (const o of this.hidden) o.visible = true; this.hidden.length = 0; return; }
    this.hidden.length = 0;
    this.scene.traverseVisible((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if ((o as THREE.Sprite).isSprite || (mat && !Array.isArray(mat) && !mat.depthWrite)) this.hidden.push(o);
    });
    for (const o of this.hidden) o.visible = false;
  }
}

/** Final colour grade in display space: gentle contrast S-curve, saturation, warm/cool split and vignette. */
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, contrast: { value: 1.08 }, saturation: { value: 1.1 }, vignette: { value: 0.32 }, px: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, sharpen: { value: 0.0 }, ca: { value: 0.0 }, grain: { value: 0.0 }, time: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float contrast; uniform float saturation; uniform float vignette; uniform vec2 px; uniform float sharpen; uniform float ca; uniform float grain; uniform float time; varying vec2 vUv;
    void main(){
      vec2 d = vUv - 0.5;
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      if (ca > 0.0) {
        // lens chromatic aberration, growing towards the frame edges
        vec2 o = d * dot(d, d) * ca;
        col.r = texture2D(tDiffuse, vUv + o).r;
        col.b = texture2D(tDiffuse, vUv - o).b;
      }
      if (sharpen > 0.0) {
        // contrast-adaptive sharpen: crisper textures and panel lines after anti-aliasing
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb, so = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb, w = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;
        vec3 mn = min(col, min(min(n, so), min(e, w))), mx = max(col, max(max(n, so), max(e, w)));
        vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));
        vec3 wgt = -amp * sharpen * 0.2;
        col = clamp((col + (n + so + e + w) * wgt) / (1.0 + 4.0 * wgt), 0.0, 1.0);
      }
      col = (col - 0.5) * contrast + 0.5;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      // cool shadows, warm highlights
      col += mix(vec3(-0.012, 0.0, 0.018), vec3(0.018, 0.008, -0.012), smoothstep(0.2, 0.8, l));
      col *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      if (grain > 0.0) {
        float g = fract(sin(dot(vUv * 1000.0 + time * 37.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        col += g * grain * (1.0 - l * 0.6);
      }
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

/** Screen-space sun shafts: march from each pixel towards the sun, gathering bright (unoccluded) sky. Linear HDR, before output. */
const ShaftShader = {
  uniforms: { tDiffuse: { value: null }, sunUv: { value: new THREE.Vector2(0.5, 0.5) }, strength: { value: 0.0 }, tint: { value: new THREE.Color(1, 0.85, 0.65) }, aspect: { value: 1.78 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 sunUv; uniform float strength; uniform vec3 tint; uniform float aspect; varying vec2 vUv;
    void main(){
      vec4 base = texture2D(tDiffuse, vUv);
      if (strength <= 0.001) { gl_FragColor = base; return; }
      vec2 delta = (vUv - sunUv) * (0.92 / 32.0);
      vec2 uv = vUv;
      float illum = 0.0, decay = 1.0;
      for (int i = 0; i < 32; i++) {
        uv -= delta;
        vec3 sm = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
        illum += max(dot(sm, vec3(0.3, 0.59, 0.11)) - 0.9, 0.0) * decay;
        decay *= 0.962;
      }
      vec2 r = (vUv - sunUv) * vec2(aspect, 1.0);
      float falloff = 1.0 / (1.0 + dot(r, r) * 3.0);
      base.rgb += tint * (illum / 32.0) * strength * falloff;
      gl_FragColor = base;
    }`,
};

export interface RenderOptions {
  bloom: boolean;
  shadows: boolean;
  pixelRatioCap: number;
  shadowMapSize: number;
  /** Ground-truth ambient occlusion (contact shadows in creases). */
  ao: boolean;
  /** Multisample anti-aliasing samples for the post-processing chain (0 = off). */
  msaa: number;
  /** Ultra colour grade pass (contrast, saturation, vignette). */
  grade: boolean;
  /** Sun shafts (High and up). */
  shafts?: boolean;
  /** Sharpen strength in the grade pass (0 = off). */
  sharpen?: number;
  /** Lens chromatic aberration and film grain (Ultra). */
  lens?: boolean;
  /** Build the image-based light from the arena's own sky (Medium and up). */
  skyEnv?: boolean;
  /** Post-process anti-aliasing when MSAA is off. */
  postAA?: 'smaa' | 'fxaa' | 'none';
}

/** Owns the WebGL renderer, post-processing chain and resize handling. */
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 64.0), clamp(c.a, 0.0, 1.0));
    }`,
};

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private aoPass: GTAOPass | null = null;
  private envRT: THREE.WebGLRenderTarget;
  private resizeObserver: ResizeObserver;
  private opts: RenderOptions;
  private gradePass: ShaderPass | null = null;
  private shaftPass: ShaderPass | null = null;
  /** Sky lighting built per sky dome, kept for the last few skies so walking back over a border costs nothing. */
  private skyEnvCache = new Map<THREE.Object3D, THREE.WebGLRenderTarget>();
  private skyEnvKey: THREE.Object3D | null = null;
  /** One generator for every sky rebuild, so its filter shaders compile once instead of on every border crossing. */
  private pmrem: THREE.PMREMGenerator | null = null;
  private time = 0;
  private smaaPass: SMAAPass | null = null;
  private fxaaPass: ShaderPass | null = null;

  constructor(private container: HTMLElement, opts: Partial<RenderOptions> = {}) {
    this.opts = { bloom: true, shadows: true, pixelRatioCap: 1.75, shadowMapSize: 2048, ao: false, msaa: 4, grade: false, ...opts };
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.opts.pixelRatioCap));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.opts.grade ? 0.92 : 1.0;
    this.renderer.shadowMap.enabled = this.opts.shadows;
    // three 0.187: PCFSoftShadowMap was removed (it falls back to PCF with a warning); per-light shadow.radius sets the softness
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'game-canvas';
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1400);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    // the composer renders off-screen, which loses the canvas's built-in anti-aliasing: use a multisampled target
    this.composer = this.opts.msaa > 0
      ? new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.opts.msaa }))
      : new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (this.opts.ao) {
      const ao = new GTAOPass(this.scene, this.camera, 1, 1);
      ao.updateGtaoMaterial({ radius: 1.4, distanceExponent: 1.5, thickness: 2, scale: 1, samples: 8 });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 8 });
      // AO is soft by nature: compute it at half resolution (a quarter of the pixels)
      const setSize = ao.setSize.bind(ao);
      ao.setSize = (w: number, h: number) => setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
      ao.blendIntensity = 0.85;
      this.aoPass = ao;
      // only solid geometry casts AO: glows, tracers, particles and the sky are hidden around the AO pass
      const hidden: THREE.Object3D[] = [];
      this.composer.addPass(new AOVisibilityPass(this.scene, hidden, true));
      this.composer.addPass(ao);
      this.composer.addPass(new AOVisibilityPass(this.scene, hidden, false));
    }
    // safety net: one bad pixel (NaN / Inf from an extreme highlight) would be smeared by bloom into
    // black blocks across the screen, so scrub them before bloom
    if (this.opts.bloom) this.composer.addPass(new ShaderPass(SanitizeShader));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.5, 0.86);
    this.bloomPass.enabled = this.opts.bloom;
    this.composer.addPass(this.bloomPass);
    if (this.opts.shafts) { this.shaftPass = new ShaderPass(ShaftShader); this.composer.addPass(this.shaftPass); }
    this.composer.addPass(new OutputPass());
    // no MSAA (Performance, Low, Medium): edge anti-aliasing on the final, display-space image.
    // SMAA (sharper, better on long edges) where it is affordable, FXAA (one cheap pass) on Performance.
    if (this.opts.msaa <= 0 && this.opts.postAA === 'smaa') { this.smaaPass = new SMAAPass(); this.composer.addPass(this.smaaPass); }
    else if (this.opts.msaa <= 0 && this.opts.postAA === 'fxaa') { this.fxaaPass = new ShaderPass(FXAAShader); this.composer.addPass(this.fxaaPass); }
    if (this.opts.grade) {
      this.gradePass = new ShaderPass(GradeShader);
      this.gradePass.uniforms.sharpen.value = this.opts.sharpen ?? 0;
      if (this.opts.lens) { this.gradePass.uniforms.ca.value = 0.005; this.gradePass.uniforms.grain.value = 0.03; }
      this.composer.addPass(this.gradePass);
    }

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  /** Render-resolution scale (1 = full) used by automatic resolution scaling. */
  private resScale = 1;
  get resolutionScale(): number { return this.resScale; }
  setResolutionScale(f: number): void {
    this.resScale = Math.max(0.5, Math.min(1, f));
    const pr = Math.min(window.devicePixelRatio, this.opts.pixelRatioCap) * this.resScale;
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.resize();
  }

  resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.gradePass) this.gradePass.uniforms.px.value.set(1 / (w * this.renderer.getPixelRatio()), 1 / (h * this.renderer.getPixelRatio()));
    if (this.shaftPass) this.shaftPass.uniforms.aspect.value = w / h;
    if (this.fxaaPass) this.fxaaPass.uniforms.resolution.value.set(1 / (w * this.renderer.getPixelRatio()), 1 / (h * this.renderer.getPixelRatio()));
  }

  private sunTmp = new THREE.Vector3();
  /** Point the sun shafts at a directional light (call every frame before render). */
  updateSun(sun: THREE.DirectionalLight | null | undefined): void {
    if (!this.shaftPass) return;
    const u = this.shaftPass.uniforms;
    if (!sun || !sun.visible) { u.strength.value = 0; return; }
    const v = this.sunTmp.copy(sun.position).sub(sun.target.position).normalize();
    const facing = v.dot(this.camera.getWorldDirection(new THREE.Vector3()));
    v.multiplyScalar(1000).add(this.camera.position).project(this.camera);
    u.sunUv.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
    const off = Math.max(Math.abs(v.x), Math.abs(v.y));
    u.strength.value = facing > 0 ? 1.6 * Math.max(0, 1 - Math.max(0, off - 1) * 0.8) * Math.min(1, facing * 3) * Math.min(1.5, sun.intensity / 2) : 0;
    (u.tint.value as THREE.Color).copy(sun.color);
  }

  /**
   * Image-based lighting from the arena's own sky: reflections and ambient light pick up the sky colours,
   * the horizon glow and the sun hot spot instead of a generic studio room. Rebuilt when the visible sky changes.
   */
  updateSkyEnvironment(groundColor: THREE.ColorRepresentation = '#3a3530'): void {
    if (!this.opts.skyEnv) return;
    let sky: THREE.Mesh | null = null;
    this.scene.traverseVisible((o) => { if (!sky && o.userData.skyDome) sky = o as THREE.Mesh; });
    if (!sky || sky === this.skyEnvKey) return;
    this.skyEnvKey = sky;
    const cached = this.skyEnvCache.get(sky);
    if (cached) {
      // most recently used goes to the back of the eviction order
      this.skyEnvCache.delete(sky);
      this.skyEnvCache.set(sky, cached);
      this.scene.environment = cached.texture;
      return;
    }
    const s = sky as THREE.Mesh;
    const tmp = new THREE.Scene();
    tmp.add(new THREE.Mesh(s.geometry, s.material));
    // the sky alone is dimmer than the old studio light: add it a second time so overall exposure stays the same
    const boost = (s.material as THREE.ShaderMaterial).clone();
    boost.blending = THREE.AdditiveBlending; boost.depthTest = false; boost.transparent = true;
    const again = new THREE.Mesh(s.geometry, boost);
    again.renderOrder = 1;
    tmp.add(again);
    // dark skies (night, underground, storm) would leave almost no ambient light: add a soft fill so
    // materials keep the brightness they had under the old studio light
    const u = (s.material as THREE.ShaderMaterial).uniforms;
    const avg = new THREE.Color().copy(u.top.value).add(u.mid.value).multiplyScalar(0.5);
    const lum = avg.r * 0.2126 + avg.g * 0.7152 + avg.b * 0.0722;
    let fill: THREE.Mesh | null = null;
    if (lum < 0.35) {
      const fc = new THREE.Color(u.mid.value).lerp(new THREE.Color(1, 1, 1), 0.55);
      const fl = fc.r * 0.2126 + fc.g * 0.7152 + fc.b * 0.0722;
      fc.multiplyScalar(((0.35 - lum) * 2) / Math.max(0.05, fl));
      fill = new THREE.Mesh(new THREE.SphereGeometry(500, 16, 8), new THREE.MeshBasicMaterial({ color: fc, side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthTest: false }));
      fill.renderOrder = 2;
      tmp.add(fill);
    }
    const gc = new THREE.Color(groundColor).multiplyScalar(1.6);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(800, 24), new THREE.MeshBasicMaterial({ color: gc, side: THREE.DoubleSide }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -40;
    tmp.add(ground);
    this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
    const rt = this.pmrem.fromScene(tmp, 0.02, 1, 1200);
    ground.geometry.dispose(); (ground.material as THREE.Material).dispose(); boost.dispose(); if (fill) { fill.geometry.dispose(); (fill.material as THREE.Material).dispose(); }
    this.skyEnvCache.set(sky, rt);
    // keep three skies (about 4 MB each): the one you are under and the regions either side
    for (const [k, old] of this.skyEnvCache) {
      if (this.skyEnvCache.size <= 3) break;
      if (k === sky) continue;
      old.dispose();
      this.skyEnvCache.delete(k);
    }
    this.scene.environment = rt.texture;
  }

  /**
   * Gets every shader, shadow shader, mesh and texture ready before play, so nothing compiles or uploads
   * mid-fight. Shaders are compiled for the off-screen target the composer draws into (compiling for the
   * canvas gives a different shader variant that is never used), then one frame is drawn with every hidden
   * object shown and nothing culled. Lights keep their real visibility: the number of lights is part of
   * every lit shader, so it must match what play will use.
   */
  async prewarm(): Promise<void> {
    const scene = this.scene;
    const litBefore = new Set<THREE.Object3D>();
    scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) litBefore.add(o); });
    const shown: THREE.Object3D[] = [];
    const unculled: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible && !(o as THREE.Light).isLight) { o.visible = true; shown.push(o); }
      if (o.frustumCulled && ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite || (o as THREE.Line).isLine)) { o.frustumCulled = false; unculled.push(o); }
    });
    const dimmed: THREE.Object3D[] = [];
    scene.traverseVisible((o) => { if ((o as THREE.Light).isLight && !litBefore.has(o)) dimmed.push(o); });
    for (const o of dimmed) o.visible = false;
    try {
      const prev = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.composer.readBuffer);
      try { await this.renderer.compileAsync(scene, this.camera); } finally { this.renderer.setRenderTarget(prev); }
      this.render();
    } catch { /* anything left compiles on first draw instead */ } finally {
      for (const o of shown) o.visible = false;
      for (const o of unculled) o.frustumCulled = true;
      for (const o of dimmed) o.visible = true;
    }
  }

  get shadowMapSize(): number {
    return this.opts.shadowMapSize;
  }

  setBloom(on: boolean): void {
    this.bloomPass.enabled = on;
  }

  render(): void {
    if (this.gradePass) this.gradePass.uniforms.time.value = (this.time = (this.time + 0.016) % 100);
    this.composer.render();
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => !x.userData.shared && x.dispose());
      else if (mat && !mat.userData.shared) mat.dispose();
    });
    this.envRT.dispose();
    for (const rt of this.skyEnvCache.values()) rt.dispose();
    this.skyEnvCache.clear();
    this.pmrem?.dispose();
    this.aoPass?.dispose();
    this.smaaPass?.dispose();
    this.fxaaPass?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
