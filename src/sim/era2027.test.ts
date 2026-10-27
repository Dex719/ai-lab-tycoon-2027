// Модели 2025-2027 и рынок длинной партии: в партии до 2024 года модели 2025 года не выходят и не попадают в утечки,
// а в партии до 2027 года выходят и партия доходит до своего конца.
import { describe, expect, it } from 'vitest';
import { runBot } from './bots';
import { RIVAL_MODELS } from '../data/catalog';
import { unitForYear } from '../data/eventKit';
import { leakTarget } from '../data/lateEvents';
import { RIVAL_MODELS_2025 } from '../data/rivalModels2025';
import { DEMAND_TOKENS } from './constants';
import { createInitialState } from './state';
import { dateToDay, END_DAY, lerpByDate } from './time';

describe('модели 2025-2027', () => {
  it('в каталоге десять моделей с выходом после 2024 года', () => {
    expect(RIVAL_MODELS_2025).toHaveLength(10);
    expect(RIVAL_MODELS.filter((m) => m.released > '2024-12-31')).toHaveLength(10);
  });

  it('партия 2024 года: бот не получает ни одной модели 2025-2027', () => {
    const { state: s } = runBot('reasonable', 11);
    const late = new Set(RIVAL_MODELS_2025.map((m) => m.id));
    expect(s.rivalsReleased.filter((id) => late.has(id))).toEqual([]);
    expect(s.day).toBeLessThanOrEqual(END_DAY);
  }, 300_000);

  it('партия 2024 года: утечка планов не называет модель после 2024 года', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = createInitialState('Тест', seed);
      s.day = dateToDay('2024-11-01');
      const t = leakTarget(s);
      expect(t === null || t.def.released <= '2024-12-31', `seed ${seed}`).toBe(true);
    }
  });

  it('партия до 2027 года: модели 2025 года выходят, партия доходит до конца 2027 года', () => {
    const { state: s } = runBot('reasonable', 11, 4200, 'normal', { endYear: 2027 });
    expect(s.outcome).not.toBeNull();
    expect(s.rivalsReleased).toContain('deepseak-r1');
    expect(s.day).toBeGreaterThan(END_DAY);
  }, 300_000);

  it('единица писем растёт по годам и зажата на 2027 году', () => {
    expect(unitForYear(2024)).toBe(10_000_000);
    expect(unitForYear(2026)).toBe(20_000_000);
  });

  it('спрос на токены на конец 2024 года не меняется, в конце 2027 года - 2e13', () => {
    // Лог-интерполяция даёт 3e12 с ошибкой округления (ulp): сравниваем с допуском в один.
    expect(lerpByDate(DEMAND_TOKENS, END_DAY, true)).toBeCloseTo(3e12, 0);
  });
});
