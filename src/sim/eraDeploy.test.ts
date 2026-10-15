// Эпоха 2025-2027, второй срез: модель внутри или на рынке, дистилляция, mini-версия, защита весов и кражи.

import { describe, expect, it } from 'vitest';
import { findEvent } from '../data/events';
import { STOLEN_MODELS } from '../data/eraStolenModels';
import { newGame, releaseModel } from './actions';
import { agentsCap, agentsMultiplier, eraDay, eraMonth, INTERNAL_AGENTS_BOOST } from './era';
import { STOLEN_ELO_LOSS } from './eraBoost';
import {
  currentLearners,
  deployPreview,
  distillGain,
  distillMonth,
  DISTILL_MARGIN,
  DISTILL_MAX_MONTH,
  DISTILL_MODEL_MAX,
  miniError,
  miniEstimate,
  startMini,
} from './deploy';
import { applyChoice, pendingChoice } from './events';
import { overheadPerDay } from './finance';
import { servingTokensPerH100eDay } from './market';
import { rpPerDay } from './research';
import { findRivalDef } from './rivals';
import { rivalEloIn } from './rivalry';
import { deserialize, serialize } from './save';
import {
  securityLevelError,
  securityMonth,
  setSecurityLevel,
  THEFT_ATTEMPT_MAX,
  THEFT_DEPLOY_DAYS,
  THEFT_EVENT,
  THEFT_EVENT_MAX,
  THEFT_GROWTH_MAX,
  THEFT_GROWTH_MONTH,
  theftAttemptChance,
  theftChance,
  theftQuietReason,
  theftSuccessChance,
} from './security';
import { securityDef, securityLevel, SECURITY_LEVELS } from './securityLevels';
import { dateToDay, END_DAY_2027 } from './time';
import { arenaElo, capsFromPlan, progressDay } from './training';
import type { GameState, PlayerModel, TrainingPlan } from './types';

const ERA_DAY = dateToDay('2025-06-02');

function eraGame(day = ERA_DAY): GameState {
  const s = newGame('Тест', 11, 'normal', 2027);
  s.day = day;
  s.compute.rented.h100 = 20_000;
  s.cash = 50e9;
  s.research.done.push('attention', 'scaling', 'rlhf', 'distill', 'agents');
  s.compute.alloc = { training: 0.4, contracts: 0, experiments: 0.3, api: 0.1, subs: 0, agents: 0.2 };
  return s;
}

function plan(over: Partial<TrainingPlan> = {}): TrainingPlan {
  return {
    name: 'Модель',
    paramsB: 500,
    tokensB: 20000,
    mix: { language: 0.5, code: 0.3, reasoning: 0.2 },
    benchShare: 0,
    benchTargets: [],
    rlhf: true,
    context: 128000,
    tier: 'flagship',
    ...over,
  };
}

/** Модель игрока с Эло около elo: способности подобраны так, что arenaElo(caps) = elo. */
function addModel(s: GameState, elo: number, released: boolean, name = `Модель-${s.models.length + 1}`): PlayerModel {
  const p = plan({ name });
  const caps = capsFromPlan(p, 10, 'transformer');
  const base = arenaElo(caps, true, 10);
  const shift = (elo - base) / 5; // ELO_PER_CAP
  for (const d of ['language', 'code', 'reasoning'] as const) caps[d] += shift;
  const m: PlayerModel = {
    id: `p${s.nextModelNum++}`,
    name,
    plan: p,
    arch: 'transformer',
    algoLevel: 10,
    techs: [],
    trainedDay: s.day - 10,
    releasedDay: null,
    caps,
    overfit: {},
    rlhf: true,
    arenaElo: arenaElo(caps, true, 10),
    price: 0,
    onApi: false,
    exposed: false,
    earned: 0,
    onSubs: false,
    subsPrice: 20,
    review: 'none',
    reviewEndDay: null,
    earnedSubs: 0,
  };
  s.models.push(m);
  if (released) {
    m.releasedDay = s.day - 5;
    m.onApi = true;
    m.price = 2;
  }
  return m;
}

