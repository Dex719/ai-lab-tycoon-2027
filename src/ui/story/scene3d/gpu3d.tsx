// Видеокарты в 3D. Основа - модель GTX 1080 Founders Edition, которую одобрил владелец (public/art/gpu/gtx1080-3d.html):
// гранёный серебристый кожух, окно с рёбрами, турбина, подсвеченная надпись на торце, бэкплейт, планка с разъёмами.
// Стили: pascal (GTX 10xx FE), turing (RTX 20xx FE), titan (золотистый Turing), tesla (пассивная серверная).
// Модель строится в сантиметрах и уменьшается в 100 раз: 1 единица сцены = 1 м.
// Начало координат - центр карты; планка крепления на -x, вентиляторы смотрят на +z, торец с надписью - на +y.

import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAT, GeoBatch, canvasTex, cached, mtx } from './materials';

export type GpuStyle = 'pascal' | 'turing' | 'titan' | 'tesla';

export function gpuStyleOf(model: string): GpuStyle {
  if (model.startsWith('tesla')) return 'tesla';
  if (model === 'titanrtx') return 'titan';
  if (model.startsWith('rtx')) return 'turing';
  return 'pascal';
}

/** Длина, высота и толщина карты, м: 267 × 111 × 40 мм. */
export const GPU_L = 0.2686;
export const GPU_H = 0.111;
/** Расстояние от центра карты до плоскости платы (по y модели) и до текстолита (по z модели), м. */
export const GPU_FINGER_Y = -0.0555;
export const GPU_PCB_Z = -0.0152;

/** Общее состояние на кадр: скорость вентиляторов и яркость подсветки (пишет аниматор сцены). */
export const gpuAnim = { fanSpeed: 3, glow: 0.6 };

// ---------- Материалы карт ----------

function gpuMat(key: string): THREE.Material {
  switch (key) {
    case 'silver':
      return cached('g-silver', () => new THREE.MeshStandardMaterial({ color: '#a9aeb4', metalness: 0.9, roughness: 0.36, flatShading: true, side: THREE.DoubleSide }));
    case 'silverHi':
      return cached('g-silverHi', () => new THREE.MeshStandardMaterial({ color: '#c9ced3', metalness: 0.85, roughness: 0.28, flatShading: true }));
    case 'dark':
      return cached('g-dark', () => new THREE.MeshStandardMaterial({ color: '#3a3e44', metalness: 0.75, roughness: 0.4, flatShading: true }));
    case 'darker':
      return cached('g-darker', () => new THREE.MeshStandardMaterial({ color: '#1c1e21', metalness: 0.5, roughness: 0.55, flatShading: true }));
    case 'black':
      return cached('g-black', () => new THREE.MeshStandardMaterial({ color: '#0d0e10', metalness: 0.2, roughness: 0.6 }));
    case 'fin':
      return cached('g-fin', () => new THREE.MeshStandardMaterial({ color: '#4c5157', metalness: 0.8, roughness: 0.45 }));
    case 'pcb':
      return cached('g-pcb', () => new THREE.MeshStandardMaterial({ color: '#18241d', metalness: 0.1, roughness: 0.7 }));
    case 'gold':
      return MAT.gold;
    case 'back':
      return cached('g-back', () => new THREE.MeshStandardMaterial({ color: '#1d1f22', metalness: 0.65, roughness: 0.45 }));
    case 'backSilver':
      return cached('g-backSilver', () => new THREE.MeshStandardMaterial({ color: '#9da2a8', metalness: 0.85, roughness: 0.4 }));
    case 'bracket':
      return cached('g-bracket', () => new THREE.MeshStandardMaterial({ color: '#b8bdc2', metalness: 0.95, roughness: 0.28 }));
    case 'blade':
      return cached('g-blade', () => new THREE.MeshStandardMaterial({ color: '#1b1d20', metalness: 0.1, roughness: 0.55, side: THREE.DoubleSide, flatShading: true }));
    case 'white':
      return cached('g-white', () => new THREE.MeshStandardMaterial({ color: '#e6e6e3', metalness: 0, roughness: 0.6 }));
    case 'acrylic':
      return cached('g-acrylic', () => new THREE.MeshStandardMaterial({ color: '#0c0d0f', metalness: 0.2, roughness: 0.06, transparent: true, opacity: 0.86 }));
    case 'turingAlu':
      return cached('g-turingAlu', () => new THREE.MeshStandardMaterial({ color: '#b9bcc0', metalness: 0.9, roughness: 0.34, roughnessMap: null }));
    case 'champagne':
      return cached('g-champ', () => new THREE.MeshStandardMaterial({ color: '#c9ab6c', metalness: 0.9, roughness: 0.32 }));
    case 'teslaAlu':
      return cached('g-tesla', () => new THREE.MeshStandardMaterial({ color: '#a4a8ad', metalness: 0.85, roughness: 0.45 }));
    default:
      return MAT.plastic;
  }
}

