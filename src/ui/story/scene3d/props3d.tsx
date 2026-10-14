// Предметы комнаты: монитор 24" 2019 года (Dell P2419H), клавиатура TKL, мышь, коврик, стол, стул, кровать,
// а также готовые CC0-модели с Poly Haven (лампа, коробка, книги, растение, тетрадь; см. public/assets/CREDITS.md).
// Модели грузятся через useGLTF; пока файл не пришёл, на месте стоит простая заглушка.

import { RoundedBox, useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Suspense, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { MAT, blobTex, cached, canvasTex, pbr, rng } from './materials';

const MODELS = '/assets/models/';
export const MODEL_FILES = ['cardboard_box_01', 'desk_lamp_arm_01', 'potted_plant_04', 'book_encyclopedia_set_01', 'binder_notebook'] as const;

// ---------- Готовые модели ----------

function Gltf({ name, onLoad }: { name: (typeof MODEL_FILES)[number]; onLoad?: (scene: THREE.Object3D) => void }) {
  const { scene } = useGLTF(`${MODELS}${name}.glb`);
  const obj = useMemo(() => scene.clone(true), [scene]);
  useLayoutEffect(() => {
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.frustumCulled = true;
    });
    onLoad?.(obj);
  }, [obj, onLoad]);
  return <primitive object={obj} />;
}

/** Модель с заглушкой на время загрузки. */
export function Prop({ name, fallback, position, rotation, scale, onLoad }: { name: (typeof MODEL_FILES)[number]; fallback?: ReactNode; position?: [number, number, number]; rotation?: [number, number, number]; scale?: number; onLoad?: (o: THREE.Object3D) => void }) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <Suspense fallback={fallback ?? null}>
        <Gltf name={name} onLoad={onLoad} />
      </Suspense>
    </group>
  );
}

/** Настольная лампа с Poly Haven; свет ставится в плафон, плафон светится, пока есть ток. */
export function DeskLamp({ position, rotation, scale = 1, on, power, color }: { position: [number, number, number]; rotation?: [number, number, number]; scale?: number; on: boolean; power: number; color: string }) {
  const light = useRef<THREE.PointLight>(null);
  const bulbMats = useRef<THREE.MeshStandardMaterial[]>([]);
  const onLoad = useMemo(
    () => (obj: THREE.Object3D) => {
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3();
      const inv = new THREE.Matrix4().copy(obj.parent?.matrixWorld ?? new THREE.Matrix4()).invert();
      bulbMats.current = [];
      obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.name?.includes('light')) {
          const em = mat.clone();
          em.emissive = new THREE.Color(color);
          em.emissiveIntensity = 1.4;
          m.material = em;
          bulbMats.current.push(em);
          const b = new THREE.Box3().setFromObject(m);
          box.union(b);
        }
      });
      if (!box.isEmpty() && light.current) {
        const c = box.getCenter(new THREE.Vector3()).applyMatrix4(inv);
        light.current.position.set(c.x, c.y - 0.03, c.z);
      }
    },
    [color],
  );
  useFrame(() => {
    for (const m of bulbMats.current) m.emissiveIntensity = on ? 1.4 : 0;
  });
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <Prop
        name="desk_lamp_arm_01"
        onLoad={onLoad}
        fallback={
          <mesh position={[0, 0.015, 0]} material={MAT.anodBlack}>
            <cylinderGeometry args={[0.07, 0.08, 0.03, 16]} />
          </mesh>
        }
      />
      <pointLight ref={light} position={[0, 0.45, 0.2]} color={color} intensity={on ? power : 0} distance={6} decay={1.5} />
    </group>
  );
}

// ---------- Монитор ----------

export const SCREEN_W = 0.527;
export const SCREEN_H = 0.296;

function monitorBackTex(): THREE.CanvasTexture {
  return canvasTex('mon-back', 256, 256, (c, w, h) => {
    c.fillStyle = '#1d1e21';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#26282c';
    for (let i = 0; i < 40; i++) {
      c.beginPath();
      c.moveTo(0, i * 7);
      c.lineTo(w, i * 7);
      c.stroke();
    }
  });
}

function monitorLogo(): THREE.CanvasTexture {
  return canvasTex('mon-logo', 128, 32, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = '#8f949a';
    c.font = 'bold 22px Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('DELLA', w / 2, h / 2);
  });
}

