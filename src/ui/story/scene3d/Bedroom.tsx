// Режим «История», глава 1: 3D-сцена спальни. Комплектующие ПК, монитор и мебель собраны в коде по реальным
// размерам (docs/3d-references.md), предметы комнаты - CC0-модели с Poly Haven (public/assets/CREDITS.md).
// Материалы физически корректные (PBR) с картой окружения, тени под предметами - мягкие пятна вместо карты теней.
// Три вида: комната целиком; монитор крупно (поверх экрана - рабочий стол из DOM); системный блок без боковой крышки.
// На монитор и системный блок можно нажать, внутри корпуса - на детали. Наведение: тонкая рамка и подпись.
// Камера перелетает между видами за 0,6 с (сразу, если в системе просят меньше движения).

import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { RigStage } from '../../../data/story/hardware';
import { GPU_L, GpuModel, gpuAnim } from './gpu3d';
import { pbr } from './materials';
import { CaseFanSlot, CaseShell, Cable, Cooler, Drives, FAN_MOUNTS, Motherboard, PC_H, PC_L, PC_W, Psu, RamStick, TRAY_Z, boardLayout, bx, by, type BoardForm, type BoardLayout } from './pc3d';
import { Bed, Blob, Curtain, DeskLamp, Keyboard, Monitor3D, Mouse, OfficeChair, Prop, SCREEN_H, SCREEN_W, woodTex } from './props3d';

export type Focus = 'room' | 'monitor' | 'case';

export interface RoomCard {
  id: string;
  /** Модель карты (gtx1080, rtx2070...): по ней выбирается вид кожуха. */
  model: string;
  on: boolean;
  server: boolean;
  fans: number;
  shroud: string;
  /** Короткое имя для таблички: «GTX 1080 Ti». */
  short: string;
  used: boolean;
}

export interface RoomPc {
  /** Id материнской платы (mb_b450...): по нему текстура и надписи. */
  board: string;
  form: BoardForm;
  pcie: number;
  ramSlots: number;
  ramCount: number;
  ramGb: number;
  cooler: string;
  fans: number;
  psuName: string;
  psuWatts: number;
}

export interface RoomView {
  stage: RigStage;
  /** Карты в слотах, по порядку слотов. */
  cards: RoomCard[];
  busy: boolean;
  tripped: boolean;
  eco: boolean;
  fan: boolean;
  /** Сеть или блок питания на пределе: на блоке питания горит красный светодиод. */
  warn: boolean;
  extension: boolean;
  pc: RoomPc;
}

/** Прямоугольник экрана монитора на холсте, px (для рабочего стола поверх). */
export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BedroomProps {
  view: RoomView;
  labels: Record<string, { t: string; d: string }>;
  focus: Focus;
  selected: string | null;
  /** Ширина панели справа в виде системного блока, px: корпус встаёт по центру оставшегося места. */
  sideInset: number;
  onPick: (id: string) => void;
  onMiss: () => void;
  onArrive: (f: Focus) => void;
  onScreenRect: (r: ScreenRect | null) => void;
}

// ---------- Палитра (приглушённая, ночная, тёплый акцент лампы) ----------
const C = {
  wall: '#56606b',
  wallBack: '#505a65',
  floor: '#6a5440',
  skirting: '#3a332d',
  metal: '#2c2e33',
  metalLight: '#8d939b',
  rug: '#6b4a42',
  shelf: '#6b5440',
  books: ['#7d5a4f', '#4f6070', '#8a7a55', '#5a6b4f', '#6e5470', '#8c4f3f', '#3f5a66'],
  led: '#86c35e',
  night: '#1d2633',
  building: '#262b33',
  litWindow: '#e8c27a',
  curtain: '#5d5468',
};

const LAMP_COLOR = '#ffc78a';
/** Сила лампы: подобрана по снимкам, чтобы стол и карты читались, а углы комнаты оставались ночными. */
const LAMP_POWER = 9;
/** Обои рабочего стола: одинаковые в 3D-текстуре и в DOM, чтобы переход с монитора был незаметным. */
export const WALLPAPER = '#2a5a7c';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const outlineMat = new THREE.LineBasicMaterial({ color: '#ffd28a', transparent: true, opacity: 0.9 });
const edgesCache = new Map<string, THREE.EdgesGeometry>();
function edgesFor(size: [number, number, number]): THREE.EdgesGeometry {
  const key = size.join(',');
  let g = edgesCache.get(key);
  if (!g) {
    g = new THREE.EdgesGeometry(new THREE.BoxGeometry(...size));
    edgesCache.set(key, g);
  }
  return g;
}

/** Надписи (плакаты): холст в текстуру. */
const texCache = new Map<string, THREE.CanvasTexture>();
function labelTexture(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  let t = texCache.get(key);
  if (!t) {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    draw(cv.getContext('2d')!);
    t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    texCache.set(key, t);
  }
  return t;
}

// ---------- Наведение и нажатия ----------

interface HotApi {
  hover: string | null;
  selected: string | null;
  enabled: (id: string) => boolean;
  setHover: (id: string | null, e?: ThreeEvent<PointerEvent>) => void;
  move: (e: ThreeEvent<PointerEvent>) => void;
  pick: (id: string) => void;
}
const HotCtx = createContext<HotApi | null>(null);

function Box({ size, position, color, rotation, rough = 0.8, metal = 0 }: { size: [number, number, number]; position: [number, number, number]; color: string; rotation?: [number, number, number]; rough?: number; metal?: number }) {
  return <mesh geometry={boxGeo} material={pbr(color, metal, rough)} position={position} rotation={rotation} scale={size} />;
}

/**
 * Невидимая коробка, на которую можно навести и нажать. Пока на неё наведено (или она выбрана), видна тонкая рамка.
 * clickable=false - только подпись при наведении.
 */
function Hot({ id, size, position, clickable = true }: { id: string; size: [number, number, number]; position: [number, number, number]; clickable?: boolean }) {
  const api = useContext(HotCtx)!;
  const on = api.enabled(id);
  const lit = on && (api.hover === id || (clickable && api.selected === id));
  return (
    <group position={position}>
      {on && (
        <mesh
          geometry={boxGeo}
          material={hitMat}
          scale={size}
          onPointerOver={(e) => {
            e.stopPropagation();
            api.setHover(id, e);
          }}
          onPointerMove={(e) => {
            e.stopPropagation();
            api.move(e);
          }}
          onPointerOut={() => api.setHover(null)}
          onClick={(e) => {
            e.stopPropagation();
            if (clickable) api.pick(id);
          }}
        />
      )}
      {lit && <lineSegments geometry={edgesFor(size)} material={outlineMat} />}
    </group>
  );
}

