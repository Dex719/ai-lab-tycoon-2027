// Эло версий украденных моделей у DeepCent (эпоха 2025-2027, sim/security.ts). Модуль без зависимостей от симуляции:
// его читает rivalry.rivalEloIn, через который Эло соперников видят рейтинги, рынок и письма.

import type { GameState, RivalModelDef } from './types';

/** Версия украденной модели у DeepCent слабее оригинала на столько Эло: её ещё нужно запустить у себя. */
export const STOLEN_ELO_LOSS = 10;

/** Эло версии украденной модели у DeepCent сейчас (null - у этой модели нет кражи). */
export function stolenElo(s: Pick<GameState, 'era'>, id: string): number | null {
  const st = s.era?.stolen?.find((x) => x.id === id);
  return st ? st.elo - STOLEN_ELO_LOSS + st.growth : null;
}

/** Прибавка к каталожному Эло украденной модели: разница до её текущего Эло; у прочих моделей - 0. */
export function eraEloAdd(s: Pick<GameState, 'era'>, def: Pick<RivalModelDef, 'id' | 'arenaElo'>): number {
  const stolen = stolenElo(s, def.id);
  return stolen === null ? 0 : stolen - def.arenaElo;
}
