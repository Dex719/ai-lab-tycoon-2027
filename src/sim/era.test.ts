// Эпоха 2025-2027 (первый срез): конец партии, агенты, безопасность, инциденты, разрешения, письма, каталог, боты.

import { describe, expect, it } from 'vitest';
import { RIVAL_MODELS } from '../data/rivalModels';
import { RIVAL_MODELS_2025 } from '../data/rivalModels2025';
import { findEvent } from '../data/events';
import { ERA_EVENTS } from '../data/eraEvents';
import { DC_SIZES } from '../data/datacenters';
import { newGame } from './actions';
import { runBot } from './bots';
import { pool } from './compute';
import { buildDatacenter, buildError } from './datacenters';
import {
  agentsCap,
  agentsMultiplier,
  dcSizesFor,
  emptyEra,
  eraMonth,
  eraStarted,
  INCIDENT_EVENT,
  incidentChance,
  PERMIT_DAYS,
  PERMIT_DAYS_GOV,
  PERMIT_FEE,
  permitStatus,
  redFlags,
  requestPermit,
} from './era';
import { applyChoice, triggerEvent } from './events';
import { modValue } from './events';
import { canResearch, researchBlockReason, rpPerDay } from './research';
import { deserialize, serialize } from './save';
import { advanceDay, playerBestArenaRank } from './tick';
import { dateToDay, END_DAY, END_DAY_2027, gameEndDay } from './time';
import type { GameState, PlayerModel } from './types';
import { LAB_IDS } from './types';
import { mainRival } from './duel';
import { finaleOn } from './finale';
import { labBestModel } from '../ui/windows/LabsDossier';
import { moodFor } from '../ui/musicScore';

const ERA_DAY = dateToDay('2025-02-01');

function eraGame(day = ERA_DAY): GameState {
  const s = newGame('Тест', 7, 'normal', 2027);
  s.day = day;
  s.compute.rented.h100 = 10_000;
  s.cash = 50e9;
  return s;
}

/** Модель игрока с заданным Эло (для предела агентов). */
function withModel(s: GameState, elo: number): void {
  s.models.push({ id: `p${s.models.length + 1}`, arenaElo: elo } as unknown as PlayerModel);
}

describe('конец партии', () => {
  it('по умолчанию 2024: старые правила, эпохи нет', () => {
    const s = newGame('Тест', 1);
    expect(s.endYear).toBe(2024);
    expect(gameEndDay(s)).toBe(END_DAY);
    s.day = ERA_DAY;
    expect(eraStarted(s)).toBe(false);
    expect(researchBlockReason(s, 'agents')).toBe('Исследование пока недоступно');
    expect(dcSizesFor(s)).toEqual(DC_SIZES);
  });

  it('старое сохранение без поля endYear - партия до 2024 года', () => {
    expect(gameEndDay({})).toBe(END_DAY);
    expect(gameEndDay({ endYear: 2027 })).toBe(END_DAY_2027);
  });

  it('партия до 2027 года не кончается 31.12.2024 и кончается 31.12.2027', () => {
    const s = newGame('Тест', 3, 'normal', 2027);
    s.day = END_DAY;
    advanceDay(s);
    expect(s.outcome).toBeNull();
    expect(s.day).toBe(END_DAY + 1);
    s.day = END_DAY_2027;
    // Письма с выбором ставят игру на паузу: отвечаем вариантом по умолчанию.
    for (let i = 0; i < 10 && !s.outcome; i++) {
      for (const m of s.mail) if (m.choices && m.chosen === undefined) applyChoice(s, m.id, m.defaultChoice ?? 0);
      advanceDay(s);
    }
    expect(s.day).toBe(END_DAY_2027);
    expect(s.outcome === 'finished' || s.outcome === 'victory').toBe(true);
  });

  it('партия до 2024 года кончается 31.12.2024, как раньше', () => {
    const s = newGame('Тест', 3);
    s.day = END_DAY;
    advanceDay(s);
    expect(s.outcome).not.toBeNull();
  });
});

