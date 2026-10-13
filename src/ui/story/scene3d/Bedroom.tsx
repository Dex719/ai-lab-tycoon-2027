// Режим «История», глава 1: 3D-сцена спальни. Только простая геометрия из кода (коробки, цилиндры, трубки),
// одна приглушённая палитра, тёплый свет настольной лампы. Внешних моделей нет.
// Три вида: комната целиком; монитор крупно (поверх экрана - рабочий стол из DOM); системный блок без боковой крышки.
// На монитор и системный блок можно нажать, внутри корпуса - на детали. Наведение: тонкая рамка и подпись.
// Камера перелетает между видами за 0,6 с (сразу, если в системе просят меньше движения).

import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RigStage } from '../../../data/story/hardware';

export type Focus = 'room' | 'monitor' | 'case';

export interface RoomCard {
  id: string;
  on: boolean;
  server: boolean;
  fans: number;
  shroud: string;
  /** Короткое имя для наклейки: «GTX 1080 Ti». */
  short: string;
  used: boolean;
}

export interface RoomPc {
  form: 'matx' | 'atx' | 'mining' | 'eatx';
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
  wall: '#4b5560',
  wallBack: '#46505a',
  floor: '#5a4838',
  skirting: '#3a332d',
  desk: '#7a5b40',
  deskDark: '#5e4531',
  metal: '#3a3d43',
  metalLight: '#8d939b',
  bedFrame: '#5f4f40',
  blanket: '#4f6664',
  sheet: '#b9b2a6',
  pillow: '#cfc8ba',
  rug: '#6b4a42',
  caseBody: '#24262a',
  shelf: '#6b5440',
  books: ['#7d5a4f', '#4f6070', '#8a7a55', '#5a6b4f', '#6e5470', '#8c4f3f', '#3f5a66'],
  lampShade: '#c7a777',
  led: '#86c35e',
  ledServer: '#d9a441',
  night: '#1d2633',
  building: '#262b33',
  litWindow: '#e8c27a',
  curtain: '#5d5468',
  cable: '#1c1d20',
};

const LAMP_COLOR = '#ffc78a';
/** Сила лампы: подобрана по снимкам, чтобы стол и карты читались, а углы комнаты оставались ночными. */
const LAMP_POWER = 10;
/** Обои рабочего стола: одинаковые в 3D-текстуре и в DOM, чтобы переход с монитора был незаметным. */
export const WALLPAPER = '#2a5a7c';

// ---------- Общие материалы и геометрии ----------

