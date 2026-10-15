// Непрерывное обучение (эпоха 2025-2027): когда открыто, что стоит, как растёт модель и чем платит лаборатория.

import { describe, expect, it } from 'vitest';
import { newGame } from './actions';
import { eraState, redFlags, SAFETY_OK } from './era';
import { applyFork, forkBlockReason, forkMonth } from './eraFork';
import {
  ONLINE_GAIN,
  ONLINE_MAX,
  ONLINE_THEFT_MULT,
  onlineCost,
  onlineMonth,
  onlineNextGain,
  onlineStartError,
  onlineUnlocked,
  startOnline,
  stopOnline,
} from './eraOnline';
import { deserialize, serialize } from './save';
import { theftAttemptChance } from './security';
import { dateToDay } from './time';
import { trainingPoolPerRun } from './training';
import type { EndYear, GameState, PlayerModel } from './types';

const D = dateToDay;

function model(id: string, arenaElo: number): PlayerModel {
  return {
    id,
    name: `Мозг-${id}`,
    plan: {
      name: id, paramsB: 1000, tokensB: 20000, mix: { language: 0.5, code: 0.25, reasoning: 0.25 },
      benchShare: 0, benchTargets: [], rlhf: true, context: 512, tier: 'flagship',
    },
    arch: 'transformer', algoLevel: 0, trainedDay: 3000, releasedDay: null,
    caps: { language: 60, code: 60, reasoning: 60 }, overfit: {}, rlhf: true, arenaElo, price: 1, onApi: false,
    exposed: false, earned: 0, onSubs: false, subsPrice: 10, review: 'none', reviewEndDay: null, earnedSubs: 0,
  };
}

/** Партия с картами (доля «Обучение» - 40 %), изученными агентами и двумя моделями. */
function game(date: string, endYear: EndYear = 2027): GameState {
  const s = newGame('Нейрон', 5, 'normal', endYear);
  s.day = D(date);
  s.cash = 1e10;
  s.compute.rented.h100 = 50_000;
  s.compute.alloc = { training: 0.4, experiments: 0.3, contracts: 0, api: 0.2, subs: 0, safety: SAFETY_OK, agents: 0.05 };
  s.research.done.push('agents');
  s.models = [model('p1', 1500), model('p2', 1450)];
  return s;
}

describe('непрерывное обучение: когда открыто и что стоит', () => {
  it('открыто с 2026 года в партии до 2027 года после «Агентов-исследователей»', () => {
    expect(onlineUnlocked(game('2026-02-01'))).toBe(true);
    expect(onlineUnlocked(game('2025-12-31'))).toBe(false);
    expect(onlineUnlocked(game('2024-06-01', 2024))).toBe(false);
    const s = game('2026-02-01');
    s.research.done = s.research.done.filter((t) => t !== 'agents');
    expect(onlineUnlocked(s)).toBe(false);
  });

  it('включение стоит денег, одна модель за раз, выключение бесплатно', () => {
    const s = game('2026-02-01');
    const cash = s.cash;
    expect(startOnline(s, 'p1').ok).toBe(true);
    expect(s.cash).toBe(cash - onlineCost(s));
    expect(onlineStartError(s, 'p2')).toBe('Непрерывно учится «Мозг-p1»: сначала выключите режим у неё.');
    expect(stopOnline(s).ok).toBe(true);
    expect(s.cash).toBe(cash - onlineCost(s));
    expect(s.era?.online).toBeUndefined();
  });
});

describe('непрерывное обучение: рост и плата', () => {
  it('модель растёт каждый месяц с убывающей отдачей и не больше предела', () => {
    const s = game('2026-02-27');
    startOnline(s, 'p1');
    const gains: number[] = [];
    for (let i = 0; i < 24; i++) {
      const before = s.models[0].arenaElo;
      onlineMonth(s);
      gains.push(s.models[0].arenaElo - before);
    }
    expect(gains[0]).toBe(ONLINE_GAIN);
    for (let i = 1; i < gains.length; i++) expect(gains[i]).toBeLessThanOrEqual(gains[i - 1]);
    expect(gains.reduce((a, b) => a + b, 0)).toBe(ONLINE_MAX);
    expect(s.era?.online?.gained).toBe(ONLINE_MAX);
    expect(onlineNextGain(s)).toBe(0);
  });

  it('занимает долю «Обучение» как ещё один проект и копит красные флаги', () => {
    const s = game('2026-02-27');
    const perRun = trainingPoolPerRun(s, 1); // мощность нового проекта
    eraState(s).redFlags = 0;
    startOnline(s, 'p1');
    expect(trainingPoolPerRun(s, 1)).toBeCloseTo(perRun / 2, 6);
    onlineMonth(s);
    expect(redFlags(s)).toBe(1);
  });

  it('без мощности на обучение модель не растёт', () => {
    const s = game('2026-02-27');
    s.compute.alloc.training = 0;
    startOnline(s, 'p1');
    onlineMonth(s);
    expect(s.models[0].arenaElo).toBe(1500);
  });
});

describe('непрерывное обучение: кражи и развилка 2027 года', () => {
  it('попытки кражи чаще, пока модель учится непрерывно', () => {
    const s = game('2026-06-30');
    const base = theftAttemptChance(s);
    startOnline(s, 'p1');
    const withOnline = theftAttemptChance(s);
    if (base > 0) expect(withOnline).toBeCloseTo(Math.min(base * ONLINE_THEFT_MULT, withOnline), 9);
    expect(withOnline).toBeGreaterThanOrEqual(base);
  });

  it('с непрерывным обучением развилка возможна и при нормальной доле «Безопасность»; «Замедление» его выключает', () => {
    const s = game('2027-06-30');
    s.rivalsReleased = [];
    eraState(s).redFlags = 0;
    expect(forkBlockReason(s)).toBe('безопасностью заняты достаточно');
    startOnline(s, 'p1');
    expect(forkBlockReason(s)).toBeNull();
    forkMonth(s);
    applyFork(s, 'slowdown');
    expect(s.era?.online).toBeUndefined();
    expect(onlineStartError(s, 'p1')).toBe('После замедления комитет надзора не разрешает непрерывное обучение.');
  });

  it('режим сохраняется и загружается', () => {
    const s = game('2026-02-27');
    startOnline(s, 'p1');
    onlineMonth(s);
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.era?.online).toMatchObject({ modelId: 'p1', months: 1, gained: ONLINE_GAIN, lastGain: ONLINE_GAIN });
  });
});
