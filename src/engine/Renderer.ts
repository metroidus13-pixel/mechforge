import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** Final colour grade in display space: gentle contrast S-curve, saturation, warm/cool split and vignette. */
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, contrast: { value: 1.08 }, saturation: { value: 1.1 }, vignette: { value: 0.32 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float contrast; uniform float saturation; uniform float vignette; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      col = (col - 0.5) * contrast + 0.5;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      // cool shadows, warm highlights
      col += mix(vec3(-0.012, 0.0, 0.018), vec3(0.018, 0.008, -0.012), smoothstep(0.2, 0.8, l));
      vec2 d = vUv - 0.5;
      col *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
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
  softShadows: boolean;
  /** Ultra colour grade pass (contrast, saturation, vignette). */
  grade: boolean;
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

  constructor(private container: HTMLElement, opts: Partial<RenderOptions> = {}) {
    this.opts = { bloom: true, shadows: true, pixelRatioCap: 1.75, shadowMapSize: 2048, ao: false, msaa: 4, softShadows: false, grade: false, ...opts };
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.opts.pixelRatioCap));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.opts.grade ? 0.92 : 1.0;
    this.renderer.shadowMap.enabled = this.opts.shadows;
    this.renderer.shadowMap.type = this.opts.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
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
      // only solid geometry casts AO: glows, tracers, particles and the sky (no depth write) must not darken the image
      const self = ao as unknown as { _overrideVisibility(): void; _visibilityCache: THREE.Object3D[] };
      const base = self._overrideVisibility.bind(ao);
      self._overrideVisibility = () => {
        base();
        this.scene.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (o.visible && ((o as THREE.Sprite).isSprite || (mat && !Array.isArray(mat) && !mat.depthWrite))) { o.visible = false; self._visibilityCache.push(o); }
        });
      };
      this.aoPass = ao;
      this.composer.addPass(ao);
    }
    // safety net: one bad pixel (NaN / Inf from an extreme highlight) would be smeared by bloom into
    // black blocks across the screen, so scrub them before bloom
    if (this.opts.bloom) this.composer.addPass(new ShaderPass(SanitizeShader));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.5, 0.86);
    this.bloomPass.enabled = this.opts.bloom;
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    if (this.opts.grade) this.composer.addPass(new ShaderPass(GradeShader));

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
  }

  get shadowMapSize(): number {
    return this.opts.shadowMapSize;
  }

  setBloom(on: boolean): void {
    this.bloomPass.enabled = on;
  }

  render(): void {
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
    this.aoPass?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