const matCache = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string, emissive?: string): THREE.MeshLambertMaterial {
  const key = `${color}|${emissive ?? ''}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, ...(emissive ? { emissive } : {}) });
    matCache.set(key, m);
  }
  return m;
}
const boxGeo = new THREE.BoxGeometry(1, 1, 1);

/** Надписи (наклейки, плакаты): холст в текстуру, одна на строку текста. */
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

/** Семь лопастей одной геометрией: один вызов отрисовки на вентилятор вместо семи. */
const bladesGeo = mergeGeometries(
  [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const a = (i / 7) * Math.PI * 2;
    const g = new THREE.BoxGeometry(0.034, 0.011, 0.003);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.35, 0, a)));
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.024, Math.sin(a) * 0.024, 0));
    return g;
  }),
)!;
const ringGeo = new THREE.CylinderGeometry(0.047, 0.047, 0.006, 20, 1, true);
const hubGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12);
const darkMat = new THREE.MeshLambertMaterial({ color: '#15171a' });
// Лопасти и кожухи чуть светятся сами: без лишних источников света карты читаются в тёмной стойке.
const bladeMat = new THREE.MeshLambertMaterial({ color: '#4a4f57', emissive: '#22262c' });
const hubMat = new THREE.MeshLambertMaterial({ color: '#55595f' });

/** Пластины радиатора одной геометрией. */
function finStack(count: number, size: [number, number, number], step: [number, number, number]): THREE.BufferGeometry {
  return mergeGeometries(
    Array.from({ length: count }, (_, i) => {
      const g = new THREE.BoxGeometry(...size);
      g.translate(step[0] * (i - (count - 1) / 2), step[1] * (i - (count - 1) / 2), step[2] * (i - (count - 1) / 2));
      return g;
    }),
  )!;
}
/** Башенный кулер: 34 пластины 5 × 12 см, стопкой от платы. */
const towerFins = finStack(34, [0.05, 0.12, 0.0012], [0, 0, 0.0036]);
const finMat = new THREE.MeshLambertMaterial({ color: '#b8bcc2', emissive: '#2a2c30' });
/** Рёбра радиатора видеокарты, видные с торца. */
const gpuFins = finStack(36, [0.0015, 0.022, 0.012], [0.0068, 0, 0]);
const outlineMat = new THREE.LineBasicMaterial({ color: '#ffd28a', transparent: true, opacity: 0.85 });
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
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

/** Карта на стенде и в стойке: длина 0,28 м, высота 0,115 м, толщина 0,05 м; лицом (вентиляторами) к +z. */
const CARD_L = 0.28;
const CARD_H = 0.115;
const CARD_T = 0.05;

/** Общее состояние анимации на кадр: скорость вентиляторов и режим подсветки (пишет Animator). */
const animState = { fanSpeed: 0, ledMode: 'idle' as 'off' | 'idle' | 'busy', t: 0 };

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

function Box({ size, position, color, rotation, emissive }: { size: [number, number, number]; position: [number, number, number]; color: string; rotation?: [number, number, number]; emissive?: string }) {
  return <mesh geometry={boxGeo} material={mat(color, emissive)} position={position} rotation={rotation} scale={size} />;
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

// ---------- Вентиляторы и карты ----------

function Fan({ x, on, scale = 1 }: { x: number; on: boolean; scale?: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current && on) ref.current.rotation.z += dt * animState.fanSpeed;
  });
  return (
    <group position={[x, 0, 0]} scale={scale}>
      <mesh geometry={ringGeo} material={darkMat} rotation={[Math.PI / 2, 0, 0]} />
      <group ref={ref}>
        <mesh geometry={bladesGeo} material={bladeMat} />
        <mesh geometry={hubGeo} material={hubMat} rotation={[Math.PI / 2, 0, 0]} />
      </group>
    </group>
  );
}

/** Карта на стенде или в стойке: лицом с вентиляторами к комнате. */
function GpuCard({ card, position, index }: { card: RoomCard; position: [number, number, number]; index: number }) {
  const ledMat = useMemo(
    () => new THREE.MeshLambertMaterial({ color: '#202020', emissive: card.server ? C.ledServer : C.led, emissiveIntensity: 0.5 }),
    [card.server],
  );
  useEffect(() => () => ledMat.dispose(), [ledMat]);
  useFrame(() => {
    const mode = card.on ? animState.ledMode : 'off';
    ledMat.emissiveIntensity = mode === 'off' ? 0 : mode === 'idle' ? 0.35 : 0.55;
  });
  void index;
  const fanXs = card.fans === 1 ? [CARD_L * 0.3] : card.fans === 3 ? [-0.09, 0, 0.09] : card.fans === 2 ? [-0.065, 0.065] : [];
  return (
    <group position={position}>
      <mesh geometry={boxGeo} scale={[CARD_L, CARD_H, CARD_T]} material={mat(card.shroud, '#1d1f23')} />
      <Box size={[CARD_L - 0.01, CARD_H - 0.01, 0.006]} position={[0, -0.004, -CARD_T / 2 - 0.004]} color="#2b4a35" />
      <Box size={[0.006, CARD_H + 0.02, CARD_T]} position={[-CARD_L / 2 - 0.004, 0, 0]} color={C.metalLight} />
      {card.server &&
        [-0.1, -0.06, -0.02, 0.02, 0.06, 0.1].map((x) => <Box key={x} size={[0.012, CARD_H * 0.8, 0.004]} position={[x, 0, CARD_T / 2 + 0.002]} color="#6f757d" />)}
      <group position={[0, 0, CARD_T / 2 + 0.002]}>
        {fanXs.map((x, i) => (
          <Fan key={i} x={x} on={card.on} />
        ))}
      </group>
      <mesh position={[card.server ? CARD_L * 0.36 : 0, CARD_H / 2 + 0.003, CARD_T / 2 - 0.006]} material={ledMat}>
        <boxGeometry args={[card.server ? 0.02 : CARD_L * 0.62, 0.006, 0.008]} />
      </mesh>
    </group>
  );
}

/** Места под карты на стенде и в стойке. */
function benchSlots(stage: RigStage): [number, number, number][] {
  if (stage === 'bench') return [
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
      <meshLambertMaterial map={texture} />
    </mesh>
  );
}

function Cable({ points, radius = 0.006, color = C.cable }: { points: [number, number, number][]; radius?: number; color?: string }) {
  const geo = useMemo(() => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 24, radius, 6, false), [points, radius]);
  useEffect(() => () => geo.dispose(), [geo]);
  return <mesh geometry={geo} material={mat(color)} />;
}

// Точки кабелей комнаты: постоянные, чтобы геометрия не пересоздавалась.
const ROOM_CABLES: [number, number, number][][] = [
  // Питание системного блока: с задней стенки корпуса вниз за стол, по полу к колодке.
  [
    [0.55, 0.85, -1.71],
    [0.6, 0.6, -1.85],
    [0.55, 0.1, -1.92],
    [0.3, 0.012, -1.9],
    [0.1, 0.012, -1.86],
  ],
  // Монитор - системный блок.
  [
    [-0.45, 0.95, -1.78],
    [-0.2, 0.79, -1.84],
    [0.15, 0.79, -1.78],
    [0.4, 0.86, -1.71],
  ],
  // Колодка - розетка в стене.
  [
    [-0.12, 0.012, -1.88],
    [-0.5, 0.012, -1.95],
    [-0.72, 0.18, -1.98],
  ],
];

function Room() {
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
  return (
    <group>
      {/* Пол, стены, плинтус */}
      <Box size={[7, 0.02, 6]} position={[0, -0.01, 0.6]} color={C.floor} />
      <Box size={[7, 2.7, 0.06]} position={[0, 1.35, -2.03]} color={C.wallBack} />
      <Box size={[0.06, 2.7, 6]} position={[-2.63, 1.35, 0.6]} color={C.wall} />
      <Box size={[7, 0.08, 0.02]} position={[0, 0.04, -1.99]} color={C.skirting} />
      <Box size={[1.8, 0.012, 1.3]} position={[-0.3, 0.006, -0.3]} color={C.rug} />
      {/* Окно: рама, ночное небо, два дома с окнами, подоконник, шторы, батарея */}
      <group position={[-1.75, 1.45, -2.0]}>
        <Box size={[0.95, 1.05, 0.04]} position={[0, 0, 0]} color="#d8d2c6" />
        <mesh position={[0, 0, 0.025]}>
          <planeGeometry args={[0.85, 0.95]} />
          <meshBasicMaterial color={C.night} />
        </mesh>
        <mesh position={[0.02, -0.12, 0.028]}>
          <planeGeometry args={[0.7, 0.68]} />
          <meshBasicMaterial color={C.building} />
        </mesh>
        <mesh position={[-0.36, -0.3, 0.029]}>
          <planeGeometry args={[0.14, 0.34]} />
          <meshBasicMaterial color="#20252c" />
        </mesh>
        {windows.map(([x, y, c], i) => (
          <mesh key={i} position={[x, y, 0.031]}>
            <planeGeometry args={[0.05, 0.04]} />
            <meshBasicMaterial color={c} />
          </mesh>
        ))}
        {/* Огни города вдали */}
        {[-0.38, -0.3, -0.18, 0.12, 0.3, 0.37].map((x, i) => (
          <mesh key={`c${i}`} position={[x, 0.27 + (i % 2) * 0.02, 0.03]}>
            <planeGeometry args={[0.012, 0.012]} />
            <meshBasicMaterial color={i % 3 === 0 ? '#f0d9a0' : '#9fb7d9'} />
          </mesh>
        ))}
        <Box size={[0.03, 0.95, 0.03]} position={[0, 0, 0.04]} color="#d8d2c6" />
        <Box size={[0.85, 0.03, 0.03]} position={[0, 0.12, 0.04]} color="#d8d2c6" />
        <Box size={[1.05, 0.04, 0.2]} position={[0, -0.54, 0.08]} color="#d8d2c6" />
        {/* Шторы: складки - несколько полос со сдвигом */}
        {[-1, 1].map((side) =>
          [0, 1, 2, 3].map((i) => (
            <Box key={`${side}-${i}`} size={[0.07, 1.25, 0.03]} position={[side * (0.5 + i * 0.055), 0.0, 0.1 + (i % 2) * 0.025]} color={i % 2 ? C.curtain : '#544c5f'} />
          )),
        )}
        <Box size={[1.5, 0.03, 0.03]} position={[0, 0.66, 0.12]} color="#2f3236" />
        {/* Батарея */}
        <group position={[0, -0.95, 0.06]}>
          {Array.from({ length: 9 }, (_, i) => (
            <Box key={i} size={[0.06, 0.4, 0.07]} position={[-0.32 + i * 0.08, 0, 0]} color="#cfcac0" />
          ))}
        </group>
      </group>
      {/* Кровать в углу */}
      <group position={[-2.0, 0, -0.4]}>
        <Box size={[1.0, 0.32, 2.0]} position={[0, 0.16, 0]} color={C.bedFrame} />
        <Box size={[0.94, 0.12, 1.92]} position={[0, 0.38, 0]} color={C.sheet} />
        <Box size={[0.98, 0.08, 1.3]} position={[0, 0.47, 0.32]} color={C.blanket} />
        <Box size={[0.6, 0.12, 0.34]} position={[0, 0.5, -0.72]} color={C.pillow} />
        <Box size={[1.0, 0.75, 0.06]} position={[0, 0.375, -1.0]} color={C.bedFrame} />
      </group>
      <Poster position={[-2.59, 1.55, -0.5]} size={[0.36, 0.5]} texture={band} rotation={[0, Math.PI / 2, 0]} />
      {/* Стол */}
      <group>
        <Box size={[2.0, 0.04, 0.72]} position={[-0.3, 0.75, -1.6]} color={C.desk} />
        <Box size={[2.0, 0.06, 0.02]} position={[-0.3, 0.72, -1.24]} color={C.deskDark} />
        {[
          [-1.26, -1.28],
          [0.66, -1.28],
          [-1.26, -1.92],
          [0.66, -1.92],
        ].map(([x, z], i) => (
          <Box key={i} size={[0.04, 0.73, 0.04]} position={[x, 0.365, z]} color={C.metal} />
        ))}
        {/* Тумба с ящиками под столом слева */}
        <Box size={[0.4, 0.6, 0.6]} position={[-1.0, 0.3, -1.6]} color={C.deskDark} />
        {[0.45, 0.25].map((y) => (
          <Box key={y} size={[0.12, 0.015, 0.01]} position={[-1.0, y, -1.295]} color="#b9b2a6" />
        ))}
      </group>
      {/* Полки с книгами */}
      {[
        { y: 1.62, x: -0.55, n: 11, seed: 1 },
        { y: 1.98, x: -0.55, n: 8, seed: 4 },
      ].map(({ y, x, n, seed }) => (
        <group key={y} position={[x, y, -1.88]}>
          <Box size={[1.1, 0.03, 0.22]} position={[0, 0, 0]} color={C.shelf} />
          {Array.from({ length: n }, (_, i) => {
            const h = 0.15 + (((i + seed) * 37) % 7) * 0.013;
            const tilt = i === n - 1 ? 0.25 : 0;
            return <Box key={i} size={[0.042, h, 0.16]} position={[-0.48 + i * 0.05 + tilt * 0.04, h / 2 + 0.015, 0]} rotation={[0, 0, tilt]} color={C.books[(i + seed) % C.books.length]} />;
          })}
        </group>
      ))}
      {/* Роутер на полке: один постоянный зелёный огонёк */}
      <group position={[-0.14, 1.652, -1.88]}>
        <Box size={[0.16, 0.035, 0.11]} position={[0, 0, 0]} color="#e6e2da" />
        <Box size={[0.006, 0.12, 0.006]} position={[-0.06, 0.07, -0.04]} color="#e6e2da" />
        <Box size={[0.006, 0.12, 0.006]} position={[0.06, 0.07, -0.04]} color="#e6e2da" />
        <mesh position={[0.05, 0.005, 0.056]}>
          <boxGeometry args={[0.008, 0.005, 0.002]} />
          <meshBasicMaterial color="#5ed37f" />
        </mesh>
      </group>
      {/* Кактус */}
      <group position={[-0.12, 1.995, -1.88]}>
        <mesh position={[0, 0.03, 0]} material={mat('#a8553f')}>
          <cylinderGeometry args={[0.035, 0.03, 0.06, 12]} />
        </mesh>
        <mesh position={[0, 0.1, 0]} material={mat('#4f7a4a')}>
          <capsuleGeometry args={[0.022, 0.06, 4, 8]} />
        </mesh>
      </group>
      {/* Плакаты */}
      <Poster position={[0.15, 1.75, -1.995]} size={[0.42, 0.58]} texture={neurips} />
      <Poster position={[-1.15, 1.72, -1.995]} size={[0.3, 0.42]} texture={game} />
      {/* Розетка и колодка */}
      <Box size={[0.08, 0.08, 0.01]} position={[-0.72, 0.22, -1.995]} color="#e6e2da" />
      <Box size={[0.3, 0.035, 0.06]} position={[0.0, 0.018, -1.87]} color="#e6e2da" />
      {ROOM_CABLES.map((pts, i) => (
        <Cable key={i} points={pts} />
      ))}
      {/* Клавиатура с клавишами, мышь, коврик */}
      <Box size={[0.44, 0.02, 0.15]} position={[-0.45, 0.78, -1.38]} color="#2a2c30" />
      <Box size={[0.42, 0.006, 0.12]} position={[-0.45, 0.792, -1.385]} color="#3a3d43" />
      <Box size={[0.26, 0.004, 0.22]} position={[-0.05, 0.772, -1.4]} color="#1f2124" />
      <Box size={[0.06, 0.022, 0.1]} position={[-0.05, 0.785, -1.4]} color="#2a2c30" />
      {/* Тетрадь и ручка */}
      <Box size={[0.17, 0.008, 0.23]} position={[-0.95, 0.774, -1.42]} rotation={[0, 0.2, 0]} color="#d9d3c4" />
      <Box size={[0.14, 0.006, 0.006]} position={[-0.92, 0.781, -1.4]} rotation={[0, 0.5, 0]} color="#2f5fb0" />
      {/* Кружка с ручкой */}
      <group position={[-1.12, 0.77, -1.62]}>
        <mesh position={[0, 0.05, 0]} material={mat('#a8553f')}>
          <cylinderGeometry args={[0.04, 0.038, 0.1, 16]} />
        </mesh>
        <mesh position={[0.045, 0.05, 0]} rotation={[Math.PI / 2, 0, 0]} material={mat('#a8553f')}>
          <torusGeometry args={[0.022, 0.006, 6, 12]} />
        </mesh>
      </group>
      {/* Наушники */}
      <mesh position={[-1.18, 0.79, -1.85]} rotation={[0, 0.3, 0]} material={mat('#26282c')}>
        <torusGeometry args={[0.08, 0.008, 6, 18, Math.PI]} />
      </mesh>
      {/* Стул */}
      <group position={[-1.55, 0, -1.2]} rotation={[0, 0.7, 0]}>
        <Box size={[0.48, 0.06, 0.46]} position={[0, 0.48, 0]} color="#2e3035" />
        <Box size={[0.46, 0.55, 0.05]} position={[0, 0.8, 0.22]} color="#2e3035" />
        <mesh position={[0, 0.24, 0]} material={mat(C.metal)}>
          <cylinderGeometry args={[0.025, 0.025, 0.46, 8]} />
        </mesh>
        <Box size={[0.5, 0.03, 0.06]} position={[0, 0.03, 0]} color={C.metal} />
        <Box size={[0.06, 0.03, 0.5]} position={[0, 0.03, 0]} color={C.metal} />
      </group>
      {/* Мусорная корзина с бумагой */}
      <group position={[0.85, 0, -1.0]}>
        <mesh position={[0, 0.13, 0]} material={mat('#3a3d43')}>
          <cylinderGeometry args={[0.12, 0.1, 0.26, 14, 1, true]} />
        </mesh>
        <mesh position={[0.02, 0.24, 0]} material={mat('#e8e4dc')}>
          <icosahedronGeometry args={[0.04, 0]} />
        </mesh>
      </group>
    </group>
  );
}

// ---------- Монитор ----------

function drawDesktop(g: CanvasRenderingContext2D, w: number, h: number, busy: boolean): void {
  g.fillStyle = WALLPAPER;
  g.fillRect(0, 0, w, h);
  // Ярлыки слева: цветные квадраты как у DOM-иконок
  ['#e0a63a', '#3f8fd8', '#c7613f', '#5aa868'].forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(14, 12 + i * 52, 30, 30);
    g.fillStyle = '#e8eef4';
    g.fillRect(10, 46 + i * 52, 38, 4);
  });
  // Панель задач
  g.fillStyle = '#121418';
  g.fillRect(0, h - 22, w, 22);
  g.fillStyle = '#3f8fd8';
  g.fillRect(6, h - 18, 14, 14);
  if (busy) {
    // Окно терминала с обучением
    g.fillStyle = '#10161c';
    g.fillRect(150, 40, 300, 170);
    g.fillStyle = '#2b3138';
    g.fillRect(150, 40, 300, 16);
    g.font = '12px monospace';
    ['$ python train.py', 'epoch 3/12  loss 0.412', 'epoch 4/12  loss 0.371', 'epoch 5/12  loss 0.349', 'gpu util 98%'].forEach((l, i) => {
      g.fillStyle = i === 0 ? '#9fb3c8' : '#8fc76f';
      g.fillText(l, 160, 76 + i * 20);
    });
    g.fillStyle = '#2c3a2a';
    g.fillRect(160, 186, 280, 8);
    g.fillStyle = '#8fc76f';
    g.fillRect(160, 186, 170, 8);
  }
}

function Monitor({ busy, tripped }: { busy: boolean; tripped: boolean }) {
  const texture = useMemo(() => {
    const cv = document.createElement('canvas');
    cv.width = 600;
    cv.height = 360;
    drawDesktop(cv.getContext('2d')!, 600, 360, busy);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [busy]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <group position={[-0.45, 0.77, -1.75]}>
      <Box size={[0.18, 0.015, 0.14]} position={[0, 0.008, 0]} color="#2a2c30" />
      <Box size={[0.04, 0.2, 0.03]} position={[0, 0.11, -0.02]} color="#2a2c30" />
      <Box size={[0.64, 0.4, 0.03]} position={[0, 0.38, 0]} color="#1b1d20" />
      <mesh position={[0, 0.385, 0.017]}>
        <planeGeometry args={[0.6, 0.36]} />
        {/* Разные ключи: иначе React переиспользует материал, и чёрный цвет погасшего экрана остаётся поверх картинки. */}
        {tripped ? <meshBasicMaterial key="off" color="#0b0d10" /> : <meshBasicMaterial key="on" map={texture} toneMapped={false} />}
      </mesh>
      {/* Огонёк питания внизу рамки */}
      <mesh position={[0.29, 0.188, 0.0155]}>
        <boxGeometry args={[0.006, 0.003, 0.001]} />
        <meshBasicMaterial color={tripped ? '#3a2a10' : '#e0a63a'} />
      </mesh>
      {/* Свет всегда в сцене (число источников не меняется - шейдеры не пересобираются), при выбитом автомате - ноль. */}
      <pointLight position={[0, 0.38, 0.35]} color="#9db7d6" intensity={tripped ? 0 : 0.5} distance={1.6} decay={2} />
      <Hot id="monitor" size={[0.68, 0.46, 0.12]} position={[0, 0.38, 0.02]} />
    </group>
  );
}

/** Настольная лампа: ровный тёплый свет. */
function Lamp({ tripped }: { tripped: boolean }) {
  return (
    <group position={[-0.02, 0.77, -1.8]}>
      <mesh position={[0, 0.015, 0]} material={mat('#2f3236')}>
        <cylinderGeometry args={[0.07, 0.08, 0.03, 16]} />
      </mesh>
      <mesh position={[0.05, 0.2, 0.02]} rotation={[0, 0, -0.35]} material={mat('#2f3236')}>
        <cylinderGeometry args={[0.008, 0.008, 0.38, 6]} />
      </mesh>
      <mesh position={[0.15, 0.36, 0.05]} rotation={[0.3, 0, 0.5]}>
        <coneGeometry args={[0.08, 0.12, 16, 1, true]} />
        <meshLambertMaterial color={C.lampShade} side={THREE.DoubleSide} emissive={LAMP_COLOR} emissiveIntensity={tripped ? 0 : 0.35} />
      </mesh>
      <pointLight position={[0.17, 0.3, 0.12]} color={LAMP_COLOR} intensity={tripped ? 0 : LAMP_POWER} distance={6} decay={1.5} />
    </group>
  );
}

// ---------- Системный блок ----------

/** Корпус: 0,42 м от передней стенки до задней (по x), 0,44 м высота, 0,2 м ширина. Начало - центр дна. */
const PC_POS: [number, number, number] = [0.38, 0.77, -1.6];
const PC_L = 0.42;
const PC_H = 0.44;
const PC_W = 0.2;
/** Правый (задний) край платы и задняя стенка корпуса под платой. */
const BOARD_R = 0.19;
const TRAY_Z = -0.096;
/** Слоты PCIe под карты в корпусе: сверху вниз. */
const cardSlotY = (i: number) => 0.262 - i * 0.05;

function boardSize(form: RoomPc['form']): [number, number] {
  if (form === 'matx') return [0.244, 0.244];
  if (form === 'eatx') return [0.27, 0.32];
  return [0.244, 0.305];
}
const BOARD_COLOR: Record<RoomPc['form'], string> = { matx: '#1f2e26', atx: '#202327', mining: '#24375a', eatx: '#1c1c20' };

function shortSticker(text: string, used: boolean): THREE.CanvasTexture {
  return labelTexture(`gpu-${text}-${used}`, 512, 48, (g) => {
    g.fillStyle = '#16181b';
    g.fillRect(0, 0, 512, 48);
    g.fillStyle = '#7fbf4a';
    g.fillRect(0, 0, 8, 48);
    g.font = 'bold 30px Arial, sans-serif';
    g.fillStyle = '#e9e9e9';
    g.fillText('FERMI', 22, 34);
    g.font = '28px Arial, sans-serif';
    g.fillStyle = '#c9ccd1';
    g.fillText(text, 130, 34);
    // Наклейка: у новой - гарантийная, у карты с рук - от продавца.
    g.fillStyle = used ? '#f2d64b' : '#f4f4f0';
    g.fillRect(400, 8, 100, 32);
    g.fillStyle = '#1b1d20';
    g.font = 'bold 18px Arial, sans-serif';
    g.fillText(used ? 'Б/У' : 'ГАРАНТИЯ', used ? 430 : 404, 31);
  });
}

/** Карта в слоте корпуса: плата горизонтально, вентиляторы вниз, торец с надписью к стеклу. */
function CaseGpu({ card, y }: { card: RoomCard; y: number }) {
  const len = 0.27;
  const depth = 0.125;
  const zc = TRAY_Z + 0.008 + depth / 2;
  const x0 = BOARD_R + 0.015 - len / 2;
  const sticker = shortSticker(card.short, card.used);
  return (
    <group position={[x0, y - 0.022, zc]}>
      {/* Бэкплейт сверху, кожух снизу */}
      <Box size={[len, 0.004, depth]} position={[0, 0.018, 0]} color="#2c2f34" />
      <mesh geometry={boxGeo} scale={[len, 0.03, depth]} material={mat(card.shroud, '#15171a')} />
      {/* Торец: рёбра радиатора и надпись */}
      <mesh geometry={gpuFins} material={finMat} position={[-0.01, 0.0, depth / 2 - 0.0075]} />
      <mesh position={[0.035, 0.0, depth / 2 + 0.0012]}>
        <planeGeometry args={[0.19, 0.018]} />
        <meshLambertMaterial map={sticker} emissive="#ffffff" emissiveIntensity={0.12} emissiveMap={sticker} />
      </mesh>
      {/* Планка крепления у задней стенки */}
      <Box size={[0.004, 0.05, depth]} position={[len / 2 + 0.002, 0.004, 0]} color={C.metalLight} />
      {/* Вентиляторы снизу */}
      <group position={[0, -0.0165, 0]} rotation={[Math.PI / 2, 0, 0]}>
        {[-0.065, 0.065].map((x) => (
          <Fan key={x} x={x} on={card.on} scale={1.08} />
        ))}
      </group>
      {/* Разъём питания и кабель от блока питания */}
      <Box size={[0.024, 0.012, 0.008]} position={[-len / 2 + 0.02, 0.004, depth / 2 + 0.004]} color="#111214" />
    </group>
  );
}

/** Кабель питания карты: от блока питания вверх к разъёму на торце. */
function GpuPowerCable({ y }: { y: number }) {
  const pts = useMemo<[number, number, number][]>(
    () => [
      [0.0, 0.098, 0.03],
      [-0.1, 0.12, 0.05],
      [-0.115, y - 0.045, 0.055],
      [-0.1, y - 0.018, 0.05],
    ],
    [y],
  );
  return <Cable points={pts} radius={0.004} color="#141518" />;
}

function CoolerModel({ kind, cx, cy }: { kind: string; cx: number; cy: number }) {
  if (kind === 'cool_box') {
    return (
      <group position={[cx, cy, TRAY_Z + 0.03]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={mat('#3a3d42')}>
          <cylinderGeometry args={[0.048, 0.05, 0.04, 24]} />
        </mesh>
        <group position={[0, 0, 0.022]}>
          <Fan x={0} on scale={0.95} />
        </group>
      </group>
    );
  }
  const two = kind === 'cool_d15';
  const h = two ? 0.15 : 0.12;
  const xs = two ? [-0.036, 0.036] : [0];
  return (
    <group position={[cx, cy, TRAY_Z + 0.008]}>
      {/* Основание и тепловые трубки */}
      <Box size={[0.04, 0.04, 0.012]} position={[0, 0, 0.006]} color="#b07a4a" />
      {[-0.012, 0, 0.012].map((y) => (
        <mesh key={y} position={[0, y, 0.07]} rotation={[Math.PI / 2, 0, 0]} material={mat('#b07a4a')}>
          <cylinderGeometry args={[0.003, 0.003, 0.13, 6]} />
        </mesh>
      ))}
      {xs.map((x) => (
        <mesh key={x} geometry={towerFins} material={finMat} position={[x, 0, 0.075]} scale={[two ? 0.9 : 1, h / 0.12, 1]} />
      ))}
      {/* Вентилятор спереди стопки (к передней стенке) */}
      <group position={[(two ? -0.075 : -0.03) - 0.006, 0, 0.075]} rotation={[0, -Math.PI / 2, 0]}>
        <Box size={[0.12, 0.12, 0.022]} position={[0, 0, 0]} color={two ? '#6b4a3a' : '#202226'} />
        <group position={[0, 0, 0.013]}>
          <Fan x={0} on scale={1.15} />
        </group>
      </group>
    </group>
  );
}

/** Места корпусных вентиляторов: задний, передний верхний, передний нижний, верхний. */
const FAN_MOUNTS: { pos: [number, number, number]; rot: [number, number, number] }[] = [
  { pos: [PC_L / 2 - 0.024, 0.35, -0.01], rot: [0, -Math.PI / 2, 0] },
  { pos: [-PC_L / 2 + 0.024, 0.32, -0.01], rot: [0, Math.PI / 2, 0] },
  { pos: [-PC_L / 2 + 0.024, 0.19, -0.01], rot: [0, Math.PI / 2, 0] },
  { pos: [-0.05, PC_H - 0.024, -0.01], rot: [Math.PI / 2, 0, 0] },
];

function CaseFan({ present }: { present: boolean }) {
  return (
    <group>
      {[
        [0, 0.057, 0.12, 0.006],
        [0, -0.057, 0.12, 0.006],
        [0.057, 0, 0.006, 0.12],
        [-0.057, 0, 0.006, 0.12],
      ].map(([x, y, w, h], i) => (
        <Box key={i} size={[w, h, present ? 0.025 : 0.004]} position={[x, y, present ? 0 : -0.01]} color={present ? '#2a2c31' : '#4a4d53'} />
      ))}
      {present ? (
        <group position={[0, 0, 0.004]}>
          <Fan x={0} on scale={1.2} />
        </group>
      ) : (
        <mesh rotation={[Math.PI / 2, 0, 0]} material={mat('#3b3e44')}>
          <cylinderGeometry args={[0.056, 0.056, 0.004, 20, 1, true]} />
        </mesh>
      )}
    </group>
  );
}

function psuSticker(name: string, watts: number): THREE.CanvasTexture {
  return labelTexture(`psu-${name}`, 256, 128, (g) => {
    g.fillStyle = '#e9e7e1';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#1b1d20';
    g.font = 'bold 26px Arial, sans-serif';
    g.fillText(name, 12, 40);
    g.font = '22px Arial, sans-serif';
    g.fillText(`${watts} W  ATX 12V`, 12, 78);
    g.font = '16px Arial, sans-serif';
    g.fillStyle = '#50545b';
    g.fillText('AC 230V~ 50Hz', 12, 108);
  });
}

function driveSticker(text: string, bg: string, fg: string): THREE.CanvasTexture {
  return labelTexture(`drive-${text}`, 256, 64, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = fg;
    g.font = 'bold 26px Arial, sans-serif';
    g.fillText(text, 12, 42);
  });
}

function PcCase({ view, focus }: { view: RoomView; focus: Focus }) {
  const pc = view.pc;
  const [bw, bh] = boardSize(pc.form);
  const bL = BOARD_R - bw;
  const bTop = 0.42;
  const cx = BOARD_R - 0.115;
  const cy = bTop - 0.085;
  const inCase = view.stage === 'case';
  const cardsInCase = inCase ? view.cards.slice(0, 3) : [];
  const led = useRef<THREE.MeshBasicMaterial>(null);
  // RAM: у X399 по четыре слота с каждой стороны процессора, у остальных - все слева.
  const ramXs = useMemo(() => {
    const xs: number[] = [];
    for (let i = 0; i < pc.ramSlots; i++) {
      if (pc.ramSlots === 8) xs.push(i < 4 ? cx - 0.06 - i * 0.0095 : cx + 0.06 + (i - 4) * 0.0095);
      else xs.push(cx - 0.07 - i * 0.0095);
    }
    return xs;
  }, [pc.ramSlots, cx]);
  const ramY = cy - 0.012;
  const ramBox = useMemo((): { pos: [number, number, number]; size: [number, number, number] } => {
    const lo = Math.min(...ramXs);
    const hi = Math.max(...ramXs);
    return { pos: [(lo + hi) / 2, ramY, TRAY_Z + 0.022], size: [hi - lo + 0.02, 0.145, 0.045] };
  }, [ramXs, ramY]);
  const slotCount = Math.min(pc.pcie, pc.form === 'mining' ? 6 : 3);
  const slotsY = Array.from({ length: slotCount }, (_, i) => (pc.form === 'mining' ? 0.262 - i * 0.025 : cardSlotY(i)));
  const showGlass = focus !== 'case';
  const ledColor = view.tripped ? '#2a1c1c' : view.warn ? '#ff3b30' : '#2f7a3a';
  useEffect(() => {
    if (led.current) led.current.color.set(ledColor);
  }, [ledColor]);
  return (
    <group position={PC_POS}>
      {/* Стенки: задняя (поддон платы), передняя с сеткой, тыльная со слотами, верх, низ; ножки */}
      <Box size={[PC_L, PC_H, 0.008]} position={[0, PC_H / 2, -PC_W / 2]} color="#2a2d33" emissive="#14161a" />
      <Box size={[0.02, PC_H, PC_W]} position={[-PC_L / 2 + 0.01, PC_H / 2, 0]} color="#1e2024" />
      <Box size={[0.012, PC_H, PC_W]} position={[PC_L / 2 - 0.006, PC_H / 2, 0]} color={C.caseBody} />
      <Box size={[PC_L, 0.012, PC_W]} position={[0, PC_H - 0.006, 0]} color={C.caseBody} />
      <Box size={[PC_L, 0.012, PC_W]} position={[0, 0.006, 0]} color={C.caseBody} />
      {[-0.17, 0.17].map((x) => (
        <Box key={x} size={[0.04, 0.012, PC_W - 0.02]} position={[x, -0.004, 0]} color="#111214" />
      ))}
      {/* Заглушки слотов на задней стенке */}
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <Box key={i} size={[0.004, 0.012, 0.11]} position={[PC_L / 2 - 0.014, 0.268 - i * 0.02, -0.03]} color="#4a4d53" />
      ))}
      {/* Передняя панель снаружи: кнопка питания */}
      <mesh position={[-PC_L / 2 - 0.001, 0.41, 0.06]} rotation={[0, -Math.PI / 2, 0]}>
        <circleGeometry args={[0.008, 12]} />
        <meshBasicMaterial color={view.tripped ? '#222' : '#9ec3e6'} />
      </mesh>
      {/* Материнская плата */}
      <group>
        <mesh geometry={boxGeo} scale={[bw, bh, 0.003]} position={[bL + bw / 2, bTop - bh / 2, TRAY_Z]} material={mat(BOARD_COLOR[pc.form], '#0c0d0f')} />
        {/* Радиаторы питания процессора и чипсета, заглушка разъёмов */}
        <Box size={[0.06, 0.018, 0.016]} position={[cx, bTop - 0.012, TRAY_Z + 0.009]} color="#4b4f57" />
        <Box size={[0.018, 0.07, 0.016]} position={[cx + 0.055, cy + 0.005, TRAY_Z + 0.009]} color="#4b4f57" />
        <Box size={[0.03, 0.08, 0.03]} position={[BOARD_R - 0.018, bTop - 0.05, TRAY_Z + 0.016]} color="#3a3d43" />
        {pc.form !== 'matx' && <Box size={[0.04, 0.04, 0.01]} position={[BOARD_R - 0.06, bTop - bh + 0.06, TRAY_Z + 0.006]} color="#4b4f57" />}
        {/* Батарейка BIOS */}
        <mesh position={[bL + 0.05, bTop - bh + 0.03, TRAY_Z + 0.004]} rotation={[Math.PI / 2, 0, 0]} material={mat('#c9ccd1')}>
          <cylinderGeometry args={[0.01, 0.01, 0.003, 14]} />
        </mesh>
        {/* Слоты PCIe */}
        {slotsY.map((y, i) => (
          <Box key={i} size={[pc.form === 'mining' ? 0.025 : 0.089, 0.007, 0.008]} position={[BOARD_R - 0.03 - (pc.form === 'mining' ? 0.0125 : 0.0445), y, TRAY_Z + 0.006]} color="#121316" />
        ))}
        {/* Слоты ОЗУ и планки */}
        {ramXs.map((x, i) => (
          <group key={i}>
            <Box size={[0.006, 0.136, 0.008]} position={[x, ramY, TRAY_Z + 0.006]} color={i % 2 ? '#2a2c31' : '#3a3d44'} />
            {i < pc.ramCount && (
              <>
                <Box size={[0.0045, 0.133, 0.032]} position={[x, ramY, TRAY_Z + 0.026]} color="#1d1e22" />
                <Box size={[0.005, 0.12, 0.006]} position={[x, ramY, TRAY_Z + 0.043]} color="#8a2a24" />
              </>
            )}
          </group>
        ))}
        <CoolerModel kind={pc.cooler} cx={cx} cy={cy} />
      </group>
      {/* Видеокарты в корпусе или райзеры к стенду */}
      {cardsInCase.map((c, i) => (
        <group key={c.id}>
          <CaseGpu card={c} y={cardSlotY(i)} />
          <GpuPowerCable y={cardSlotY(i)} />
        </group>
      ))}
      {!inCase &&
        view.cards.slice(0, Math.min(slotCount, view.cards.length)).map((c, i) => (
          <Box key={c.id} size={[0.12, 0.003, 0.03]} position={[BOARD_R + 0.0, slotsY[i] + 0.004, TRAY_Z + 0.03]} rotation={[0, 0, -0.15]} color="#d8d4ca" />
        ))}
      {/* Блок питания с наклейкой и светодиодом */}
      <group position={[0.115, 0.054, -0.01]}>
        <Box size={[0.15, 0.086, 0.14]} position={[0, 0, 0]} color="#1a1b1e" />
        <mesh position={[-0.01, 0.004, 0.0705]}>
          <planeGeometry args={[0.1, 0.05]} />
          <meshLambertMaterial map={psuSticker(pc.psuName, pc.psuWatts)} emissive="#ffffff" emissiveIntensity={0.15} emissiveMap={psuSticker(pc.psuName, pc.psuWatts)} />
        </mesh>
        <mesh position={[0.058, 0.03, 0.0712]}>
          <circleGeometry args={[0.0045, 12]} />
          <meshBasicMaterial ref={led} color={ledColor} toneMapped={false} />
        </mesh>
      </group>
      {/* Кабели: 24 pin к плате, 8 pin к процессору */}
      <Cable points={[[0.045, 0.1, -0.07], [bL - 0.02, 0.14, -0.08], [bL - 0.016, 0.24, -0.085], [bL + 0.006, 0.28, TRAY_Z + 0.012]]} radius={0.007} color="#18191c" />
      <Cable points={[[bL - 0.015, PC_H - 0.03, TRAY_Z + 0.01], [bL + 0.02, PC_H - 0.03, TRAY_Z + 0.02], [bL + 0.05, bTop - 0.012, TRAY_Z + 0.012]]} radius={0.004} color="#18191c" />
      {/* Корзина дисков: HDD и SSD */}
      <group position={[-0.135, 0, 0]}>
        <Box size={[0.11, 0.13, 0.004]} position={[0, 0.07, PC_W / 2 - 0.02]} color="#3d4046" />
        <Box size={[0.11, 0.004, 0.17]} position={[0, 0.135, -0.005]} color="#3d4046" />
        <Box size={[0.1, 0.026, 0.146]} position={[0, 0.05, -0.01]} color="#9aa0a6" />
        <mesh position={[0, 0.0635, -0.01]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.08, 0.06]} />
          <meshLambertMaterial map={driveSticker('2TB', '#f0efe9', '#1b1d20')} />
        </mesh>
        <Box size={[0.07, 0.007, 0.1]} position={[0, 0.141, -0.01]} color="#25272c" />
        <mesh position={[0, 0.1447, -0.01]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.06, 0.03]} />
          <meshLambertMaterial map={driveSticker('SSD 240', '#2a5a7c', '#ffffff')} />
        </mesh>
      </group>
      {/* Корпусные вентиляторы */}
      {FAN_MOUNTS.map((m, i) => (
        <group key={i} position={m.pos} rotation={m.rot}>
          <CaseFan present={i < pc.fans} />
        </group>
      ))}
      {/* Стекло: в виде системного блока снято */}
      {showGlass && (
        <mesh position={[0, PC_H / 2, PC_W / 2 + 0.002]}>
          <planeGeometry args={[PC_L - 0.01, PC_H - 0.01]} />
          <meshLambertMaterial color="#9fb3c0" transparent opacity={0.1} depthWrite={false} />
        </mesh>
      )}
      {/* Подсветка внутри: слабая лампа, чтобы детали читались за стеклом */}
      <pointLight position={[0, 0.3, 0.05]} color="#dfe6ee" intensity={view.tripped ? 0 : 0.25} distance={0.6} decay={2} />
      {/* Наведение и нажатия */}
      <Hot id="case" size={[PC_L + 0.03, PC_H + 0.03, PC_W + 0.03]} position={[0, PC_H / 2, 0]} />
      <Blocker size={[PC_L, PC_H, 0.01]} position={[0, PC_H / 2, -PC_W / 2 - 0.004]} />
      {[0, 1, 2].map((i) => {
        const c = cardsInCase[i];
        if (i >= 3) return null;
        return c ? (
          <Hot key={i} id={`gpu${i}`} size={[0.28, 0.042, 0.13]} position={[BOARD_R + 0.015 - 0.135, cardSlotY(i) - 0.02, TRAY_Z + 0.07]} />
        ) : (
          <Hot key={i} id={`gpu${i}`} size={[0.1, 0.02, 0.03]} position={[BOARD_R - 0.075, cardSlotY(i), TRAY_Z + 0.012]} />
        );
      })}
      <Hot id="ram" size={ramBox.size} position={ramBox.pos} />
      <Hot id="cooler" size={pc.cooler === 'cool_box' ? [0.09, 0.1, 0.06] : pc.cooler === 'cool_d15' ? [0.17, 0.16, 0.15] : [0.1, 0.13, 0.15]} position={[cx - (pc.cooler === 'cool_d15' ? 0.01 : 0.01), cy, TRAY_Z + (pc.cooler === 'cool_box' ? 0.035 : 0.08)]} />
      <Hot id="board" size={[bw, bh, 0.012]} position={[bL + bw / 2, bTop - bh / 2, TRAY_Z + 0.004]} />
      <Hot id="psu" size={[0.16, 0.095, 0.15]} position={[0.115, 0.054, -0.01]} />
      <Hot id="hdd" size={[0.11, 0.035, 0.15]} position={[-0.135, 0.05, -0.01]} clickable={false} />
      <Hot id="ssd" size={[0.08, 0.014, 0.11]} position={[-0.135, 0.142, -0.01]} clickable={false} />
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
        <Box key={i} size={[0.025, 0.6, 0.025]} position={p as [number, number, number]} color={C.metalLight} />
      ))}
      <Box size={[0.76, 0.02, 0.32]} position={[1.15, 0.6, -1.45]} color={C.metalLight} />
      <Box size={[0.76, 0.02, 0.32]} position={[1.15, 0.1, -1.45]} color={C.metalLight} />
      <Box size={[0.74, 0.012, 0.025]} position={[1.15, 0.35, -1.6]} color={C.metalLight} />
    </group>
  );
}

function Rack() {
  return (
    <group>
      <Box size={[0.04, 1.0, 0.5]} position={[0.77, 0.5, -1.62]} color="#3d4046" />
      <Box size={[0.04, 1.0, 0.5]} position={[1.57, 0.5, -1.62]} color="#3d4046" />
      <Box size={[0.84, 0.04, 0.5]} position={[1.17, 0.98, -1.62]} color="#3d4046" />
      <Box size={[0.84, 0.04, 0.5]} position={[1.17, 0.02, -1.62]} color="#3d4046" />
      <Box size={[0.8, 0.96, 0.02]} position={[1.17, 0.5, -1.86]} color="#565a62" emissive="#2c3138" />
      {[0.33, 0.59, 0.85].map((y) => (
        <Box key={y} size={[0.8, 0.012, 0.44]} position={[1.17, y, -1.62]} color="#6a6e76" />
      ))}
    </group>
  );
}

/** Напольный вентилятор: крутится, пока не выбило автомат. */
function FloorFan({ tripped }: { tripped: boolean }) {
  const blades = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (blades.current && !tripped) blades.current.rotation.z += dt * 14;
  });
  return (
    <group position={[1.75, 0, -0.55]} rotation={[0, -0.6, 0]}>
      <mesh position={[0, 0.02, 0]} material={mat('#d6d2ca')}>
        <cylinderGeometry args={[0.16, 0.18, 0.04, 16]} />
      </mesh>
      <mesh position={[0, 0.4, 0]} material={mat('#d6d2ca')}>
        <cylinderGeometry args={[0.018, 0.018, 0.76, 8]} />
      </mesh>
      <group position={[0, 0.82, 0.04]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={mat('#d6d2ca')}>
          <torusGeometry args={[0.2, 0.008, 6, 28]} />
        </mesh>
        <group ref={blades}>
          {[0, 1, 2].map((i) => (
            <mesh key={i} rotation={[0.4, 0, (i / 3) * Math.PI * 2]} position={[Math.cos((i / 3) * Math.PI * 2) * 0.08, Math.sin((i / 3) * Math.PI * 2) * 0.08, 0]} material={mat('#9fb6bf')}>
              <boxGeometry args={[0.15, 0.07, 0.006]} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

/** Удлинитель с кухни: провод по полу и колодка у стола. */
function Extension() {
  return (
    <group>
      <Box size={[0.24, 0.035, 0.07]} position={[0.55, 0.02, -1.15]} color="#e6e2da" />
      <Box size={[2.6, 0.012, 0.012]} position={[1.95, 0.006, -1.0]} rotation={[0, 0.12, 0]} color="#e6e2da" />
    </group>
  );
}

/** Анимация вентиляторов карт и подсветки: от нагрузки, экономного режима и автомата. */
function Animator({ view }: { view: RoomView }) {
  // Приоритет -1: состояние кадра обновляется раньше, чем его читают вентиляторы и подсветка.
  useFrame(({ clock }) => {
    animState.t = clock.elapsedTime;
    animState.fanSpeed = view.tripped ? 0 : view.busy ? (view.eco ? 13 : 20) : 3;
    animState.ledMode = view.tripped ? 'off' : view.busy ? 'busy' : 'idle';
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
const SCREEN_C = new THREE.Vector3(-0.45, 0.77 + 0.385, -1.75 + 0.0175);
const SCREEN_W = 0.6;
const SCREEN_H = 0.36;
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
  const d = phone ? Math.max(0.68 / (K * 0.46), 0.66 / (K * aspectEff)) : Math.max(0.68 / K, 0.66 / (K * aspectEff));
  const dir = new THREE.Vector3(0.28, 0.12, 1).normalize();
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
      cur.current.pos.copy(target.pos);
      cur.current.look.copy(target.look);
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
    const target = focus === 'case' && !tripped ? 1.4 : 0;
    ref.current.intensity += (target - ref.current.intensity) * Math.min(1, dt * 4);
  });
  return <pointLight ref={ref} position={[PC_POS[0] + 0.15, PC_POS[1] + 0.32, PC_POS[2] + 0.45]} color="#f2efe8" intensity={0} distance={1.4} decay={1.6} />;
}

function Lights({ tripped }: { tripped: boolean }) {
  return (
    <>
      <ambientLight color="#8d9bb0" intensity={tripped ? 0.3 : 0.95} />
      <hemisphereLight color="#5a6b85" groundColor="#2a2420" intensity={tripped ? 0.3 : 0.8} />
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
      <Lights tripped={view.tripped} />
      <CaseLight focus={focus} tripped={view.tripped} />
      <Room />
      <Monitor busy={view.busy && !view.tripped} tripped={view.tripped} />
      <Lamp tripped={view.tripped} />
      <PcCase view={view} focus={focus} />
      {view.stage === 'bench' && <Bench />}
      {view.stage === 'rack' && <Rack />}
      {view.fan && <FloorFan tripped={view.tripped} />}
      {view.extension && <Extension />}
      {view.stage !== 'case' && view.cards.slice(0, slots.length).map((c, i) => <GpuCard key={c.id} card={c} position={slots[i]} index={i} />)}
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
