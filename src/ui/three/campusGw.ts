// Кампус на сотни мегаватт (эпоха 2025-2027): дата-центры на 300 МВт и 1 ГВт - это уже не корпус из залов,
// а площадка из нескольких корпусов. 300 МВт - три корпуса в ряд, 1 ГВт - восемь корпусов в два ряда с центральной
// дорогой. У каждого корпуса свой двор: дизель-генераторы у стены, за ними ряды чиллеров. Электричество приходит
// по линиям 345 кВ на высоких решётчатых опорах из-за края кадра на подстанции: одна у 300 МВт, две у 1 ГВт.
// Этапы те же, что у малого кампуса (campus.ts): участок (забор, выровненные площадки, техника), линии и подстанции,
// корпуса (растут по очереди, у строящихся - башенные краны), охлаждение (крыши, дворы, генераторы); готовый
// кампус - корпуса без крыш, внутри ряды стоек по доле занятой мощности. Земля уходит в дымку, металл и бетон
// без подсветки и свечения. Единица - метр.

import * as THREE from 'three';
import type { GpuId } from '../../sim/types';
import { campusMat, groundTex, SITE_LOOK, STAGES, wallTex } from './campus';
import type { Content } from './engine';
import { GPU_LOOK } from './gpuLook';
import { GeoBatch, meshesOf, mtx, pbr, rng } from './kit';
import type { CampusSpec } from './specs';

/** С этой мощности кампус рисуется корпусами; меньше - один корпус из залов (campus.ts). */
export const GW_CAMPUS_MW = 300;

const BW = 84; // корпус: длина (x)
const BD = 36; // глубина (z)
const BH = 14; // высота стен
const GX = 24; // дорога между корпусами
const GZ = 44; // между рядами: дворы и центральная дорога
const TOWER_H = 38; // опора 345 кВ
const TOWER_STEP = 62; // пролёт между опорами
const TOWERS = 8; // опор на линию до подстанции: дальние уходят в дымку за краем кадра

/** Корпуса по мощности: столбцы и ряды. */
function gridFor(mw: number): { cols: number; rows: number } {
  return mw >= 1000 ? { cols: 4, rows: 2 } : { cols: 3, rows: 1 };
}

interface Building {
  x: number;
  z: number;
  /** Сторона двора: +1 - к зрителю (z больше), -1 - назад. */
  yard: 1 | -1;
}

interface Grow {
  obj: THREE.Object3D;
  from: number;
  delay: number;
}

/** Балка между двумя точками (решётка опор, провода). */
function beam(b: GeoBatch, mat: string, a: THREE.Vector3, c: THREE.Vector3, t: number): void {
  const len = a.distanceTo(c);
  if (len < 1e-3) return;
  const mid = a.clone().add(c).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.clone().sub(a).normalize());
  b.add(mat, new THREE.BoxGeometry(t, len, t), new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
}

/** Фазы на опоре (относительно её основания): два провода на нижней траверсе, один - на верхней. */
const PHASES: readonly [number, number][] = [
  [TOWER_H - 7.8, -7.5],
  [TOWER_H - 7.8, 7.5],
  [TOWER_H - 1.8, 3.2],
];

/** Решётчатая опора 345 кВ: четыре ноги сходятся к стволу, пояса и раскосы, траверсы, гирлянды изоляторов. */
function tower(): GeoBatch {
  const g = new GeoBatch();
  const H = TOWER_H;
  const waist = H * 0.72;
  const half = (y: number) => (y <= waist ? 3.4 - (2.3 * y) / waist : 1.1 - (0.5 * (y - waist)) / (H - waist));
  const levels = [0, 5, 10, 15, 20, waist, H - 6, H];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (let i = 0; i + 1 < levels.length; i++) {
        const y0 = levels[i];
        const y1 = levels[i + 1];
        beam(g, 'tower', new THREE.Vector3(sx * half(y0), y0, sz * half(y0)), new THREE.Vector3(sx * half(y1), y1, sz * half(y1)), 0.32);
      }
    }
  }
  // Пояса и раскосы на четырёх гранях
  for (let i = 1; i < levels.length; i++) {
    const y0 = levels[i - 1];
    const y1 = levels[i];
    const h0 = half(y0);
    const h1 = half(y1);
    for (const [ax, az, bx, bz] of [
      [-1, -1, 1, -1],
      [1, -1, 1, 1],
      [1, 1, -1, 1],
      [-1, 1, -1, -1],
    ] as const) {
      beam(g, 'tower', new THREE.Vector3(ax * h1, y1, az * h1), new THREE.Vector3(bx * h1, y1, bz * h1), 0.18);
      beam(g, 'tower', new THREE.Vector3(ax * h0, y0, az * h0), new THREE.Vector3(bx * h1, y1, bz * h1), 0.12);
    }
  }
  // Траверсы: нижняя на две фазы, верхняя на одну
  g.box('tower', 0.5, 0.6, 17, 0, H - 6, 0);
  beam(g, 'tower', new THREE.Vector3(0, H - 4, 0), new THREE.Vector3(0, H - 6, -8.4), 0.18);
  beam(g, 'tower', new THREE.Vector3(0, H - 4, 0), new THREE.Vector3(0, H - 6, 8.4), 0.18);
  g.box('tower', 0.45, 0.5, 5, 0, H, 1.8);
  for (const [y, z] of PHASES) g.box('insulator', 0.35, 1.8, 0.35, 0, y + 0.9, z);
  return g;
}

