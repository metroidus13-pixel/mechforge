import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MechModel } from '../mech/MechModel';
import { isUltra } from '../engine/gfxTier';
import type { Loadout } from '../mech/types';
import { initPhysics } from '../physics/Physics';
import { buildHangar } from './hangarScene';

/** Inspection camera presets. */
export type InspectView = 'full' | 'head' | 'torso' | 'arms' | 'legs' | 'rear';
const VIEWS: { id: InspectView; label: string }[] = [
  { id: 'full', label: 'FULL' }, { id: 'head', label: 'HEAD' }, { id: 'torso', label: 'TORSO' },
  { id: 'arms', label: 'ARMS' }, { id: 'legs', label: 'LEGS' }, { id: 'rear', label: 'REAR' },
];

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
  /** Show the inspection camera bar (view presets; double-click a part to focus it). */
  inspect?: boolean;
}

export function MechPreview({ loadout, autoRotate = true, onPick, onHoverSlot, selected = null, inspect = false }: PreviewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const api = useRef<{ setLoadout: (l: Loadout) => void; view: (v: InspectView) => void } | null>(null);
  const [view, setView] = useState<InspectView>('full');
  const cb = useRef({ onPick, onHoverSlot, selected });
  const inspectRef = useRef(inspect);
  inspectRef.current = inspect;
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
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMappingExposure = 0.86;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.32;
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
    camera.position.set(9, 6, 14);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 2.2;
    controls.maxDistance = 28;
    controls.maxPolarAngle = Math.PI * 0.53;
    controls.zoomSpeed = 0.8;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 0.8;

    // the bay: gantries, crane, service pad and work lights (see hangarScene)
    scene.background = new THREE.Color('#151a1f');
    scene.fog = new THREE.Fog('#151a1f', 24, 60);
    const hangar = buildHangar();
    scene.add(hangar.group);
    scene.fog = new THREE.Fog('#1b1f25', 30, 110); // a little hall haze for depth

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
    // ── inspection camera: presets and focus, eased so the eye can follow ──
    let curView: InspectView = 'full';
    let tween: { target: THREE.Vector3; pos: THREE.Vector3; t: number } | null = null;
    const wp = new THREE.Vector3();
    const framing = (v: InspectView): { target: THREE.Vector3; az: number; el: number; dist: number } => {
      const m = model!;
      m.root.updateMatrixWorld(true);
      const h = m.height;
      switch (v) {
        case 'head': return { target: m.head.getWorldPosition(wp).clone().add(new THREE.Vector3(0, 0.15, 0)), az: 0.4, el: 0.1, dist: 4.4 };
        case 'torso': return { target: m.torso.getWorldPosition(wp).clone().add(new THREE.Vector3(0, 1.2, 0)), az: 0.5, el: 0.08, dist: 6.2 };
        case 'arms': {
          const arm = m.root.getObjectByName('arm1');
          const t = arm ? arm.getWorldPosition(wp).clone().add(new THREE.Vector3(0.2, -0.9, 0.6)) : new THREE.Vector3(1.5, h * 0.6, 0);
          return { target: t, az: 0.85, el: 0.06, dist: 5.6 };
        }
        case 'legs': return { target: new THREE.Vector3(0, m.hipHeight * 0.5, 0), az: 0.45, el: 0.02, dist: 7.0 };
        case 'rear': return { target: new THREE.Vector3(0, h * 0.58, 0), az: Math.PI + 0.7, el: 0.14, dist: Math.min(9, h * 1.6) };
        default: return { target: new THREE.Vector3(0, h * 0.5, 0), az: 0.6, el: 0.12, dist: h * 2.05 };
      }
    };
    const goTo = (target: THREE.Vector3, az: number, el: number, dist: number, instant = false) => {
      const pos = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(target);
      if (instant) { controls.target.copy(target); camera.position.copy(pos); tween = null; return; }
      tween = { target, pos, t: 0 };
    };
    const view = (v: InspectView) => {
      if (!model) return;
      curView = v;
      controls.autoRotate = autoRotate && v === 'full';
      const f = framing(v);
      goTo(f.target, f.az, f.el, f.dist);
    };
    controls.addEventListener('start', () => { tween = null; });
    /** Double-click a part: frame its bounding box. */
    const onDbl = (e: MouseEvent) => {
      if (!model || !inspectRef.current) return;
      const sl = slotAt(e as PointerEvent);
      if (!sl) return;
      const box = new THREE.Box3();
      const tb = new THREE.Box3();
      model.root.updateMatrixWorld(true);
      model.root.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh || !o.visible) return;
        let t: THREE.Object3D | null = o;
        while (t && !t.userData.slot) t = t.parent;
        if (t && t.userData.slot === sl) box.union(tb.setFromObject(o, false));
      });
      if (box.isEmpty()) return;
      const size = box.getSize(new THREE.Vector3()).length();
      const c = box.getCenter(new THREE.Vector3());
      const off = camera.position.clone().sub(controls.target);
      const az = Math.atan2(off.x, off.z), el = Math.asin(THREE.MathUtils.clamp(off.y / Math.max(0.01, off.length()), -0.3, 0.9));
      controls.autoRotate = false;
      curView = 'full';
      goTo(c, az, el, Math.max(2.6, size * 1.5));
    };
    renderer.domElement.addEventListener('dblclick', onDbl);
    const setLoadout = (l: Loadout) => {
      const first = !model;
      if (model) model.dispose();
      model = new MechModel(l);
      scene.add(model.root);
      hangar.aimAt(model.height * 0.55);
      if (first) { const f = framing('full'); goTo(f.target, f.az, f.el, f.dist, true); }
      else if (curView !== 'full') { const f = framing(curView); goTo(f.target, f.az, f.el, f.dist); }
    };
    api.current = { setLoadout, view };
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__preview = { get model() { return model; }, camera, renderer, selBox, controls, scene };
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
      if (tween) {
        tween.t = Math.min(1, tween.t + dt * 2.2);
        const k = 1 - Math.pow(1 - tween.t, 3);
        controls.target.lerp(tween.target, k * 0.35 + (tween.t >= 1 ? 1 : 0));
        camera.position.lerp(tween.pos, k * 0.35 + (tween.t >= 1 ? 1 : 0));
        if (tween.t >= 1) tween = null;
      }
      controls.update();
      // keep the eye inside the hall: past a wall the camera would see the building from outside
      if (!hangar.bounds.containsPoint(camera.position)) { hangar.bounds.clampPoint(camera.position, camera.position); controls.update(); }
      hangar.update(camera.position, dt);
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
      renderer.domElement.removeEventListener('dblclick', onDbl);
      hangar.dispose();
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

  return (
    <div className="mech-preview-wrap">
      <div className="mech-preview" ref={ref} />
      {inspect && (
        <div className="inspect-bar" title="Inspection camera: drag to orbit, scroll to zoom, double-click a part to focus it">
          {VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? 'sel' : ''} onClick={() => { setView(v.id); api.current?.view(v.id); }}>{v.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
