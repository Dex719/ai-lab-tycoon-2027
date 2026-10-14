// Комплектующие системного блока в 3D: корпус в духе NZXT H500, материнские платы, ОЗУ, кулеры, блок питания,
// вентиляторы и диски. Размеры - по спецификациям (docs/3d-references.md), 1 единица = 1 м.
// Система координат корпуса: начало - центр дна; x: -L/2 задняя стенка (слева, к монитору) → +L/2 передняя;
// y: вверх; z: -W/2 поддон платы → +W/2 стекло.

import { useFrame } from '@react-three/fiber';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { axialBlades, gpuAnim } from './gpu3d';
import { GeoBatch, MAT, bevelSlab, canvasTex, cached, circlePath, mtx, pbr, rng, roundRect } from './materials';

export const PC_L = 0.428;
export const PC_H = 0.46;
export const PC_W = 0.21;
/** Плоскость текстолита платы. */
export const TRAY_Z = -0.091;

export type BoardForm = 'matx' | 'atx' | 'mining' | 'eatx';

/** Раскладка платы: размеры и места разъёмов в метрах от заднего (u) и верхнего (v) края. */
export interface BoardLayout {
  w: number;
  h: number;
  socket: [number, number];
  ram: number[];
  ramV: number;
  pcie: { v: number; x16: boolean }[];
}

export function boardLayout(form: BoardForm, ramSlots: number): BoardLayout {
  if (form === 'eatx') {
    const ram = [0.088, 0.0975, 0.107, 0.1165, 0.218, 0.2275, 0.237, 0.2465].slice(0, ramSlots);
    return { w: 0.27, h: 0.305, socket: [0.167, 0.095], ram, ramV: 0.095, pcie: [0.155, 0.216, 0.277].map((v) => ({ v, x16: true })) };
  }
  const ram = Array.from({ length: ramSlots }, (_, i) => 0.168 + i * 0.0095);
  if (form === 'mining') return { w: 0.244, h: 0.305, socket: [0.112, 0.085], ram, ramV: 0.09, pcie: Array.from({ length: 6 }, (_, i) => ({ v: 0.155 + i * 0.0203, x16: false })) };
  if (form === 'matx') return { w: 0.244, h: 0.244, socket: [0.112, 0.085], ram, ramV: 0.09, pcie: [0.155, 0.216].map((v) => ({ v, x16: true })) };
  return { w: 0.244, h: 0.305, socket: [0.112, 0.085], ram, ramV: 0.09, pcie: [0.155, 0.216, 0.277].map((v) => ({ v, x16: true })) };
}

/** Перевод координат платы в координаты корпуса. */
export const bx = (u: number) => -PC_L / 2 + 0.022 + u;
export const by = (v: number) => PC_H - 0.024 - v;

// ---------- Вентилятор 120 мм ----------

const fanGeoCache = new Map<string, { frame: THREE.BufferGeometry; blades: THREE.BufferGeometry; hub: THREE.BufferGeometry }>();
/** Рамка, лопасти и ступица вентилятора размера size (м), ось - z. */
function fanGeo(size: number, blades = 7): { frame: THREE.BufferGeometry; blades: THREE.BufferGeometry; hub: THREE.BufferGeometry } {
  const key = `${size}-${blades}`;
  let g = fanGeoCache.get(key);
  if (!g) {
    const t = size * 0.21;
    const s = roundRect(size, size, size * 0.06);
    s.holes.push(circlePath(0, 0, size * 0.475));
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      s.holes.push(circlePath(x * size * 0.43, y * size * 0.43, size * 0.022));
    const frame = bevelSlab(s, t - size * 0.02, size * 0.01, 24);
    frame.translate(0, 0, -t / 2 + size * 0.01);
    // Растяжки рамки к мотору (с задней стороны)
    const struts: THREE.BufferGeometry[] = [frame];
    for (let i = 0; i < 4; i++) {
      const b = new THREE.BoxGeometry(size * 0.48, size * 0.025, size * 0.03).toNonIndexed();
      b.translate(size * 0.24, 0, -t / 2 + size * 0.02);
      b.rotateZ(Math.PI / 4 + (i * Math.PI) / 2);
      struts.push(b);
    }
    for (const x of struts) for (const a of Object.keys(x.attributes)) if (a !== 'position' && a !== 'normal') x.deleteAttribute(a);
    const hub = new THREE.CylinderGeometry(size * 0.15, size * 0.15, t * 0.75, 28);
    hub.rotateX(Math.PI / 2);
    g = { frame: mergeGeometries(struts)!, blades: axialBlades(blades, size * 0.15, size * 0.465, size * 0.012, 0.6), hub };
    fanGeoCache.set(key, g);
  }
  return g;
}

function hubSticker(text: string, bg: string, fg: string): THREE.CanvasTexture {
  return canvasTex(`hub-${text}-${bg}`, 128, 128, (c, w, h) => {
    c.fillStyle = bg;
    c.beginPath();
    c.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = fg;
    c.font = 'bold 26px Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 2);
  });
}

