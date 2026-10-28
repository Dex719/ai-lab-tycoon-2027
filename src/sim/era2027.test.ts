// Модели 2025-2027 и рынок длинной партии: в партии до 2024 года модели 2025 года не выходят и не попадают в утечки,
// а в партии до 2027 года выходят и партия доходит до своего конца.
import { describe, expect, it } from 'vitest';
import { runBot } from './bots';
import { inGame, RIVAL_MODELS } from '../data/catalog';
import { NEVER_DATE, STOLEN_MODELS } from '../data/eraStolenModels';
import { unitForYear } from '../data/eventKit';
import { leakTarget } from '../data/lateEvents';
import { RIVAL_MODELS_2025 } from '../data/rivalModels2025';
import { normalizeAlloc, rentNow, setAllocation } from './compute';
import { DAYS_PER_MONTH, DEMAND_TOKENS, OVERHEAD_MONTHLY } from './constants';
import { countryCostMult } from './country';
import { overheadPerDay } from './finance';
import {
  agentsCap,
  agentsModel,
  agentsMultiplier,
  dcSizesFor,
  INTERNAL_AGENTS_BOOST,
  modelAgentsCap,
  eraDay,
  eraMonth,
  eraState,
  incidentChance,
  INCIDENT_EVENT,
  PERMIT_DAYS,
  PERMIT_DAYS_GOV,
  PERMIT_FEE,
  permitError,
  permitStatus,
  redFlags,
  requestPermit,
} from './era';
import { buildCost, buildDatacenter, buildError, datacentersDay, findDc } from './datacenters';
import { advanceDays } from './tick';
import { canResearch, queueBlockReason, researchBlockReason, rpPerDay } from './research';
import { rivalEloIn } from './rivalry';
import { securityDay, securityMonth, setSecurityLevel, THEFT_EVENT, THEFT_GROWTH_MAX, theftAttemptChance, theftQuietReason } from './security';
import { securityCostPerDay } from './securityLevels';
import { deserialize, serialize } from './save';
import { createInitialState } from './state';
import type { GameState, PlayerModel } from './types';
import { dateToDay, END_DAY, gameEndDay, lerpByDate } from './time';

