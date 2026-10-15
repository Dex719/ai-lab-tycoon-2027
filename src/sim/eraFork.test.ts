// Развилка 2027 года: когда приходит записка о модели, что дают «Гонка» и «Замедление», какая концовка в итоге.

import { describe, expect, it } from 'vitest';
import { NEVER_DATE } from '../data/eraStolenModels';
import { findEvent } from '../data/events';
import { ALL_RIVAL_MODELS } from '../data/rivalCatalog';
import { hintTone } from '../ui/ChoiceModal';
import { eraEpilogue } from '../ui/eraEnding';
import { newGame } from './actions';
import {
  applyFork,
  eraEnding,
  FORK_ELO_MARGIN,
  FORK_EVENT,
  forkBlockReason,
  forkMonth,
  RACE_ELO,
  SLOW_ELO,
} from './eraFork';
import { eraState, redFlags, SAFETY_OK } from './era';
import { applyChoice, modValue, pendingChoice } from './events';
import { rivalFrontierElo } from './leaderboard';
import { deserialize, serialize } from './save';
import { dateToDay } from './time';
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
    arch: 'transformer',
    algoLevel: 0,
    trainedDay: 3000,
    releasedDay: null,
    caps: { language: 60, code: 60, reasoning: 60 },
    overfit: {},
    rlhf: true,
    arenaElo,
    price: 1,
    onApi: false,
    exposed: false,
    earned: 0,
    onSubs: false,
    subsPrice: 10,
    review: 'none',
    reviewEndDay: null,
    earnedSubs: 0,
  };
}

/** Партия на день: все модели каталога до этого дня вышли; у игрока одна модель на lead Эло выше переднего края. */
function game(date: string, lead: number, opts: { safety?: number; flags?: number; endYear?: EndYear } = {}): GameState {
  const s = newGame('Нейрон', 5, 'normal', opts.endYear ?? 2027);
  s.day = D(date);
  s.rivalsReleased = ALL_RIVAL_MODELS.filter((m) => m.released !== NEVER_DATE && D(m.released) <= s.day).map((m) => m.id);
  s.models = [model('p1', Math.round(rivalFrontierElo(s) + lead))];
  s.compute.alloc.safety = opts.safety ?? 0;
  eraState(s).redFlags = opts.flags ?? 0;
  return s;
}

describe('развилка 2027 года: когда приходит записка', () => {
  it('сильная модель и мало безопасности летом 2027 года - записка, газета и письмо с выбором', () => {
    const s = game('2027-06-30', 5);
    expect(forkBlockReason(s)).toBeNull();
    forkMonth(s);
    expect(s.era?.fork).toMatchObject({ modelId: 'p1', modelName: 'Мозг-p1', choice: null });
    expect(pendingChoice(s)?.eventId).toBe(FORK_EVENT);
    expect(findEvent(FORK_EVENT)?.choices).toHaveLength(2);
    // Второй раз записка не приходит
    const mails = s.mail.length;
    forkMonth(s);
    expect(s.mail.length).toBe(mails);
  });

  it('красные флаги дают записку и при доле «Безопасность» от нормы', () => {
    expect(forkBlockReason(game('2027-07-31', 0, { safety: SAFETY_OK, flags: 3 }))).toBeNull();
    expect(forkBlockReason(game('2027-07-31', 0, { safety: SAFETY_OK, flags: 2 }))).toBe('безопасностью заняты достаточно');
  });

  it('нет записки: партия до 2024 года, не то время, модель позади переднего края', () => {
    expect(forkBlockReason(game('2024-06-30', 5, { endYear: 2024 }))).toBe('партия до 2024 года');
    expect(forkBlockReason(game('2027-04-30', 5))).toBe('не время');
    expect(forkBlockReason(game('2027-11-30', 5))).toBe('не время');
    expect(forkBlockReason(game('2027-06-30', -FORK_ELO_MARGIN - 5))).toBe('модель не на переднем крае');
    const s = game('2027-06-30', -FORK_ELO_MARGIN - 5);
    forkMonth(s);
    expect(s.era?.fork).toBeUndefined();
  });
});

