import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { MechModel } from '../mech/MechModel';
import { skyDome } from '../arena/IndustrialArena';
import { glowMaterial } from '../engine/materials';
import type { Loadout } from '../mech/types';

/**
 * Live background for the menus: your own frame standing in the ash at dusk next to a lit beacon,
 * embers drifting up, the camera slowly swaying. Pure decoration: no input, cheap to render.
 */
export function MenuBackdrop({ loadout }: { loadout: Loadout }) {
  const ref = useRef<HTMLDivElement>(null);
  const api = useRef<{ setLoadout(l: Loadout): void } | null>(null);

  useEffect(() => {
    const el = ref.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#1c1311');
    scene.fog = new THREE.Fog('#2b1a15', 18, 120);
    const sunDir = new THREE.Vector3(-0.3, 0.12, -1).normalize();
    scene.add(skyDome('#0c0a10', '#8a3c1e', '#1a120f', sunDir, new THREE.Color(1.0, 0.42, 0.16)));
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 1200);

    // lighting: low orange sun behind the frame for a strong rim, cool fill from the camera side
    scene.add(new THREE.HemisphereLight('#7a6a78', '#1a100c', 0.55));
    const rim = new THREE.DirectionalLight('#ff8f4a', 4.2);
    rim.position.set(-6, 7, -14);
    rim.castShadow = true;
    rim.shadow.mapSize.set(1024, 1024);
    Object.assign(rim.shadow.camera, { left: -10, right: 10, top: 12, bottom: -2, near: 1, far: 40 });
    const fill = new THREE.DirectionalLight('#7f9fd0', 1.1);
    fill.position.set(8, 5, 10);
    scene.add(rim, fill);

    // ground: dark ash with a slight sheen
    const ground = new THREE.Mesh(new THREE.CircleGeometry(160, 48), new THREE.MeshStandardMaterial({ color: '#2a221e', roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // distant cliffs and broken towers
    const rockMat = new THREE.MeshStandardMaterial({ color: '#17110f', roughness: 1 });
    let s = 7;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 26; i++) {
      const a = -Math.PI * 0.95 + (i / 25) * Math.PI * 0.9;
      const d = 55 + rnd() * 50;
      const h = 10 + rnd() * 26;
      const m = rnd() < 0.35
        ? new THREE.Mesh(new THREE.BoxGeometry(4 + rnd() * 6, h * 1.4, 4 + rnd() * 6), rockMat)
        : new THREE.Mesh(new THREE.ConeGeometry(8 + rnd() * 10, h, 5), rockMat);
      m.position.set(Math.cos(a) * d, m.geometry.type === 'BoxGeometry' ? h * 0.7 : h / 2, Math.sin(a) * d);
      m.rotation.y = rnd() * Math.PI;
      scene.add(m);
    }
    // low slabs near the frame
    for (const [x, z, w, h, r] of [[-9, -3, 3, 1.2, 0.4], [5, -6, 4, 0.8, -0.3], [-14, 4, 2.5, 2.2, 0.9], [9, 3, 2, 0.6, 0.2]] as const) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.8), rockMat);
      m.position.set(x, h / 2 - 0.1, z);
      m.rotation.set(0.1, r, 0.05);
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
    }

    // the beacon: a mast with a slowly turning glowing ring
    const beacon = new THREE.Group();
    beacon.position.set(-5.5, 0, -4.5);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 5.2, 8), new THREE.MeshStandardMaterial({ color: '#2c2826', metalness: 0.7, roughness: 0.4 }));
    mast.position.y = 2.6;
    mast.castShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.11, 8, 28), glowMaterial('#ffb347', 5));
    ring.position.y = 4.6;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.6, 0.5, 8), rockMat);
    base.receiveShadow = true;
    const glow = new THREE.PointLight('#ff9a40', 28, 18, 1.6);
    glow.position.y = 4.4;
    beacon.add(mast, ring, base, glow);
    scene.add(beacon);

    // embers rising
    const N = 420;
    const pos = new Float32Array(N * 3);
    const vel = new Float32Array(N);
    const reset = (i: number, y?: number) => {
      pos[i * 3] = (Math.random() - 0.5) * 40;
      pos[i * 3 + 1] = y ?? Math.random() * 14;
      pos[i * 3 + 2] = (Math.random() - 0.7) * 30;
      vel[i] = 0.4 + Math.random() * 1.1;
    };
    for (let i = 0; i < N; i++) reset(i);
    const pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pmat = new THREE.PointsMaterial({ color: '#ff8a3a', size: 0.09, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
    const embers = new THREE.Points(pgeo, pmat);
    scene.add(embers);

    let model: MechModel | null = null;
    let height = 6;
    const setLoadout = (l: Loadout) => {
      if (model) { model.root.removeFromParent(); model.dispose(); }
      model = new MechModel(l);
      model.root.rotation.y = 0.55;
      model.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      scene.add(model.root);
      height = model.height;
    };
    api.current = { setLoadout };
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

    let raf = 0, last = performance.now(), t = 0;
    const look = new THREE.Vector3();
    const zero = new THREE.Vector3();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      // frame the mech on the right; on narrow screens keep it centred
      const wide = camera.aspect > 1.2;
      const dist = height * 1.75 + 6;
      const sway = Math.sin(t * 0.12) * 0.25;
      camera.position.set(Math.sin(0.35 + sway) * dist, height * 0.42, Math.cos(0.35 + sway) * dist);
      look.set(wide ? -height * 0.55 : 0, height * 0.55, 0);
      camera.lookAt(look);
      model?.update(dt, { localVel: zero, grounded: true, boost: 0, twist: Math.sin(t * 0.4) * 0.12, aimPitch: Math.sin(t * 0.25) * 0.06, aimDistance: 60 });
      ring.rotation.y = t * 0.8;
      ring.rotation.x = Math.PI / 2 + Math.sin(t) * 0.2;
      glow.intensity = 26 + Math.sin(t * 7) * 2 + Math.sin(t * 13) * 1.5;
      for (let i = 0; i < N; i++) {
        pos[i * 3 + 1] += vel[i] * dt;
        pos[i * 3] += Math.sin(t * 0.7 + i) * dt * 0.3;
        if (pos[i * 3 + 1] > 16) reset(i, 0);
      }
      pgeo.attributes.position.needsUpdate = true;
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      model?.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { api.current?.setLoadout(loadout); }, [loadout]);

  return <div className="menu-backdrop" ref={ref} />;
}
