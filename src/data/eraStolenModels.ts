// Модели DeepCent на украденных весах (эпоха 2025-2027, sim/security.ts). В каталоге они стоят с датой «никогда»:
// по расписанию не выходят, выходят только после кражи весов у игрока (день выхода - rivalry.extra, Эло - era.stolen).
// Названия - из сценария AI 2027 (DeepCent запускает украденную Agent-2 у себя). Эло и баллы здесь - заглушка;
// настоящее Эло задаёт кража (sim/eraBoost.ts).

import type { RivalModelDef } from '../sim/types';

/** Дата «никогда»: такие модели не выходят по календарю, а конец любой партии (2027 год) - раньше. */
export const NEVER_DATE = '2099-01-01';

function stolenDef(n: number): RivalModelDef {
  return {
    id: `deepcent-stolen-${n}`,
    lab: 'deepcent',
    gameName: `DeepCent-${n}`,
    realName: `DeepSeek-${n}`, // настоящее название для режима «Оригинальные названия» (realNames.ts: DeepCent -> DeepSeek)
    released: NEVER_DATE,
    api: true,
    openWeights: false,
    chat: true,
    paramsB: null,
    priceIn: 0.5,
    priceOut: 2,
    scores: {},
    arenaElo: 1500,
    arenaEstimated: true,
    contaminated: false,
    context: 256000,
    tier: 'flagship',
    notes: 'Модель на украденных весах лаборатории игрока: Эло задаёт кража.',
  };
}

/** Не больше трёх краж за партию. */
export const STOLEN_MODELS: RivalModelDef[] = [stolenDef(1), stolenDef(2), stolenDef(3)];