/** Вентилятор: рамка неподвижна, крыльчатка крутится. Ось - z, лицо (сторона забора) на +z. */
export function Fan({ size = 0.12, on, speed = 1, frameMat, bladeMat, sticker = 'ARCTIK', blades = 7 }: { size?: number; on: boolean; speed?: number; frameMat?: THREE.Material; bladeMat?: THREE.Material; sticker?: string; blades?: number }) {
  const g = fanGeo(size, blades);
  const rot = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (rot.current && on) rot.current.rotation.z += dt * gpuAnim.fanSpeed * speed;
  });
  const t = size * 0.21;
  return (
    <group>
      <mesh geometry={g.frame} material={frameMat ?? MAT.plastic} />
      <group ref={rot}>
        <mesh geometry={g.blades} material={bladeMat ?? cached('fanBlade', () => new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.75, side: THREE.DoubleSide }))} />
        <mesh geometry={g.hub} material={bladeMat ?? MAT.plastic} />
        <mesh position={[0, 0, t * 0.38]}>
          <circleGeometry args={[size * 0.13, 24]} />
          <meshStandardMaterial map={hubSticker(sticker, '#1b1c1f', '#c9ccd1')} roughness={0.6} />
        </mesh>
      </group>
    </group>
  );
}

// ---------- Материнская плата ----------

interface BoardLook {
  pcb: string;
  accent: string;
  heat: 'grey' | 'black' | 'blue' | 'silver';
  name: string;
}

const BOARD_LOOK: Record<string, BoardLook> = {
  mb_h310: { pcb: '#1a1c20', accent: '#d1832c', heat: 'black', name: 'H310M S2' },
  mb_b450: { pcb: '#16181b', accent: '#8d9298', heat: 'grey', name: 'B450 TOMAHAWK' },
  mb_mining: { pcb: '#13223a', accent: '#d9dde3', heat: 'blue', name: 'H110 PRO BTC+' },
  mb_x399: { pcb: '#121315', accent: '#b9bec4', heat: 'silver', name: 'PRIME X399-A' },
};