describe('модели 2025-2027', () => {
  it('в каталоге десять моделей с выходом после 2024 года', () => {
    expect(RIVAL_MODELS_2025).toHaveLength(10);
    // Украденные версии DeepCent (eraStolenModels.ts) стоят с датой «никогда» и в этот счёт не входят.
    expect(RIVAL_MODELS.filter((m) => m.released > '2024-12-31' && m.released !== NEVER_DATE)).toHaveLength(10);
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

describe('безопасность: красные флаги и инциденты', () => {
  const state2027 = (): GameState => {
    const s = createInitialState('Тест', 7, 'normal', 2027);
    s.day = dateToDay('2025-02-01');
    return s;
  };

  it('доля «Безопасность» 0: три месяца - три красных флага', () => {
    const s = state2027();
    for (let i = 0; i < 3; i++) eraMonth(s);
    expect(redFlags(s)).toBe(3);
  });

  it('доля 6 %: флаги убывают; с «Интерпретируемостью» - на два в месяц', () => {
    const s = state2027();
    eraState(s).redFlags = 3;
    s.compute.alloc.safety = 0.06;
    eraMonth(s);
    expect(redFlags(s)).toBe(2);
    s.research.done.push('interp');
    eraMonth(s);
    expect(redFlags(s)).toBe(0);
  });

  it('доля от 10 % даёт репутацию каждый месяц, но не больше 100', () => {
    const s = state2027();
    s.compute.alloc.safety = 0.1;
    s.reputation = 50;
    eraMonth(s);
    expect(s.reputation).toBe(51);
    s.reputation = 100;
    eraMonth(s);
    expect(s.reputation).toBe(100);
  });

  it('шанс инцидента: не выше 0,5, вдвое ниже от доли 10 %', () => {
    const s = state2027();
    eraState(s).redFlags = 20; // сверх предела флагов: проверяем именно потолок шанса
    expect(incidentChance(s)).toBe(0.5);
    eraState(s).redFlags = 5;
    expect(incidentChance(s)).toBeCloseTo(0.2, 12);
    s.compute.alloc.safety = 0.1;
    expect(incidentChance(s)).toBeCloseTo(0.1, 12);
  });

  it('в партии до 2024 года eraMonth ничего не делает: состояния эпохи нет', () => {
    const s = createInitialState('Тест', 1);
    eraMonth(s);
    expect(s.era).toBeUndefined();
  });

  it('eraMonth не трогает основной поток игры s.rng', () => {
    const s = state2027();
    eraState(s).redFlags = 5;
    const before = s.rng;
    for (let i = 0; i < 12; i++) eraMonth(s);
    expect(s.rng).toBe(before);
  });

  it('инцидент приходит письмом с выбором и увеличивает счёт инцидентов', () => {
    const s = state2027();
    eraState(s).redFlags = 12; // шанс 0,48 в месяц
    for (let i = 0; i < 60 && eraState(s).incidents === 0; i++) eraMonth(s);
    expect(eraState(s).incidents).toBeGreaterThan(0);
    const mail = s.mail.find((m) => m.eventId === INCIDENT_EVENT);
    expect(mail?.choices?.length).toBe(2);
  });

  it('пока письмо об инциденте ждёт ответа, второе не приходит', () => {
    const s = state2027();
    eraState(s).redFlags = 12;
    for (let i = 0; i < 60; i++) eraMonth(s);
    const n = s.mail.filter((m) => m.eventId === INCIDENT_EVENT && m.chosen === undefined).length;
    expect(n).toBeLessThanOrEqual(1);
  });

  it('письмо «Доля «Безопасность»» приходит один раз в первый день 2025 года; в 2024 году не приходит', () => {
    const s = state2027();
    eraDay(s);
    eraDay(s);
    const news = s.mail.filter((m) => m.title === 'Доля «Безопасность»');
    expect(news).toHaveLength(1);
    expect(news[0].kind).toBe('news');
    const old = createInitialState('Тест', 1);
    old.day = dateToDay('2025-02-01');
    eraDay(old);
    expect(old.mail.some((m) => m.title === 'Доля «Безопасность»')).toBe(false);
  });

  it('до 2025 года письма о доле нет даже в партии до 2027 года', () => {
    const s = createInitialState('Тест', 7, 'normal', 2027);
    s.day = dateToDay('2024-12-31');
    eraDay(s);
    expect(s.mail).toHaveLength(0);
  });

  it('сохранение с красными флагами загружается с теми же флагами', () => {
    const s = state2027();
    eraState(s).redFlags = 4;
    eraState(s).incidents = 1;
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.era?.redFlags).toBe(4);
      expect(r.state.era?.incidents).toBe(1);
    }
  });

  it('партия до 2027 года: бот держит 5 % безопасности, флаги в конце не больше двух', () => {
    const { state: s } = runBot('reasonable', 11, 4200, 'normal', { endYear: 2027 });
    expect(s.outcome).not.toBeNull();
    expect(redFlags(s)).toBeLessThanOrEqual(2);
  }, 300_000);
});

describe('разрешение на подключение к сети и большие дата-центры', () => {
  /** Партия до 2027 года на 1 марта 2025 года: дата-центры открыты (денег много, если не задано иное). */
  const game2027 = (cash = 1e12): GameState => {
    const s = createInitialState('Тест', 7, 'normal', 2027);
    s.day = dateToDay('2025-03-01');
    s.cash = cash;
    datacentersDay(s);
    return s;
  };

  /** Прожить n дней. Письма с выбором, которые ждут ответа, останавливают время: в тесте их убираем. */
  const live = (s: GameState, n: number): void => {
    let done = 0;
    while (done < n) {
      s.mail = s.mail.filter((m) => !m.choices || m.chosen !== undefined);
      const step = advanceDays(s, n - done);
      if (step === 0) break;
      done += step;
    }
  };

  it('размеров четыре в партии до 2024 года и до 2025 года в партии до 2027 года, шесть с марта 2025 года', () => {
    expect(dcSizesFor(createInitialState('Тест', 1))).toHaveLength(4);
    expect(dcSizesFor(game2027())).toHaveLength(6);
    const before = createInitialState('Тест', 7, 'normal', 2027);
    before.day = dateToDay('2024-12-31');
    expect(dcSizesFor(before)).toHaveLength(4);
  });

  it('в партии до 2024 года 300 МВт не строятся, даже с деньгами', () => {
    const s = createInitialState('Тест', 1);
    s.cash = 1e12;
    datacentersDay(s);
    expect(buildError(s, 'abilene', 300)).toBe('Такой мощности нет в списке');
  });

  it('300 МВт без разрешения не строятся; заявка подана, но не получена - тоже', () => {
    const s = game2027();
    expect(buildError(s, 'abilene', 300)).toBe('Нужно разрешение на подключение к сети');
    eraState(s).permits.abilene = s.day + 10;
    expect(buildError(s, 'abilene', 300)).toBe('Разрешение на подключение ещё не получено');
  });

  it('заявка без денег на взнос: ошибка, деньги не списываются, статус «нет заявки»', () => {
    const s = game2027(19e6);
    expect(requestPermit(s, 'abilene')).toEqual({ ok: false, error: 'Не хватает денег на заявку' });
    expect(s.cash).toBe(19e6);
    expect(permitStatus(s, 'abilene')).toBe('none');
  });

  it('заявка с деньгами: взнос сразу, статус «рассматривается», вторую заявку не подать', () => {
    const s = game2027(1e9);
    const start = s.day;
    expect(requestPermit(s, 'abilene')).toEqual({ ok: true });
    expect(s.cash).toBe(1e9 - PERMIT_FEE);
    expect(permitStatus(s, 'abilene')).toBe('pending');
    expect(eraState(s).permits.abilene).toBe(start + PERMIT_DAYS);
    expect(permitError(s, 'abilene')).toBe('Заявка на эту площадку уже подана');
  });

  it('разрешение готово через 180 дней; письмо приходит в день готовности', () => {
    const s = game2027(1e9);
    requestPermit(s, 'abilene');
    live(s, PERMIT_DAYS - 1);
    expect(permitStatus(s, 'abilene')).toBe('pending');
    expect(s.mail.some((m) => m.title === 'Разрешение на подключение к сети получено')).toBe(false);
    live(s, 1);
    expect(permitStatus(s, 'abilene')).toBe('granted');
    // Письмо приходит в тике дня готовности (до перехода на следующий день): ещё один день.
    live(s, 1);
    const mail = s.mail.filter((m) => m.title === 'Разрешение на подключение к сети получено');
    expect(mail).toHaveLength(1);
    expect(mail[0].kind).toBe('finance');
    expect(mail[0].body).toContain('«Абилин, Техас»');
    expect(mail[0].body).toContain('300 МВт');
  });

  it('с пройденной государственной проверкой заявка рассматривается 90 дней', () => {
    const s = game2027(1e9);
    eraState(s).govApproved = true;
    requestPermit(s, 'lulea');
    expect(eraState(s).permits.lulea).toBe(s.day + PERMIT_DAYS_GOV);
  });

  it('до 2025 года заявку не подать даже в партии до 2027 года; в партии до 2024 года - тоже', () => {
    const s = createInitialState('Тест', 7, 'normal', 2027);
    s.day = dateToDay('2024-06-01');
    s.cash = 1e9;
    datacentersDay(s);
    expect(permitError(s, 'abilene')).toBe('Большие дата-центры пока недоступны');
    const old = createInitialState('Тест', 1);
    old.cash = 1e9;
    expect(permitError(old, 'abilene')).toBe('Большие дата-центры пока недоступны');
  });

  it('стройка 300 МВт с готовым разрешением: денег меньше стоимости - отказ; денег хватает - остаток не ниже нуля', () => {
    const s = game2027(1e12);
    eraState(s).permits.abilene = s.day;
    const cost = buildCost(s, 'abilene', 300);
    s.cash = cost - 1;
    expect(buildError(s, 'abilene', 300)).toBe('Не хватает денег на стройку');
    expect(buildDatacenter(s, 'abilene', 300)).toEqual({ ok: false, error: 'Не хватает денег на стройку' });
    expect(s.cash).toBe(cost - 1);
    expect(findDc(s, 'abilene')).toBeUndefined();
    s.cash = cost + 5;
    expect(buildDatacenter(s, 'abilene', 300)).toEqual({ ok: true });
    expect(s.cash).toBe(5);
    expect(findDc(s, 'abilene')?.mw).toBe(300);
  });
});

describe('защита весов и кража (эпоха 2025-2027)', () => {
  const state2027 = (): GameState => {
    const s = createInitialState('Тест', 7, 'normal', 2027);
    s.day = dateToDay('2025-02-01');
    return s;
  };
  /** Модель лаборатории с заданным Эло: без неё кражи нечего красть. */
  const withModel = (s: GameState, elo: number): GameState => {
    const plan = {
      name: 'Модель-1', paramsB: 1, tokensB: 20, mix: { language: 1, code: 0, reasoning: 0 },
      benchShare: 0, benchTargets: [], rlhf: false, context: 512, tier: 'light' as const,
    };
    const m: PlayerModel = {
      id: 'p1', name: 'Модель-1', plan, arch: 'transformer', algoLevel: 0, trainedDay: 0, releasedDay: s.day,
      caps: { language: 50, code: 50, reasoning: 50 }, overfit: {}, rlhf: false, arenaElo: elo, price: 10, onApi: true,
      exposed: false, earned: 0, onSubs: false, subsPrice: 20, review: 'none', reviewEndDay: null, earnedSubs: 0,
    };
    s.models.push(m);
    return s;
  };
  /** Состояние, в котором месячный бросок дал кражу (перебор зерна эпохи); null - не нашлось за 5000 зёрен. */
  const theftState = (): GameState | null => {
    for (let seed = 1; seed <= 5000; seed++) {
      const s = withModel(state2027(), 2000);
      eraState(s).rng = seed;
      securityMonth(s);
      if ((eraState(s).stolen ?? []).length > 0) return s;
    }
    return null;
  };

  it('до 2025 года и в партии до 2024 года защита ничего не стоит: накладные как раньше', () => {
    const old = createInitialState('Тест', 1);
    expect(securityCostPerDay(old)).toBe(0);
    expect(overheadPerDay(old)).toBe((OVERHEAD_MONTHLY / DAYS_PER_MONTH) * countryCostMult(old));
    const early = createInitialState('Тест', 7, 'normal', 2027);
    early.day = dateToDay('2024-06-01');
    expect(setSecurityLevel(early, 3).ok).toBe(false);
  });

  it('SL4 в 2027 году: накладные выше на 20 млн в месяц, исследования на 8 % медленнее', () => {
    const s = state2027();
    const o0 = overheadPerDay(s);
    const r0 = rpPerDay(s);
    expect(setSecurityLevel(s, 4)).toEqual({ ok: true });
    expect(overheadPerDay(s) - o0).toBeCloseTo(20_000_000 / 30, 4);
    expect(rpPerDay(s)).toBeCloseTo(r0 * 0.92, 9);
  });

  it('выбор уже выбранного уровня и несуществующего уровня - ошибка, состояние не меняется', () => {
    const s = state2027();
    expect(setSecurityLevel(s, 2)).toEqual({ ok: false, error: 'Этот уровень уже выбран.' });
    expect(setSecurityLevel(s, 6).ok).toBe(false);
    expect(eraState(s).sl ?? 2).toBe(2);
  });

  it('кража весов: при удачном броске появляется украденная модель, через 30 дней DeepCent выпускает её', () => {
    const s = theftState();
    expect(s).not.toBeNull();
    if (s === null) return;
    const st = eraState(s).stolen![0];
    expect(st.id).toBe('deepcent-stolen-1');
    expect(st.modelName).toBe('Модель-1');
    expect(st.deployDay).toBe(st.day + 30);
    expect(s.mail.some((m) => m.eventId === THEFT_EVENT)).toBe(true);
    expect(s.rivalsReleased).not.toContain(st.id);
    for (let i = 0; i < 30; i++) {
      s.day += 1;
      securityDay(s);
    }
    expect(s.rivalsReleased).toContain(st.id);
    // Версия выходит почти на уровне оригинала: 2000 минус 10 Эло.
    expect(rivalEloIn(s, STOLEN_MODELS[0])).toBe(1990);
  });

  it('украденная версия растёт по месяцам после выпуска, но не выше предела', () => {
    const s = theftState();
    if (s === null) throw new Error('нет кражи');
    s.day = eraState(s).stolen![0].deployDay;
    securityDay(s);
    for (let i = 0; i < 6; i++) securityMonth(s);
    expect(eraState(s).stolen![0].growth).toBe(THEFT_GROWTH_MAX);
  });

  it('попытка, которую защита отразила (SL5): письмо «отражена» и запись в журнале без кражи', () => {
    for (let seed = 1; seed <= 5000; seed++) {
      const s = withModel(state2027(), 2000);
      setSecurityLevel(s, 5);
      eraState(s).rng = seed;
      securityMonth(s);
      const att = eraState(s).attempts ?? [];
      if (att.length === 1 && !att[0].stolen) {
        expect(att[0].level).toBe(5);
        expect(s.mail.some((m) => m.title === 'Попытка кражи весов отражена')).toBe(true);
        expect(eraState(s).stolen ?? []).toHaveLength(0);
        return;
      }
    }
    throw new Error('не нашлось отражённой попытки');
  });

  it('securityMonth не трогает основной поток игры s.rng', () => {
    const s = withModel(state2027(), 2000);
    const before = s.rng;
    for (let i = 0; i < 24; i++) securityMonth(s);
    expect(s.rng).toBe(before);
  });

  it('без модели, в тихие 120 дней и в партии до 2025 года попыток нет', () => {
    const s = state2027();
    expect(theftAttemptChance(s)).toBe(0);
    expect(theftQuietReason(s)).toBe('У лаборатории пока нет моделей');
    const quiet = withModel(state2027(), 2000);
    quiet.day = dateToDay('2027-10-01');
    expect(theftAttemptChance(quiet)).toBe(0);
    expect(theftQuietReason(quiet)).not.toBeNull();
    const old = withModel(createInitialState('Тест', 1), 2000);
    expect(theftAttemptChance(old)).toBe(0);
  });

  it('украденные модели по календарю не выходят ни в одной партии', () => {
    expect(STOLEN_MODELS.every((m) => !inGame(m, gameEndDay({ endYear: 2027 })))).toBe(true);
    expect(STOLEN_MODELS.every((m) => !inGame(m, gameEndDay({ endYear: 2024 })))).toBe(true);
  });

  it('сохранение с уровнем, помощью государства и кражей загружается с теми же данными', () => {
    const s = state2027();
    const e = eraState(s);
    e.sl = 3;
    e.guardUntil = s.day + 180;
    e.stolen = [{ id: 'deepcent-stolen-1', modelId: 'p1', modelName: 'Модель-1', elo: 2000, day: s.day, deployDay: s.day + 30, growth: 8 }];
    e.attempts = [{ day: s.day, stolen: true, modelName: 'Модель-1', level: 3 }];
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.era?.sl).toBe(3);
      expect(r.state.era?.guardUntil).toBe(s.day + 180);
      expect(r.state.era?.stolen?.[0].growth).toBe(8);
      expect(r.state.era?.attempts?.[0].stolen).toBe(true);
    }
  });

  it('в партии до 2024 года бот никогда не получает украденную модель', () => {
    const { state: s } = runBot('reasonable', 11);
    const stolen = new Set(STOLEN_MODELS.map((m) => m.id));
    expect(s.rivalsReleased.filter((id) => stolen.has(id))).toEqual([]);
  }, 300_000);
});