/** Нажатие сюда не считается «мимо»: задняя стенка корпуса в виде системного блока. */
function Blocker({ size, position }: { size: [number, number, number]; position: [number, number, number] }) {
  const api = useContext(HotCtx)!;
  return (
    <mesh
      geometry={boxGeo}
      material={hitMat}
      scale={size}
      position={position}
      onPointerOver={(e) => {
        e.stopPropagation();
        api.setHover(null);
      }}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

/** Места под карты на стенде и в стойке. */
function benchSlots(stage: RigStage): [number, number, number][] {
  if (stage === 'bench')
    return [
      [0.98, 0.46, -1.42],
      [1.32, 0.46, -1.42],
      [0.98, 0.24, -1.42],
      [1.32, 0.24, -1.42],
    ];
  return [
    [1.0, 0.72, -1.42],
    [1.34, 0.72, -1.42],
    [1.0, 0.46, -1.42],
    [1.34, 0.46, -1.42],
    [1.0, 0.2, -1.42],
    [1.34, 0.2, -1.42],
  ];
}

// ---------- Комната ----------

function textPoster(key: string, bg: string, lines: { text: string; size: number; color: string; y: number; bold?: boolean }[]): THREE.CanvasTexture {
  return labelTexture(key, 256, 360, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 256, 360);
    g.textAlign = 'center';
    for (const l of lines) {
      g.fillStyle = l.color;
      g.font = `${l.bold ? 'bold ' : ''}${l.size}px Arial, sans-serif`;
      g.fillText(l.text, 128, l.y);
    }
  });
}

function Poster({ position, size, texture, rotation }: { position: [number, number, number]; size: [number, number]; texture: THREE.Texture; rotation?: [number, number, number] }) {
  return (
    <mesh position={position} rotation={rotation}>
      <planeGeometry args={size} />
      <meshStandardMaterial map={texture} roughness={0.85} />
    </mesh>
  );
}

// Точки кабелей комнаты: постоянные, чтобы геометрия не пересоздавалась.
const ROOM_CABLES: [number, number, number][][] = [
  // Питание системного блока: с задней стенки корпуса вниз за стол, по полу к колодке.
  [
    [0.2, 0.86, -1.62],
    [0.12, 0.7, -1.9],
    [0.1, 0.2, -1.94],
    [0.05, 0.012, -1.9],
    [0.02, 0.012, -1.87],
  ],
  // Монитор - системный блок.
  [
    [-0.45, 0.85, -1.83],
    [-0.2, 0.775, -1.9],
    [0.1, 0.775, -1.86],
    [0.18, 0.92, -1.63],
  ],
  // Колодка - розетка в стене.
  [
    [-0.12, 0.012, -1.88],
    [-0.5, 0.012, -1.95],
    [-0.72, 0.18, -1.98],
  ],
];

function Desk() {
  const top = useMemo(() => new THREE.MeshStandardMaterial({ map: woodTex('desk-wood', '#7a5b40', '#4a3524'), roughness: 0.55, metalness: 0 }), []);
  const side = useMemo(() => new THREE.MeshStandardMaterial({ map: woodTex('desk-side', '#5e4531', '#3a2a1c'), roughness: 0.7 }), []);
  return (
    <group>
      <mesh position={[-0.3, 0.75, -1.6]} material={top}>
        <boxGeometry args={[2.0, 0.04, 0.72]} />
      </mesh>
      {[
        [-1.26, -1.28],
        [0.66, -1.28],
        [-1.26, -1.92],
        [0.66, -1.92],
      ].map(([x, z], i) => (
        <Box key={i} size={[0.04, 0.73, 0.04]} position={[x, 0.365, z]} color={C.metal} rough={0.5} metal={0.6} />
      ))}
      <Box size={[1.88, 0.06, 0.02]} position={[-0.3, 0.7, -1.92]} color={C.metal} rough={0.5} metal={0.6} />
      {/* Тумба с ящиками под столом слева */}
      <mesh position={[-1.0, 0.3, -1.6]} material={side}>
        <boxGeometry args={[0.4, 0.6, 0.6]} />
      </mesh>
      {[0.45, 0.25].map((y) => (
        <Box key={y} size={[0.12, 0.012, 0.012]} position={[-1.0, y, -1.296]} color="#b9b2a6" metal={0.8} rough={0.3} />
      ))}
      <Box size={[0.38, 0.004, 0.002]} position={[-1.0, 0.35, -1.299]} color="#2a1f17" />
      <Blob w={0.9} d={1.0} position={[-0.3, 0.003, -1.6]} opacity={0.35} />
      <Blob w={0.6} d={0.8} position={[-1.0, 0.004, -1.6]} opacity={0.4} />
    </group>
  );
}