/**
 * Монитор 23,8": рамки 5 мм с трёх сторон, «подбородок» 20 мм, прямоугольное основание и стойка.
 * Начало - центр основания на столе; экран смотрит на +z. Центр экрана - на высоте screenY.
 */
export function Monitor3D({ screen, screenY, tripped }: { screen: ReactNode; screenY: number; tripped: boolean }) {
  const pw = SCREEN_W + 0.011;
  const ph = SCREEN_H + 0.0054 + 0.02;
  const pcy = screenY - (0.02 - 0.0054) / 2;
  return (
    <group>
      {/* Основание и стойка */}
      <RoundedBox args={[0.21, 0.016, 0.17]} radius={0.006} smoothness={3} position={[0, 0.008, -0.01]} material={MAT.anodBlack} />
      <RoundedBox args={[0.06, screenY - 0.05, 0.022]} radius={0.008} smoothness={3} position={[0, (screenY - 0.05) / 2 + 0.01, -0.07]} rotation={[-0.06, 0, 0]} material={MAT.aluDark} />
      <mesh position={[0, 0.03, -0.07]} rotation={[Math.PI / 2, 0, 0]} material={MAT.anodBlack}>
        <torusGeometry args={[0.012, 0.004, 6, 16]} />
      </mesh>
      {/* Корпус экрана: тонкая панель и утолщение сзади */}
      <RoundedBox args={[pw, ph, 0.012]} radius={0.004} smoothness={3} position={[0, pcy, 0]} material={MAT.plastic} />
      <RoundedBox args={[pw * 0.72, ph * 0.66, 0.03]} radius={0.01} smoothness={3} position={[0, pcy - 0.02, -0.018]}>
        <meshStandardMaterial map={monitorBackTex()} roughness={0.6} />
      </RoundedBox>
      <mesh position={[0, pcy - ph / 2 + 0.008, 0.0062]}>
        <planeGeometry args={[0.06, 0.012]} />
        <meshStandardMaterial map={monitorLogo()} transparent metalness={0.5} roughness={0.4} />
      </mesh>
      {/* Экран */}
      <group position={[0, screenY, 0.0062]}>{screen}</group>
      {/* Кнопки и огонёк питания на подбородке справа */}
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} position={[0.17 + i * 0.016, pcy - ph / 2 + 0.002, 0.004]} material={MAT.plasticGrey}>
          <boxGeometry args={[0.008, 0.002, 0.004]} />
        </mesh>
      ))}
      <mesh position={[0.24, pcy - ph / 2 + 0.008, 0.0063]}>
        <circleGeometry args={[0.0018, 12]} />
        <meshBasicMaterial color={tripped ? '#3a2a10' : '#f2f2f2'} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------- Клавиатура и мышь ----------

/** Раскладка TKL: [ширина в единицах клавиш, отступ перед клавишей] по рядам. */
const KEY_ROWS: [number, number][][] = [
  [[1, 0], [1, 1], [1, 0], [1, 0], [1, 0], [1, 0.5], [1, 0], [1, 0], [1, 0], [1, 0.5], [1, 0], [1, 0], [1, 0], [1, 0.25], [1, 0], [1, 0]],
  [...Array.from({ length: 13 }, () => [1, 0] as [number, number]), [2, 0], [1, 0.25], [1, 0], [1, 0]],
  [[1.5, 0], ...Array.from({ length: 12 }, () => [1, 0] as [number, number]), [1.5, 0], [1, 0.25], [1, 0], [1, 0]],
  [[1.75, 0], ...Array.from({ length: 11 }, () => [1, 0] as [number, number]), [2.25, 0]],
  [[2.25, 0], ...Array.from({ length: 10 }, () => [1, 0] as [number, number]), [2.75, 0], [1, 1.25]],
  [[1.25, 0], [1.25, 0], [1.25, 0], [6.25, 0], [1.25, 0], [1.25, 0], [1.25, 0], [1.25, 0], [1, 0.25], [1, 0], [1, 0]],
];

