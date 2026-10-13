// Тексты с концом партии: в интерфейсе записан конец 2024 года, а партия может идти до 31.12.2027.

import { formatDateShort, gameEndDay } from '../sim/time';
import type { GameState } from '../sim/types';

/** Год конца партии. */
export function endYearOf(s: Pick<GameState, 'endYear'>): number {
  return s.endYear ?? 2024;
}

/** Подставить конец партии вместо «31.12.2024» и «2024 года» в готовую строку. */
export function withEnd(s: Pick<GameState, 'endYear'>, text: string): string {
  const year = endYearOf(s);
  if (year === 2024) return text;
  return text
    .replaceAll('31.12.2024', formatDateShort(gameEndDay(s)))
    .replaceAll('31 декабря 2024', `31 декабря ${year}`)
    .replaceAll('2024 года', `${year} года`)
    .replaceAll('конца 2024', `конца ${year}`)
    .replaceAll('концу 2024', `концу ${year}`);
}