function Room({ tripped }: { tripped: boolean }) {
  const neurips = useMemo(
    () =>
      textPoster('p-neurips', '#e8e1cf', [
        { text: 'NeuroIPS', size: 44, color: '#2c4a6b', y: 90, bold: true },
        { text: '2018', size: 64, color: '#b0533c', y: 170, bold: true },
        { text: 'Монреаль', size: 24, color: '#2c3238', y: 240 },
        { text: '3-8 декабря', size: 20, color: '#2c3238', y: 275 },
      ]),
    [],
  );
  const band = useMemo(
    () =>
      textPoster('p-band', '#24262b', [
        { text: 'LINKIN', size: 40, color: '#e9e4d8', y: 110, bold: true },
        { text: 'PORK', size: 56, color: '#d65a3f', y: 175, bold: true },
        { text: 'тур 2019', size: 22, color: '#bfb9ad', y: 250 },
      ]),
    [],
  );
  const game = useMemo(
    () =>
      textPoster('p-game', '#c9a24a', [
        { text: 'HALF-LIVE', size: 38, color: '#1f2226', y: 120, bold: true },
        { text: '3', size: 120, color: '#1f2226', y: 250, bold: true },
        { text: 'скоро', size: 22, color: '#1f2226', y: 310 },
      ]),
    [],
  );
  // Окна дома напротив: постоянный узор, часть горит.
  const windows = useMemo(() => {
    const out: [number, number, string][] = [];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 6; col++) {
        const lit = (row * 7 + col * 3) % 5 === 0 || (row + col) % 7 === 2;
        out.push([-0.3 + col * 0.11, -0.42 + row * 0.08, lit ? C.litWindow : '#1e232b']);
      }
    }
    return out;
  }, []);
  const floor = useMemo(() => new THREE.MeshStandardMaterial({ map: woodTex('floor', '#6a5440', '#3f2f22'), roughness: 0.7 }), []);
  useEffect(() => {
    const m = floor.map!;
    m.wrapS = m.wrapT = THREE.RepeatWrapping;
    m.repeat.set(3, 6);
    m.rotation = Math.PI / 2;
  }, [floor]);
  return (
    <group>
      {/* Пол, стены, плинтус */}
      <mesh position={[0, -0.01, 0.6]} material={floor}>
        <boxGeometry args={[7, 0.02, 6]} />
      </mesh>
      <Box size={[7, 2.7, 0.06]} position={[0, 1.35, -2.03]} color={C.wallBack} rough={0.95} />
      <Box size={[0.06, 2.7, 6]} position={[-2.63, 1.35, 0.6]} color={C.wall} rough={0.95} />
      <Box size={[7, 0.08, 0.02]} position={[0, 0.04, -1.99]} color={C.skirting} rough={0.6} />
      <Box size={[1.8, 0.012, 1.3]} position={[-0.3, 0.006, -0.3]} color={C.rug} rough={1} />
      {/* Окно: рама, ночное небо, дома с окнами, подоконник, шторы, батарея */}
      <group position={[-1.75, 1.45, -2.0]}>
        <Box size={[0.95, 1.05, 0.04]} position={[0, 0, 0]} color="#d8d2c6" rough={0.5} />
        <mesh position={[0, 0, 0.025]}>
          <planeGeometry args={[0.85, 0.95]} />
          <meshBasicMaterial color={C.night} />
        </mesh>
        <mesh position={[0.02, -0.12, 0.028]}>
          <planeGeometry args={[0.7, 0.68]} />
          <meshBasicMaterial color={C.building} />
        </mesh>
        {windows.map(([x, y, c], i) => (
          <mesh key={i} position={[x, y, 0.031]}>
            <planeGeometry args={[0.05, 0.04]} />
            <meshBasicMaterial color={c} />
          </mesh>
        ))}
        {[-0.38, -0.3, -0.18, 0.12, 0.3, 0.37].map((x, i) => (
          <mesh key={`c${i}`} position={[x, 0.27 + (i % 2) * 0.02, 0.03]}>
            <planeGeometry args={[0.012, 0.012]} />
            <meshBasicMaterial color={i % 3 === 0 ? '#f0d9a0' : '#9fb7d9'} />
          </mesh>
        ))}
        {/* Стекло с отражением */}
        <mesh position={[0, 0, 0.033]}>
          <planeGeometry args={[0.85, 0.95]} />
          <meshStandardMaterial color="#0d1218" transparent opacity={0.15} roughness={0.05} metalness={0.2} depthWrite={false} />
        </mesh>
        <Box size={[0.03, 0.95, 0.03]} position={[0, 0, 0.04]} color="#d8d2c6" rough={0.5} />
        <Box size={[0.85, 0.03, 0.03]} position={[0, 0.12, 0.04]} color="#d8d2c6" rough={0.5} />
        <Box size={[1.05, 0.04, 0.2]} position={[0, -0.54, 0.08]} color="#d8d2c6" rough={0.5} />
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.6, 0, 0.12]}>
            <Curtain width={0.3} height={1.25} color={C.curtain} />
          </group>
        ))}
        <mesh position={[0, 0.66, 0.12]} rotation={[0, 0, Math.PI / 2]} material={pbr('#2f3236', 0.7, 0.4)}>
          <cylinderGeometry args={[0.012, 0.012, 1.5, 10]} />
        </mesh>
        {/* Батарея */}
        <group position={[0, -0.95, 0.06]}>
          {Array.from({ length: 9 }, (_, i) => (
            <mesh key={i} position={[-0.32 + i * 0.08, 0, 0]} material={pbr('#d9d4ca', 0.2, 0.45)}>
              <capsuleGeometry args={[0.03, 0.34, 4, 10]} />
            </mesh>
          ))}
        </group>
      </group>
      {/* Кровать в углу */}
      <group position={[-2.0, 0, -0.4]}>
        <Bed />
        <Blob w={1.3} d={2.3} position={[0, 0.003, 0]} opacity={0.4} />
      </group>
      <Poster position={[-2.59, 1.55, -0.5]} size={[0.36, 0.5]} texture={band} rotation={[0, Math.PI / 2, 0]} />
      <Desk />
      {/* Полки: снизу набор книг и роутер, сверху книги и растение */}
      {[1.62, 1.98].map((y) => (
        <group key={y} position={[-0.55, y, -1.88]}>
          <Box size={[1.1, 0.03, 0.22]} position={[0, 0, 0]} color={C.shelf} rough={0.6} />
          {[-0.45, 0.45].map((x) => (
            <Box key={x} size={[0.02, 0.06, 0.12]} position={[x, -0.045, -0.05]} color="#2a2c30" metal={0.6} rough={0.4} />
          ))}
        </group>
      ))}
      <Prop name="book_encyclopedia_set_01" position={[-0.78, 1.635, -1.88]} />
      <group position={[-0.55, 1.98, -1.88]}>
        {Array.from({ length: 8 }, (_, i) => {
          const h = 0.17 + ((i * 37) % 7) * 0.012;
          const tilt = i === 7 ? 0.25 : 0;
          return <Box key={i} size={[0.034, h, 0.15]} position={[-0.48 + i * 0.037 + tilt * 0.04, h / 2 + 0.015, 0]} rotation={[0, 0, tilt]} color={C.books[(i + 4) % C.books.length]} rough={0.7} />;
        })}
      </group>
      <Prop name="potted_plant_04" position={[-0.14, 1.995, -1.88]} scale={0.9} />
      {/* Роутер на полке: один постоянный зелёный огонёк */}
      <group position={[-0.14, 1.652, -1.88]}>
        <Box size={[0.16, 0.032, 0.11]} position={[0, 0, 0]} color="#e6e2da" rough={0.4} />
        <Box size={[0.006, 0.12, 0.006]} position={[-0.06, 0.07, -0.04]} color="#e6e2da" rough={0.4} />
        <Box size={[0.006, 0.12, 0.006]} position={[0.06, 0.07, -0.04]} color="#e6e2da" rough={0.4} />
        <mesh position={[0.05, 0.005, 0.056]}>
          <boxGeometry args={[0.008, 0.005, 0.002]} />
          <meshBasicMaterial color={tripped ? '#24402d' : '#5ed37f'} toneMapped={false} />
        </mesh>
      </group>
      {/* Плакаты */}
      <Poster position={[0.15, 1.75, -1.995]} size={[0.42, 0.58]} texture={neurips} />
      <Poster position={[-1.15, 1.72, -1.995]} size={[0.3, 0.42]} texture={game} />
      {/* Розетка и колодка */}
      <Box size={[0.08, 0.08, 0.01]} position={[-0.72, 0.22, -1.995]} color="#e6e2da" rough={0.4} />
      <Box size={[0.3, 0.035, 0.06]} position={[0.0, 0.018, -1.87]} color="#e6e2da" rough={0.4} />
      {ROOM_CABLES.map((pts, i) => (
        <Cable key={i} points={pts} radius={0.0045} />
      ))}
      {/* Клавиатура, мышь на коврике */}
      <group position={[-0.47, 0.77, -1.4]} rotation={[0, 0.02, 0]}>
        <Keyboard on={!tripped} />
        <Blob w={0.44} d={0.2} position={[0, 0.001, 0.005]} opacity={0.5} />
      </group>
      <mesh position={[-0.05, 0.7715, -1.42]} rotation={[-Math.PI / 2, 0, 0]} material={pbr('#1c1d20', 0, 0.95)}>
        <planeGeometry args={[0.32, 0.27]} />
      </mesh>
      <group position={[-0.03, 0.773, -1.42]} rotation={[0, -0.12, 0]}>
        <Mouse />
        <Blob w={0.09} d={0.14} position={[0, 0.0005, 0]} opacity={0.6} />
      </group>
      <Cable
        points={[
          [-0.035, 0.785, -1.48],
          [-0.05, 0.778, -1.6],
          [-0.12, 0.775, -1.75],
          [-0.2, 0.775, -1.86],
        ]}
        radius={0.0018}
      />
      {/* Тетрадь и ручка, кружка, наушники */}
      <Prop name="binder_notebook" position={[-0.95, 0.77, -1.42]} rotation={[0, 0.25, 0]} />
      <group position={[-1.12, 0.77, -1.62]}>
        <mesh position={[0, 0.05, 0]} material={pbr('#a8553f', 0, 0.25)}>
          <cylinderGeometry args={[0.04, 0.038, 0.1, 24, 1, true]} />
        </mesh>
        <mesh position={[0, 0.002, 0]} material={pbr('#a8553f', 0, 0.25)}>
          <cylinderGeometry args={[0.038, 0.038, 0.004, 24]} />
        </mesh>
        <mesh position={[0, 0.085, 0]} rotation={[Math.PI / 2, 0, 0]} material={pbr('#2a1a12', 0, 0.15)}>
          <circleGeometry args={[0.037, 24]} />
        </mesh>
        <mesh position={[0.045, 0.05, 0]} material={pbr('#a8553f', 0, 0.25)}>
          <torusGeometry args={[0.022, 0.006, 8, 16]} />
        </mesh>
        <Blob w={0.12} d={0.12} position={[0, 0.001, 0]} opacity={0.5} />
      </group>
      <mesh position={[-1.18, 0.79, -1.85]} rotation={[0, 0.3, 0]} material={pbr('#26282c', 0.2, 0.5)}>
        <torusGeometry args={[0.08, 0.008, 8, 24, Math.PI]} />
      </mesh>
      {/* Стул */}
      <group position={[-0.62, 0, -0.98]} rotation={[0, 0.25, 0]}>
        <OfficeChair />
        <Blob w={0.7} d={0.7} position={[0, 0.003, 0]} opacity={0.45} />
      </group>
      {/* Коробка с деталями под столом */}
      <Prop name="cardboard_box_01" position={[0.42, 0, -1.76]} rotation={[0, 0.15, 0]} scale={0.75} />
      <Blob w={0.45} d={0.5} position={[0.42, 0.003, -1.76]} opacity={0.5} />
      {/* Мусорная корзина с бумагой */}
      <group position={[0.85, 0, -1.0]}>
        <mesh position={[0, 0.13, 0]} material={pbr('#3a3d43', 0.6, 0.45, { side: THREE.DoubleSide })}>
          <cylinderGeometry args={[0.12, 0.1, 0.26, 24, 1, true]} />
        </mesh>
        <mesh position={[0, 0.005, 0]} material={pbr('#3a3d43', 0.6, 0.45)}>
          <cylinderGeometry args={[0.1, 0.1, 0.01, 24]} />
        </mesh>
        <mesh position={[0.02, 0.24, 0]} material={pbr('#e8e4dc', 0, 0.9)}>
          <icosahedronGeometry args={[0.04, 1]} />
        </mesh>
        <Blob w={0.3} d={0.3} position={[0, 0.003, 0]} opacity={0.5} />
      </group>
    </group>
  );
}

