// Письма эпохи 2025-2027: даты, окно, только в партии до 2027 года, без длинных тире, последний вариант ничего не стоит.
import { describe, expect, it } from 'vitest';
import { newGame } from '../sim/actions';
import { applyChoice, triggerEvent } from '../sim/events';
import { eraState, redFlags } from '../sim/era';
import { extraDateEventsDay } from '../sim/randomEvents';
import { dateToDay } from '../sim/time';
import type { GameState } from '../sim/types';
import type { EventDef } from './events';
import { EXTRA_EVENTS } from './events';
import { ERA_DATE, ERA_EVENTS, eraNewsDay } from './eraEvents';

const BAD_DASH = /[—–−]/; // длинное тире, среднее тире и минус-знак

/** Письма без даты: приходят по условию (агенты открыты) или запускаются эпохой (инцидент). */
// Письма без даты: их запускают sim/era.ts и sim/security.ts (кража весов), по календарю не приходят.
const NO_DATE = ['era-agents-at-work', 'era-safety-incident', 'era-weights-stolen', 'era-weights-stolen-max', 'era-misalignment'];
const DATED = ERA_EVENTS.filter((e) => !NO_DATE.includes(e.id));

/** День проверки письма без даты: 2026 год, эпоха уже идёт. */
const dayOf = (id: string): number => dateToDay(ERA_DATE[id] ?? '2026-06-01');

const state = (day: number, endYear?: 2027): GameState => {
  const s = newGame('Тест', 1, 'normal', undefined, endYear ? { endYear } : {});
  s.day = day;
  return s;
};

/** Повторная проверка идёт только после первой (и если первая не пройдена): в тестах окна это условие выполняем заранее. */
const withPrereq = (id: string, s: GameState): GameState => {
  if (id === 'era-gov-recheck') s.firedEvents.push('era-gov-interest');
  return s;
};

/** Все тексты письма: заголовок, текст, подписи вариантов, последствия и подсказки (со значениями на день письма). */
function texts(def: EventDef, s: GameState): string[] {
  const m = def.mail(s);
  const out = [m.title, m.body];
  for (const c of def.choices ?? []) {
    out.push(c.label);
    if (typeof c.story === 'function') out.push(c.story(s));
    else if (c.story) out.push(c.story);
    out.push(c.hintFn ? c.hintFn(s) : c.hint);
    if (c.luck) out.push(c.luck.good, c.luck.bad);
  }
  return out;
}

describe('письма эпохи 2025-2027', () => {
  it('все идентификаторы с префиксом era-; даты не раньше 2025 года; без даты только агенты и инцидент', () => {
    expect(Object.keys(ERA_DATE).sort()).toEqual(DATED.map((e) => e.id).sort());
    for (const def of ERA_EVENTS) expect(def.id.startsWith('era-'), def.id).toBe(true);
    for (const def of DATED) expect(ERA_DATE[def.id] >= '2025-01-01', def.id).toBe(true);
    expect(NO_DATE.every((id) => ERA_EVENTS.some((e) => e.id === id))).toBe(true);
    expect(ERA_EVENTS).toHaveLength(17);
  });

  it('входят в EXTRA_EVENTS', () => {
    const ids = new Set(EXTRA_EVENTS.map((e) => e.id));
    for (const def of ERA_EVENTS) expect(ids.has(def.id), def.id).toBe(true);
  });

  it('в партии до 2024 года не приходят ни в свою дату, ни в окне; в партии до 2027 года приходят в окне', () => {
    for (const def of DATED) {
      const day = dateToDay(ERA_DATE[def.id]);
      const check = (def.when as { check: (s: GameState) => boolean }).check;
      expect(check(state(day)), `${def.id} 2024`).toBe(false);
      expect(check(withPrereq(def.id, state(day, 2027))), `${def.id} 2027 в дату`).toBe(true);
      expect(check(withPrereq(def.id, state(day + 59, 2027))), `${def.id} 2027 в конце окна`).toBe(true);
      expect(check(withPrereq(def.id, state(day + 60, 2027))), `${def.id} 2027 после окна`).toBe(false);
      expect(check(withPrereq(def.id, state(day - 1, 2027))), `${def.id} 2027 до даты`).toBe(false);
    }
  });

  it('в партии 2024 года письма эпохи не приходят даже в свою дату и в ближайшие дни', () => {
    for (const def of ERA_EVENTS) {
      const s = state(dayOf(def.id));
      extraDateEventsDay(s);
      expect(s.mail.some((m) => m.eventId === def.id), def.id).toBe(false);
    }
  });

  it('текст без длинных тире, у каждого варианта есть подпись и последствие (на 2027 году и день письма)', () => {
    for (const def of ERA_EVENTS) {
      const s = state(dayOf(def.id), 2027);
      for (const t of texts(def, s)) expect(t, def.id).not.toMatch(BAD_DASH);
      for (const c of def.choices ?? []) {
        expect(c.label.trim().length, `${def.id}: ${c.label}`).toBeGreaterThan(0);
        const hint = c.hintFn ? c.hintFn(s) : c.hint;
        expect(hint.trim().length, `${def.id}: ${c.label}`).toBeGreaterThan(0);
      }
    }
  });

  it('последний вариант не тратит деньги: касса после ответа не меняется', () => {
    for (const def of ERA_EVENTS) {
      const s = state(dayOf(def.id), 2027);
      triggerEvent(s, def.id);
      const mail = s.mail[s.mail.length - 1];
      const last = def.choices!.length - 1;
      const cash = s.cash;
      expect(applyChoice(s, mail.id, last).ok, def.id).toBe(true);
      expect(s.cash, def.id).toBe(cash);
    }
  });

  it('последний вариант выбирается сам, если не ответить (у развилки 2027 года - первый, «Продолжить гонку»)', () => {
    for (const def of ERA_EVENTS) {
      const s = state(dayOf(def.id), 2027);
      triggerEvent(s, def.id);
      const mail = s.mail[s.mail.length - 1];
      expect(mail.defaultChoice, def.id).toBe(def.defaultChoice ?? def.choices!.length - 1);
    }
  });
});