/** Клавиатура 360 × 130 мм: алюминиевая плита, 87 колпачков одним InstancedMesh, слабая красная подсветка. */
export function Keyboard({ on }: { on: boolean }) {
  const U = 0.019;
  const keys = useMemo(() => {
    const out: { x: number; z: number; w: number }[] = [];
    KEY_ROWS.forEach((row, r) => {
      let x = 0;
      const z = r === 0 ? 0 : r * U + 0.004;
      for (const [w, gap] of row) {
        x += gap * U;
        out.push({ x: x + (w * U) / 2, z, w });
        x += w * U;
      }
    });
    return out;
  }, []);
  const ref = useRef<THREE.InstancedMesh>(null);
  const capGeo = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 0.008, 0.0165, 1, 1, 1);
    // Сужение колпачка кверху
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.82);
    g.computeVertexNormals();
    return g;
  }, []);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const t = new THREE.Matrix4();
    keys.forEach((k, i) => {
      t.compose(new THREE.Vector3(k.x - 0.17, 0.0255, k.z - 0.055), new THREE.Quaternion(), new THREE.Vector3(k.w * U - 0.0025, 1, 1));
      m.setMatrixAt(i, t);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [keys]);
  const capMat = cached('keycap', () => new THREE.MeshStandardMaterial({ color: '#1a1b1e', roughness: 0.72, metalness: 0 }));
  const glow = cached('kb-glow', () => new THREE.MeshBasicMaterial({ color: '#c0261c', transparent: true, opacity: 0.55, toneMapped: false }));
  glow.opacity = on ? 0.55 : 0;
  return (
    <group>
      <RoundedBox args={[0.36, 0.022, 0.13]} radius={0.005} smoothness={3} position={[0, 0.011, 0]} material={MAT.anodBlack} />
      <mesh position={[0, 0.0222, 0]} rotation={[-Math.PI / 2, 0, 0]} material={glow}>
        <planeGeometry args={[0.345, 0.118]} />
      </mesh>
      <instancedMesh ref={ref} args={[capGeo, capMat, keys.length]} />
    </group>
  );
}

/** Мышь 117 × 62 × 38 мм: обтекаемый корпус, колесо, разделение кнопок. */
export function Mouse() {
  const geo = useMemo(() => {
    const g = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      // Спереди уже и ниже, сзади горб
      const k = 1 - Math.max(0, -z) * 0.25;
      p.setX(i, p.getX(i) * 0.031 * k);
      p.setY(i, p.getY(i) * 0.036 * (1 - Math.max(0, -z) * 0.35));
      p.setZ(i, z * 0.058);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  return (
    <group>
      <mesh geometry={geo} material={cached('mouse', () => new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.42, metalness: 0.05 }))} />
      <mesh position={[0, 0.03, -0.028]} rotation={[0, 0, Math.PI / 2]} material={MAT.rubber}>
        <cylinderGeometry args={[0.0085, 0.0085, 0.006, 16]} />
      </mesh>
      <mesh position={[0, 0.0315, -0.038]} material={cached('mouse-gap', () => new THREE.MeshBasicMaterial({ color: '#050505' }))}>
        <boxGeometry args={[0.0012, 0.004, 0.04]} />
      </mesh>
    </group>
  );
}

// ---------- Стол, стул, кровать ----------

export function woodTex(key: string, base: string, dark: string): THREE.CanvasTexture {
  return canvasTex(key, 1024, 512, (c, w, h) => {
    const r = rng(key.length * 97);
    c.fillStyle = base;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = dark;
    for (let i = 0; i < 140; i++) {
      const y = r() * h;
      c.globalAlpha = 0.08 + r() * 0.15;
      c.lineWidth = 0.6 + r() * 2.2;
      c.beginPath();
      c.moveTo(0, y);
      for (let x = 0; x <= w; x += 64) c.lineTo(x, y + Math.sin((x / w) * Math.PI * (1 + r() * 3)) * (4 + r() * 8));
      c.stroke();
    }
    c.globalAlpha = 1;
  });
}

export function fabricTex(key: string, base: string): THREE.CanvasTexture {
  return canvasTex(
    key,
    256,
    256,
    (c, w, h) => {
      const r = rng(key.length * 31);
      c.fillStyle = base;
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 4000; i++) {
        c.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
        c.fillRect(r() * w, r() * h, 2, 1);
      }
    },
    { repeat: [3, 3] },
  );
}