// ---------- Монитор ----------

/** Центр экрана над столом, м. */
const SCREEN_Y = 0.3;
const MON_POS: [number, number, number] = [-0.45, 0.77, -1.75];

function drawDesktop(g: CanvasRenderingContext2D, w: number, h: number, busy: boolean): void {
  g.fillStyle = WALLPAPER;
  g.fillRect(0, 0, w, h);
  ['#e0a63a', '#3f8fd8', '#c7613f', '#5aa868'].forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(14, 12 + i * 52, 30, 30);
    g.fillStyle = '#e8eef4';
    g.fillRect(10, 46 + i * 52, 38, 4);
  });
  g.fillStyle = '#121418';
  g.fillRect(0, h - 22, w, 22);
  g.fillStyle = '#3f8fd8';
  g.fillRect(6, h - 18, 14, 14);
  if (busy) {
    g.fillStyle = '#10161c';
    g.fillRect(170, 40, 300, 170);
    g.fillStyle = '#2b3138';
    g.fillRect(170, 40, 300, 16);
    g.font = '12px monospace';
    ['$ python train.py', 'epoch 3/12  loss 0.412', 'epoch 4/12  loss 0.371', 'epoch 5/12  loss 0.349', 'gpu util 98%'].forEach((l, i) => {
      g.fillStyle = i === 0 ? '#9fb3c8' : '#8fc76f';
      g.fillText(l, 180, 76 + i * 20);
    });
    g.fillStyle = '#2c3a2a';
    g.fillRect(180, 186, 280, 8);
    g.fillStyle = '#8fc76f';
    g.fillRect(180, 186, 170, 8);
  }
}