/** Текстура платы: дорожки, шелкография, мелкие детали, крепёжные отверстия. */
function boardTex(id: string, lay: BoardLayout): THREE.CanvasTexture {
  const look = BOARD_LOOK[id] ?? BOARD_LOOK.mb_b450;
  const W = lay.w >= lay.h ? 1024 : Math.round((1024 * lay.w) / lay.h);
  const H = lay.h >= lay.w ? 1024 : Math.round((1024 * lay.h) / lay.w);
  return canvasTex(`board-${id}-${lay.ram.length}`, W, H, (c, w, h) => {
    const r = rng(id.length * 131 + lay.ram.length);
    const px = (u: number) => (u / lay.w) * w;
    const py = (v: number) => (v / lay.h) * h;
    c.fillStyle = look.pcb;
    c.fillRect(0, 0, w, h);
    // Дорожки: тонкие линии чуть светлее основы, под прямыми углами и 45°.
    c.lineWidth = 1;
    for (let i = 0; i < 520; i++) {
      let x = r() * w;
      let y = r() * h;
      c.strokeStyle = `rgba(255,255,255,${0.03 + r() * 0.04})`;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 3; k++) {
        const len = 10 + r() * 60;
        const dir = Math.floor(r() * 4);
        if (dir === 0) x += len;
        else if (dir === 1) y += len;
        else if (dir === 2) {
          x += len * 0.7;
          y += len * 0.7;
        } else y -= len;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    // Узор шелкографии: диагональные полосы, как у плат 2018-2019 годов
    c.save();
    c.globalAlpha = id === 'mb_mining' ? 0.12 : 0.16;
    c.strokeStyle = look.accent;
    c.lineWidth = w * 0.012;
    for (let i = -4; i < 10; i++) {
      c.beginPath();
      c.moveTo(px(0.12) + i * w * 0.045, py(0.16));
      c.lineTo(px(0.12) + i * w * 0.045 - w * 0.35, py(0.16) + w * 0.35);
      c.stroke();
    }
    c.restore();
    c.strokeStyle = look.accent;
    c.globalAlpha = 0.5;
    c.lineWidth = 3;
    c.strokeRect(px(0.006), py(0.006), w - px(0.012), h - py(0.012));
    c.globalAlpha = 1;
    // Мелкие SMD-детали: кучки у разъёмов и вдоль краёв
    for (let i = 0; i < 260; i++) {
      // Кучка деталей: 3-8 штук рядом
      const x0 = r() * w;
      const y0 = r() * h;
      const n = 3 + Math.floor(r() * 6);
      for (let k = 0; k < n; k++) {
        c.fillStyle = r() < 0.7 ? '#2a2c31' : r() < 0.7 ? '#4d5056' : '#6e5a44';
        c.fillRect(x0 + k * 5, y0 + (r() - 0.5) * 6, 3 + r() * 3, 2 + r() * 1.5);
      }
    }
    // Крепёжные отверстия ATX
    const holes: [number, number][] = [
      [0.006, 0.01],
      [0.157, 0.01],
      [0.238, 0.01],
      [0.006, 0.16],
      [0.238, 0.13],
      [0.006, lay.h - 0.01],
      [0.157, lay.h - 0.01],
      [0.238, lay.h - 0.01],
    ];
    for (const [u, v] of holes) {
      if (u > lay.w || v > lay.h) continue;
      c.fillStyle = '#bfc3c8';
      c.beginPath();
      c.arc(px(u), py(v), w * 0.011, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#0b0b0c';
      c.beginPath();
      c.arc(px(u), py(v), w * 0.0055, 0, Math.PI * 2);
      c.fill();
    }
    // Подписи шелкографии
    c.fillStyle = '#d8dadd';
    c.font = `${Math.round(w * 0.016)}px Arial, sans-serif`;
    lay.pcie.forEach((p, i) => c.fillText(p.x16 ? `PCI_E${i * 2 + 1}` : `PCIE${i + 1}`, px(0.03), py(p.v) - w * 0.018));
    lay.ram.forEach((u, i) => c.fillText(`DIMM${String.fromCharCode(65 + Math.floor(i / 2))}${(i % 2) + 1}`, px(u) - w * 0.02, py(lay.ramV + 0.08)));
    c.fillText('SATA1  SATA2', px(lay.w - 0.07), py(lay.h - 0.035));
    c.fillText('CPU_FAN1', px(lay.socket[0] + 0.02), py(0.012));
    c.fillText('JBAT1', px(0.14), py(0.235));
    c.font = `bold ${Math.round(w * 0.04)}px Arial, sans-serif`;
    c.fillStyle = look.accent;
    c.save();
    c.translate(px(0.03), py(lay.h - 0.012));
    c.fillText(look.name, 0, 0);
    c.restore();
  });
}

function heatMat(look: BoardLook): THREE.Material {
  if (look.heat === 'grey') return MAT.aluDark;
  if (look.heat === 'silver') return MAT.alu;
  if (look.heat === 'blue') return pbr('#2f5d9a', 0.7, 0.4);
  return MAT.anodBlack;
}

/** Радиатор с рёбрами: блок w × h высотой d, рёбра поперёк длинной стороны. */
function finBlock(b: GeoBatch, mat: string, cx: number, cy: number, z0: number, w: number, h: number, d: number, alongX: boolean): void {
  b.box(mat, w, h, d * 0.35, cx, cy, z0 + d * 0.175);
  const n = Math.max(3, Math.round((alongX ? w : h) / 0.0045));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n - 0.5;
    if (alongX) b.box(mat, w / n - 0.0015, h, d, cx + t * w, cy, z0 + d / 2);
    else b.box(mat, w, h / n - 0.0015, d, cx, cy + t * h, z0 + d / 2);
  }
}

interface BoardGeo {
  parts: Map<string, THREE.BufferGeometry>;
}
const boardGeoCache = new Map<string, BoardGeo>();

function buildBoard(id: string, form: BoardForm, lay: BoardLayout): BoardGeo {
  const b = new GeoBatch();
  const z = TRAY_Z + 0.0008;
  const U = (u: number) => bx(u);
  const V = (v: number) => by(v);
  const [su, sv] = lay.socket;
  // Кожух задней панели разъёмов (I/O) с гранью
  {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(0.034, 0);
    s.lineTo(0.034, -0.14);
    s.lineTo(0.026, -0.165);
    s.lineTo(0, -0.165);
    s.closePath();
    b.add('ioShroud', bevelSlab(s, 0.03, 0.002), mtx(U(0), V(0), z));
  }
  // Радиаторы VRM: над сокетом и слева от него
  if (form !== 'mining') {
    finBlock(b, 'heat', U(su - 0.005), V(0.022), z, 0.095, 0.022, 0.026, true);
    finBlock(b, 'heat', U(0.045), V(sv + 0.005), z, 0.017, 0.105, 0.026, false);
  } else {
    finBlock(b, 'heat', U(0.07), V(0.02), z, 0.05, 0.016, 0.012, true);
  }
  // Сокет и рамка крепления кулера
  b.box('socketWhite', 0.04, 0.04, 0.007, U(su), V(sv), z + 0.0035);
  b.box('plastic', 0.054, 0.096, 0.004, U(su), V(sv), z + 0.002);
  // Дроссели и конденсаторы вдоль VRM
  for (let i = 0; i < 7; i++) b.box('choke', 0.008, 0.008, 0.006, U(su - 0.045 + i * 0.013), V(0.038), z + 0.003);
  for (let i = 0; i < 6; i++) b.cyl('cap', 0.0035, 0.009, U(0.062), V(sv - 0.03 + i * 0.012), z + 0.0045, new THREE.Euler(Math.PI / 2, 0, 0), 12);
  for (let i = 0; i < 5; i++) b.cyl('cap', 0.0035, 0.009, U(su - 0.03 + i * 0.012), V(sv + 0.06), z + 0.0045, new THREE.Euler(Math.PI / 2, 0, 0), 12);
  // Слоты ОЗУ с защёлками
  for (const u of lay.ram) {
    b.box('slot', 0.0062, 0.142, 0.0085, U(u), V(lay.ramV), z + 0.00425);
    b.box('latch', 0.0068, 0.008, 0.012, U(u), V(lay.ramV - 0.074), z + 0.006);
    b.box('latch', 0.0068, 0.008, 0.012, U(u), V(lay.ramV + 0.074), z + 0.006);
  }
  // 24 pin, 8 pin процессора, SATA
  b.box('plastic', 0.0098, 0.052, 0.012, U(lay.w - 0.008), V(0.088), z + 0.006);
  b.box('plastic', 0.019, 0.0098, 0.012, U(0.032), V(0.012), z + 0.006);
  for (let i = 0; i < 4; i++) b.box('plastic', 0.007, 0.011, 0.0085, U(lay.w - 0.006), V(lay.h - 0.07 + i * 0.0135), z + 0.0042);
  // Чипсет с радиатором
  if (form !== 'mining') {
    const s = new THREE.Shape();
    s.moveTo(-0.024, -0.02);
    s.lineTo(0.024, -0.02);
    s.lineTo(0.024, 0.012);
    s.lineTo(0.012, 0.022);
    s.lineTo(-0.024, 0.022);
    s.closePath();
    b.add('heat', bevelSlab(s, 0.008, 0.0015), mtx(U(lay.w - 0.05), V(lay.h - 0.085), z));
  } else b.box('heat', 0.03, 0.03, 0.006, U(lay.w - 0.05), V(lay.h - 0.085), z + 0.003);
  // Слоты PCIe; первый x16 - в стальном кожухе
  lay.pcie.forEach((p, i) => {
    const len = p.x16 ? 0.089 : 0.025;
    const u0 = 0.027;
    b.box('slot', len, 0.0075, 0.011, U(u0 + len / 2), V(p.v), z + 0.0055);
    if (p.x16 && i === 0 && id !== 'mb_h310') b.box('armor', len + 0.003, 0.0085, 0.0095, U(u0 + len / 2), V(p.v), z + 0.0062);
    b.box('latch', 0.006, 0.0075, 0.012, U(u0 + len + 0.004), V(p.v), z + 0.006);
    // Короткий x1 между большими
    if (p.x16 && i < lay.pcie.length - 1) b.box('slot', 0.025, 0.0075, 0.011, U(u0 + 0.0125), V(p.v + 0.0305), z + 0.0055);
  });
  // Батарейка BIOS и M.2
  b.cyl('nickel', 0.01, 0.0032, U(0.15), V(lay.pcie[0].v + 0.03), z + 0.0016, new THREE.Euler(Math.PI / 2, 0, 0), 24);
  if (form === 'atx' || form === 'eatx') {
    b.box('plastic', 0.006, 0.022, 0.004, U(0.032), V(lay.pcie[0].v + 0.03), z + 0.002);
    b.box('m2', 0.08, 0.022, 0.0015, U(0.075), V(lay.pcie[0].v + 0.03), z + 0.004);
  }
  return { parts: b.build() };
}

function boardMat(key: string, look: BoardLook): THREE.Material {
  switch (key) {
    case 'heat':
      return heatMat(look);
    case 'ioShroud':
      return look.heat === 'grey' ? MAT.aluDark : MAT.anodBlack;
    case 'socketWhite':
      return pbr('#d9d4c6', 0, 0.6);
    case 'choke':
      return pbr('#2b2d31', 0.5, 0.5);
    case 'cap':
      return MAT.nickel;
    case 'slot':
      return pbr('#101113', 0, 0.55);
    case 'latch':
      return pbr('#5c6066', 0, 0.5);
    case 'armor':
      return MAT.aluBright;
    case 'nickel':
      return MAT.nickel;
    case 'm2':
      return pbr('#1d3a2a', 0.1, 0.55);
    default:
      return MAT.plastic;
  }
}

export const Motherboard = memo(function Motherboard({ id, form, ramSlots }: { id: string; form: BoardForm; ramSlots: number }) {
  const lay = boardLayout(form, ramSlots);
  const look = BOARD_LOOK[id] ?? BOARD_LOOK.mb_b450;
  const key = `${id}-${form}-${ramSlots}`;
  let geo = boardGeoCache.get(key);
  if (!geo) {
    geo = buildBoard(id, form, lay);
    boardGeoCache.set(key, geo);
  }
  const tex = boardTex(id, lay);
  return (
    <group>
      <mesh position={[bx(lay.w / 2), by(lay.h / 2), TRAY_Z]}>
        <boxGeometry args={[lay.w, lay.h, 0.0016]} />
        <meshStandardMaterial map={tex} color="#8a8c90" metalness={0.05} roughness={0.72} />
      </mesh>
      {[...geo.parts].map(([k, g]) => (
        <mesh key={k} geometry={g} material={boardMat(k, look)} />
      ))}
    </group>
  );
});

// ---------- ОЗУ ----------

/** Перестановка осей: длина планки (x формы) → y корпуса, высота (y формы) → z, толщина (z формы) → x. */
const RAM_AXES = new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1);

