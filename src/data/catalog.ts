// Полный каталог моделей соперников: сгенерированный rivalModels.ts, модели промежуточных лабораторий и модели 2025-2027
// (rivalModels2025.ts; в партии до 2024 года не выходят - см. inGame).

import type { RivalModelDef } from '../sim/types';
import { dateToDay } from '../sim/time';
import { MINOR_MODELS } from './minorModels';
import { RIVAL_MODELS as GENERATED } from './rivalModels';
import { RIVAL_MODELS_2025 } from './rivalModels2025';

export const RIVAL_MODELS: RivalModelDef[] = [...GENERATED, ...MINOR_MODELS, ...RIVAL_MODELS_2025].sort((a, b) =>
  a.released < b.released ? -1 : a.released > b.released ? 1 : 0,
);

/** Модель вышла к концу партии (день выхода не позже endDay). Модели 2025-2027 в партии до 2024 года не выходят. */
export function inGame(def: RivalModelDef, endDay: number): boolean {
  return dateToDay(def.released) <= endDay;
}