function Monitor({ busy, tripped }: { busy: boolean; tripped: boolean }) {
  const texture = useMemo(() => {
    const cv = document.createElement('canvas');
    cv.width = 640;
    cv.height = 360;
    drawDesktop(cv.getContext('2d')!, 640, 360, busy);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [busy]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <group position={MON_POS}>
      <Monitor3D
        screenY={SCREEN_Y}
        tripped={tripped}
        screen={
          <mesh>
            <planeGeometry args={[SCREEN_W, SCREEN_H]} />
            {/* Разные ключи: иначе React переиспользует материал, и чёрный цвет погасшего экрана остаётся поверх картинки. */}
            {tripped ? <meshStandardMaterial key="off" color="#0b0d10" roughness={0.15} metalness={0.1} /> : <meshBasicMaterial key="on" map={texture} toneMapped={false} />}
          </mesh>
        }
      />
      <Blob w={0.32} d={0.26} position={[0, 0.001, -0.01]} opacity={0.6} />
      {/* Свет всегда в сцене (число источников не меняется - шейдеры не пересобираются), при выбитом автомате - ноль. */}
      <pointLight position={[0, SCREEN_Y, 0.35]} color="#9db7d6" intensity={tripped ? 0 : 0.45} distance={1.6} decay={2} />
      <Hot id="monitor" size={[0.6, 0.4, 0.12]} position={[0, SCREEN_Y, 0.02]} />
    </group>
  );
}

// ---------- Системный блок ----------

/** Корпус стоит на столе справа; начало - центр дна. */
const PC_POS: [number, number, number] = [0.38, 0.77, -1.6];

/** Слот платы под i-ю карту в корпусе: у майнинговой платы слоты x1 частые, карты встают через один. */
function caseCardV(lay: BoardLayout, form: BoardForm, i: number): number | null {
  const p = form === 'mining' ? lay.pcie[i * 2] : lay.pcie[i];
  return p ? p.v : null;
}

/** Центр карты в корпусе по слоту: текстолит в плоскости слота, контакты в разъёме, планка у задней стенки. */
function cardCenter(v: number): [number, number, number] {
  return [-PC_L / 2 + 0.011 + GPU_L / 2 + 0.0012, by(v) - 0.0152, TRAY_Z + 0.064];
}

function PcCase({ view, focus }: { view: RoomView; focus: Focus }) {
  const pc = view.pc;
  const lay = boardLayout(pc.form, pc.ramSlots);
  const [su, sv] = lay.socket;
  const cx = bx(su);
  const cy = by(sv);
  const inCase = view.stage === 'case';
  const cardsInCase = inCase ? view.cards.slice(0, 3) : [];
  const slotCount = Math.min(pc.pcie, pc.form === 'mining' ? 6 : 3);
  const ramY = by(lay.ramV);
  const ramBox = useMemo((): { pos: [number, number, number]; size: [number, number, number] } => {
    const xs = lay.ram.map(bx);
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    return { pos: [(lo + hi) / 2, ramY, TRAY_Z + 0.02], size: [hi - lo + 0.016, 0.152, 0.042] };
  }, [lay, ramY]);
  const showGlass = focus !== 'case';
  const ledColor = view.tripped ? '#2a1c1c' : view.warn ? '#ff3b30' : '#3fbf5a';
  const powered = !view.tripped;
  const cardHots = [0, 1, 2].map((i) => {
    const v = caseCardV(lay, pc.form, i);
    return v === null || i >= slotCount ? null : v;
  });
  // Кабели: 24 pin от блока питания к правому краю платы, 8 pin процессора вдоль крыши, PCIe к картам.
  const psuPos: [number, number, number] = [-PC_L / 2 + 0.088, 0.061, -0.015];
  const cable24 = useMemo<[number, number, number][]>(
    () => [
      [0.075, by(0.088) - 0.012, -PC_W / 2 - 0.01],
      [0.075, by(0.088), TRAY_Z + 0.012],
      [Math.min(0.07, bx(lay.w) + 0.02), by(0.088), TRAY_Z + 0.03],
      [bx(lay.w - 0.008) + 0.006, by(0.088), TRAY_Z + 0.032],
      [bx(lay.w - 0.008), by(0.088), TRAY_Z + 0.016],
    ],
    [lay.w],
  );
  const cable8 = useMemo<[number, number, number][]>(
    () => [
      [bx(0.032), PC_H - 0.012, -PC_W / 2 - 0.01],
      [bx(0.032), PC_H - 0.013, TRAY_Z + 0.02],
      [bx(0.032), by(0.012) + 0.006, TRAY_Z + 0.024],
      [bx(0.032), by(0.012), TRAY_Z + 0.014],
    ],
    [lay.w],
  );
  return (
    <group position={PC_POS}>
      <CaseShell glass={showGlass} tripped={view.tripped} />
      <Motherboard id={pc.board} form={pc.form} ramSlots={pc.ramSlots} />
      {lay.ram.slice(0, pc.ramCount).map((u, i) => (
        <RamStick key={i} x={bx(u)} y={ramY} gb={pc.ramGb} />
      ))}
      <Cooler kind={pc.cooler} on={powered} x={cx} y={cy} />
      {/* Видеокарты в корпусе: вентиляторы вниз, торец с надписью к стеклу */}
      {cardsInCase.map((c, i) => {
        const v = caseCardV(lay, pc.form, i);
        if (v === null) return null;
        const [x, y, z] = cardCenter(v);
        return (
          <group key={c.id}>
            <GpuModel model={c.model} short={c.short} on={c.on && powered} used={c.used} position={[x, y, z]} rotation={[Math.PI / 2, 0, 0]} />
            <Cable
              points={[
                [x + 0.112, y + 0.0095, z + 0.066],
                [x + 0.112, y - 0.012, z + 0.086 - i * 0.004],
                [0.03 - i * 0.006, 0.125, 0.07 - i * 0.006],
                [psuPos[0] + 0.07, 0.1, 0.04 - i * 0.008],
              ]}
              radius={0.0045}
            />
          </group>
        );
      })}
      {/* Райзеры к стенду или стойке */}
      {!inCase &&
        view.cards.slice(0, Math.min(slotCount, view.cards.length)).map((c, i) => {
          const v = lay.pcie[i]?.v ?? 0.155;
          return <Box key={c.id} size={[0.09, 0.003, 0.03]} position={[bx(0.07), by(v) + 0.004, TRAY_Z + 0.03]} rotation={[0, 0, -0.1]} color="#d8d4ca" />;
        })}
      <Psu name={pc.psuName} watts={pc.psuWatts} ledColor={ledColor} position={psuPos} />
      <Cable points={cable24} radius={0.0075} />
      <Cable points={cable8} radius={0.004} />
      <Drives />
      {FAN_MOUNTS.map((m, i) => (
        <group key={i} position={m.pos} rotation={m.rot}>
          <CaseFanSlot present={i < pc.fans} on={powered} />
        </group>
      ))}
      <Blob w={0.62} d={0.36} position={[0, -0.0005 + 0.001, 0]} opacity={0.7} />
      {/* Подсветка внутри: слабая лампа, чтобы детали читались за стеклом */}
      <pointLight position={[0.02, PC_H - 0.03, 0.06]} color="#eef1f5" intensity={view.tripped ? 0 : 0.35} distance={0.7} decay={2} />
      {/* Наведение и нажатия */}
      <Hot id="case" size={[PC_L + 0.03, PC_H + 0.03, PC_W + 0.03]} position={[0, PC_H / 2, 0]} />
      <Blocker size={[PC_L, PC_H, 0.01]} position={[0, PC_H / 2, -PC_W / 2 - 0.004]} />
      {cardHots.map((v, i) => {
        if (v === null) return null;
        const c = cardsInCase[i];
        if (c) {
          const [x, y, z] = cardCenter(v);
          return <Hot key={i} id={`gpu${i}`} size={[GPU_L + 0.004, 0.044, 0.124]} position={[x, y - 0.003, z]} />;
        }
        return <Hot key={i} id={`gpu${i}`} size={[0.1, 0.02, 0.03]} position={[bx(0.072), by(v), TRAY_Z + 0.012]} />;
      })}
      <Hot id="ram" size={ramBox.size} position={ramBox.pos} />
      <Hot
        id="cooler"
        size={pc.cooler === 'cool_box' ? [0.11, 0.11, 0.055] : pc.cooler === 'cool_d15' ? [0.17, 0.155, 0.17] : [0.095, 0.125, 0.16]}
        position={[cx + (pc.cooler === 'cool_212' ? 0.008 : pc.cooler === 'cool_d15' ? 0.02 : 0), cy, TRAY_Z + (pc.cooler === 'cool_box' ? 0.035 : 0.09)]}
      />
      <Hot id="board" size={[lay.w, lay.h, 0.012]} position={[bx(lay.w / 2), by(lay.h / 2), TRAY_Z + 0.004]} />
      <Hot id="psu" size={[0.165, 0.092, 0.155]} position={psuPos} />
      <Hot id="hdd" size={[0.15, 0.03, 0.105]} position={[0.12, 0.038, -0.012]} clickable={false} />
      <Hot id="ssd" size={[0.1, 0.012, 0.072]} position={[0.12, 0.118, -0.012]} clickable={false} />
      {FAN_MOUNTS.map((m, i) => (
        <group key={`h${i}`} position={m.pos} rotation={m.rot}>
          <Hot id="fans" size={[0.125, 0.125, 0.03]} position={[0, 0, 0]} />
        </group>
      ))}
    </group>
  );
}

function Bench() {
  return (
    <group>
      {[
        [0.78, 0.3, -1.3],
        [1.52, 0.3, -1.3],
        [0.78, 0.3, -1.6],
        [1.52, 0.3, -1.6],
      ].map((p, i) => (
        <Box key={i} size={[0.025, 0.6, 0.025]} position={p as [number, number, number]} color={C.metalLight} metal={0.85} rough={0.35} />
      ))}
      <Box size={[0.76, 0.02, 0.32]} position={[1.15, 0.6, -1.45]} color={C.metalLight} metal={0.85} rough={0.35} />
      <Box size={[0.76, 0.02, 0.32]} position={[1.15, 0.1, -1.45]} color={C.metalLight} metal={0.85} rough={0.35} />
      <Box size={[0.74, 0.012, 0.025]} position={[1.15, 0.35, -1.6]} color={C.metalLight} metal={0.85} rough={0.35} />
      <Blob w={0.9} d={0.5} position={[1.15, 0.003, -1.45]} opacity={0.5} />
    </group>
  );
}

function Rack() {
  return (
    <group>
      <Box size={[0.04, 1.0, 0.5]} position={[0.77, 0.5, -1.62]} color="#3d4046" metal={0.6} rough={0.45} />
      <Box size={[0.04, 1.0, 0.5]} position={[1.57, 0.5, -1.62]} color="#3d4046" metal={0.6} rough={0.45} />
      <Box size={[0.84, 0.04, 0.5]} position={[1.17, 0.98, -1.62]} color="#3d4046" metal={0.6} rough={0.45} />
      <Box size={[0.84, 0.04, 0.5]} position={[1.17, 0.02, -1.62]} color="#3d4046" metal={0.6} rough={0.45} />
      <Box size={[0.8, 0.96, 0.02]} position={[1.17, 0.5, -1.86]} color="#565a62" metal={0.5} rough={0.5} />
      {[0.33, 0.59, 0.85].map((y) => (
        <Box key={y} size={[0.8, 0.012, 0.44]} position={[1.17, y, -1.62]} color="#6a6e76" metal={0.6} rough={0.4} />
      ))}
      <Blob w={1.0} d={0.7} position={[1.17, 0.003, -1.62]} opacity={0.5} />
    </group>
  );
}

/** Напольный вентилятор: крутится, пока не выбило автомат. */
function FloorFan({ tripped }: { tripped: boolean }) {
  const blades = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (blades.current && !tripped) blades.current.rotation.z += dt * 14;
  });
  const body = pbr('#d6d2ca', 0, 0.45);
  return (
    <group position={[1.75, 0, -0.55]} rotation={[0, -0.6, 0]}>
      <mesh position={[0, 0.02, 0]} material={body}>
        <cylinderGeometry args={[0.16, 0.18, 0.04, 24]} />
      </mesh>
      <mesh position={[0, 0.4, 0]} material={body}>
        <cylinderGeometry args={[0.018, 0.018, 0.76, 10]} />
      </mesh>
      <group position={[0, 0.82, 0.04]}>
        <mesh material={body}>
          <torusGeometry args={[0.2, 0.008, 6, 36]} />
        </mesh>
        <group ref={blades}>
          {[0, 1, 2].map((i) => (
            <mesh key={i} rotation={[0.4, 0, (i / 3) * Math.PI * 2]} position={[Math.cos((i / 3) * Math.PI * 2) * 0.08, Math.sin((i / 3) * Math.PI * 2) * 0.08, 0]} material={pbr('#9fb6bf', 0, 0.35)}>
              <boxGeometry args={[0.15, 0.07, 0.006]} />
            </mesh>
          ))}
        </group>
      </group>
      <Blob w={0.45} d={0.45} position={[0, 0.003, 0]} opacity={0.5} />
    </group>
  );
}