let ramGeo: Map<string, THREE.BufferGeometry> | null = null;
/** Планка DDR4 в духе Vengeance LPX: 133 × 34 мм, низкий радиатор с вырезами по верху. */
function ramGeometry(): Map<string, THREE.BufferGeometry> {
  if (ramGeo) return ramGeo;
  const b = new GeoBatch();
  const L = 0.1335;
  // Текстолит с золотыми контактами (контакты внутри слота)
  b.add('pcb', new THREE.BoxGeometry(L, 0.031, 0.0012), new THREE.Matrix4().multiplyMatrices(RAM_AXES, mtx(0, 0.0155, 0)));
  // Радиатор: профиль с зубцами по верху, две половины
  const s = new THREE.Shape();
  s.moveTo(-L / 2, 0.006);
  s.lineTo(L / 2, 0.006);
  s.lineTo(L / 2, 0.03);
  const teeth = 9;
  for (let i = teeth; i > 0; i--) {
    const x1 = -L / 2 + (L * i) / teeth;
    const x0 = -L / 2 + (L * (i - 1)) / teeth;
    s.lineTo(x1 - 0.002, 0.034);
    s.lineTo(x0 + 0.004, 0.034);
    s.lineTo(x0 + 0.002, 0.031);
  }
  s.lineTo(-L / 2, 0.03);
  s.closePath();
  for (const side of [-1, 1]) {
    const g = bevelSlab(s, 0.0012, 0.0004, 4);
    g.translate(0, 0, side < 0 ? -0.0036 : 0.0012);
    b.add('spreader', g, RAM_AXES);
  }
  // Верхняя планка-перемычка
  b.add('top', new THREE.BoxGeometry(L - 0.004, 0.0016, 0.0074), new THREE.Matrix4().multiplyMatrices(RAM_AXES, mtx(0, 0.0322, 0)));
  ramGeo = b.build();
  return ramGeo;
}

function ramLabel(gb: number): THREE.CanvasTexture {
  return canvasTex(`ram-label-${gb}`, 512, 128, (c, w, h) => {
    c.fillStyle = '#16171a';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#d9dbde';
    c.font = 'bold 44px Arial, sans-serif';
    c.fillText('VENDETTA', 22, 58);
    c.font = '26px Arial, sans-serif';
    c.fillStyle = '#a9adb3';
    c.fillText(`DDR4 ${gb}GB 3000MHz`, 24, 98);
    c.fillStyle = '#c8322b';
    c.fillRect(w - 70, 26, 44, 70);
  });
}

