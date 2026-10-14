// Общие материалы и текстуры 3D-сцены: физически корректные (PBR) материалы с картой окружения,
// текстуры рисуются на холсте один раз и кэшируются. 1 единица сцены = 1 м.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Предел размера текстуры: встроенная графика ноутбука. */
export const MAX_TEX = 1024;

const texCache = new Map<string, THREE.CanvasTexture>();

/** Текстура с холста. Одна на ключ, живёт всё время игры (их немного и они маленькие). */
export function canvasTex(
  key: string,
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: { srgb?: boolean; repeat?: [number, number] } = {},
): THREE.CanvasTexture {
  let t = texCache.get(key);
  if (t) return t;
  const cv = document.createElement('canvas');
  cv.width = Math.min(MAX_TEX, w);
  cv.height = Math.min(MAX_TEX, h);
  const g = cv.getContext('2d')!;
  draw(g, cv.width, cv.height);
  t = new THREE.CanvasTexture(cv);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...opts.repeat);
  }
  texCache.set(key, t);
  return t;
}

/** Детерминированный шум: одинаковая картинка при каждом запуске. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

/** Шлифованный алюминий: тонкие продольные полосы (карта шероховатости в оттенках серого). */
export function brushedTex(): THREE.CanvasTexture {
  return canvasTex(
    'brushed',
    256,
    256,
    (g, w, h) => {
      const r = rng(7);
      g.fillStyle = '#8a8a8a';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        const y = r() * h;
        const v = 110 + Math.floor(r() * 60);
        g.fillStyle = `rgba(${v},${v},${v},0.35)`;
        g.fillRect(0, y, w, 0.6 + r());
      }
    },
    { srgb: false, repeat: [1, 1] },
  );
}

/** Мелкая зернистость крашеной стали корпуса. */
function grainTex(): THREE.CanvasTexture {
  return canvasTex(
    'grain',
    256,
    256,
    (g, w, h) => {
      const r = rng(19);
      const img = g.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const v = 150 + Math.floor(r() * 50);
        img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
        img.data[i * 4 + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    },
    { srgb: false, repeat: [4, 4] },
  );
}

/** Мягкая тень под предметом: радиальный градиент (вместо карты теней - дёшево для встроенной графики). */
export function blobTex(): THREE.CanvasTexture {
  return canvasTex('blob', 128, 128, (g, w, h) => {
    const grd = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grd.addColorStop(0, 'rgba(0,0,0,0.85)');
    grd.addColorStop(0.55, 'rgba(0,0,0,0.45)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  });
}

const matCache = new Map<string, THREE.Material>();

/** Материал по ключу: создаётся один раз. */
export function cached<T extends THREE.Material>(key: string, make: () => T): T {
  let m = matCache.get(key) as T | undefined;
  if (!m) {
    m = make();
    matCache.set(key, m);
  }
  return m;
}

/** Простой PBR-материал по цвету. */
export function pbr(color: string, metalness = 0, roughness = 0.6, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const key = `pbr|${color}|${metalness}|${roughness}|${extra.emissive ?? ''}|${extra.side ?? ''}|${extra.flatShading ?? ''}`;
  return cached(key, () => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra }));
}

/** Набор основных материалов железа. */
export const MAT = {
  get alu() {
    return cached('alu', () => new THREE.MeshStandardMaterial({ color: '#b4b9bf', metalness: 0.9, roughness: 0.42, roughnessMap: brushedTex() }));
  },
  get aluBright() {
    return cached('aluBright', () => new THREE.MeshStandardMaterial({ color: '#cfd3d8', metalness: 0.9, roughness: 0.3, roughnessMap: brushedTex() }));
  },
  get aluDark() {
    return cached('aluDark', () => new THREE.MeshStandardMaterial({ color: '#3a3d43', metalness: 0.75, roughness: 0.42, roughnessMap: brushedTex() }));
  },
  get anodBlack() {
    return cached('anodBlack', () => new THREE.MeshStandardMaterial({ color: '#1d1f23', metalness: 0.6, roughness: 0.5 }));
  },
  get steel() {
    // Крашеная сталь корпуса: чёрная матовая, с зерном.
    return cached('steel', () => new THREE.MeshStandardMaterial({ color: '#202226', metalness: 0.35, roughness: 0.62, roughnessMap: grainTex() }));
  },
  get steelInner() {
    return cached('steelInner', () => new THREE.MeshStandardMaterial({ color: '#17181b', metalness: 0.3, roughness: 0.7, roughnessMap: grainTex() }));
  },
  get plastic() {
    return cached('plastic', () => new THREE.MeshStandardMaterial({ color: '#141517', metalness: 0, roughness: 0.55 }));
  },
  get plasticGrey() {
    return cached('plasticGrey', () => new THREE.MeshStandardMaterial({ color: '#3b3e44', metalness: 0, roughness: 0.5 }));
  },
  get rubber() {
    return cached('rubber', () => new THREE.MeshStandardMaterial({ color: '#0f1012', metalness: 0, roughness: 0.85 }));
  },
  get copper() {
    return cached('copper', () => new THREE.MeshStandardMaterial({ color: '#c47a4c', metalness: 1, roughness: 0.28 }));
  },
  get nickel() {
    return cached('nickel', () => new THREE.MeshStandardMaterial({ color: '#d4d6d9', metalness: 1, roughness: 0.22 }));
  },
  get gold() {
    return cached('gold', () => new THREE.MeshStandardMaterial({ color: '#d9ac4a', metalness: 1, roughness: 0.3 }));
  },
  get pcbGreen() {
    return cached('pcbGreen', () => new THREE.MeshStandardMaterial({ color: '#1d3a2a', metalness: 0.1, roughness: 0.55 }));
  },
  get pcbBlack() {
    return cached('pcbBlack', () => new THREE.MeshStandardMaterial({ color: '#16181a', metalness: 0.1, roughness: 0.5 }));
  },
  get whitePlastic() {
    return cached('whitePlastic', () => new THREE.MeshStandardMaterial({ color: '#e4e2dc', metalness: 0, roughness: 0.55 }));
  },
  get blob() {
    return cached('blob', () => new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, opacity: 0.55, toneMapped: false }));
  },
};