/** Удлинитель с кухни: провод по полу и колодка у стола. */
function Extension() {
  return (
    <group>
      <Box size={[0.24, 0.035, 0.07]} position={[0.55, 0.02, -1.15]} color="#e6e2da" rough={0.4} />
      <Box size={[2.6, 0.012, 0.012]} position={[1.95, 0.006, -1.0]} rotation={[0, 0.12, 0]} color="#e6e2da" rough={0.4} />
    </group>
  );
}

/** Анимация вентиляторов и подсветки: от нагрузки, экономного режима и автомата. */
function Animator({ view }: { view: RoomView }) {
  useFrame(() => {
    gpuAnim.fanSpeed = view.tripped ? 0 : view.busy ? (view.eco ? 13 : 20) : 4;
    gpuAnim.glow = view.tripped ? 0 : view.busy ? 2.2 : 1.1;
  }, -1);
  return null;
}

// ---------- Камера ----------

interface Pose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

const ROOM_POS = new THREE.Vector3(0.7, 1.38, 1.0);
const ROOM_LOOK = new THREE.Vector3(0.3, 0.78, -1.5);
const SCREEN_C = new THREE.Vector3(MON_POS[0], MON_POS[1] + SCREEN_Y, MON_POS[2] + 0.0063);
const FOV = 50;
const K = 2 * Math.tan(((FOV / 2) * Math.PI) / 180);