/** Планка ОЗУ в корпусе: стоит в слоте, верх к стеклу. Положение - центр нижнего края. */
export function RamStick({ x, y, gb }: { x: number; y: number; gb: number }) {
  const geo = ramGeometry();
  const red = cached('ram-red', () => new THREE.MeshStandardMaterial({ color: '#a3241f', metalness: 0.7, roughness: 0.38 }));
  return (
    <group position={[x, y, TRAY_Z + 0.008]}>
      {[...geo].map(([k, g]) => (
        <mesh key={k} geometry={g} material={k === 'pcb' ? MAT.pcbGreen : k === 'top' ? MAT.anodBlack : red} />
      ))}
      <mesh position={[0.0037, 0, 0.018]} rotation={[0, Math.PI / 2, Math.PI / 2]}>
        <planeGeometry args={[0.07, 0.0175]} />
        <meshStandardMaterial map={ramLabel(gb)} metalness={0.3} roughness={0.5} />
      </mesh>
    </group>
  );
}

// ---------- Кулеры ----------

/** Пластины башенного кулера одним InstancedMesh. */
function FinStack({ count, w, d, z0, pitch, x = 0 }: { count: number; w: number; d: number; z0: number; pitch: number; x?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => {
    const s = new THREE.Shape();
    const c = 0.006;
    s.moveTo(-d / 2, -w / 2 + c);
    s.lineTo(-d / 2 + c, -w / 2);
    s.lineTo(d / 2 - c, -w / 2);
    s.lineTo(d / 2, -w / 2 + c);
    s.lineTo(d / 2, w / 2 - c);
    s.lineTo(d / 2 - c, w / 2);
    s.lineTo(-d / 2 + c, w / 2);
    s.lineTo(-d / 2, w / 2 - c);
    s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: 0.0004, bevelEnabled: false });
  }, [w, d]);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const t = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      t.makeTranslation(x, 0, z0 + i * pitch);
      m.setMatrixAt(i, t);
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [count, z0, pitch, x]);
  return <instancedMesh ref={ref} args={[geo, MAT.alu, count]} />;
}

/** Медные тепловые трубки: U-образные, через основание, концы торчат над рёбрами. */
function heatpipes(xs: [number, number], ys: number[], top: number, r: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const y of ys) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(xs[0], y, top),
      new THREE.Vector3(xs[0], y, 0.03),
      new THREE.Vector3(xs[0] * 0.6, y, 0.009),
      new THREE.Vector3(0, y, 0.006),
      new THREE.Vector3(xs[1] * 0.6, y, 0.009),
      new THREE.Vector3(xs[1], y, 0.03),
      new THREE.Vector3(xs[1], y, top),
    ]);
    parts.push(new THREE.TubeGeometry(curve, 40, r, 8, false));
  }
  return mergeGeometries(parts)!;
}

/** Кулер на сокете: x - поток воздуха (от передней стенки к задней), z - высота от платы. */
export function Cooler({ kind, on, x, y }: { kind: string; on: boolean; x: number; y: number }) {
  const pipes212 = useMemo(() => heatpipes([-0.013, 0.013], [-0.033, -0.011, 0.011, 0.033], 0.164, 0.003), []);
  const pipesD15 = useMemo(() => heatpipes([-0.045, 0.045], [-0.05, -0.03, -0.01, 0.01, 0.03, 0.05], 0.168, 0.003), []);
  const z = TRAY_Z + 0.008;
  if (kind === 'cool_box') {
    // Боксовый кулер AMD Wraith Stealth: радиальные рёбра под круглым кожухом с вентилятором.
    return (
      <group position={[x, y, z]}>
        <RadialFins />
        <mesh position={[0, 0, 0.034]} material={MAT.plastic}>
          <cylinderGeometry args={[0.052, 0.052, 0.012, 40, 1, true]} />
        </mesh>
        <mesh position={[0, 0, 0.034]} rotation={[Math.PI / 2, 0, 0]} material={MAT.plastic}>
          <torusGeometry args={[0.052, 0.004, 8, 48]} />
        </mesh>
        <group position={[0, 0, 0.04]} scale={[0.86, 0.86, 0.6]}>
          <Fan size={0.12} on={on} sticker="AMB" blades={9} frameMat={cached('invisible', () => new THREE.MeshBasicMaterial({ visible: false }))} />
        </group>
      </group>
    );
  }
  if (kind === 'cool_d15') {
    const beige = cached('noctua-beige', () => new THREE.MeshStandardMaterial({ color: '#c9b79a', roughness: 0.6 }));
    const brown = cached('noctua-brown', () => new THREE.MeshStandardMaterial({ color: '#6e4a3b', roughness: 0.55, side: THREE.DoubleSide }));
    return (
      <group position={[x, y, z]}>
        <mesh geometry={pipesD15} material={MAT.nickel} />
        <mesh position={[0, 0, 0.006]} material={MAT.nickel}>
          <boxGeometry args={[0.04, 0.12, 0.012]} />
        </mesh>
        <FinStack count={48} w={0.15} d={0.05} z0={0.04} pitch={0.0026} x={-0.045} />
        <FinStack count={48} w={0.15} d={0.05} z0={0.04} pitch={0.0026} x={0.045} />
        {[0, 0.083].map((fx) => (
          <group key={fx} position={[fx, 0, 0.1]} rotation={[0, Math.PI / 2, 0]}>
            <Fan size={0.14} on={on} frameMat={beige} bladeMat={brown} sticker="NOCTOA" />
          </group>
        ))}
      </group>
    );
  }
  // Hyper 212: 45 пластин 120 × 50 мм, 4 трубки, вентилятор 120 мм в чёрной рамке со стороны передней стенки.
  return (
    <group position={[x, y, z]}>
      <mesh geometry={pipes212} material={MAT.copper} />
      <mesh position={[0, 0, 0.005]} material={MAT.alu}>
        <boxGeometry args={[0.04, 0.042, 0.01]} />
      </mesh>
      <mesh position={[0, 0, 0.012]} material={MAT.plastic}>
        <boxGeometry args={[0.07, 0.016, 0.004]} />
      </mesh>
      <FinStack count={46} w={0.12} d={0.052} z0={0.038} pitch={0.0026} />
      <group position={[0.04, 0, 0.098]} rotation={[0, Math.PI / 2, 0]}>
        <Fan size={0.12} on={on} sticker="CM" blades={9} />
      </group>
      {/* Клипсы крепления вентилятора */}
      {[-0.058, 0.058].map((yy) => (
        <mesh key={yy} position={[0.03, yy, 0.098]} material={MAT.plastic}>
          <boxGeometry args={[0.01, 0.006, 0.11]} />
        </mesh>
      ))}
    </group>
  );
}