describe('письма безопасности: агенты, проверка правительства, инцидент', () => {
  const byId = (id: string): EventDef => ERA_EVENTS.find((e) => e.id === id)!;

  it('«Агенты в работе» приходят только в 2027 году после исследования агентов', () => {
    const check = byId('era-agents-at-work').when as { check: (s: GameState) => boolean };
    const s = state(dayOf('era-agents-at-work'), 2027);
    expect(check.check(s)).toBe(false);
    s.research.done.push('agents');
    expect(check.check(s)).toBe(true);
    const old = state(dayOf('era-agents-at-work'));
    old.research.done.push('agents');
    expect(check.check(old)).toBe(false);
  });

  it('повторная проверка - только после первой и если первая не пройдена', () => {
    const check = byId('era-gov-recheck').when as { check: (s: GameState) => boolean };
    const s = state(dateToDay('2026-03-02'), 2027);
    expect(check.check(s)).toBe(false);
    s.firedEvents.push('era-gov-interest');
    expect(check.check(s)).toBe(true);
    eraState(s).govApproved = true;
    expect(check.check(s)).toBe(false);
  });

  it('инцидент не приходит по дате и повторяется', () => {
    const def = byId('era-safety-incident');
    expect(def.repeatable).toBe(true);
    const check = (def.when as { check: (s: GameState) => boolean }).check;
    expect(check(state(dateToDay('2026-06-01'), 2027))).toBe(false);
  });

  it('проверка пройдена при доле 5 % и не больше двух флагов: отметка в эпохе и госзаказ', () => {
    const s = state(dateToDay('2025-09-15'), 2027);
    s.compute.alloc.safety = 0.05;
    triggerEvent(s, 'era-gov-interest');
    const cash = s.cash;
    const mail = s.mail[s.mail.length - 1];
    expect(applyChoice(s, mail.id, 0).ok).toBe(true);
    expect(eraState(s).govApproved).toBe(true);
    expect(s.cash).toBeGreaterThan(cash);
  });

  it('проверка не пройдена: -3 репутации и +1 красный флаг', () => {
    const s = state(dateToDay('2025-09-15'), 2027);
    s.reputation = 50;
    triggerEvent(s, 'era-gov-interest');
    const mail = s.mail[s.mail.length - 1];
    expect(applyChoice(s, mail.id, 0).ok).toBe(true);
    expect(s.reputation).toBe(47);
    expect(redFlags(s)).toBe(1);
    expect(eraState(s).govApproved).toBe(false);
  });

  it('инцидент: остановить модель - -2 репутации, -2 флага; не сообщать - шанс 50 % на утечку', () => {
    const s = state(dateToDay('2026-06-01'), 2027);
    eraState(s).redFlags = 4;
    s.reputation = 50;
    triggerEvent(s, 'era-safety-incident');
    const mail = s.mail[s.mail.length - 1];
    expect(applyChoice(s, mail.id, 0).ok).toBe(true);
    expect(redFlags(s)).toBe(2);
    expect(s.reputation).toBe(48);
  });
});

describe('новость без выбора: OpenBrain не выпускает новую модель', () => {
  const day = dateToDay('2027-01-11');
  const news = (s: GameState) => s.mail.filter((m) => m.title === 'OpenBrain не выпускает новую модель');

  it('в партии до 2027 года не приходит', () => {
    const s = state(day);
    eraNewsDay(s);
    expect(news(s)).toHaveLength(0);
    expect(s.flags['era:openbrain-inside']).toBeUndefined();
  });

  it('в 2027 году приходит один раз, в окне 60 дней', () => {
    const s = state(day, 2027);
    eraNewsDay(s);
    eraNewsDay(s);
    expect(news(s)).toHaveLength(1);
    expect(news(s)[0].kind).toBe('news');
    expect(s.flags['era:openbrain-inside']).toBe(true);
  });

  it('до даты и после окна не приходит', () => {
    const before = state(day - 1, 2027);
    eraNewsDay(before);
    expect(news(before)).toHaveLength(0);
    const after = state(day + 61, 2027);
    eraNewsDay(after);
    expect(news(after)).toHaveLength(0);
  });
});