function monitorPose(aspect: number): Pose {
  const d = Math.max(SCREEN_H / (0.8 * K), SCREEN_W / (0.92 * K * aspect));
  return { pos: SCREEN_C.clone().add(new THREE.Vector3(0, 0, d)), look: SCREEN_C.clone() };
}

function casePose(width: number, height: number, inset: number): Pose {
  const center = new THREE.Vector3(PC_POS[0], PC_POS[1] + PC_H / 2, PC_POS[2]);
  const usable = Math.max(200, width - inset);
  // Телефон: панель сборки занимает нижнюю половину, корпус - в верхней.
  const phone = width < 768;
  const aspectEff = phone ? width / (height * 0.46) : usable / height;
  const d = phone ? Math.max(0.66 / (K * 0.46), 0.62 / (K * aspectEff)) : Math.max(0.64 / K, 0.8 / (K * aspectEff));
  const dir = new THREE.Vector3(0.2, 0.16, 1).normalize();
  const pos = center.clone().addScaledVector(dir, d);
  // Корпус - по центру места слева от панели: смотрим чуть правее центра.
  const right = new THREE.Vector3().crossVectors(dir.clone().negate(), new THREE.Vector3(0, 1, 0)).normalize();
  const visibleW = K * d * (width / height);
  const look = center.clone().addScaledVector(right, (visibleW * inset) / 2 / width);
  if (phone) look.y -= K * d * 0.26;
  return { pos, look };
}

function poseFor(focus: Focus, width: number, height: number, inset: number): Pose {
  if (focus === 'monitor') return monitorPose(width / Math.max(1, height));
  if (focus === 'case') return casePose(width, height, inset);
  return { pos: ROOM_POS.clone(), look: ROOM_LOOK.clone() };
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Экран монитора на холсте в виде «монитор»: проекция углов экрана. */
function screenRect(width: number, height: number): ScreenRect {
  const cam = new THREE.PerspectiveCamera(FOV, width / height, 0.05, 30);
  const p = monitorPose(width / height);
  cam.position.copy(p.pos);
  cam.lookAt(p.look);
  cam.updateMatrixWorld();
  const pts = [
    new THREE.Vector3(SCREEN_C.x - SCREEN_W / 2, SCREEN_C.y + SCREEN_H / 2, SCREEN_C.z),
    new THREE.Vector3(SCREEN_C.x + SCREEN_W / 2, SCREEN_C.y - SCREEN_H / 2, SCREEN_C.z),
  ].map((v) => {
    v.project(cam);
    return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
  });
  return { x: Math.round(pts[0].x), y: Math.round(pts[0].y), w: Math.round(pts[1].x - pts[0].x), h: Math.round(pts[1].y - pts[0].y) };
}

function CameraRig({ focus, inset, onArrive, onScreenRect }: { focus: Focus; inset: number; onArrive: (f: Focus) => void; onScreenRect: (r: ScreenRect | null) => void }) {
  const { camera, size } = useThree();
  const mouse = useRef({ x: 0, y: 0 });
  const cur = useRef<Pose>({ pos: ROOM_POS.clone(), look: ROOM_LOOK.clone() });
  const anim = useRef({ from: { pos: ROOM_POS.clone(), look: ROOM_LOOK.clone() } as Pose, t: 1, dur: 0.6, focus, arrivedSent: false });
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      mouse.current.x = e.clientX / window.innerWidth - 0.5;
      mouse.current.y = e.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);
  useEffect(() => {
    const a = anim.current;
    if (a.focus === focus) return;
    a.focus = focus;
    a.from = { pos: cur.current.pos.clone(), look: cur.current.look.clone() };
    a.t = 0;
    a.dur = reducedMotion() ? 0 : 0.6;
    a.arrivedSent = false;
  }, [focus]);
  useEffect(() => {
    onScreenRect(focus === 'monitor' ? screenRect(size.width, size.height) : null);
  }, [focus, size.width, size.height, onScreenRect]);
  useFrame((_, dt) => {
    const a = anim.current;
    const target = poseFor(a.focus, size.width, size.height, inset);
    if (a.focus === 'room') {
      target.pos.x += mouse.current.x * 0.1;
      target.pos.y -= mouse.current.y * 0.05;
    }
    if (a.t < 1) {
      a.t = a.dur <= 0 ? 1 : Math.min(1, a.t + dt / a.dur);
      const e = ease(a.t);
      cur.current.pos.lerpVectors(a.from.pos, target.pos, e);
      cur.current.look.lerpVectors(a.from.look, target.look, e);
    } else if (a.focus === 'room') {
      cur.current.pos.lerp(target.pos, 0.04);
      cur.current.look.copy(target.look);
    } else {
      // Смена ширины панели справа: корпус плавно переезжает в центр свободного места.
      cur.current.pos.lerp(target.pos, Math.min(1, dt * 8));
      cur.current.look.lerp(target.look, Math.min(1, dt * 8));
    }
    if (a.t >= 1 && !a.arrivedSent) {
      a.arrivedSent = true;
      onArrive(a.focus);
    }
    camera.position.copy(cur.current.pos);
    camera.lookAt(cur.current.look);
  });
  return null;
}

/** Фонарик в виде системного блока: свет плавно появляется, когда камера у корпуса. */
function CaseLight({ focus, tripped }: { focus: Focus; tripped: boolean }) {
  const ref = useRef<THREE.PointLight>(null);
  useFrame((_, dt) => {
    if (!ref.current) return;
    const target = focus === 'case' && !tripped ? 1.1 : 0;
    ref.current.intensity += (target - ref.current.intensity) * Math.min(1, dt * 4);
  });
  return <pointLight ref={ref} position={[PC_POS[0] + 0.12, PC_POS[1] + 0.36, PC_POS[2] + 0.5]} color="#f2efe8" intensity={0} distance={1.5} decay={1.6} />;
}

/** Карта окружения из встроенной «комнаты» three.js: даёт металлу отражения. Сила зависит от вида. */
function Env({ focus, tripped }: { focus: Focus; tripped: boolean }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = new RoomEnvironment();
    const rt = pm.fromScene(env, 0.04);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.3;
    env.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    });
    pm.dispose();
    return () => {
      scene.environment = null;
      rt.dispose();
    };
  }, [gl, scene]);
  useFrame((_, dt) => {
    const target = tripped ? 0.08 : focus === 'case' ? 0.55 : 0.3;
    scene.environmentIntensity += (target - scene.environmentIntensity) * Math.min(1, dt * 3);
  });
  return null;
}