describe('агенты-исследователи', () => {
  it('исследование открывается только с 2025 года в партии до 2027 года', () => {
    const early = newGame('Тест', 1, 'normal', 2027);
    early.day = dateToDay('2024-06-01');
    early.research.done.push('synthetic', 'cot', 'codetrain', 'instruct', 'attention');
    expect(canResearch(early, 'agents')).toBe(false);
    const s = eraGame();
    s.research.done.push('synthetic', 'cot', 'codetrain', 'instruct', 'attention');
    expect(canResearch(s, 'agents')).toBe(true);
  });

  it('предел ускорения по Эло: ×1,5, ×3, ×10 и между ними', () => {
    expect(agentsCap(1100)).toBeCloseTo(1.5, 9);
    expect(agentsCap(1350)).toBeCloseTo(3, 9);
    expect(agentsCap(1600)).toBeCloseTo(10, 9);
    const mid = agentsCap(1300);
    expect(mid).toBeGreaterThan(1.5);
    expect(mid).toBeLessThan(3);
  });

  it('без исследования или без доли - ×1; с долей - больше 1 и не выше предела', () => {
    const s = eraGame();
    withModel(s, 1350);
    s.compute.alloc = { training: 0.4, contracts: 0, experiments: 0.4, api: 0, subs: 0, agents: 0.2 };
    expect(agentsMultiplier(s)).toBe(1);
    s.research.done.push('agents');
    const m = agentsMultiplier(s);
    expect(m).toBeGreaterThan(1);
    expect(m).toBeLessThan(3);
    const base = rpPerDay(s) / m;
    expect(rpPerDay(s)).toBeCloseTo(base * m, 6);
    // Больше мощности у агентов - быстрее, но не выше предела.
    s.compute.alloc.agents = 0.5;
    s.compute.alloc.experiments = 0.1;
    expect(agentsMultiplier(s)).toBeGreaterThan(m);
    expect(agentsMultiplier(s)).toBeLessThanOrEqual(3);
    expect(pool(s, 'agents')).toBeCloseTo(5000, 6);
  });
});

describe('безопасность и инциденты', () => {
  it('без доли «Безопасность» флаги копятся, с долей 5 % убывают, с 10 % - ещё и репутация', () => {
    const s = eraGame();
    s.compute.alloc = { training: 0.5, contracts: 0, experiments: 0.5, api: 0, subs: 0 };
    eraMonth(s);
    eraMonth(s);
    expect(redFlags(s)).toBeGreaterThanOrEqual(2);
    const flags = redFlags(s);
    s.compute.alloc.safety = 0.05;
    s.compute.alloc.experiments = 0.45;
    eraMonth(s);
    expect(redFlags(s)).toBe(flags - 1);
    const rep = s.reputation;
    s.compute.alloc.safety = 0.1;
    s.compute.alloc.experiments = 0.4;
    eraMonth(s);
    expect(s.reputation).toBe(rep + 1);
  });

  it('до 2025 года и в партии до 2024 года ничего не происходит', () => {
    const s = newGame('Тест', 1);
    s.day = ERA_DAY;
    eraMonth(s);
    expect(redFlags(s)).toBe(0);
    const t = newGame('Тест', 1, 'normal', 2027);
    t.day = dateToDay('2024-11-30');
    eraMonth(t);
    expect(redFlags(t)).toBe(0);
  });

  it('шанс инцидента растёт с флагами, а высокая доля «Безопасность» его вдвое снижает', () => {
    const s = eraGame();
    expect(incidentChance(s)).toBe(0);
    s.era!.redFlags = 5;
    const p = incidentChance(s);
    expect(p).toBeCloseTo(0.2, 9);
    s.compute.alloc.safety = 0.1;
    expect(incidentChance(s)).toBeCloseTo(p / 2, 9);
  });

  it('инциденты детерминированы и не сдвигают основной поток случайных чисел', () => {
    const run = (): { incidents: number; rng: number; mails: number } => {
      const s = eraGame();
      s.compute.alloc = { training: 0.5, contracts: 0, experiments: 0.5, api: 0, subs: 0 };
      const rng = s.rng;
      for (let i = 0; i < 24; i++) {
        eraMonth(s);
        // Ответ на письмо инцидента: «Не разглашать» (флаги остаются).
        const m = s.mail.find((x) => x.eventId === INCIDENT_EVENT && x.chosen === undefined);
        if (m) applyChoice(s, m.id, 2);
      }
      expect(s.rng).toBe(rng);
      return { incidents: s.era!.incidents, rng: s.era!.rng, mails: s.mail.filter((x) => x.eventId === INCIDENT_EVENT).length };
    };
    const a = run();
    const b = run();
    expect(a).toEqual(b);
    expect(a.incidents).toBeGreaterThan(0);
    expect(a.mails).toBe(a.incidents);
  });

  it('письмо инцидента: «Остановить модель» снимает 3 флага и стоит денег', () => {
    const s = eraGame();
    s.era!.redFlags = 6;
    triggerEvent(s, INCIDENT_EVENT);
    const m = s.mail.find((x) => x.eventId === INCIDENT_EVENT)!;
    const cash = s.cash;
    expect(applyChoice(s, m.id, 0).ok).toBe(true);
    expect(redFlags(s)).toBe(3);
    expect(s.cash).toBeLessThan(cash);
  });
});