function RadialFins() {
  const geo = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const g = new THREE.BoxGeometry(0.03, 0.0012, 0.026).toNonIndexed();
      g.translate(0.032, 0, 0.015);
      g.rotateZ(a);
      parts.push(g);
    }
    const core = new THREE.CylinderGeometry(0.018, 0.018, 0.028, 24).toNonIndexed();
    core.rotateX(Math.PI / 2);
    core.translate(0, 0, 0.014);
    parts.push(core);
    return mergeGeometries(parts)!;
  }, []);
  return <mesh geometry={geo} material={MAT.alu} />;
}

// ---------- Блок питания ----------

function psuNames(name: string): [string, string] {
  const parts = name.split(' ');
  return [parts[0].toUpperCase(), parts.slice(1).join(' ')];
}

function psuSideTex(name: string, watts: number): THREE.CanvasTexture {
  return canvasTex(`psu-side-${name}`, 512, 288, (c, w, h) => {
    const [brand, model] = psuNames(name);
    c.fillStyle = '#18191c';
    c.fillRect(0, 0, w, h);
    // Рельефная полоса и логотип
    c.fillStyle = '#222428';
    c.fillRect(0, h * 0.72, w, h * 0.28);
    c.fillStyle = '#e9eaec';
    c.font = 'bold 34px Arial, sans-serif';
    c.fillText(brand, 36, 70);
    // Крупная надпись модели: шрифт уменьшается, чтобы длинное имя влезло.
    let size = 92;
    c.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    while (size > 40 && c.measureText(model.toUpperCase()).width > w - 140) {
      size -= 4;
      c.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    }
    c.fillStyle = '#f2f2f0';
    c.fillText(model.toUpperCase(), 32, 168);
    c.font = '24px Arial, sans-serif';
    c.fillStyle = '#9da1a7';
    c.fillText(`${watts} W  ·  80 PLUS GOLD`, 36, 236);
    // Значок 80 PLUS
    c.fillStyle = '#c9a046';
    c.fillRect(w - 98, 24, 64, 64);
    c.fillStyle = '#18191c';
    c.font = 'bold 22px Arial, sans-serif';
    c.fillText('80', w - 80, 54);
    c.font = 'bold 13px Arial, sans-serif';
    c.fillText('PLUS', w - 82, 74);
  });
}

function psuTopTex(name: string, watts: number): THREE.CanvasTexture {
  return canvasTex(`psu-top-${name}`, 512, 384, (c, w, h) => {
    c.fillStyle = '#1b1c1f';
    c.fillRect(0, 0, w, h);
    // Наклейка с характеристиками
    c.fillStyle = '#8c8a85';
    c.fillRect(60, 60, w - 120, h - 120);
    c.fillStyle = '#1b1d20';
    c.font = 'bold 26px Arial, sans-serif';
    c.fillText(name, 80, 100);
    c.font = '18px Arial, sans-serif';
    c.fillText(`AC INPUT 100-240V~ 10A 50/60Hz`, 80, 134);
    c.strokeStyle = '#1b1d20';
    c.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      c.strokeRect(80, 150 + i * 28, w - 160, 28);
    }
    c.font = '16px Arial, sans-serif';
    ['DC OUTPUT   +3.3V   +5V   +12V   -12V   +5Vsb', 'MAX LOAD    20A     20A   70A    0.3A   3A', `TOTAL POWER  ${watts} W`, 'MADE IN CHINA'].forEach((t, i) => c.fillText(t, 88, 170 + i * 28));
  });
}

function psuFrontTex(): THREE.CanvasTexture {
  return canvasTex('psu-front', 256, 160, (c, w, h) => {
    c.fillStyle = '#141517';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#050506';
    for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) c.fillRect(14 + i * 40, 22 + r * 62, 32, 44);
    c.fillStyle = '#7d8086';
    c.font = '11px Arial, sans-serif';
    c.fillText('PCIe / CPU', 14, 150);
  });
}