// ---------- Геометрия (сантиметры) ----------

const L = 26.86;
const TOP = 5.55;
const fx = (mm: number) => -L / 2 + mm / 10;
const fy = (mm: number) => TOP - mm / 10;
const shapeFrom = (pts: number[][]) => {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(fx(x), fy(y)) : s.moveTo(fx(x), fy(y))));
  s.closePath();
  return s;
};
const pathFrom = (pts: number[][]) => {
  const p = new THREE.Path();
  pts.forEach(([x, y], i) => (i ? p.lineTo(fx(x), fy(y)) : p.moveTo(fx(x), fy(y))));
  p.closePath();
  return p;
};
const circle = (cx: number, cy: number, r: number) => {
  const p = new THREE.Path();
  p.absarc(fx(cx), fy(cy), r / 10, 0, Math.PI * 2, true);
  return p;
};
const extrude = (shape: THREE.Shape, depth: number, bevel: number, seg = 20) =>
  new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: seg });

/** Лопасти осевого вентилятора одной геометрией: n лопастей от ступицы до края, с наклоном и загибом. */
export function axialBlades(n: number, rHub: number, rTip: number, thick: number, pitch = 0.55): THREE.BufferGeometry {
  const w0 = ((2 * Math.PI * rHub) / n) * 0.8;
  const w1 = ((2 * Math.PI * rTip) / n) * 0.78;
  const mid = (rHub + rTip) / 2;
  const s = new THREE.Shape();
  s.moveTo(-w0 / 2, rHub * 0.96);
  s.quadraticCurveTo(-w1 * 0.75, mid, -w1 * 0.55, rTip * 0.985);
  s.quadraticCurveTo(0, rTip * 1.01, w1 * 0.42, rTip * 0.97);
  s.quadraticCurveTo(w0 * 0.1, mid, w0 / 2, rHub * 0.96);
  s.closePath();
  const base = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 6 });
  base.translate(0, 0, -thick / 2);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const g = base.clone();
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(pitch));
    g.applyMatrix4(new THREE.Matrix4().makeRotationZ((i / n) * Math.PI * 2));
    parts.push(g);
  }
  const out = mergeGeometries(parts)!;
  base.dispose();
  parts.forEach((p) => p.dispose());
  return out;
}

/** Лопасти турбины GTX 1080 FE (выгнутые пластины вдоль оси). */
function blowerBlades(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.15, -1.06);
  s.bezierCurveTo(0.4, -1.4, 0.75, -2.1, 0.55, -2.94);
  s.lineTo(0.12, -3.0);
  s.bezierCurveTo(0.26, -2.25, 0.06, -1.55, -0.46, -1.02);
  s.closePath();
  const bg = new THREE.ExtrudeGeometry(s, { depth: 2.4, bevelEnabled: false, curveSegments: 6 });
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const g = bg.clone();
    g.applyMatrix4(mtx(0, 0, -0.6, 0, 0, (i * Math.PI * 2) / 11));
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

interface GpuGeo {
  body: Map<string, THREE.BufferGeometry>;
  /** Вращающиеся части: материал → геометрия (в координатах центра вентилятора). */
  fan: Map<string, THREE.BufferGeometry>;
  fans: [number, number, number][];
  /** Где на торце надпись с подсветкой (центр, ширина). */
  logo: { x: number; w: number };
  /** Табличка с названием модели на лицевой стороне. */
  label: { x: number; y: number; z: number; w: number; h: number };
}