function Lights({ tripped }: { tripped: boolean }) {
  return (
    <>
      <ambientLight color="#8d9bb0" intensity={tripped ? 0.15 : 0.35} />
      <hemisphereLight color="#5a6b85" groundColor="#2a2420" intensity={tripped ? 0.25 : 0.55} />
      {/* Лунный свет из окна */}
      <directionalLight position={[-2.5, 3, -4]} color="#9fb3d9" intensity={0.35} />
    </>
  );
}

const SceneContent = memo(function SceneContent({ view, focus }: { view: RoomView; focus: Focus }) {
  const slots = benchSlots(view.stage);
  return (
    <>
      <color attach="background" args={['#1b1f25']} />
      <Env focus={focus} tripped={view.tripped} />
      <Lights tripped={view.tripped} />
      <CaseLight focus={focus} tripped={view.tripped} />
      <Room tripped={view.tripped} />
      <Monitor busy={view.busy && !view.tripped} tripped={view.tripped} />
      <DeskLamp position={[0.0, 0.77, -1.9]} rotation={[0, 0.5, 0]} scale={0.62} on={!view.tripped} power={LAMP_POWER} color={LAMP_COLOR} />
      <PcCase view={view} focus={focus} />
      {view.stage === 'bench' && <Bench />}
      {view.stage === 'rack' && <Rack />}
      {view.fan && <FloorFan tripped={view.tripped} />}
      {view.extension && <Extension />}
      {view.stage !== 'case' &&
        view.cards.slice(0, slots.length).map((c, i) => <GpuModel key={c.id} model={c.model} short={c.short} on={c.on && !view.tripped} used={c.used} position={slots[i]} />)}
      <Animator view={view} />
    </>
  );
});

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

/** Что можно нажать в каждом виде. */
function enabledFor(focus: Focus, arrived: Focus | null): (id: string) => boolean {
  if (arrived !== focus) return () => false; // во время перелёта ничего не нажимается
  if (focus === 'room') return (id) => id === 'monitor' || id === 'case';
  if (focus === 'case') return (id) => id !== 'monitor' && id !== 'case';
  return () => false;
}

function HotProvider({ value, children }: { value: HotApi; children: ReactNode }) {
  return <HotCtx.Provider value={value}>{children}</HotCtx.Provider>;
}

/** Счётчик кадров для проверки производительности (только в режиме разработки): window.__storyFps. */
function FpsProbe() {
  const acc = useRef({ n: 0, t: 0 });
  const gl = useThree((st) => st.gl);
  useFrame((_, dt) => {
    const a = acc.current;
    a.n++;
    a.t += dt;
    if (a.t >= 1) {
      const w = window as unknown as Record<string, unknown>;
      w.__storyFps = Math.round(a.n / a.t);
      w.__storyGl = { calls: gl.info.render.calls, triangles: gl.info.render.triangles, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures };
      a.n = 0;
      a.t = 0;
    }
  });
  return null;
}

/** Сцена спальни во весь стол. Рисуется только пока вкладка видна. */
export default function Bedroom(props: BedroomProps) {
  const { view, labels, focus, selected, sideInset, onPick, onMiss, onArrive, onScreenRect } = props;
  const visible = usePageVisible();
  // Чёткость: на слабой встроенной видеокарте, если кадров меньше 50 в секунду, рисуем в разрешении 1:1.
  const [dpr, setDpr] = useState(() => Math.min(1.25, window.devicePixelRatio || 1));
  const [hover, setHover] = useState<string | null>(null);
  const [arrived, setArrived] = useState<Focus | null>('room');
  const wrap = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const tipPos = useRef({ x: 0, y: 0 });

  const placeTip = () => {
    const el = tip.current;
    const box = wrap.current;
    if (!el || !box) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const x = Math.min(box.clientWidth - w - 8, tipPos.current.x + 16);
    const y = tipPos.current.y + 18 + h > box.clientHeight ? tipPos.current.y - h - 12 : tipPos.current.y + 18;
    el.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  };
  useLayoutEffect(placeTip, [hover]);

  useEffect(() => {
    setArrived((a) => (a === focus ? a : null));
    setHover(null);
  }, [focus]);

  const api = useMemo<HotApi>(() => {
    const track = (e: ThreeEvent<PointerEvent>) => {
      const r = wrap.current?.getBoundingClientRect();
      if (r) tipPos.current = { x: e.nativeEvent.clientX - r.left, y: e.nativeEvent.clientY - r.top };
    };
    return {
      hover,
      selected,
      enabled: enabledFor(focus, arrived),
      setHover: (id, e) => {
        if (e) track(e);
        setHover(id);
      },
      move: (e) => {
        track(e);
        placeTip();
      },
      pick: (id) => {
        setHover(null);
        onPick(id);
      },
    };
  }, [hover, selected, focus, arrived, onPick]);

  // Отладка и снимки экрана: показать подпись детали без мыши (только в режиме разработки).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__storyHover = (id: string | null, x = 0, y = 0) => {
      tipPos.current = { x, y };
      setHover(id);
    };
    return () => {
      delete w.__storyHover;
    };
  }, []);

  const label = hover ? labels[hover] : undefined;
  const clickable = hover !== null && hover !== 'ssd' && hover !== 'hdd';
  return (
    <div ref={wrap} className={`story-3d${clickable ? ' pointer' : ''}`}>
      <Canvas
        className="story-canvas"
        frameloop={visible ? 'always' : 'never'}
        dpr={dpr}
        gl={{ antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: false }}
        camera={{ position: [0.7, 1.38, 1.0], fov: FOV, near: 0.02, far: 30 }}
        onPointerMissed={() => {
          if (arrived === focus) onMiss();
        }}
      >
        <PerformanceMonitor bounds={() => [50, 70]} onDecline={() => setDpr(1)} onIncline={() => setDpr(Math.min(1.25, window.devicePixelRatio || 1))} />
        {import.meta.env.DEV && <FpsProbe />}
        <CameraRig
          focus={focus}
          inset={sideInset}
          onArrive={(f) => {
            setArrived(f);
            onArrive(f);
          }}
          onScreenRect={onScreenRect}
        />
        <HotProvider value={api}>
          <SceneContent view={view} focus={focus} />
        </HotProvider>
      </Canvas>
      {label && (
        <div ref={tip} className="scene-tip" role="tooltip">
          <b>{label.t}</b>
          <span>{label.d}</span>
        </div>
      )}
    </div>
  );
}