describe('большой кластер и разрешение на подключение', () => {
  it('300 и 1000 МВт - только с 2025 года, и только с разрешением', () => {
    const s = eraGame();
    s.datacenters.unlockedDay = 0;
    expect(dcSizesFor(s)).toEqual([...DC_SIZES, 300, 1000]);
    expect(buildError(s, 'quincy', 300)).toBe('Нужно разрешение на подключение к сети');
    // Малые размеры - без разрешения.
    expect(buildError(s, 'lulea', 20)).toBeNull();
    const cash = s.cash;
    expect(requestPermit(s, 'quincy').ok).toBe(true);
    expect(s.cash).toBe(cash - PERMIT_FEE);
    expect(permitStatus(s, 'quincy')).toBe('pending');
    expect(requestPermit(s, 'quincy').ok).toBe(false);
    expect(buildError(s, 'quincy', 300)).toBe('Разрешение на подключение ещё не получено');
    s.day += PERMIT_DAYS;
    expect(permitStatus(s, 'quincy')).toBe('granted');
    expect(buildDatacenter(s, 'quincy', 1000).ok).toBe(true);
    expect(s.datacenters.list.find((d) => d.site === 'quincy')?.mw).toBe(1000);
  });

  it('с пройденной государственной проверкой разрешение быстрее', () => {
    const s = eraGame();
    s.datacenters.unlockedDay = 0;
    s.era!.govApproved = true;
    requestPermit(s, 'abilene');
    s.day += PERMIT_DAYS_GOV;
    expect(permitStatus(s, 'abilene')).toBe('granted');
  });

  it('до 2025 года заявку не подать', () => {
    const s = newGame('Тест', 1, 'normal', 2027);
    s.datacenters.unlockedDay = 0;
    s.cash = 1e9;
    expect(requestPermit(s, 'quincy').ok).toBe(false);
  });
});

describe('письма эпохи', () => {
  it('все письма с выбором на месте, без длинных тире', () => {
    expect(findEvent(INCIDENT_EVENT)?.repeatable).toBe(true);
    for (const e of ERA_EVENTS) {
      expect(findEvent(e.id)).toBe(e);
      expect(e.choices && e.choices.length >= 2).toBe(true);
      const s = eraGame();
      const mail = e.mail(s);
      expect(`${mail.title} ${mail.body}`).not.toMatch(/[–—]/);
      for (const c of e.choices ?? []) expect(`${c.label} ${c.hint} ${c.hintFn ? c.hintFn(s) : ''}`).not.toMatch(/[–—]/);
    }
  });

  it('шок дешёвой модели: цены соперников ниже и спрос выше на полгода, «Снизить цены» режет цены игрока', () => {
    const s = eraGame(dateToDay('2025-01-21'));
    s.models.push({ id: 'p1', releasedDay: 100, onApi: true, price: 4 } as unknown as PlayerModel);
    triggerEvent(s, 'era-cheap-shock');
    expect(modValue(s, 'rivalPrice', 'openbrain').mult).toBeCloseTo(0.6, 9);
    expect(modValue(s, 'demand').mult).toBeCloseTo(1.2, 9);
    const m = s.mail.find((x) => x.eventId === 'era-cheap-shock')!;
    applyChoice(s, m.id, 0);
    expect(s.models[0].price).toBeCloseTo(2, 6);
  });

  it('государственная проверка: проходит с долей «Безопасность» 5 % и малым числом флагов', () => {
    const s = eraGame(dateToDay('2025-09-15'));
    s.compute.alloc.safety = 0.05;
    triggerEvent(s, 'era-gov-interest');
    const m = s.mail.find((x) => x.eventId === 'era-gov-interest')!;
    const rep = s.reputation;
    applyChoice(s, m.id, 0);
    expect(s.era!.govApproved).toBe(true);
    expect(s.reputation).toBe(rep + 8);

    const t = eraGame(dateToDay('2025-09-15'));
    t.era!.redFlags = 5;
    triggerEvent(t, 'era-gov-interest');
    const n = t.mail.find((x) => x.eventId === 'era-gov-interest')!;
    applyChoice(t, n.id, 0);
    expect(t.era!.govApproved).toBe(false);
  });
});