/** Планка крепления с разъёмами и вентиляционными прорезями. */
function addBracket(b: GeoBatch, dvi: boolean): void {
  const BX = -L / 2 - 0.12;
  b.box('bracket', 0.1, 11.15, 4.1, BX, 0.27, 0);
  b.box('bracket', 0.1, 1.2, 0.7, BX, -5.9, -1.05);
  b.box('bracket', 1.05, 0.1, 4.1, BX - 0.5, 5.8, 0);
  const face = BX - 0.06;
  const port = (h: number, w: number, y: number, z: number) => {
    b.box('darker', 0.08, h + 0.12, w + 0.12, face, y, z);
    b.box('black', 0.1, h, w, face - 0.01, y, z);
  };
  [4.15, 2.05, -0.15, -2.65].forEach((y) => {
    port(1.55, 0.58, y, -0.95);
    b.box('gold', 0.11, 1.0, 0.12, face - 0.02, y, -1.0);
  });
  if (dvi) {
    b.box('white', 0.1, 3.9, 1.18, face, -2.2, 0.95);
    b.box('black', 0.12, 3.2, 0.5, face - 0.01, -2.2, 0.95);
  }
  // Прорези выхлопа
  for (let r = 0; r < (dvi ? 6 : 9); r++) for (let c = 0; c < 2; c++) b.box('black', 0.12, 0.42, 0.55, face - 0.015, 4.7 - r * 0.72, 0.6 + c * 0.75);
}

/** Текстолит, бэкплейт, золотые контакты, разъём питания на торце. */
function addPcb(b: GeoBatch, back: string, eightPinX: number): void {
  b.box('pcb', 26.6, 10.25, 0.16, 0, 0.45, -1.52);
  b.box(back, 26.86, 9.95, 0.25, 0, 0.55, -1.76);
  b.box('black', 0.06, 9.4, 0.02, 0.4, 0.55, -1.89);
  b.box('gold', 8.9, 0.85, 0.17, (fx(38) + fx(127)) / 2, -5.1, -1.52);
  b.box('black', 0.25, 0.86, 0.2, fx(48.5), -5.1, -1.52);
  b.box('gold', 1.6, 0.12, 0.08, fx(37), 5.66, -1.5);
  b.box('gold', 1.6, 0.12, 0.08, fx(55), 5.66, -1.5);
  // Разъём 8 pin на торце
  b.box('darker', 2.0, 0.85, 1.05, eightPinX, TOP + 0.42, -0.95);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) b.box('black', 0.32, 0.02, 0.32, eightPinX - 0.66 + i * 0.44, TOP + 0.86, -1.17 + j * 0.44);
  // Полоса под надписью на торце
}