/** Офисный стул: пятилучевая крестовина с роликами, газлифт, сиденье, спинка, подлокотники. */
export function OfficeChair() {
  const fabric = cached('chair-fabric', () => new THREE.MeshStandardMaterial({ map: fabricTex('chair', '#2b2d31'), roughness: 0.95 }));
  return (
    <group>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return (
          <group key={i} rotation={[0, a, 0]}>
            <mesh position={[0.15, 0.07, 0]} rotation={[0, 0, -0.08]} material={MAT.plastic}>
              <boxGeometry args={[0.3, 0.025, 0.035]} />
            </mesh>
            <mesh position={[0.29, 0.028, 0]} material={MAT.plastic}>
              <sphereGeometry args={[0.025, 12, 8]} />
            </mesh>
          </group>
        );
      })}
      <mesh position={[0, 0.25, 0]} material={MAT.nickel}>
        <cylinderGeometry args={[0.018, 0.018, 0.3, 12]} />
      </mesh>
      <mesh position={[0, 0.14, 0]} material={MAT.plastic}>
        <cylinderGeometry args={[0.028, 0.035, 0.1, 12]} />
      </mesh>
      <RoundedBox args={[0.5, 0.075, 0.48]} radius={0.03} smoothness={3} position={[0, 0.45, 0]} material={fabric} />
      <RoundedBox args={[0.46, 0.6, 0.06]} radius={0.04} smoothness={3} position={[0, 0.82, 0.25]} rotation={[-0.12, 0, 0]} material={fabric} />
      <mesh position={[0, 0.56, 0.24]} rotation={[-0.15, 0, 0]} material={MAT.plastic}>
        <boxGeometry args={[0.06, 0.2, 0.025]} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.26, 0, 0]}>
          <mesh position={[0, 0.54, 0.05]} material={MAT.plastic}>
            <boxGeometry args={[0.025, 0.16, 0.03]} />
          </mesh>
          <RoundedBox args={[0.06, 0.025, 0.24]} radius={0.01} smoothness={2} position={[0, 0.63, 0.02]} material={MAT.plastic} />
        </group>
      ))}
    </group>
  );
}

/** Кровать: деревянная рама, матрас, одеяло со складкой, подушка. Начало - центр на полу. */
export function Bed() {
  const wood = cached('bed-wood', () => new THREE.MeshStandardMaterial({ map: woodTex('bed-wood', '#6a5442', '#3e2f23'), roughness: 0.65 }));
  const sheet = cached('bed-sheet', () => new THREE.MeshStandardMaterial({ map: fabricTex('sheet', '#c7c1b4'), roughness: 0.95 }));
  const blanket = cached('bed-blanket', () => new THREE.MeshStandardMaterial({ map: fabricTex('blanket', '#4c6563'), roughness: 0.95 }));
  return (
    <group>
      <RoundedBox args={[1.0, 0.3, 2.0]} radius={0.02} smoothness={2} position={[0, 0.17, 0]} material={wood} />
      <RoundedBox args={[1.0, 0.8, 0.06]} radius={0.02} smoothness={2} position={[0, 0.4, -1.0]} material={wood} />
      <RoundedBox args={[0.94, 0.16, 1.9]} radius={0.05} smoothness={3} position={[0, 0.39, 0.02]} material={sheet} />
      <RoundedBox args={[0.99, 0.08, 1.25]} radius={0.035} smoothness={3} position={[0, 0.49, 0.33]} rotation={[0.01, 0, 0]} material={blanket} />
      <RoundedBox args={[0.99, 0.06, 0.2]} radius={0.03} smoothness={3} position={[0, 0.51, -0.24]} rotation={[0, 0.02, 0]} material={blanket} />
      <RoundedBox args={[0.6, 0.12, 0.36]} radius={0.055} smoothness={4} position={[0, 0.53, -0.72]} rotation={[-0.15, 0.04, 0]} material={sheet} />
      {[-0.46, 0.46].map((x) => (
        <mesh key={x} position={[x, 0.02, 0.96]} material={wood}>
          <boxGeometry args={[0.06, 0.04, 0.06]} />
        </mesh>
      ))}
    </group>
  );
}

/** Шторы: волнистое полотно. */
export function Curtain({ width, height, color }: { width: number; height: number; color: string }) {
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(width, height, 24, 1);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / width) * Math.PI * 9) * 0.025);
    g.computeVertexNormals();
    return g;
  }, [width, height]);
  return <mesh geometry={geo} material={pbr(color, 0, 0.95, { side: THREE.DoubleSide })} />;
}

/** Мягкая тень под предметом. */
export function Blob({ w, d, position, opacity = 0.55 }: { w: number; d: number; position: [number, number, number]; opacity?: number }) {
  const mat = cached(`blob-${opacity}`, () => new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, opacity, toneMapped: false }));
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} material={mat} renderOrder={1}>
      <planeGeometry args={[w, d]} />
    </mesh>
  );
}

for (const f of MODEL_FILES) useGLTF.preload(`${MODELS}${f}.glb`);