/** Выпустить свежую модель соперника с заданным Эло (через прибавку эпохи, чтобы не трогать каталог). */
function freshRival(s: GameState, id: string, elo: number): void {
  const def = findRivalDef(id)!;
  s.rivalry.extra[id] = s.day - 30;
  if (!s.rivalsReleased.includes(id)) s.rivalsReleased.push(id);
  s.era = s.era ?? { rng: 1, redFlags: 0, incidents: 0, govApproved: false, permits: {} };
  s.era.distill = { ...(s.era.distill ?? {}), [id]: 0 };
  s.rivalry.overrides[id] = { eloAdd: elo - def.arenaElo };
}

describe('модель внутри или на рынке', () => {
  it('невыпущенная модель даёт агентам предел в 1,4 раза выше, прогноз совпадает с выпуском', () => {
    const s = eraGame();
    const m = addModel(s, 1400, false);
    const inside = agentsMultiplier(s);
    const predicted = agentsMultiplier(s, m.id);
    expect(inside).toBeGreaterThan(predicted);
    expect(releaseModel(s, m.id, 2).ok).toBe(true);
    expect(agentsMultiplier(s)).toBeCloseTo(predicted, 9);
    // Предел внутри - ровно в INTERNAL_AGENTS_BOOST раз выше.
    const s2 = eraGame();
    s2.compute.rented.h100 = 10_000_000; // мощности агентов с избытком: множитель у предела
    addModel(s2, 1400, false);
    expect(agentsMultiplier(s2)).toBeCloseTo(agentsCap(1400) * INTERNAL_AGENTS_BOOST, 3);
  });

  it('прогноз выпуска: агенты медленнее, шумиха не меньше нуля, соперники ниже модели начнут учиться', () => {
    const s = eraGame();
    const m = addModel(s, 1500, false);
    freshRival(s, 'deepseak-r1', 1362);
    const p = deployPreview(s, m);
    expect(p.agentsOnThis).toBe(true);
    expect(p.agentsAfter).toBeLessThan(p.agentsNow);
    expect(p.hype).toBeGreaterThanOrEqual(0);
    const row = p.distill.find((r) => r.name === 'DeepSeak-R1');
    expect(row).toBeDefined();
    expect(row!.gain).toBe(distillGain(1362, m.arenaElo));
    expect(row!.ceiling).toBeCloseTo(Math.min(m.arenaElo - DISTILL_MARGIN, 1362 + DISTILL_MODEL_MAX), 9);
  });
});

describe('дистилляция', () => {
  it('прибавка - доля разрыва, не больше 25 Эло в месяц и 60 за всё время, ученик слабее учителя', () => {
    expect(distillGain(1400, 1500)).toBe(16); // (1500 - 20 - 1400) × 0,2
    expect(distillGain(1300, 1500)).toBe(DISTILL_MAX_MONTH);
    expect(distillGain(1479, 1500)).toBe(1);
    expect(distillGain(1480, 1500)).toBe(0);
    expect(distillGain(1300, 1500, 50)).toBe(10);
    expect(distillGain(1300, 1500, 60)).toBe(0);
  });

  it('учатся только на модели в продаже, одно письмо на модель, в последние 90 дней - тишина', () => {
    const s = eraGame();
    freshRival(s, 'deepseak-r1', 1400);
    const inside = addModel(s, 1500, false);
    distillMonth(s);
    expect(s.era!.distill!['deepseak-r1']).toBe(0); // модель внутри - соперники её не видят
    expect(releaseModel(s, inside.id, 2).ok).toBe(true);
    const mails = s.mail.length;
    distillMonth(s);
    expect(s.era!.distill!['deepseak-r1']).toBe(16);
    expect(s.mail.length).toBe(mails + 1);
    expect(s.mail[s.mail.length - 1].title).toBe(`Соперники учатся на «${inside.name}»`);
    expect(rivalEloIn(s, findRivalDef('deepseak-r1')!)).toBe(1416);
    distillMonth(s);
    expect(s.mail.length).toBe(mails + 1); // второго письма нет
    for (let i = 0; i < 10; i++) distillMonth(s);
    const total = s.era!.distill!['deepseak-r1'];
    expect(total).toBeLessThanOrEqual(DISTILL_MODEL_MAX);
    expect(1400 + total).toBeLessThanOrEqual(1500 - DISTILL_MARGIN);
    // Конец партии: соперники не усиливаются.
    const late = eraGame(END_DAY_2027 - 60);
    freshRival(late, 'deepseak-r2', 1400);
    addModel(late, 1600, true);
    distillMonth(late);
    expect(late.era!.distill!['deepseak-r2']).toBe(0);
  });

  it('в партии до 2024 года дистилляции нет', () => {
    const s = newGame('Тест', 3);
    s.day = dateToDay('2024-06-01');
    addModel(s, 1500, true);
    eraMonth(s);
    expect(s.era?.distill).toBeUndefined();
  });
});