function buildPascal(): GpuGeo {
  const b = new GeoBatch();
  const WIN = [
    [14, 20],
    [160, 20],
    [174, 34],
    [174, 68],
    [160, 82],
    [14, 82],
  ];
  const WIN_HOLE = [
    [12, 18],
    [161, 18],
    [176, 33],
    [176, 69],
    [161, 84],
    [12, 84],
  ];
  {
    const s = shapeFrom([
      [2, 2],
      [266.6, 2],
      [266.6, 98],
      [2, 98],
    ]);
    s.holes.push(pathFrom(WIN_HOLE));
    s.holes.push(circle(226, 51, 33.5));
    b.add('silver', extrude(s, 2.9, 0.21, 22), mtx(0, 0, -1.12));
  }
  const FZ = 2.0;
  const plate = (pts: number[][], mat: string, depth: number, bevel: number, holes: THREE.Path[] = []) => {
    const s = shapeFrom(pts);
    holes.forEach((h) => s.holes.push(h));
    b.add(mat, extrude(s, depth, bevel), mtx(0, 0, FZ));
  };
  plate(
    [
      [6, 3.5],
      [190, 3.5],
      [182, 12.5],
      [10, 12.5],
    ],
    'silverHi',
    0.04,
    0.14,
  );
  plate(
    [
      [10, 89.5],
      [182, 89.5],
      [190, 96.5],
      [6, 96.5],
    ],
    'silver',
    0.04,
    0.14,
  );
  plate(
    [
      [8, 14],
      [168, 14],
      [184, 30],
      [184, 72],
      [168, 88],
      [8, 88],
    ],
    'dark',
    0.03,
    0.1,
    [pathFrom(WIN_HOLE)],
  );
  plate(
    [
      [184, 30],
      [194, 24],
      [206, 4],
      [214, 4],
      [197, 30],
      [186, 37],
    ],
    'darker',
    0.03,
    0.1,
  );
  plate(
    [
      [186, 65],
      [197, 72],
      [214, 96],
      [206, 96],
      [194, 78],
      [184, 72],
    ],
    'darker',
    0.03,
    0.1,
  );
  plate(
    [
      [210, 10],
      [240, 10],
      [258, 22],
      [262, 51],
      [258, 80],
      [240, 92],
      [210, 92],
      [194, 80],
      [190, 51],
      [194, 22],
    ],
    'dark',
    0.08,
    0.16,
    [circle(226, 51, 35)],
  );
  plate(
    [
      [192, 3.5],
      [204, 3.5],
      [192, 22],
      [186, 27],
    ],
    'silverHi',
    0.02,
    0.1,
  );
  plate(
    [
      [260, 18],
      [265, 6],
      [265, 94],
      [260, 84],
    ],
    'silverHi',
    0.02,
    0.1,
  );
  // Окно: подложка, рёбра радиатора, акрил
  b.box('black', 17.4, 7.6, 1.0, fx(94), fy(51), -0.95);
  for (let x = 16; x <= 172; x += 2.6) b.box('fin', 0.05, 6.3, 2.6, fx(x), fy(51), 0.1);
  b.add('acrylic', new THREE.ShapeGeometry(shapeFrom(WIN)), mtx(0, 0, FZ - 0.05));
  // Камера турбины
  b.add('black', new THREE.CircleGeometry(3.4, 32), mtx(fx(226), fy(51), -1.0));
  {
    const liner = new THREE.CylinderGeometry(3.32, 3.32, 3.0, 32, 1, true);
    liner.scale(-1, 1, 1); // внутренняя сторона наружу
    b.add('black', liner, mtx(fx(226), fy(51), 0.45, Math.PI / 2));
  }
  addPcb(b, 'back', fx(246));
  b.box('black', 10.8, 0.06, 2.0, fx(126), TOP + 0.24, 0.55);
  addBracket(b, true);
  const fan = new Map<string, THREE.BufferGeometry>();
  {
    const hub = new THREE.CylinderGeometry(1.1, 1.1, 2.3, 20);
    hub.applyMatrix4(mtx(0, 0, 0.6, Math.PI / 2));
    const blades = blowerBlades();
    fan.set('blade', mergeGeometries([hub.toNonIndexed(), blades.index ? blades.toNonIndexed() : blades].map(stripUv))!);
    const cap = new THREE.CylinderGeometry(0.72, 0.76, 0.12, 24);
    cap.applyMatrix4(mtx(0, 0, 1.8, Math.PI / 2));
    fan.set('silverHi', cap);
  }
  return { body: b.build(), fan, fans: [[fx(226), fy(51), 0]], logo: { x: fx(126), w: 10.2 }, label: { x: fx(22) + 2.0, y: fy(77) + 0.18, z: FZ + 0.01, w: 4.0, h: 0.5 } };
}

function stripUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  return g;
}

