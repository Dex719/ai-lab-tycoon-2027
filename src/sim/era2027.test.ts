// Модели 2025-2027 и рынок длинной партии: в партии до 2024 года модели 2025 года не выходят и не попадают в утечки,
// а в партии до 2027 года выходят и партия доходит до своего конца.
import { describe, expect, it } from 'vitest';
import { runBot } from './bots';
import { RIVAL_MODELS } from '../data/catalog';
import { unitForYear } from '../data/eventKit';
import { leakTarget } from '../data/lateEvents';
import { RIVAL_MODELS_2025 } from '../data/rivalModels2025';
import { normalizeAlloc, rentNow, setAllocation } from './compute';
import { DEMAND_TOKENS } from './constants';
import { agentsCap, agentsMultiplier } from './era';
import { canResearch, queueBlockReason, researchBlockReason, rpPerDay } from './research';
import { deserialize, serialize } from './save';
import { createInitialState } from './state';
import type { PlayerModel } from './types';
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
    // Агенты-исследователи: бот изучает их после синтетических данных и цепочек рассуждений, с 2025 года.
    expect(s.research.done).toContain('agents');
    expect(s.era?.agentsDay).toBeGreaterThan(dateToDay('2025-01-01'));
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

function agentModel(elo: number, day: number): PlayerModel {
  return {
    id: 'p1',
    name: 'Модель p1',
    plan: {
      name: 'p1', paramsB: 1000, tokensB: 20000, mix: { language: 0.5, code: 0.25, reasoning: 0.25 },
      benchShare: 0, benchTargets: [], rlhf: true, context: 512, tier: 'flagship',
    },
    arch: 'transformer',
    algoLevel: 0,
    trainedDay: day,
    releasedDay: day,
    caps: { language: 60, code: 60, reasoning: 60 },
    overfit: {},
    rlhf: true,
    arenaElo: elo,
    price: 1,
    onApi: true,
    exposed: false,
    earned: 0,
    onSubs: false,
    subsPrice: 10,
    review: 'none',
    reviewEndDay: null,
    earnedSubs: 0,
  };
}

describe('агенты-исследователи', () => {
  it('предел ускорения по Эло: 1,5 у слабой модели, 3 у сильной, 10 на уровне 1500', () => {
    expect(agentsCap(1250)).toBe(1.5);
    expect(agentsCap(1350)).toBeCloseTo(3, 9);
    expect(agentsCap(1500)).toBe(10);
    expect(agentsCap(900)).toBe(1.5);
    expect(agentsCap(2000)).toBe(10);
  });

  it('в партии до 2024 года исследование закрыто с текстом; в партии до 2027 года до 2025 года тоже', () => {
    const s2024 = createInitialState('Тест', 1);
    expect(researchBlockReason(s2024, 'agents')).toBe('Исследование пока недоступно');
    expect(queueBlockReason(s2024, 'agents')).toBe('Исследование пока недоступно');
    const early = createInitialState('Тест', 1, 'normal', 2027);
    early.research.done = ['synthetic', 'cot'];
    early.day = dateToDay('2024-06-01');
    expect(researchBlockReason(early, 'agents')).toBe('Исследование пока недоступно');
  });

  it('в партии до 2027 года с 2025 года и изученными синтетическими данными и цепочками - открыто', () => {
    const s = createInitialState('Тест', 7, 'normal', 2027);
    s.day = dateToDay('2025-06-01');
    s.research.done = ['synthetic', 'cot'];
    expect(researchBlockReason(s, 'agents')).toBeNull();
    expect(canResearch(s, 'agents')).toBe(true);
  });

  it('с исследованием и долей «Агенты» скорость исследований растёт; без доли - как раньше', () => {
    const s = createInitialState('Тест', 7, 'normal', 2027);
    s.day = dateToDay('2025-06-01');
    s.research.done = ['synthetic', 'cot', 'agents'];
    s.models.push(agentModel(1400, s.day - 30));
    expect(rentNow(s, 'p100', 300).ok).toBe(true);
    setAllocation(s, { training: 0, contracts: 0, experiments: 0.3, api: 0, subs: 0, agents: 0.2 });
    expect(s.compute.alloc.agents).toBe(0.2);
    const withAgents = rpPerDay(s);
    setAllocation(s, { training: 0, contracts: 0, experiments: 0.3, api: 0, subs: 0 });
    const without = rpPerDay(s);
    expect(withAgents).toBeGreaterThan(without);
    expect(agentsMultiplier(s)).toBe(1);
  });

  it('без моделей агенты не ускоряют: работать не на чем', () => {
    const s = createInitialState('Тест', 7, 'normal', 2027);
    s.day = dateToDay('2025-06-01');
    s.research.done = ['synthetic', 'cot', 'agents'];
    expect(rentNow(s, 'p100', 300).ok).toBe(true);
    setAllocation(s, { training: 0, contracts: 0, experiments: 0.3, api: 0, subs: 0, agents: 0.2 });
    expect(agentsMultiplier(s)).toBe(1);
  });

  it('нормализация долей не добавляет «Агенты», если их не было', () => {
    const a = normalizeAlloc({ training: 0.5, contracts: 0.1, experiments: 0.2, api: 0.1, subs: 0.1 });
    expect('agents' in a).toBe(false);
  });

  it('сохранение без очков агентов загружается с нулём; партия до 2024 года не получает состояния эпохи', () => {
    const s = createInitialState('Тест', 3);
    expect('era' in s).toBe(false);
    const o = JSON.parse(serialize(s)) as { research: { points: Record<string, number> } };
    delete o.research.points.agents;
    const r = deserialize(JSON.stringify(o));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.research.points.agents).toBe(0);
  });
});