describe('развилка 2027 года: выбор', () => {
  it('«Гонка»: модель сильнее, флаги копятся, репутация ниже', () => {
    const s = game('2027-06-30', 5);
    forkMonth(s);
    const elo = s.models[0].arenaElo;
    const rep = s.reputation;
    applyChoice(s, pendingChoice(s)!.id, 0);
    expect(s.era?.fork?.choice).toBe('race');
    expect(s.models[0].arenaElo).toBe(elo + RACE_ELO);
    expect(redFlags(s)).toBe(2);
    expect(s.reputation).toBeLessThan(rep);
  });

  it('«Замедление»: откат модели, флаги сброшены, исследования дороже, репутация выше', () => {
    const s = game('2027-06-30', 5, { flags: 5 });
    forkMonth(s);
    const elo = s.models[0].arenaElo;
    const rep = s.reputation;
    applyChoice(s, pendingChoice(s)!.id, 1);
    expect(s.era?.fork?.choice).toBe('slowdown');
    expect(s.models[0].arenaElo).toBe(elo - SLOW_ELO);
    expect(redFlags(s)).toBe(0);
    expect(modValue(s, 'researchCost').mult).toBeGreaterThan(1);
    expect(s.reputation).toBeGreaterThan(rep);
  });

  it('записка и выбор сохраняются и загружаются', () => {
    const s = game('2027-06-30', 5);
    forkMonth(s);
    applyFork(s, 'slowdown');
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.era?.fork?.choice).toBe('slowdown');
  });
});

describe('концовки эпохи', () => {
  it('без развилки - обычная концовка без эпилога', () => {
    const s = game('2027-12-31', 5);
    expect(eraEnding(s)).toBeNull();
    expect(eraEpilogue(s, 1)).toBeNull();
  });

  it('«Гонка» без защиты от SL4 или с красными флагами - катастрофа; с защитой и без флагов - обычная «Гонка»', () => {
    const s = game('2027-06-30', 5);
    forkMonth(s);
    applyFork(s, 'race');
    expect(eraEnding(s)).toBe('race-catastrophe'); // SL2 и два флага
    eraState(s).redFlags = 0;
    expect(eraEnding(s)).toBe('race-catastrophe'); // защита SL2
    eraState(s).sl = 4;
    expect(eraEnding(s)).toBe('race');
    eraState(s).redFlags = 3;
    expect(eraEnding(s)).toBe('race-catastrophe');
  });

  it('не ответили на письмо - считается «Гонка»; «Замедление» - своя концовка при любом месте', () => {
    const s = game('2027-06-30', 5);
    forkMonth(s);
    expect(eraEnding(s)).toBe('race-catastrophe');
    applyFork(s, 'slowdown');
    expect(eraEnding(s)).toBe('slowdown');
    eraState(s).redFlags = 9;
    expect(eraEnding(s)).toBe('slowdown');
  });

  it('эпилоги разные по концовке и месту, короткие, без длинных тире и цифр', () => {
    const texts = new Set<string>();
    for (const choice of ['race', 'slowdown'] as const) {
      for (const sl of [2, 5]) {
        for (const rank of [1, 3]) {
          const s = game('2027-06-30', 5);
          forkMonth(s);
          applyFork(s, choice);
          eraState(s).redFlags = 0;
          eraState(s).sl = sl;
          const e = eraEpilogue(s, rank)!;
          expect(e.text.length).toBeLessThanOrEqual(420);
          expect(`${e.title} ${e.text}`).not.toMatch(/[–—]/);
          expect(e.text.replace(/«[^»]*»/g, '')).not.toMatch(/\d/);
          expect(e.tone).toBe(e.ending === 'race-catastrophe' ? 'bad' : 'plain');
          texts.add(e.text);
        }
      }
    }
    expect(texts.size).toBeGreaterThanOrEqual(5);
  });
});

describe('цвет последствий в письме развилки', () => {
  it('красные флаги: больше - красным, меньше и сброс - зелёным', () => {
    expect(hintTone('+2 красных флага')).toBe('bad');
    expect(hintTone('-3 красных флага')).toBe('good');
    expect(hintTone('красные флаги сброшены')).toBe('good');
    expect(hintTone('+12 Эло модели «Мозг»')).toBe('good');
    expect(hintTone('-4 репутации')).toBe('bad');
  });
});