/** RTX 20xx Founders Edition: алюминиевая рамка, два осевых вентилятора, тёмная вставка между ними. */
function buildTuring(frameMat: string): GpuGeo {
  const b = new GeoBatch();
  const W = 26.6;
  const H = 10.6;
  const cy = 0.45;
  const fanX = 6.55;
  const fanR = 4.25;
  // Корпус-основа под рамкой (тёмный), видна в отверстиях вентиляторов
  b.box('darker', W - 0.4, H - 0.4, 2.6, 0, cy, -0.3);
  // Рамка с двумя отверстиями
  {
    const s = new THREE.Shape();
    const r = 0.7;
    const x0 = -W / 2;
    const y0 = cy - H / 2;
    s.moveTo(x0 + r, y0);
    s.lineTo(x0 + W - r, y0);
    s.quadraticCurveTo(x0 + W, y0, x0 + W, y0 + r);
    s.lineTo(x0 + W, y0 + H - r);
    s.quadraticCurveTo(x0 + W, y0 + H, x0 + W - r, y0 + H);
    s.lineTo(x0 + r, y0 + H);
    s.quadraticCurveTo(x0, y0 + H, x0, y0 + H - r);
    s.lineTo(x0, y0 + r);
    s.quadraticCurveTo(x0, y0, x0 + r, y0);
    for (const x of [-fanX, fanX]) {
      const p = new THREE.Path();
      p.absarc(x, cy, fanR, 0, Math.PI * 2, true);
      s.holes.push(p);
    }
    b.add(frameMat, extrude(s, 0.35, 0.18, 40), mtx(0, 0, 1.15));
  }
  // Тёмная вставка между вентиляторами и по краям
  {
    const band = (x: number, w: number) => {
      const s = new THREE.Shape();
      s.moveTo(x - w / 2, cy - 1.3);
      s.lineTo(x + w / 2, cy - 1.3);
      s.lineTo(x + w / 2, cy + 1.3);
      s.lineTo(x - w / 2, cy + 1.3);
      s.closePath();
      b.add('darker', extrude(s, 0.05, 0.06), mtx(0, 0, 1.62));
    };
    band(0, 3.6);
    band(-W / 2 + 1.0, 1.0);
    band(W / 2 - 1.0, 1.0);
  }
  // Кольца вокруг вентиляторов
  for (const x of [-fanX, fanX]) {
    const ring = new THREE.TorusGeometry(fanR + 0.02, 0.12, 6, 40);
    b.add('darker', ring, mtx(x, cy, 1.62));
    // Рёбра радиатора видны под вентиляторами
    for (let i = -7; i <= 7; i++) b.box('fin', 0.05, 7.6, 1.2, x + i * 0.55, cy, 0.25);
  }
  // Боковой торец (верх): тёмная полоса с надписью
  b.box('black', 12.0, 0.06, 2.0, 1.5, TOP + 0.24, 0.3);
  addPcb(b, frameMat === 'champagne' ? 'champagne' : 'backSilver', fx(240));
  addBracket(b, false);
  const fan = new Map<string, THREE.BufferGeometry>();
  {
    const blades = axialBlades(13, 1.25, fanR - 0.12, 0.08, 0.55);
    const hub = new THREE.CylinderGeometry(1.25, 1.3, 0.9, 24);
    hub.applyMatrix4(mtx(0, 0, 0, Math.PI / 2));
    fan.set('blade', mergeGeometries([stripUv(hub.toNonIndexed()), stripUv(blades.index ? blades.toNonIndexed() : blades)])!);
    const cap = new THREE.CylinderGeometry(0.85, 0.85, 0.06, 24);
    cap.applyMatrix4(mtx(0, 0, 0.47, Math.PI / 2));
    fan.set(frameMat === 'champagne' ? 'champagne' : 'silverHi', cap);
  }
  return {
    body: b.build(),
    fan,
    fans: [
      [-fanX, cy, 1.05],
      [fanX, cy, 1.05],
    ],
    logo: { x: 1.5, w: 11.4 },
    label: { x: 0, y: cy, z: 1.69, w: 3.2, h: 0.45 },
  };
}

/** Tesla: пассивная серверная карта - цельный кожух, решётка на торце, без вентиляторов. */
function buildTesla(): GpuGeo {
  const b = new GeoBatch();
  const W = 26.6;
  const H = 10.6;
  const cy = 0.45;
  {
    const s = new THREE.Shape();
    s.moveTo(-W / 2, cy - H / 2);
    s.lineTo(W / 2, cy - H / 2);
    s.lineTo(W / 2, cy + H / 2);
    s.lineTo(-W / 2, cy + H / 2);
    s.closePath();
    b.add('teslaAlu', extrude(s, 2.7, 0.15), mtx(0, 0, -1.2));
  }
  // Рельефная полоса и решётка на дальнем торце
  b.box('darker', W - 3, 1.6, 0.06, 0, cy + 2.6, 1.68);
  for (let r = 0; r < 6; r++) b.box('black', 0.08, 0.9, 2.2, W / 2 + 0.16, cy - 3.6 + r * 1.45, 0.1);
  addPcb(b, 'back', fx(240));
  b.box('black', 12.0, 0.06, 2.0, 1.5, TOP + 0.24, 0.3);
  addBracket(b, false);
  return { body: b.build(), fan: new Map(), fans: [], logo: { x: 1.5, w: 11.4 }, label: { x: -4, y: cy + 2.6, z: 1.72, w: 6, h: 0.9 } };
}

