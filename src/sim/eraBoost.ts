// Прибавки Эло моделям соперников в эпохе 2025-2027: дистилляция ответов выпущенных моделей игрока (sim/deploy.ts)
// и версии украденных моделей у DeepCent (sim/security.ts). Модуль без зависимостей: его читает rivalry.rivalEloIn,
// через который Эло соперников видят рейтинги, рынок и письма.

import type { GameState, RivalModelDef } from './types';

/** Версия украденной модели у DeepCent слабее оригинала на столько Эло: её ещё нужно запустить у себя. */
export const STOLEN_ELO_LOSS = 10;

/** Эло версии украденной модели у DeepCent сейчас (null - у этой модели нет кражи). */
export function stolenElo(s: Pick<GameState, 'era'>, id: string): number | null {
  const st = s.era?.stolen?.find((x) => x.id === id);
  return st ? st.elo - STOLEN_ELO_LOSS + st.growth : null;
}

/** Прибавка к каталожному Эло модели соперника: дистилляция плюс (для украденной модели) разница до её настоящего Эло. */
export function eraEloAdd(s: Pick<GameState, 'era'>, def: Pick<RivalModelDef, 'id' | 'arenaElo'>): number {
  const e = s.era;
  if (!e) return 0;
  let add = e.distill?.[def.id] ?? 0;
  const stolen = stolenElo(s, def.id);
  if (stolen !== null) add += stolen - def.arenaElo;
  return add;
}
