// Длинная партия 2025-2027 (эпоха): агенты-исследователи. Всё здесь неактивно в партии до 31.12.2024:
// эпоха включается только если партия кончается в 2027 году, и её механики начинаются с 01.01.2025.
// Случайность эпохи - свой поток s.era.rng: основной поток игры (s.rng) не сдвигается.
// Без импорта из src/data/*, чтобы не было циклов.

import { pool } from './compute';
import { dateToDay } from './time';
import type { EraState, GameState, TechId } from './types';

export const ERA_START_DATE = '2025-01-01';
export const ERA_START_DAY = dateToDay(ERA_START_DATE);

/** Исследования эпохи: на карте только в партии до 2027 года, начать можно с 2025 года. */
export const ERA_TECHS: readonly TechId[] = ['agents'];

// ---------- Агенты-исследователи ----------

/** Мощность агентов, при которой они дают ~63 % своего предела (1 − e⁻¹), H100e. */
export const AGENTS_POOL_REF = 12000;
/**
 * Предел ускорения исследований по Эло лучшей модели лаборатории (лог-линейно между точками):
 * слабая модель - ×1,5, сильная - ×3, модель уровня 1500 Эло - ×10 (AI 2027: агенты ускоряют работу над ИИ).
 */
export const AGENTS_CAP_BY_ELO: readonly (readonly [number, number])[] = [
  [1250, 1.5],
  [1350, 3],
  [1500, 10],
];

/** Состояние эпохи для новой партии до 2027 года (поток случайных чисел - от зерна, но не основной). */
export function emptyEra(seed: number): EraState {
  return { rng: (seed ^ 0x2027c0de) >>> 0, redFlags: 0, incidents: 0, govApproved: false, permits: {} };
}

/** Состояние эпохи; старое сохранение получает его при первом обращении. */
export function eraState(s: GameState): EraState {
  if (!s.era) s.era = emptyEra(s.seed);
  return s.era;
}

/** Партия идёт до 31.12.2027. */
export function eraEnabled(s: Pick<GameState, 'endYear'>): boolean {
  return s.endYear === 2027;
}

/** Эпоха началась: партия до 2027 года и уже 2025 год. */
export function eraStarted(s: Pick<GameState, 'endYear' | 'day'>): boolean {
  return eraEnabled(s) && s.day >= ERA_START_DAY;
}

/** Лучший Эло среди обученных моделей игрока (выпущенных и нет); без моделей - 0. */
export function bestOwnElo(s: GameState): number {
  return s.models.reduce((best, m) => Math.max(best, m.arenaElo), 0);
}

/** Предел ускорения при данном Эло (AGENTS_CAP_BY_ELO, лог-линейно, за краями - крайние значения). */
export function agentsCap(elo: number): number {
  const pts = AGENTS_CAP_BY_ELO;
  if (elo <= pts[0][0]) return pts[0][1];
  const last = pts[pts.length - 1];
  if (elo >= last[0]) return last[1];
  let i = 0;
  while (elo > pts[i + 1][0]) i++;
  const t = (elo - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
  return Math.exp(Math.log(pts[i][1]) + (Math.log(pts[i + 1][1]) - Math.log(pts[i][1])) * t);
}

/** Агенты открыты: исследование «Агенты-исследователи» завершено. */
export function agentsUnlocked(s: GameState): boolean {
  return s.research.done.includes('agents');
}

/**
 * Множитель скорости исследований от агентов: 1 + (предел − 1) × (1 − e^(−мощность / AGENTS_POOL_REF)).
 * Предел - по Эло лучшей модели лаборатории. Без исследования, без моделей или без доли «Агенты» - 1.
 */
export function agentsMultiplier(s: GameState): number {
  if (!agentsUnlocked(s) || s.models.length === 0) return 1;
  const p = pool(s, 'agents');
  if (!(p > 0)) return 1;
  return 1 + (agentsCap(bestOwnElo(s)) - 1) * (1 - Math.exp(-p / AGENTS_POOL_REF));
}