/** Блок питания 160 × 86 × 150 мм: наклейка на боку к стеклу, спецификация сверху, модульные разъёмы спереди. */
export function Psu({ name, watts, ledColor, position }: { name: string; watts: number; ledColor: string; position: [number, number, number] }) {
  const led = useRef<THREE.MeshBasicMaterial>(null);
  useLayoutEffect(() => {
    if (led.current) led.current.color.set(ledColor);
  }, [ledColor]);
  return (
    <group position={position}>
      <mesh material={MAT.steel}>
        <boxGeometry args={[0.16, 0.086, 0.15]} />
      </mesh>
      <mesh position={[0, 0, 0.0752]}>
        <planeGeometry args={[0.152, 0.0855]} />
        <meshStandardMaterial map={psuSideTex(name, watts)} metalness={0.3} roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.0432, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.15, 0.112]} />
        <meshStandardMaterial map={psuTopTex(name, watts)} roughness={0.7} />
      </mesh>
      <mesh position={[0.0802, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[0.14, 0.08]} />
        <meshStandardMaterial map={psuFrontTex()} roughness={0.6} />
      </mesh>
      <mesh position={[0.068, 0.034, 0.0755]}>
        <circleGeometry args={[0.0028, 16]} />
        <meshBasicMaterial ref={led} color={ledColor} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------- Диски ----------

function driveTex(kind: 'hdd' | 'ssd'): THREE.CanvasTexture {
  return canvasTex(`drive-${kind}`, 512, 360, (c, w, h) => {
    if (kind === 'hdd') {
      c.fillStyle = '#b9bdc2';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#e9e8e3';
      c.fillRect(30, 30, w - 60, h - 60);
      c.fillStyle = '#1b1d20';
      c.font = 'bold 54px Arial, sans-serif';
      c.fillText('WESTERN', 56, 110);
      c.font = 'bold 40px Arial, sans-serif';
      c.fillText('2TB  BLUE', 56, 170);
      c.font = '20px Arial, sans-serif';
      c.fillText('SATA 6Gb/s  5400 RPM  64MB', 56, 214);
      for (let i = 0; i < 26; i++) c.fillRect(56 + i * 6, 250, i % 3 ? 2 : 4, 50);
    } else {
      c.fillStyle = '#26282c';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#e46b2d';
      c.fillRect(0, h - 70, w, 70);
      c.fillStyle = '#eaeaea';
      c.font = 'bold 56px Arial, sans-serif';
      c.fillText('SSD 860', 40, 120);
      c.font = '34px Arial, sans-serif';
      c.fillText('240GB  SATA III', 40, 180);
    }
  });
}

export function Drives() {
  return (
    <group position={[0.12, 0, -0.03]}>
      {/* Корзина 3,5": задняя стенка, крыша и полозья; HDD стоит на ребре наклейкой к стеклу */}
      <mesh position={[0, 0.068, -0.05]} material={MAT.steelInner}>
        <boxGeometry args={[0.16, 0.11, 0.004]} />
      </mesh>
      <mesh position={[0, 0.124, 0.005]} material={MAT.steelInner}>
        <boxGeometry args={[0.16, 0.004, 0.115]} />
      </mesh>
      {[-0.077, 0.077].map((x) => (
        <mesh key={x} position={[x, 0.068, 0.005]} material={MAT.steelInner}>
          <boxGeometry args={[0.004, 0.11, 0.115]} />
        </mesh>
      ))}
      <mesh position={[0, 0.07, -0.02]} material={MAT.alu}>
        <boxGeometry args={[0.147, 0.1016, 0.026]} />
      </mesh>
      <mesh position={[0, 0.07, -0.0068]}>
        <planeGeometry args={[0.12, 0.085]} />
        <meshStandardMaterial map={driveTex('hdd')} metalness={0.4} roughness={0.5} />
      </mesh>
      {/* SSD на крыше корзины */}
      <mesh position={[0, 0.1295, 0.005]} material={MAT.anodBlack}>
        <boxGeometry args={[0.1, 0.007, 0.0699]} />
      </mesh>
      <mesh position={[0, 0.1331, 0.005]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.096, 0.066]} />
        <meshStandardMaterial map={driveTex('ssd')} roughness={0.5} />
      </mesh>
    </group>
  );
}

// ---------- Корпус ----------

function rearTex(): THREE.CanvasTexture {
  return canvasTex('case-tray', 512, 512, (c, w, h) => {
    c.fillStyle = '#1c1d20';
    c.fillRect(0, 0, w, h);
    // Вырезы под кабели с резиновыми заглушками и под крепление кулера
    c.fillStyle = '#0a0a0b';
    const rr = (x: number, y: number, ww: number, hh: number, r: number) => {
      c.beginPath();
      c.roundRect(x, y, ww, hh, r);
      c.fill();
    };
    rr(w * 0.66, h * 0.14, w * 0.045, h * 0.2, 10);
    rr(w * 0.66, h * 0.4, w * 0.045, h * 0.2, 10);
    rr(w * 0.2, h * 0.72, w * 0.3, h * 0.05, 10);
    rr(w * 0.12, h * 0.1, w * 0.26, h * 0.24, 8);
    c.strokeStyle = '#2b2d31';
    c.lineWidth = 2;
    for (let i = 0; i < 6; i++) c.strokeRect(w * 0.04, h * (0.1 + i * 0.13), w * 0.92, 1);
  });
}

function ventTex(): THREE.CanvasTexture {
  return canvasTex(
    'case-vent',
    256,
    256,
    (c, w, h) => {
      c.fillStyle = '#1e1f22';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#060607';
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) c.fillRect(x * 16 + (y % 2) * 8 + 3, y * 16 + 4, 9, 8);
    },
    { repeat: [2, 2] },
  );
}

