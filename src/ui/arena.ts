// Место на «Арене» - одно правило для всего интерфейса: считаются только модели, которые продаются по API.
// По этому месту засчитывается победа, поэтому верхняя панель, сводка, окно «Модели», «Аналитика» и итог партии
// берут число отсюда и нигде не считают своё.

import { playerBestArenaRank } from '../sim/tick';
import type { GameState } from '../sim/types';
import { fmtRank } from './labels';
import { withEnd } from './endText';

/** Подсказка к месту на «Арене»: одна на всех. */
export const ARENA_PLACE_TITLE =
  'Место по Эло среди моделей, которые продаются по API. Цель: 1-е место на 31.12.2024. Модели, снятые с продажи, не считаются.';

/** Подсказка к месту с датой конца партии (31.12.2024 или 31.12.2027). */
export function arenaPlaceTitle(s: Pick<GameState, 'endYear'>): string {
  return withEnd(s, ARENA_PLACE_TITLE);
}

function safe<T>(f: () => T): T | null {
  try {
    return f();
  } catch {
    return null;
  }
}

/** Лучшее место моделей игрока среди моделей в продаже; null - у игрока нет моделей в продаже. */
export function bestArenaPlace(s: GameState): number | null {
  return safe(() => playerBestArenaRank(s));
}

/** «3-е место» или «-»: общий вид места. */
export function placeText(rank: number | null): string {
  return fmtRank(rank);
}
