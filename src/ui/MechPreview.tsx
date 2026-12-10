import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MechModel } from '../mech/MechModel';
import { isUltra } from '../engine/gfxTier';
import type { Loadout } from '../mech/types';
import { initPhysics } from '../physics/Physics';

/**
 * Interactive 3D inspection view of a loadout: drag to rotate, scroll to zoom.
 * The model is the exact same MechModel used in combat.
 */
interface PreviewProps {
  loadout: Loadout;
  autoRotate?: boolean;
  /** Click-to-select: called with the slot tag of the clicked part (e.g. 'head', 'armL', 'w:shoulderR'). */
  onPick?: (slot: string) => void;
  onHoverSlot?: (slot: string | null) => void;
  selected?: string | null;
}

export function MechPreview({ loadout, autoRotate = true, onPick, onHoverSlot, selected = null }: PreviewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const api = useRef<{ setLoadout: (l: Loadout) => void } | null>(null);
  const cb = useRef({ onPick, onHoverSlot, selected });
  cb.current = { onPick, onHoverSlot, selected };

  useEffect(() => {
    const el = ref.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      el.innerHTML = '<div class="no-webgl">3D preview unavailable: WebGL is disabled in this browser.</div>';
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = isUltra() ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (isUltra()) renderer.toneMappingExposure = 0.95;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.6;
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
    camera.position.set(9, 6, 14);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 7;
    controls.maxDistance = 30;
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 0.8;

    const key = new THREE.DirectionalLight('#ffe7c8', 2.6);
    key.position.set(6, 12, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 12, bottom: -2 });
    const rim = new THREE.DirectionalLight('#7fb8ff', 2.0);
    rim.position.set(-8, 6, -10);
    const fill = new THREE.HemisphereLight('#9fb0c0', '#2a241e', 0.6);
    scene.add(key, rim, fill);

    // garage floor: dark grid disc with glowing ring
    const floor = new THREE.Mesh(new THREE.CircleGeometry(7, 64), new THREE.MeshStandardMaterial({ color: '#16191c', metalness: 0.6, roughness: 0.4 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(6.6, 6.75, 96), new THREE.MeshBasicMaterial({ color: '#ff8a2a' }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.01;
    scene.add(ring);
    const grid = new THREE.PolarGridHelper(6.5, 16, 6, 64, '#2e3438', '#24292d');
    grid.position.y = 0.005;
    scene.add(grid);

    let model: MechModel | null = null;
    // ── part picking ──
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const slotAt = (e: PointerEvent): string | null => {
      if (!model) return null;
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      for (const hit of ray.intersectObject(model.root, true)) {
        if (!hit.object.visible) continue;
        let o: THREE.Object3D | null = hit.object;
        while (o && !o.userData.slot) o = o.parent;
        if (o) return o.userData.slot as string;
      }
      return null;
    };
    let downAt: { x: number; y: number } | null = null;
    let lastHover: string | null = null;
    const onDown = (e: PointerEvent) => { downAt = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 5 && cb.current.onPick) {
        const sl = slotAt(e);
        if (sl) cb.current.onPick(sl);
      }
      downAt = null;
    };
    const onMove = (e: PointerEvent) => {
      if (!cb.current.onHoverSlot || e.buttons) return;
      const sl = slotAt(e);
      if (sl !== lastHover) {
        lastHover = sl;
        cb.current.onHoverSlot(sl);
        renderer.domElement.style.cursor = sl ? 'pointer' : 'grab';
      }
    };
    const onLeave = () => { if (lastHover) { lastHover = null; cb.current.onHoverSlot?.(null); } };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', onLeave);
    // selection outline: a box around every object carrying the selected slot tag
    const selBox = new THREE.Box3();
    const tmpBox = new THREE.Box3();
    const selHelper = new THREE.Box3Helper(selBox, new THREE.Color('#ff8a2a'));
    selHelper.visible = false;
    scene.add(selHelper);
    const updateSelection = () => {
      const want = cb.current.selected;
      selHelper.visible = false;
      if (!want || !model) return;
      selBox.makeEmpty();
      model.root.updateMatrixWorld(true);
      // only meshes whose nearest tagged ancestor is the wanted slot (a torso tag must not swallow the arms it carries)
      model.root.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh || !o.visible) return;
        let t: THREE.Object3D | null = o;
        while (t && !t.userData.slot) t = t.parent;
        if (t && t.userData.slot === want) selBox.union(tmpBox.setFromObject(o, false));
      });
      if (!selBox.isEmpty()) { selBox.expandByScalar(0.08); selHelper.visible = true; }
    };
    const setLoadout = (l: Loadout) => {
      if (model) model.dispose();
      model = new MechModel(l);
      scene.add(model.root);
      controls.target.set(0, model.height * 0.5, 0);
    };
    api.current = { setLoadout };
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__preview = { get model() { return model; }, camera, renderer, selBox };
    void initPhysics();
    setLoadout(loadout);

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0;
    let last = performance.now();
    let t = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      controls.update();
      model?.update(dt, { localVel: new THREE.Vector3(), grounded: true, boost: 0, twist: Math.sin(t * 0.5) * 0.15, aimPitch: Math.sin(t * 0.3) * 0.1, aimDistance: 60 });
      updateSelection();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      controls.dispose();
      model?.dispose();
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // rebuild when the loadout or the graphics tier (Ultra detail) changes
  const ultra = isUltra();
  useEffect(() => {
    api.current?.setLoadout(loadout);
  }, [loadout, ultra]);

  return <div className="mech-preview" ref={ref} />;
}