/** Экскаватор: кабина, гусеницы, стрела с ковшом. */
function excavator(): GeoBatch {
  const e = new GeoBatch();
  e.box('yellow', 3.2, 1.6, 2.4, 0, 1.3, 0);
  e.box('yellow', 1.8, 1.6, 1.8, -0.3, 2.8, -0.2);
  e.box('glass', 1.0, 0.9, 0.05, -0.3, 2.9, 0.72);
  e.box('track', 4.2, 0.8, 0.9, 0, 0.4, -1.1);
  e.box('track', 4.2, 0.8, 0.9, 0, 0.4, 1.1);
  e.box('yellow', 4.5, 0.4, 0.4, 3.4, 2.8, 0, 0, 0, -0.5);
  e.box('yellow', 0.4, 2.6, 0.4, 5.4, 1.8, 0, 0, 0, 0.3);
  e.box('steelDark', 1.2, 0.9, 1.2, 5.8, 0.6, 0);
  return e;
}

/** Подстанция 345 кВ: гравийная площадка, порталы для линий, шесть трансформаторов, щитовая. */
function substation(b: GeoBatch, x: number, z: number, side: 1 | -1): void {
  b.box('gravel', 42, 0.08, 58, x, 0.3, z);
  // Порталы со стороны линий
  const px = x - side * 16;
  for (const dz of [-14, 14]) {
    for (const k of [-7.5, 7.5]) b.box('pylon', 0.6, 15, 0.6, px, 7.8, z + dz + k);
    b.box('pylon', 0.5, 0.6, 16, px, 15, z + dz);
    for (const pz of [-5, 0, 5]) b.box('insulator', 0.3, 1.6, 0.3, px, 13.8, z + dz + pz);
  }
  // Шины от порталов к трансформаторам
  for (const dz of [-14, 14]) for (const pz of [-5, 0, 5]) b.box('steel', 18, 0.2, 0.2, x - side * 7, 9, z + dz + pz);
  // Трансформаторы в два ряда
  for (let i = 0; i < 3; i++) {
    for (const col of [0, 1]) {
      const tx = x + side * (2 + col * 10);
      const tz = z - 18 + i * 18;
      b.box('transformer', 6, 4.6, 7, tx, 2.6, tz);
      for (let k = 0; k < 6; k++) b.box('transformerFin', 0.16, 3.6, 6.2, tx - 3.3 - k * 0.3, 2.2, tz);
      for (let k = 0; k < 3; k++) b.box('insulator', 0.35, 1.8, 0.35, tx - 1.5 + k * 1.5, 5.8, tz);
      b.box('steelDark', 6.4, 0.3, 7.4, tx, 0.45, tz);
    }
  }
  // Щитовая
  b.box('trailer', 12, 4, 7, x + side * 4, 2.3, z + 24);
}