describe('mini-версия', () => {
  it('нужна «Дистилляция», одна mini на модель, не больше двух проектов', () => {
    const s = eraGame();
    const m = addModel(s, 1500, false);
    s.research.done = s.research.done.filter((t) => t !== 'distill');
    expect(miniError(s, m)).toBe('Нужно исследование «Дистилляция».');
    s.research.done.push('distill');
    expect(miniError(s, m)).toBeNull();
    expect(startMini(s, m.id).ok).toBe(true);
    expect(miniError(s, m)).toBe('Mini-версия этой модели уже обучается.');
    const early = newGame('Тест', 2, 'normal', 2027);
    early.day = dateToDay('2024-12-01');
    const em = addModel(early, 1300, false);
    expect(miniError(early, em)).toBe('Mini-версии пока недоступны.');
  });

  it('mini: в 10 раз меньше, обслуживание в 10 раз дешевле, Эло ниже на 60, без разметчиков и срыва', () => {
    const s = eraGame();
    const m = addModel(s, 1500, false);
    const cash = s.cash;
    const est = miniEstimate(s, m);
    expect(est.elo).toBeCloseTo(m.arenaElo - 60, 9);
    expect(est.days).not.toBeNull();
    expect(startMini(s, m.id).ok).toBe(true);
    expect(s.cash).toBe(cash);
    const run = s.trainings[0];
    expect(run.miniOf).toBe(m.id);
    expect(run.failAtFraction).toBeNull();
    expect(run.plan.paramsB).toBeCloseTo(m.plan.paramsB / 10, 9);
    for (let i = 0; i < 2000 && s.trainings.length > 0; i++) progressDay(s);
    const mini = s.models.find((x) => x.miniOf === m.id)!;
    expect(mini.name).toBe(`${m.name}-mini`);
    expect(mini.arenaElo).toBeCloseTo(m.arenaElo - 60, 6);
    expect(mini.rlhf).toBe(true);
    expect(mini.plan.rlhf).toBe(true);
    expect(servingTokensPerH100eDay(mini.plan.paramsB) / servingTokensPerH100eDay(m.plan.paramsB)).toBeCloseTo(10, 6);
    expect(miniError(s, m)).toBe('Mini-версия этой модели уже есть.');
    expect(miniError(s, mini)).toBe('Это уже mini-версия.');
    // Выпуск mini не раскрывает учителя: агенты сохраняют предел невыпущенной модели.
    const before = agentsMultiplier(s);
    expect(releaseModel(s, mini.id, 1).ok).toBe(true);
    expect(agentsMultiplier(s)).toBeCloseTo(before, 9);
  });
});