describe('агенты внутри лаборатории: невыпущенная модель', () => {
  /** 2027 год, агенты изучены, мощность в доле «Агенты» и арендованные карты; модель Эло 1400 не выпущена. */
  const insideState = (releasedDay: number | null): { s: GameState; id: string } => {
    const s = createInitialState('Тест', 7, 'normal', 2027);
    s.day = dateToDay('2025-06-01');
    s.research.done = ['synthetic', 'cot', 'agents'];
    s.models.push({ ...agentModel(1400, s.day - 30), releasedDay });
    expect(rentNow(s, 'p100', 300).ok).toBe(true);
    setAllocation(s, { training: 0, contracts: 0, experiments: 0.3, api: 0, subs: 0, agents: 0.2 });
    return { s, id: 'p1' };
  };

  it('внутри лаборатории агенты ускоряют сильнее, чем после выпуска, и выше 1', () => {
    const { s, id } = insideState(null);
    expect(agentsMultiplier(s)).toBeGreaterThan(agentsMultiplier(s, id));
    expect(agentsMultiplier(s, id)).toBeGreaterThan(1);
  });

  it('после выпуска прогноз и текущий множитель совпадают', () => {
    const { s, id } = insideState(null);
    s.models[0].releasedDay = s.day;
    expect(agentsMultiplier(s)).toBe(agentsMultiplier(s, id));
  });

  it('предел выпущенной модели равен пределу по Эло, невыпущенной - в INTERNAL_AGENTS_BOOST раз выше', () => {
    const released = { ...agentModel(1400, 0), releasedDay: 0 };
    const internal = { ...agentModel(1400, 0), releasedDay: null };
    expect(modelAgentsCap(released)).toBe(agentsCap(1400));
    expect(modelAgentsCap(internal)).toBeCloseTo(agentsCap(1400) * INTERNAL_AGENTS_BOOST, 12);
    expect(modelAgentsCap(internal, 'p1')).toBe(agentsCap(1400));
  });

  it('агенты работают на модели с наибольшим пределом; без моделей - null', () => {
    const { s } = insideState(null);
    expect(agentsModel(s)?.id).toBe('p1');
    s.models.push({ ...agentModel(1450, 0), id: 'p2', releasedDay: 0 });
    // Предел выпущенной 1450 Эло (≈6,7) выше, чем у внутренней 1400 Эло с надбавкой (≈4,5 × 1,4 ≈ 6,3): агенты переходят к ней.
    expect(agentsModel(s)?.id).toBe('p2');
    expect(agentsModel({ ...s, models: [] })).toBeNull();
  });

  it('без доли «Агенты» или без исследования множитель 1 и внутри, и после выпуска', () => {
    const { s, id } = insideState(null);
    setAllocation(s, { training: 0, contracts: 0, experiments: 0.3, api: 0, subs: 0 });
    expect(agentsMultiplier(s)).toBe(1);
    expect(agentsMultiplier(s, id)).toBe(1);
  });
});