/** Корпус: поддон, стенки, задняя стенка со слотами, верх с сеткой, стекло. Стекло убирается в виде «системный блок». */
export function CaseShell({ glass, tripped }: { glass: boolean; tripped: boolean }) {
  const shell = useMemo(() => {
    const b = new GeoBatch();
    const t = 0.006;
    // Крыша, дно, передняя стенка (толстая, с панелью), задняя
    b.box('steel', PC_L, t, PC_W, 0, PC_H - t / 2, 0);
    b.box('steel', PC_L, t, PC_W, 0, t / 2 + 0.012, 0);
    b.box('steel', 0.018, PC_H, PC_W, PC_L / 2 - 0.009, PC_H / 2, 0);
    b.box('steel', t, PC_H, PC_W, -PC_L / 2 + t / 2, PC_H / 2, 0);
    // Рамка стекла
    const fr = 0.012;
    b.box('steel', PC_L, fr, 0.004, 0, PC_H - fr / 2, PC_W / 2 - 0.002);
    b.box('steel', PC_L, fr, 0.004, 0, 0.012 + fr / 2, PC_W / 2 - 0.002);
    // Ножки
    for (const x of [-0.17, 0.17]) for (const z of [-0.075, 0.075]) b.box('rubber', 0.05, 0.012, 0.03, x, 0.006, z);
    // Заглушки слотов на задней стенке (с вентиляционными прорезями)
    for (let i = 0; i < 7; i++) b.box('slotCover', 0.0025, 0.0135, 0.1, -PC_L / 2 + 0.008, by(0.155) + 0.012 - i * 0.0203, -0.04);
    // Щиток разъёмов платы
    b.box('ioShield', 0.002, 0.158, 0.044, -PC_L / 2 + 0.007, by(0.082), TRAY_Z + 0.026);
    // Кнопка и разъёмы сверху спереди
    b.cyl('button', 0.009, 0.003, PC_L / 2 - 0.05, PC_H + 0.0015, 0.04, undefined, 24);
    b.box('port', 0.008, 0.002, 0.014, PC_L / 2 - 0.05, PC_H + 0.001, 0.0);
    b.box('port', 0.008, 0.002, 0.014, PC_L / 2 - 0.05, PC_H + 0.001, -0.02);
    b.cyl('port', 0.003, 0.002, PC_L / 2 - 0.05, PC_H + 0.001, -0.042, undefined, 12);
    return b.build();
  }, []);
  const mats: Record<string, THREE.Material> = {
    steel: MAT.steel,
    rubber: MAT.rubber,
    slotCover: MAT.steelInner,
    ioShield: MAT.alu,
    button: MAT.alu,
    port: MAT.plastic,
    steelInner: MAT.steelInner,
  };
  const glassMat = cached('case-glass', () => new THREE.MeshStandardMaterial({ color: '#1a1e22', metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false, envMapIntensity: 2.2 }));
  const ledMat = cached('case-led', () => new THREE.MeshBasicMaterial({ color: '#f4f1ea', toneMapped: false }));
  ledMat.color.set(tripped ? '#202020' : '#f4f1ea');
  return (
    <group>
      {[...shell].map(([k, g]) => (
        <mesh key={k} geometry={g} material={mats[k] ?? MAT.steel} />
      ))}
      {/* Поддон платы с вырезами */}
      <mesh position={[0, PC_H / 2, -PC_W / 2 + 0.002]}>
        <planeGeometry args={[PC_L, PC_H]} />
        <meshStandardMaterial map={rearTex()} color="#8e9094" metalness={0.2} roughness={0.8} />
      </mesh>
      {/* Сетка на крыше (изнутри) */}
      <mesh position={[-0.02, PC_H - 0.0065, 0.01]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.3, 0.13]} />
        <meshStandardMaterial map={ventTex()} roughness={0.7} metalness={0.3} side={THREE.DoubleSide} />
      </mesh>
      {/* Светодиодная полоса под крышей: подсвечивает плату */}
      <mesh position={[0.02, PC_H - 0.008, PC_W / 2 - 0.03]} material={ledMat}>
        <boxGeometry args={[0.3, 0.002, 0.004]} />
      </mesh>
      {glass && (
        <mesh position={[0, PC_H / 2, PC_W / 2]} material={glassMat}>
          <planeGeometry args={[PC_L - 0.004, PC_H - 0.004]} />
        </mesh>
      )}
    </group>
  );
}

/** Места корпусных вентиляторов: задний, передний верхний, передний нижний, верхний. */
export const FAN_MOUNTS: { pos: [number, number, number]; rot: [number, number, number] }[] = [
  { pos: [-PC_L / 2 + 0.019, by(0.06), 0.03], rot: [0, -Math.PI / 2, 0] },
  { pos: [PC_L / 2 - 0.031, 0.33, 0], rot: [0, -Math.PI / 2, 0] },
  { pos: [PC_L / 2 - 0.031, 0.195, 0], rot: [0, -Math.PI / 2, 0] },
  { pos: [0.05, PC_H - 0.019, 0.03], rot: [-Math.PI / 2, 0, 0] },
];

/** Место под вентилятор: установленный вентилятор или пустая рамка-отметка. */
export function CaseFanSlot({ present, on }: { present: boolean; on: boolean }) {
  // Пустое место ничем не отмечено: в корпусе видна только решётка стенки.
  return present ? <Fan size={0.12} on={on} /> : null;
}

/** Кабель в оплётке. */
export function Cable({ points, radius = 0.004, color = '#141518' }: { points: [number, number, number][]; radius?: number; color?: string }) {
  const geo = useMemo(() => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 32, radius, 8, false), [points, radius]);
  useLayoutEffect(() => () => geo.dispose(), [geo]);
  return <mesh geometry={geo} material={pbr(color, 0.05, 0.75)} />;
}