const geoCache = new Map<GpuStyle, GpuGeo>();
function gpuGeo(style: GpuStyle): GpuGeo {
  let g = geoCache.get(style);
  if (!g) {
    g = style === 'pascal' ? buildPascal() : style === 'tesla' ? buildTesla() : buildTuring(style === 'titan' ? 'champagne' : 'turingAlu');
    geoCache.set(style, g);
  }
  return g;
}

// ---------- Надписи ----------

function logoTex(text: string): THREE.CanvasTexture {
  return canvasTex(`gpu-logo-${text}`, 1024, 128, (c, w, h) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffffff';
    c.font = '900 92px "Arial Black", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 4);
  });
}

function nameTex(text: string, color: string): THREE.CanvasTexture {
  return canvasTex(`gpu-name-${text}-${color}`, 512, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = color;
    c.font = 'bold 44px Arial, Helvetica, sans-serif';
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    c.fillText(text, w / 2, h / 2 + 2);
  });
}

function usedTex(): THREE.CanvasTexture {
  return canvasTex('gpu-used', 256, 96, (c, w, h) => {
    c.fillStyle = '#f2d64b';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#1b1d20';
    c.font = 'bold 54px Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('Б/У', w / 2, h / 2 + 3);
  });
}

// ---------- Компонент ----------

export interface GpuModelProps {
  /** Id модели (gtx1080, rtx2070, teslak80...). */
  model: string;
  /** Короткое имя для таблички: «GTX 1080 Ti». */
  short: string;
  on: boolean;
  used: boolean;
  position?: [number, number, number];
  rotation?: [number, number, number];
}

/** Видеокарта в метрах. Вращаются только вентиляторы; подсветка торца зависит от нагрузки. */
export const GpuModel = memo(function GpuModel({ model, short, on, used, position, rotation }: GpuModelProps) {
  const style = gpuStyleOf(model);
  const geo = gpuGeo(style);
  const fanRefs = useRef<(THREE.Group | null)[]>([]);
  const logoMat = useMemo(() => {
    const brand = style === 'tesla' ? 'FERMI TESLA' : style === 'pascal' ? 'FERMI GTX' : 'FERMI RTX';
    return new THREE.MeshStandardMaterial({ color: '#000', metalness: 0, roughness: 0.9, emissive: '#76b900', emissiveMap: logoTex(brand), emissiveIntensity: 1.2 });
  }, [style]);
  useEffect(() => () => logoMat.dispose(), [logoMat]);
  const labelText = short.replace(/^Tesla /, '');
  const labelColor = style === 'pascal' ? '#80868d' : style === 'tesla' ? '#c9ccd1' : '#d7dade';
  useFrame((_, dt) => {
    const spin = on ? gpuAnim.fanSpeed : 0;
    for (const f of fanRefs.current) if (f) f.rotation.z -= dt * spin;
    logoMat.emissiveIntensity = on ? gpuAnim.glow : 0.04;
  });
  return (
    <group position={position} rotation={rotation}>
      <group scale={0.01}>
        {[...geo.body].map(([k, g]) => (
          <mesh key={k} geometry={g} material={gpuMat(k)} />
        ))}
        {geo.fans.map((p, i) => (
          <group
            key={i}
            position={p}
            ref={(el) => {
              fanRefs.current[i] = el;
            }}
          >
            {[...geo.fan].map(([k, g]) => (
              <mesh key={k} geometry={g} material={gpuMat(k)} />
            ))}
          </group>
        ))}
        {/* Надпись на торце (светится, пока карта включена) */}
        <mesh position={[geo.logo.x, TOP + 0.28, style === 'pascal' ? 0.55 : 0.3]} rotation={[-Math.PI / 2, 0, 0]} material={logoMat}>
          <planeGeometry args={[geo.logo.w, geo.logo.w / 8]} />
        </mesh>
        {/* Табличка с моделью */}
        <mesh position={[geo.label.x, geo.label.y, geo.label.z]}>
          <planeGeometry args={[geo.label.w * 1.6, geo.label.h * 1.6]} />
          <meshStandardMaterial map={nameTex(labelText, labelColor)} transparent metalness={0.4} roughness={0.4} depthWrite={false} />
        </mesh>
        {used && (
          <mesh position={[-6, 0.6, -1.9]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[3.2, 1.2]} />
            <meshStandardMaterial map={usedTex()} roughness={0.7} />
          </mesh>
        )}
      </group>
    </group>
  );
});