export function buildBigCampus(spec: CampusSpec, prev: CampusSpec | null): Content {
  const look = SITE_LOOK[spec.site];
  const mat = (key: string): THREE.Material => campusMat(look, key);
  const mw = spec.mw ?? GW_CAMPUS_MW;
  const { cols, rows } = gridFor(mw);
  const n = cols * rows;
  const W = cols * BW + (cols - 1) * GX;
  const root = new THREE.Group();

  // Корпуса: номер 0 - ближний левый (строится первым), дальше слева направо, потом дальний ряд.
  const buildings: Building[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = (c - (cols - 1) / 2) * (BW + GX);
      const z = rows === 1 ? 0 : (r === 0 ? 1 : -1) * ((BD + GZ) / 2);
      buildings.push({ x, z, yard: rows === 1 ? -1 : r === 0 ? 1 : -1 });
    }
  }
  const zMax = rows === 1 ? BD / 2 : (BD + GZ) / 2 + BD / 2 + 2 + 16;
  const zMin = rows === 1 ? -BD / 2 - 2 - 16 : -zMax;
  const subs = rows === 2 ? 2 : 1;
  const subZ = (zMin + zMax) / 2;
  const subXs = subs === 2 ? [-W / 2 - 40, W / 2 + 40] : [-W / 2 - 40];
  const plot = { x0: subXs[0] - 26, x1: subs === 2 ? subXs[1] + 26 : W / 2 + 22, z0: zMin - 12, z1: zMax + 36 };
  const tw = plot.x1 - plot.x0;
  const td = plot.z1 - plot.z0;
  const tcx = (plot.x0 + plot.x1) / 2;
  const tcz = (plot.z0 + plot.z1) / 2;

  const st = spec.stage;
  const p = spec.progress;
  const done = (stage: number) => st > stage;
  const at = (stage: number) => st === stage;
  const ready = st >= STAGES;
  const pst = prev && prev.site === spec.site && prev.mw === spec.mw ? prev : null;
  const grows: Grow[] = [];
  const b = new GeoBatch();

  // ---------- Земля до горизонта, дорога к воротам ----------
  const groundMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: groundTex(look).clone(), roughness: 0.95, metalness: 0 });
  const GROUND = Math.max(tw, td) * 9;
  groundMat.map!.wrapS = groundMat.map!.wrapT = THREE.RepeatWrapping;
  groundMat.map!.repeat.set(GROUND / 90, GROUND / 90);
  groundMat.map!.needsUpdate = true;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(tcx, 0.2, tcz);
  ground.receiveShadow = true;
  root.add(ground);
  if (look.river) {
    b.box('water', GROUND, 0.06, 24, tcx, 0.22, plot.z0 - 30);
    b.box('bank', GROUND, 0.04, 3, tcx, 0.21, plot.z0 - 17);
  }
  b.box('asphalt', 12, 0.05, GROUND / 2, 0, 0.24, plot.z1 + GROUND / 4);

  // ---------- Окружение: пояса леса или кустарника вокруг площадки ----------
  {
    const r = rng(spec.site.length * 1931 + 29);
    const ring = 140;
    const clusters = Math.round(190 * look.density);
    const lineZ = (z: number) => Math.abs(z - subZ + 14) < 12 || Math.abs(z - subZ - 14) < 12;
    const free = (x: number, z: number, pad: number) =>
      !(x > plot.x0 - pad && x < plot.x1 + pad && z > plot.z0 - pad && z < plot.z1 + pad) &&
      !(Math.abs(x) < 10 && z > plot.z1) &&
      !(lineZ(z) && (x < plot.x0 || (subs === 2 && x > plot.x1))) &&
      !(look.river && z < plot.z0 - 12 && z > plot.z0 - 46);
    for (let i = 0; i < clusters; i++) {
      const cx = plot.x0 - ring + r() * (tw + ring * 2);
      const cz = plot.z0 - ring + r() * (td + ring * 2);
      if (!free(cx, cz, 8)) continue;
      const k = look.flora === 'tree' || look.flora === 'pine' ? 6 + Math.floor(r() * 7) : 4 + Math.floor(r() * 4);
      for (let j = 0; j < k; j++) {
        const x = cx + (r() - 0.5) * 18;
        const z = cz + (r() - 0.5) * 18;
        if (!free(x, z, 5)) continue;
        const m = r() < 0.5 ? 'flora' : 'flora2';
        const sc = 0.8 + r() * 0.7;
        if (look.flora === 'tree') b.add(m, new THREE.IcosahedronGeometry(3.4 * sc, 1), mtx(x, 3.6 * sc + 0.2, z, r(), r(), r(), 1.1, 0.8, 1));
        else if (look.flora === 'pine') b.add(m, new THREE.ConeGeometry(1.7 * sc, 9 * sc, 6), mtx(x, 4.5 * sc + 0.2, z, 0, r() * 3, 0));
        else b.add(m, new THREE.IcosahedronGeometry(1.4 * sc, 0), mtx(x, 0.5 * sc + 0.2, z, r(), r(), r(), 1.5, 0.55, 1.3));
      }
    }
  }

  // ---------- Участок: площадка, забор, дороги, техника ----------
  b.box('pad', tw - 2, 0.06, td - 2, tcx, 0.23, tcz);
  {
    const per: [number, number][] = [];
    const step = 6;
    const side = (ax: number, az: number, bx: number, bz: number) => {
      const k = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
      for (let i = 0; i < k; i++) per.push([ax + ((bx - ax) * i) / k, az + ((bz - az) * i) / k]);
    };
    side(plot.x0, plot.z1, plot.x0, plot.z0);
    side(plot.x0, plot.z0, plot.x1, plot.z0);
    side(plot.x1, plot.z0, plot.x1, plot.z1);
    side(plot.x1, plot.z1, plot.x0, plot.z1);
    const gate = 9;
    const posts = at(0) ? Math.floor(per.length * p) : per.length;
    for (let i = 0; i < posts; i++) {
      const [x, z] = per[i];
      const front = Math.abs(z - plot.z1) < 0.01;
      if (front && Math.abs(x) < gate) continue;
      b.box('fence', 0.4, 2.8, 0.4, x, 1.6, z);
      if (i + 1 >= posts && at(0)) continue;
      const [nx, nz] = per[(i + 1) % per.length];
      if (front && Math.abs(nz - plot.z1) < 0.01 && (Math.abs(x) < gate || Math.abs(nx) < gate || Math.sign(x) !== Math.sign(nx))) continue;
      const len = Math.hypot(nx - x, nz - z);
      const ang = Math.atan2(nz - z, nx - x);
      b.box('fence', len, 0.22, 0.22, (x + nx) / 2, 2.8, (z + nz) / 2, 0, -ang, 0);
      b.box('mesh', len, 1.8, 0.02, (x + nx) / 2, 1.6, (z + nz) / 2, 0, -ang, 0);
    }
  }
  // Внутренние дороги - когда участок выровнен
  if (done(0)) {
    b.box('asphalt', W + 30, 0.05, 10, 0, 0.26, zMax + 7);
    if (rows === 2) b.box('asphalt', W + 30, 0.05, 10, 0, 0.26, 0);
    for (let c = 1; c < cols; c++) {
      const x = -W / 2 + c * (BW + GX) - GX / 2;
      b.box('asphalt', 9, 0.05, zMax - zMin, x, 0.26, (zMin + zMax) / 2);
    }
    for (const sx of subXs) b.box('asphalt', Math.abs(sx) - W / 2 + 2, 0.05, 8, Math.sign(sx) * (W / 2 + (Math.abs(sx) - W / 2) / 2), 0.26, subZ + 32);
    // Стоянка у ворот
    b.box('asphalt', 90, 0.05, 20, -W / 4, 0.27, zMax + 24);
  }
  // Выровненные площадки под корпуса и дворы; на этапе «Участок» - по доле прогресса, с техникой
  const graded = at(0) ? Math.ceil(p * n) : n;
  for (let k = 0; k < Math.min(n, graded); k++) {
    const bl = buildings[k];
    b.box('gravel', BW + 6, 0.07, BD + 6, bl.x, 0.27, bl.z);
    b.box('gravel', BW, 0.07, 16, bl.x, 0.27, bl.z + bl.yard * (BD / 2 + 10));
  }
  if (at(0)) {
    // Два экскаватора на площадке, которую сейчас выравнивают (в масштабе 2: читаются с высоты)
    const k = Math.min(n - 1, Math.max(0, graded - 1));
    const bl = buildings[k];
    for (const [ox, oz, ry] of [
      [bl.x - 20, bl.z + 4, 0.5],
      [bl.x + 18, bl.z - 6, -0.9],
    ] as const) {
      const m = meshesOf(excavator().build(), mat, true);
      m.scale.setScalar(2);
      m.position.set(ox, 0.25, oz);
      m.rotation.y = ry;
      root.add(m);
    }
    for (let i = 0; i < 4; i++) b.add('dirt', new THREE.ConeGeometry(5 + i, 3.5 + i * 0.6, 8), mtx(bl.x + 26 + i * 9, 1.9, bl.z + 10 - i * 5));
  }
  // Вагончики стройки, пока кампус не готов
  if (!ready) {
    for (let i = 0; i < 4; i++) {
      b.box('trailer', 11, 2.8, 3.2, W / 4 + i * 13, 1.65, zMax + 24);
      b.box('trailerWin', 7, 0.9, 0.05, W / 4 + i * 13, 2.2, zMax + 25.64);
    }
  }

  // ---------- Линии 345 кВ и подстанции ----------
  if (st >= 1) {
    const towerGeo = tower().build();
    const lines = subXs.flatMap((sx, si) => [-14, 14].map((dz) => ({ sx, side: (si === 0 ? 1 : -1) as 1 | -1, z: subZ + dz, id: si * 2 + (dz > 0 ? 1 : 0) })));
    const shown = at(1) ? Math.max(1, Math.ceil(p * TOWERS)) : TOWERS;
    const prevShown = pst ? (pst.stage > 1 ? TOWERS : pst.stage === 1 ? Math.max(1, Math.ceil(pst.progress * TOWERS)) : 0) : shown;
    for (const ln of lines) {
      // Опоры ставятся от подстанции наружу; провода - между поставленными опорами и до портала
      const tops: THREE.Vector3[] = [];
      for (let i = 0; i < shown; i++) {
        const x = ln.sx - ln.side * (52 + i * TOWER_STEP);
        const t = meshesOf(new Map([...towerGeo].map(([k, g]) => [k, g.clone()])), mat, true);
        t.position.set(x, 0.2, ln.z);
        root.add(t);
        if (pst && i >= prevShown) grows.push({ obj: t, from: 0, delay: (i - prevShown) * 0.12 + (ln.id % 2) * 0.05 });
        tops.push(new THREE.Vector3(x, 0.2, ln.z));
      }
      const wires = (a: THREE.Vector3, c: THREE.Vector3, ca: readonly [number, number][], cc: readonly [number, number][]) => {
        for (let k = 0; k < ca.length; k++) {
          beam(b, 'wire', new THREE.Vector3(a.x, a.y + ca[k][0], a.z + ca[k][1]), new THREE.Vector3(c.x, c.y + cc[k][0], c.z + cc[k][1]), 0.2);
        }
      };
      for (let i = 0; i + 1 < tops.length; i++) wires(tops[i], tops[i + 1], PHASES, PHASES);
      const subOn = done(1) || (at(1) && p >= 0.6);
      if (subOn && tops.length > 0) {
        const portal: [number, number][] = [
          [13.8 - 0.2, -5],
          [13.8 - 0.2, 0],
          [13.8 - 0.2, 5],
        ];
        wires(tops[0], new THREE.Vector3(ln.sx - ln.side * 16, 0.2, ln.z), PHASES, portal);
      }
    }
    for (const g of towerGeo.values()) g.dispose();
    if (done(1) || (at(1) && p >= 0.6)) subXs.forEach((sx, si) => substation(b, sx, subZ, si === 0 ? 1 : -1));
  }

  // ---------- Корпуса ----------
  const wallMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: wallTex().clone(), roughness: 0.7, metalness: 0.15 });
  wallMat.map!.wrapS = wallMat.map!.wrapT = THREE.RepeatWrapping;
  wallMat.map!.repeat.set(BW / 4, 1);
  wallMat.map!.needsUpdate = true;
  const progressOf = (k: number, stage: number, prog: number) => (stage > 2 ? 1 : stage === 2 ? Math.max(0, Math.min(1, prog * n - k)) : 0);
  if (st >= 2) {
    let cranes = 0;
    buildings.forEach((bl, k) => {
      const hp = progressOf(k, st, p);
      const php = pst ? progressOf(k, pst.stage, pst.progress) : hp;
      b.box('slab', BW + 2, 0.6, BD + 2, bl.x, 0.5, bl.z);
      if (hp <= 0) return;
      for (let x = -BW / 2; x <= BW / 2 + 0.01; x += BW / 12) {
        for (const dz of [-BD / 2, BD / 2]) b.box('steel', 0.5, BH, 0.5, bl.x + x, 0.8 + BH / 2, bl.z + dz);
      }
      const wall = new THREE.Group();
      const wh = BH * hp;
      const add = (w: number, d: number, x: number, z: number, h = wh) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1, d), wallMat);
        m.scale.y = h;
        m.position.set(x, 0.8 + h / 2, z);
        m.castShadow = true;
        m.receiveShadow = true;
        m.userData.wallH = h;
        wall.add(m);
      };
      // У готового корпуса стена к зрителю срезана, как на макете в разрезе: видно ряды стоек
      add(BW, 0.4, bl.x, bl.z - BD / 2);
      add(BW, 0.4, bl.x, bl.z + BD / 2, ready ? Math.min(wh, 2.6) : wh);
      add(0.4, BD, bl.x - BW / 2, bl.z);
      add(0.4, BD, bl.x + BW / 2, bl.z);
      root.add(wall);
      if (pst && hp > php + 1e-6) for (const m of wall.children) grows.push({ obj: m, from: php / hp, delay: 0 });
      if (st === 3) {
        b.box('roof', BW + 0.8, 0.5, BD + 0.8, bl.x, 0.8 + BH + 0.25, bl.z);
        for (let i = 0; i < 6; i++) b.box('chiller', 5, 1.8, 3, bl.x - BW / 2 + 8 + i * 13.5, 0.8 + BH + 1.4, bl.z);
      }
      if (ready) {
        b.box('parapet', BW + 0.9, 0.6, 0.6, bl.x, 0.8 + BH + 0.3, bl.z - BD / 2);
        b.box('parapet', 0.6, 0.6, BD, bl.x - BW / 2, 0.8 + BH + 0.3, bl.z);
        b.box('parapet', 0.6, 0.6, BD, bl.x + BW / 2, 0.8 + BH + 0.3, bl.z);
        b.box('hallFloorLight', BW - 0.6, 0.05, BD - 0.6, bl.x, 0.84, bl.z);
      }
      // Ворота погрузки на стене к центральной дороге
      if (hp >= 1) {
        const dz = rows === 1 ? BD / 2 : bl.yard === 1 ? -BD / 2 : BD / 2;
        for (const x of [-BW / 3, 0, BW / 3]) b.box('door', 5, 5, 0.12, bl.x + x, 0.8 + 2.5, bl.z + dz + Math.sign(dz) * 0.25);
      }
      // Башенный кран у корпуса, который сейчас строится (не больше двух)
      if (at(2) && hp > 0 && hp < 1 && cranes < 2) {
        cranes++;
        const cx = bl.x + BW / 2 + 7;
        const cz = bl.z;
        const CH = BH + 22;
        b.box('crane', 1.8, CH, 1.8, cx, 0.8 + CH / 2, cz);
        for (let y = 2; y < CH; y += 2.4) b.box('craneDark', 1.85, 0.14, 1.85, cx, 0.8 + y, cz);
        b.box('crane', 42, 1.1, 1.1, cx - 15, 0.8 + CH - 0.55, cz);
        b.box('craneDark', 3.4, 2.4, 3, cx + 6, 0.8 + CH - 1.8, cz);
        b.box('glass', 1.8, 1.6, 1.8, cx + 0.2, 0.8 + CH - 2.6, cz + 1.4);
        b.box('wire', 0.08, 10, 0.08, cx - 26, 0.8 + CH - 5.6, cz);
        b.box('steel', 4, 0.6, 0.6, cx - 26, 0.8 + CH - 10.8, cz);
      }
    });
  }

  // ---------- Охлаждение: дворы корпусов (генераторы у стены, за ними чиллеры) ----------
  if (st >= 3) {
    const yards = ready ? n : Math.ceil(p * n);
    const prevYards = pst ? (pst.stage > 3 ? n : pst.stage === 3 ? Math.ceil(pst.progress * n) : 0) : yards;
    for (let k = 0; k < yards; k++) {
      const bl = buildings[k];
      const e = bl.z + bl.yard * (BD / 2);
      const g = new GeoBatch();
      for (let i = 0; i < 8; i++) {
        const x = -BW / 2 + 6 + i * 10.3;
        g.box('generator', 7.4, 3.2, 2.8, x, 1.8, bl.yard * 4.4);
        g.cyl('steelDark', 0.3, 1.8, x + 2.6, 4.2, bl.yard * 4.4, 0, 0, 0, 8);
      }
      for (const row of [9.2, 12.6]) {
        for (let i = 0; i < 11; i++) {
          const x = -BW / 2 + 5 + i * 7.4;
          g.box('chiller', 6, 2.4, 2.8, x, 1.4, bl.yard * row);
          for (let f = 0; f < 3; f++) {
            g.cyl('fanRing', 0.95, 0.12, x - 2 + f * 2, 2.66, bl.yard * row, 0, 0, 0, 14);
            g.cyl('fanHole', 0.82, 0.14, x - 2 + f * 2, 2.67, bl.yard * row, 0, 0, 0, 14);
          }
        }
      }
      const yard = meshesOf(g.build(), mat, true);
      yard.position.set(bl.x, 0.2, e);
      root.add(yard);
      if (pst && k >= prevYards) grows.push({ obj: yard, from: 0, delay: (k - prevYards) * 0.1 });
    }
  }

  // ---------- Готовый кампус: стойки в корпусах, машины, грузовики с картами ----------
  let racksMesh: THREE.InstancedMesh[] = [];
  const rackGrow: { mesh: THREE.InstancedMesh; index: number; base: THREE.Matrix4; order: number }[] = [];
  if (ready) {
    const rowsPer = Math.floor((BD - 4) / 2.6);
    const perRow = Math.floor((BW - 6) / 0.64);
    const slots: THREE.Vector3[] = [];
    for (const bl of buildings) {
      for (let r = 0; r < rowsPer; r++) {
        for (let c = 0; c < perRow; c++) slots.push(new THREE.Vector3(bl.x - ((perRow - 1) * 0.64) / 2 + c * 0.64, 0.86, bl.z + BD / 2 - 2.8 - r * 2.6));
      }
    }
    const total = Math.round(spec.fill * slots.length);
    const prevTotal = pst && pst.stage >= STAGES ? Math.round(pst.fill * slots.length) : total;
    const mixTotal = spec.mix.reduce((s, g) => s + g.cards, 0) || 1;
    const gens: GpuId[] = [];
    let acc = 0;
    for (const g of spec.mix) {
      const upto = Math.round(((acc + g.cards) / mixTotal) * total);
      while (gens.length < upto) gens.push(g.gpu);
      acc += g.cards;
    }
    while (gens.length < total) gens.push(spec.mix[spec.mix.length - 1]?.gpu ?? 'h100');
    const byGen = new Map<GpuId, number[]>();
    gens.forEach((g, i) => {
      const list = byGen.get(g);
      if (list) list.push(i);
      else byGen.set(g, [i]);
    });
    const body = new THREE.BoxGeometry(0.6, 2.0, 1.1);
    body.translate(0, 1.0, 0);
    const cap = new THREE.BoxGeometry(0.6, 0.06, 1.1);
    cap.translate(0, 2.03, 0);
    const front = new THREE.BoxGeometry(0.5, 1.6, 0.02);
    front.translate(0, 1.0, 0.56);
    const bodyMesh = new THREE.InstancedMesh(body, pbr('#15171b', 0.5, 0.55), Math.max(1, total));
    bodyMesh.count = total;
    racksMesh.push(bodyMesh);
    // Стоек много: появляются рядами, а не по одной (анимация не дольше секунды)
    const order = (i: number) => Math.floor((i - prevTotal) / 40);
    for (let i = 0; i < total; i++) {
      const m = mtx(slots[i].x, slots[i].y, slots[i].z);
      bodyMesh.setMatrixAt(i, m);
      if (i >= prevTotal) rackGrow.push({ mesh: bodyMesh, index: i, base: m, order: order(i) });
    }
    for (const [g, idx] of byGen) {
      const capMesh = new THREE.InstancedMesh(cap, pbr('#202226', 0.5, 0.55), idx.length);
      const frontMesh = new THREE.InstancedMesh(front, pbr(GPU_LOOK[g].bezel, 0.6, 0.4), idx.length);
      idx.forEach((i, j) => {
        const m = mtx(slots[i].x, slots[i].y, slots[i].z);
        capMesh.setMatrixAt(j, m);
        frontMesh.setMatrixAt(j, m);
        if (i >= prevTotal) {
          rackGrow.push({ mesh: capMesh, index: j, base: m, order: order(i) });
          rackGrow.push({ mesh: frontMesh, index: j, base: m, order: order(i) });
        }
      });
      racksMesh.push(capMesh, frontMesh);
    }
    for (const m of racksMesh) {
      m.instanceMatrix.needsUpdate = true;
      m.castShadow = true;
      m.receiveShadow = true;
      m.computeBoundingSphere();
      root.add(m);
    }
    // Машины на стоянке у ворот
    const r = rng(83);
    const carColors = ['carRed', 'carBlue', 'carWhite', 'carGrey'];
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 22; i++) {
        if (r() < 0.3) continue;
        const x = -W / 4 - 40 + i * 3.7;
        const z = zMax + 18 + row * 11;
        const c = carColors[Math.floor(r() * carColors.length)];
        b.box(c, 1.9, 0.8, 4.2, x, 0.8, z);
        b.box(c, 1.7, 0.6, 2.2, x, 1.5, z - 0.2);
        b.box('glass', 1.72, 0.45, 2.0, x, 1.5, z - 0.2);
      }
    }
    // Грузовики с картами на дороге у ворот (заказы в пути)
    for (let i = 0; i < spec.trucks; i++) {
      const x = 4;
      const z = zMax + 14 + i * 14;
      b.box('truckBox', 2.5, 3.0, 9, x, 2.0, z);
      b.box('truckCab', 2.5, 2.6, 2.4, x, 1.8, z + 5.9);
      b.box('glass', 2.3, 0.9, 0.05, x, 2.5, z + 7.12);
      for (const wz of [z - 3, z + 2.5, z + 6]) for (const sx of [-1, 1]) b.cyl('tire', 0.5, 0.4, x + sx * 1.15, 0.7, wz, 0, 0, Math.PI / 2, 10);
    }
  }

  // ---------- Сборка статики ----------
  root.add(meshesOf(b.build(), mat, true));

  // ---------- Свет ----------
  root.add(new THREE.HemisphereLight('#ffffff', '#6b6355', 1.25));
  const sun = new THREE.DirectionalLight('#fff3df', 2.6);
  const ext = Math.max(tw, td);
  sun.position.set(tcx - ext * 0.35, ext * 0.8, tcz + ext * 0.55);
  sun.target.position.set(tcx, 0, tcz);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -ext * 0.62;
  sc.right = ext * 0.62;
  sc.top = ext * 0.62;
  sc.bottom = -ext * 0.62;
  sc.near = 1;
  sc.far = ext * 3;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.2;
  root.add(sun, sun.target);

  // ---------- Анимация: новые элементы растут, новые стойки поднимаются рядами ----------
  const DUR = 0.7;
  const targets = grows.map((g) => ({ ...g, sy: g.obj.scale.y }));
  const lastOrder = rackGrow.reduce((m, r) => Math.max(m, r.order), 0);
  const rackStagger = Math.min(0.03, 0.8 / Math.max(1, lastOrder));
  const tmp = new THREE.Matrix4();
  const sy = new THREE.Matrix4();
  const animate =
    targets.length || rackGrow.length
      ? (t: number) => {
          let going = false;
          for (const g of targets) {
            const k = Math.max(0, Math.min(1, (t - g.delay) / DUR));
            if (k < 1) going = true;
            const e = 1 - Math.pow(1 - k, 3);
            const s = g.from + (1 - g.from) * e;
            g.obj.scale.y = Math.max(0.001, g.sy * s);
            const wh = g.obj.userData.wallH as number | undefined;
            if (wh !== undefined) g.obj.position.y = 0.8 + (wh * s) / 2;
          }
          const touched = new Set<THREE.InstancedMesh>();
          for (const r of rackGrow) {
            const k = Math.max(0, Math.min(1, (t - r.order * rackStagger) / 0.45));
            if (k < 1) going = true;
            const e = 1 - Math.pow(1 - k, 3);
            tmp.copy(r.base).multiply(sy.makeScale(1, Math.max(0.001, e), 1));
            r.mesh.setMatrixAt(r.index, tmp);
            touched.add(r.mesh);
          }
          for (const m of touched) m.instanceMatrix.needsUpdate = true;
          return going;
        }
      : undefined;
  if (animate) animate(0);

  const box = new THREE.Box3(new THREE.Vector3(plot.x0 - 6, 0, plot.z0 - 6), new THREE.Vector3(plot.x1 + 6, BH + 4, plot.z1 + 6));
  return {
    root,
    framing: {
      target: new THREE.Vector3(tcx, 2, tcz),
      fit: { box },
      // Площадка вытянута по x: смотрим почти спереди, чтобы она заняла широкий кадр окна
      yaw: -0.3,
      pitch: ready ? 0.78 : 0.66,
      minPitch: 0.3,
      maxPitch: 1.35,
      yawLimit: 1.3,
      fov: 30,
      fill: 1.06,
    },
    background: look.sky,
    envIntensity: 0.6,
    // Земля уходит в дымку цвета неба; дальние опоры линий растворяются в ней
    fog: [0.95, 1.95],
    shadows: true,
    animate,
    dispose: () => {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      for (const m of racksMesh) m.dispose();
      racksMesh = [];
      wallMat.map?.dispose();
      wallMat.dispose();
      groundMat.map?.dispose();
      groundMat.dispose();
      sun.shadow.map?.dispose();
    },
  };
}
