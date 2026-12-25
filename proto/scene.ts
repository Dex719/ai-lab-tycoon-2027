// Общая сцена для прототипов GUI: настоящая лаборатория из игры (src/ui/three/lab.ts) через тот же движок.
import { createView } from '../src/ui/three/engine';
import type { LabSpec } from '../src/ui/three/specs';

export const OFFICE: LabSpec = {
  kind: 'lab',
  stage: 1,
  people: 7,
  freeSeats: 5,
  racks: 3,
  racksLit: 13,
  rackColors: ['#2f80e4', '#7b5cd6', '#2e9b4f'],
  research: true,
  training: true,
  models: ['#e8c34a', '#2f80e4', '#1fa8a0', '#1fa8a0'],
  cups: ['goals'],
};

export const GARAGE: LabSpec = { ...OFFICE, stage: 0, people: 3, freeSeats: 1, racks: 2, racksLit: 9, models: ['#1fa8a0'], cups: [] };

export type At = Record<string, { x: number; y: number }>;

/** Смонтировать сцену в контейнер; onAnchors - где на экране места (для подписей). */
export function mountLab(host: HTMLElement, spec: LabSpec, onAnchors?: (at: At) => void, pixel = 1): void {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = `position:absolute;inset:0;width:100%;height:100%;display:block;${pixel > 1 ? 'image-rendering:pixelated' : ''}`;
  host.appendChild(canvas);
  // pixel > 1: сцена рисуется мельче и растягивается без сглаживания - пиксельный вид.
  const scaleAt = (a: At): At => Object.fromEntries(Object.entries(a).map(([k, p]) => [k, { x: p.x * pixel, y: p.y * pixel }]));
  const view = createView(canvas, { interactive: false, autoRotate: false, onAnchors: (a) => onAnchors?.(scaleAt(a)) });
  const size = () => {
    const r = host.getBoundingClientRect();
    view.resize(r.width / pixel, r.height / pixel);
  };
  size();
  new ResizeObserver(size).observe(host);
  view.setSpec(spec);
}

/** Поставить подписи (элементы с data-at="servers" и т.п.) в точки сцены. */
export function placeTags(root: HTMLElement, at: At): void {
  root.querySelectorAll<HTMLElement>('[data-at]').forEach((el) => {
    const p = at[el.dataset.at!];
    if (!p) return;
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
  });
}

export const view = new URLSearchParams(location.search).get('v') ?? 'game';