describe('защита весов', () => {
  it('уровни: расходы в «Зарплатах и офисе», исследования медленнее, ошибки выбора', () => {
    const s = eraGame();
    addModel(s, 1300, false);
    const overhead = overheadPerDay(s);
    const rp = rpPerDay(s);
    expect(setSecurityLevel(s, 4).ok).toBe(true);
    expect(securityLevel(s)).toBe(4);
    expect(overheadPerDay(s) - overhead).toBeCloseTo(securityDef(4).monthly / 30, 6);
    expect(rpPerDay(s) / rp).toBeCloseTo(1 - securityDef(4).slowdown, 9);
    expect(securityLevelError(s, 4)).toBe('Этот уровень уже выбран.');
    expect(securityLevelError(s, 6)).toBe('Нет такого уровня защиты.');
    const early = newGame('Тест', 1, 'normal', 2027);
    expect(setSecurityLevel(early, 3).ok).toBe(false);
    // Успех попытки падает с уровнем.
    const succ = SECURITY_LEVELS.map((d) => d.success);
    for (let i = 1; i < succ.length; i++) expect(succ[i]).toBeLessThan(succ[i - 1]);
  });

  it('шанс попытки растёт с отрывом от DeepCent и агентами, до объединения Китая вдвое ниже, в конце партии - ноль', () => {
    const s = eraGame();
    freshRival(s, 'deepseak-r1', 1400);
    addModel(s, 1410, false);
    expect(theftAttemptChance(s)).toBe(0);
    expect(theftQuietReason(s)).toBe('Ваша модель обгоняет DeepCent меньше чем на 20 Эло: красть нечего');
    addModel(s, 1500, false);
    const a1 = theftAttemptChance(s);
    expect(a1).toBeGreaterThan(0);
    addModel(s, 1600, false);
    const a2 = theftAttemptChance(s);
    expect(a2).toBeGreaterThan(a1);
    s.firedEvents.push('era-china-cdz');
    expect(theftAttemptChance(s)).toBeCloseTo(Math.min(THEFT_ATTEMPT_MAX, a2 * 2), 9);
    expect(theftChance(s, 5)).toBeCloseTo(theftAttemptChance(s) * theftSuccessChance(s, 5), 12);
    s.day = END_DAY_2027 - 100;
    expect(theftAttemptChance(s)).toBe(0);
  });

  it('кража: письмо, через 30 дней DeepCent выпускает версию на 10 Эло слабее, потом она растёт; основной поток не сдвигается', () => {
    const s = eraGame();
    s.firedEvents.push('era-china-cdz');
    freshRival(s, 'deepseak-r1', 1300);
    const m = addModel(s, 1600, false);
    s.era!.rng = 12345;
    const rng = s.rng;
    let months = 0;
    while (!(s.era!.stolen?.length) && months < 200) {
      securityMonth(s);
      months++;
    }
    expect(s.era!.stolen?.length).toBe(1);
    expect(s.rng).toBe(rng);
    const st = s.era!.stolen![0];
    expect(st.modelId).toBe(m.id);
    expect(st.id).toBe(STOLEN_MODELS[0].id);
    const choice = pendingChoice(s);
    expect(choice?.eventId).toBe(THEFT_EVENT);
    expect(choice?.title).toBe(`Веса «${m.name}» украдены`);
    expect(s.era!.attempts!.at(-1)!.stolen).toBe(true);
    // Пока письмо ждёт ответа, новых попыток нет.
    const attempts = s.era!.attempts!.length;
    securityMonth(s);
    expect(s.era!.attempts!.length).toBe(attempts);
    expect(applyChoice(s, choice!.id, 2).ok).toBe(true);
    // Через 30 дней - выпуск.
    const def = findRivalDef(st.id)!;
    for (let d = 0; d < THEFT_DEPLOY_DAYS; d++) {
      s.day += 1;
      eraDay(s);
    }
    expect(s.rivalsReleased).toContain(st.id);
    expect(rivalEloIn(s, def)).toBeCloseTo(m.arenaElo - STOLEN_ELO_LOSS, 9);
    expect(s.mail.some((x) => x.title === `DeepCent выпустила ${def.gameName}`)).toBe(true);
    for (let i = 0; i < 10; i++) securityMonth(s);
    expect(s.era!.stolen![0].growth).toBe(THEFT_GROWTH_MAX);
    expect(THEFT_GROWTH_MAX % THEFT_GROWTH_MONTH).toBe(0);
    expect(rivalEloIn(s, def)).toBeCloseTo(m.arenaElo - STOLEN_ELO_LOSS + THEFT_GROWTH_MAX, 9);
  });

  it('письмо о краже: «Поднять защиту» - уровень выше; «Сообщить государству» - помощь и задержка DeepCent; на SL5 поднимать некуда', () => {
    const s = eraGame();
    s.firedEvents.push('era-china-cdz');
    freshRival(s, 'deepseak-r1', 1300);
    addModel(s, 1600, false);
    s.era!.rng = 777;
    for (let i = 0; i < 200 && !(s.era!.stolen?.length); i++) securityMonth(s);
    const mail = pendingChoice(s)!;
    expect(mail.choices!.map((c) => c.label)).toEqual(['Поднять защиту', 'Сообщить государству', 'Не разглашать']);
    expect(mail.choices![0].hint).toBe('защита SL3, -$5 млн в месяц, -3 % к скорости исследований');
    const twin = structuredClone(s);
    expect(applyChoice(s, mail.id, 0).ok).toBe(true);
    expect(securityLevel(s)).toBe(3);
    const deploy = twin.era!.stolen![0].deployDay;
    const rep = twin.reputation;
    expect(applyChoice(twin, mail.id, 1).ok).toBe(true);
    expect(twin.reputation).toBe(Math.min(100, rep + 3));
    expect(securityLevel(twin)).toBe(3); // SL2 + помощь государства
    expect(twin.era!.stolen![0].deployDay).toBe(deploy + 20);
    expect(findEvent(THEFT_EVENT_MAX)!.choices!.map((c) => c.label)).toEqual(['Сообщить государству', 'Не разглашать']);
  });

  it('отражённая попытка - письмо с уровнем защиты, кражи нет', () => {
    const s = eraGame();
    s.firedEvents.push('era-china-cdz');
    freshRival(s, 'deepseak-r1', 1300);
    addModel(s, 1600, false);
    setSecurityLevel(s, 5);
    s.era!.rng = 4242;
    for (let i = 0; i < 300 && !(s.era!.attempts?.some((a) => !a.stolen)); i++) securityMonth(s);
    const repelled = s.mail.find((x) => x.title === 'Попытка кражи весов отражена');
    expect(repelled?.reward).toBeUndefined(); // золото - только награды (ANTI_SLOP.md)
    expect(repelled?.body).toContain('SL5');
  });
});

