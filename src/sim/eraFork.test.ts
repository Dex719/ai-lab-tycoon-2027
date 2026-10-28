// Развилка 2027 года: записка о модели, выбор «Гонка» или «Замедление», концовка и текст эпилога. В партии до 2024 года
// развилки нет, в партии до 2027 года она бывает один раз, а бот её не получает.
import { describe, expect, it } from 'vitest';
import { runBot } from './bots';
import { modValue, applyChoice } from './events';
import { changeRedFlags, eraState, redFlags } from './era';
import { applyFork, eraEnding, forkBlockReason, forkMonth, FORK_EVENT, SLOW_RESEARCH_MULT } from './eraFork';
import { rivalFrontierElo } from './leaderboard';
import { createInitialState } from './state';
import { eraEpilogue } from '../ui/eraEnding';
import type { GameState, PlayerModel } from './types';
import { dateToDay } from './time';

const BAD_DASH = /[—–−]/;

function makeModel(over: Partial<PlayerModel> = {}): PlayerModel {
  return {
    id: 'p1',
    name: 'Модель-1',
    plan: {
      name: 'Модель-1', paramsB: 1, tokensB: 20, mix: { language: 1, code: 0, reasoning: 0 },
      benchShare: 0, benchTargets: [], rlhf: false, context: 512, tier: 'light',
    },
    arch: 'transformer',
    algoLevel: 0,
    trainedDay: 0,
    releasedDay: 0,
    caps: { language: 50, code: 50, reasoning: 50 },
    overfit: {},
    rlhf: false,
    arenaElo: 1000,
    price: 10,
    onApi: true,
    exposed: false,
    earned: 0, onSubs: false, subsPrice: 20, review: 'none', reviewEndDay: null, earnedSubs: 0,
    ...over,
  };
}

/** Партия до 2027 года на 1 июня 2027 года: одна модель на переднем крае, безопасности нет, четыре флага. */
function fork2027(): GameState {
  const s = createInitialState('Тест', 7, 'normal', 2027);
  s.day = dateToDay('2027-06-01');
  s.models.push(makeModel({ arenaElo: rivalFrontierElo(s) }));
  s.compute.alloc.safety = 0;
  eraState(s).redFlags = 4;
  return s;
}

const forkMails = (s: GameState) => s.mail.filter((m) => m.eventId === FORK_EVENT);

describe('развилка 2027 года: записка и условия', () => {
  it('модель на переднем крае, безопасность 0 и четыре флага: записка и письмо с выбором', () => {
    const s = fork2027();
    forkMonth(s);
    expect(s.era?.fork).toMatchObject({ day: dateToDay('2027-06-01'), modelId: 'p1', modelName: 'Модель-1', choice: null });
    expect(s.mail.some((m) => m.eventId === FORK_EVENT && m.choices !== undefined)).toBe(true);
    const mail = forkMails(s)[0];
    expect(mail.title).toBe('Служебная записка о модели «Модель-1»');
    expect(mail.defaultChoice).toBe(0);
    expect(mail.choices?.map((c) => c.label)).toEqual(['Продолжить гонку', 'Замедлиться и проверить']);
  });

  it('развилка не повторяется: второй месяц и уже отвеченная записка ничего не добавляют', () => {
    const s = fork2027();
    forkMonth(s);
    expect(forkMails(s)).toHaveLength(1);
    forkMonth(s);
    expect(forkMails(s)).toHaveLength(1);
    applyChoice(s, forkMails(s)[0].id, 0);
    forkMonth(s);
    expect(forkMails(s)).toHaveLength(1);
    expect(forkBlockReason(s)).toBe('развилка уже была');
  });

  it('безопасность 5 % и флаги меньше трёх - развилки нет; флаги от трёх - есть', () => {
    const s = fork2027();
    s.compute.alloc.safety = 0.05;
    eraState(s).redFlags = 2;
    expect(forkBlockReason(s)).toBe('безопасностью заняты достаточно');
    eraState(s).redFlags = 3;
    expect(forkBlockReason(s)).toBeNull();
  });

  it('модель далеко от переднего края (больше 25 Эло позади) - развилки нет', () => {
    const s = fork2027();
    s.rivalsReleased.push('deepseak-r1');
    s.models[0].arenaElo = 0;
    expect(forkBlockReason(s)).toBe('модель не на переднем крае');
  });

  it('вне мая-октября 2027 года развилки нет', () => {
    const s = fork2027();
    s.day = dateToDay('2027-04-30');
    expect(forkBlockReason(s)).toBe('не время');
    s.day = dateToDay('2027-11-01');
    expect(forkBlockReason(s)).toBe('не время');
  });

  it('партия до 2024 года: forkMonth ничего не делает, причина - партия до 2024 года', () => {
    const s = createInitialState('Тест', 7, 'normal', 2024);
    s.day = dateToDay('2027-06-01');
    s.models.push(makeModel({ arenaElo: 5000 }));
    s.compute.alloc.safety = 0;
    expect(forkBlockReason(s)).toBe('партия до 2024 года');
    forkMonth(s);
    expect(s.era).toBeUndefined();
    expect(s.mail.some((m) => m.eventId === FORK_EVENT)).toBe(false);
  });
});