describe('каталог соперников 2025-2027', () => {
  it('отдельный файл: 6-10 моделей после 2024 года, все с оценочным Эло, id и названия не повторяются', () => {
    expect(RIVAL_MODELS_2025.length).toBeGreaterThanOrEqual(6);
    expect(RIVAL_MODELS_2025.length).toBeLessThanOrEqual(10);
    const ids = new Set(RIVAL_MODELS.map((m) => m.id));
    const names = new Set(RIVAL_MODELS.map((m) => m.gameName));
    for (const m of RIVAL_MODELS_2025) {
      expect(dateToDay(m.released)).toBeGreaterThan(END_DAY);
      expect(m.arenaEstimated).toBe(true);
      expect(ids.has(m.id)).toBe(false);
      expect(names.has(m.gameName)).toBe(false);
      ids.add(m.id);
      names.add(m.gameName);
    }
  });
});

describe('сохранения', () => {
  it('сохранение без endYear и era (до эпохи) загружается как партия до 2024 года', () => {
    const s = newGame('Тест', 5);
    const raw = JSON.parse(serialize(s)) as Record<string, unknown>;
    delete raw.endYear;
    delete raw.era;
    delete (raw.research as { points: Record<string, number> }).points.agents;
    delete (raw.research as { points: Record<string, number> }).points.interp;
    const r = deserialize(JSON.stringify(raw));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(gameEndDay(r.state)).toBe(END_DAY);
      expect(r.state.research.points.agents).toBe(0);
    }
  });

  it('партия до 2027 года с долями эпохи сохраняется и загружается', () => {
    const s = eraGame();
    s.compute.alloc = { training: 0.4, contracts: 0, experiments: 0.4, api: 0, subs: 0, agents: 0.1, safety: 0.1 };
    s.era = { ...emptyEra(1), redFlags: 3, permits: { quincy: ERA_DAY + 10 } };
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.endYear).toBe(2027);
      expect(r.state.compute.alloc.safety).toBe(0.1);
      expect(r.state.era?.permits.quincy).toBe(ERA_DAY + 10);
    }
  });
});

describe('боты до 2027 года', () => {
  it('разумный бот доходит до 31.12.2027 в плюсе и в верхней пятёрке; сильный - не ниже 3-го места', () => {
    const r = runBot('reasonable', 2, 6000, 'normal', 2027).state;
    expect(r.day).toBe(END_DAY_2027);
    expect(r.outcome === 'finished' || r.outcome === 'victory').toBe(true);
    expect(r.cash).toBeGreaterThan(0);
    expect(playerBestArenaRank(r)).toBeLessThanOrEqual(5);
    expect(r.research.done).toContain('agents');
    const st = runBot('strong', 5, 6000, 'normal', 2027).state;
    expect(playerBestArenaRank(st)).toBeLessThanOrEqual(3);
  }, 30_000); // две партии ботов до 2027 года

  it('цели и задачи идут до конца партии: итоги 2025 и 2026 годов, цели 2027 года, срок задач - не позже 31.12.2027', () => {
    const r = runBot('reasonable', 3, 6000, 'normal', 2027).state;
    const years = r.yearly.reviews.map((x) => x.year);
    expect(years).toContain(2025);
    expect(years).toContain(2026);
    expect(years).not.toContain(2027); // последний год партии кончается итоговым окном
    expect(r.yearly.year).toBe(2027);
    expect(r.yearly.goals.length).toBe(3);
    for (const t of r.quests.tasks) expect(t.endDay).toBeLessThanOrEqual(END_DAY_2027);
    expect(r.quests.done).toBeGreaterThan(0);
  }, 30_000);

  it('досье и главный соперник до конца 2027 года, музыка финала - в последнем квартале 2027 года', () => {
    const r = runBot('reasonable', 2, 6000, 'normal', 2027).state;
    expect(mainRival(r)).not.toBeNull();
    // Досье знает модели 2025-2027 годов: лучшая модель лидера рынка вышла после 2024 года.
    const bests = LAB_IDS.map((lab) => labBestModel(r, lab)).filter((x) => x !== null);
    expect(bests.some((b) => dateToDay(b!.def.released) > END_DAY)).toBe(true);
    const q4 = eraGame(dateToDay('2027-10-02'));
    expect(finaleOn(q4)).toBe(true);
    expect(moodFor({ inGame: true, year: 2027, finale: finaleOn(q4), paused: false }).tension).toBe(true);
    expect(finaleOn(eraGame(dateToDay('2024-10-02')))).toBe(false);
  }, 30_000);

  it('партия до 2024 года у бота кончается 31.12.2024 без эпохи', () => {
    const r = runBot('reasonable', 2).state;
    expect(r.day).toBe(END_DAY);
    expect(r.research.done).not.toContain('agents');
    expect(r.compute.alloc.safety).toBeUndefined();
  });
});