describe('сохранения эпохи', () => {
  it('уровень защиты, кражи, попытки, дистилляция и mini сохраняются и загружаются', () => {
    const s = eraGame();
    const m = addModel(s, 1500, false);
    startMini(s, m.id);
    s.era!.sl = 4;
    s.era!.guardUntil = s.day + 100;
    s.era!.stolen = [{ id: STOLEN_MODELS[0].id, modelId: m.id, modelName: m.name, elo: 1500, day: s.day, deployDay: s.day + 30, growth: 8 }];
    s.era!.attempts = [{ day: s.day, stolen: true, modelName: m.name, level: 4 }];
    s.era!.distill = { 'deepseak-r1': 12 };
    s.era!.distillMailed = [m.id];
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) expect(serialize(r.state)).toBe(serialize(s));
  });
});

describe('кража одной модели', () => {
  it('пока DeepCent готовит версию украденной модели, ту же модель второй раз не крадут', () => {
    const s = eraGame();
    s.firedEvents.push('era-china-cdz');
    freshRival(s, 'deepseak-r1', 1300);
    addModel(s, 1600, false);
    s.era!.rng = 99;
    for (let i = 0; i < 200 && !(s.era!.stolen?.length); i++) securityMonth(s);
    expect(s.era!.stolen?.length).toBe(1);
    expect(theftAttemptChance(s)).toBe(0); // отрыв от готовящейся версии меньше 20 Эло
    expect(theftQuietReason(s)).toBe('Ваша модель обгоняет DeepCent меньше чем на 20 Эло: красть нечего');
  });
});

describe('новость января 2027 года', () => {
  it('OpenBrain держит модель внутри: одно письмо в партии до 2027 года, в партии до 2024 года - нет', () => {
    const s = eraGame(dateToDay('2027-01-11'));
    eraDay(s);
    eraDay(s);
    expect(s.mail.filter((m) => m.title === 'OpenBrain не выпускает новую модель').length).toBe(1);
    const old = newGame('Тест', 1);
    old.day = dateToDay('2027-01-11');
    eraDay(old);
    expect(old.mail.some((m) => m.title === 'OpenBrain не выпускает новую модель')).toBe(false);
  });
});

describe('кто учится сейчас', () => {
  it('только свежие модели ниже открытой модели игрока, с прибавкой следующего месяца', () => {
    const s = eraGame();
    freshRival(s, 'deepseak-r1', 1400);
    const m = addModel(s, 1500, false);
    expect(currentLearners(s)).toEqual([]);
    expect(releaseModel(s, m.id, 2).ok).toBe(true);
    const rows = currentLearners(s);
    expect(rows.find((r) => r.name === 'DeepSeak-R1')?.gain).toBe(distillGain(1400, m.arenaElo));
  });
});