/**
 * Сборщик статичной геометрии: части добавляются с матрицей и ключом материала, на выходе - одна сетка на материал.
 * Так видеокарта из сотни деталей рисуется за десяток вызовов отрисовки.
 */
export class GeoBatch {
  private parts = new Map<string, THREE.BufferGeometry[]>();

  add(mat: string, geo: THREE.BufferGeometry, m?: THREE.Matrix4): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    // Для слияния нужны одинаковые наборы атрибутов.
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((g.getAttribute('position').count) * 2), 2));
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    g.morphAttributes = {};
    const list = this.parts.get(mat) ?? [];
    list.push(g);
    this.parts.set(mat, list);
  }

  box(mat: string, w: number, h: number, d: number, x: number, y: number, z: number, rot?: THREE.Euler): void {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(rot ?? new THREE.Euler()), new THREE.Vector3(1, 1, 1));
    this.add(mat, new THREE.BoxGeometry(w, h, d), m);
  }

  cyl(mat: string, r: number, h: number, x: number, y: number, z: number, rot?: THREE.Euler, seg = 16, r2 = r): void {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(rot ?? new THREE.Euler()), new THREE.Vector3(1, 1, 1));
    this.add(mat, new THREE.CylinderGeometry(r, r2, h, seg), m);
  }

  build(): Map<string, THREE.BufferGeometry> {
    const out = new Map<string, THREE.BufferGeometry>();
    for (const [k, list] of this.parts) {
      const merged = mergeGeometries(list);
      if (merged) {
        merged.computeBoundingSphere();
        out.set(k, merged);
      }
      for (const g of list) g.dispose();
    }
    return out;
  }
}

/** Скруглённый прямоугольник для ExtrudeGeometry. */
export function roundRect(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Shape {
  const s = new THREE.Shape();
  const x = cx - w / 2;
  const y = cy - h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

export function circlePath(cx: number, cy: number, r: number): THREE.Path {
  const p = new THREE.Path();
  p.absarc(cx, cy, r, 0, Math.PI * 2, true);
  return p;
}

/** Плита со скосом по краю: ExtrudeGeometry, лицевая сторона на z = depth (+ скос). */
export function bevelSlab(shape: THREE.Shape, depth: number, bevel: number, curveSegments = 12): THREE.ExtrudeGeometry {
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments });
}

/** Матрица из позиции, поворота и масштаба. */
export function mtx(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));
}