describe('выбор в развилке', () => {
  it('«Гонка»: +12 Эло, +2 флага, -4 репутации', () => {
    const s = fork2027();
    forkMonth(s);
    s.reputation = 50;
    s.models[0].arenaElo = 1400;
    eraState(s).redFlags = 0;
    applyFork(s, 'race');
    expect(s.models[0].arenaElo).toBe(1412);
    expect(redFlags(s)).toBe(2);
    expect(s.reputation).toBe(46);
    expect(s.era?.fork?.choice).toBe('race');
  });

  it('«Гонка» без защиты весов от SL4 - катастрофа; с SL4 и сброшенными флагами - обычная «Гонка»', () => {
    const s = fork2027();
    forkMonth(s);
    applyFork(s, 'race');
    expect(eraEnding(s)).toBe('race-catastrophe');
    eraState(s).sl = 4;
    eraState(s).redFlags = 0;
    expect(eraEnding(s)).toBe('race');
  });

  it('«Гонка» с тремя и больше флагами - катастрофа даже на SL5', () => {
    const s = fork2027();
    forkMonth(s);
    eraState(s).sl = 5;
    eraState(s).redFlags = 0;
    changeRedFlags(s, 3);
    applyFork(s, 'race');
    expect(redFlags(s)).toBe(5);
    expect(eraEnding(s)).toBe('race-catastrophe');
  });

  it('«Замедление»: -25 Эло, флаги 0, исследования дороже на 30 %, концовка «Замедление»', () => {
    const s = fork2027();
    forkMonth(s);
    s.models[0].arenaElo = 1400;
    changeRedFlags(s, 3);
    applyFork(s, 'slowdown');
    expect(s.models[0].arenaElo).toBe(1375);
    expect(redFlags(s)).toBe(0);
    expect(modValue(s, 'researchCost').mult).toBeCloseTo(SLOW_RESEARCH_MULT, 9);
    expect(eraEnding(s)).toBe('slowdown');
  });

  it('без выбора концовка - «Гонка» по умолчанию (защита SL4, флаги сброшены); без развилки концовки нет', () => {
    const s = fork2027();
    expect(eraEnding(s)).toBeNull();
    forkMonth(s);
    eraState(s).sl = 4;
    eraState(s).redFlags = 0;
    expect(eraEnding(s)).toBe('race');
  });
});

describe('тексты концовок', () => {
  it('ни одного длинного тире и минуса-знака в трёх концовках, со званием первого места и без него', () => {
    for (const rank of [1, 2, null]) {
      for (const setup of ['race-catastrophe', 'race', 'slowdown'] as const) {
        const s = fork2027();
        forkMonth(s);
        s.era!.stolen = [];
        if (setup === 'race-catastrophe') applyFork(s, 'race');
        if (setup === 'race') {
          eraState(s).sl = 4;
          applyFork(s, 'race');
          eraState(s).redFlags = 0;
        }
        if (setup === 'slowdown') applyFork(s, 'slowdown');
        const e = eraEpilogue(s, rank);
        expect(e?.ending, `${setup} ${rank}`).toBe(setup);
        expect(e!.title, setup).not.toMatch(BAD_DASH);
        expect(e!.text, setup).not.toMatch(BAD_DASH);
      }
    }
  });

  it('без развилки эпилога нет; катастрофа помечена как bad, остальные - plain', () => {
    const s = fork2027();
    expect(eraEpilogue(s, 1)).toBeNull();
    forkMonth(s);
    applyFork(s, 'race');
    expect(eraEpilogue(s, 1)?.tone).toBe('bad');
    eraState(s).sl = 4;
    eraState(s).redFlags = 0;
    expect(eraEpilogue(s, 1)?.tone).toBe('plain');
  });
});

describe('бот не получает развилку', () => {
  it('партия до 2027 года с ботом: развилки нет или она есть, но партия доходит до конца', () => {
    const { state: s } = runBot('reasonable', 11, 4200, 'normal', { endYear: 2027 });
    expect(s.outcome).not.toBeNull();
    expect(s.era?.fork).toBeUndefined();
  }, 300_000);
});
