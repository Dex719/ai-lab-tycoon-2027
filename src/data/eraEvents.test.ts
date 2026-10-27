// Письма эпохи 2025-2027: даты, окно, только в партии до 2027 года, без длинных тире, последний вариант ничего не стоит.
import { describe, expect, it } from 'vitest';
import { newGame } from '../sim/actions';
import { applyChoice, triggerEvent } from '../sim/events';
import { extraDateEventsDay } from '../sim/randomEvents';
import { dateToDay } from '../sim/time';
import type { GameState } from '../sim/types';
import type { EventDef } from './events';
import { EXTRA_EVENTS } from './events';
import { ERA_DATE, ERA_EVENTS, eraNewsDay } from './eraEvents';

const BAD_DASH = /[—–−]/; // длинное тире, среднее тире и минус-знак

const state = (day: number, endYear?: 2027): GameState => {
  const s = newGame('Тест', 1, 'normal', undefined, endYear ? { endYear } : {});
  s.day = day;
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
  it('все идентификаторы с префиксом era-, даты не раньше 2025 года, у каждого письма есть дата', () => {
    expect(ERA_EVENTS.map((e) => e.id).sort()).toEqual(Object.keys(ERA_DATE).sort());
    for (const def of ERA_EVENTS) {
      expect(def.id.startsWith('era-'), def.id).toBe(true);
      expect(ERA_DATE[def.id] >= '2025-01-01', def.id).toBe(true);
    }
    expect(ERA_EVENTS).toHaveLength(10);
  });

  it('входят в EXTRA_EVENTS', () => {
    const ids = new Set(EXTRA_EVENTS.map((e) => e.id));
    for (const def of ERA_EVENTS) expect(ids.has(def.id), def.id).toBe(true);
  });

  it('в партии до 2024 года не приходят ни в свою дату, ни в окне; в партии до 2027 года приходят в окне', () => {
    for (const def of ERA_EVENTS) {
      const day = dateToDay(ERA_DATE[def.id]);
      const check = (def.when as { check: (s: GameState) => boolean }).check;
      expect(check(state(day)), `${def.id} 2024`).toBe(false);
      expect(check(state(day, 2027)), `${def.id} 2027 в дату`).toBe(true);
      expect(check(state(day + 59, 2027)), `${def.id} 2027 в конце окна`).toBe(true);
      expect(check(state(day + 60, 2027)), `${def.id} 2027 после окна`).toBe(false);
      expect(check(state(day - 1, 2027)), `${def.id} 2027 до даты`).toBe(false);
    }
  });

  it('в партии 2024 года письма эпохи не приходят даже в свою дату и в ближайшие дни', () => {
    for (const def of ERA_EVENTS) {
      const s = state(dateToDay(ERA_DATE[def.id]));
      extraDateEventsDay(s);
      expect(s.mail.some((m) => m.eventId === def.id), def.id).toBe(false);
    }
  });

  it('текст без длинных тире, у каждого варианта есть подпись и последствие (на 2027 году и день письма)', () => {
    for (const def of ERA_EVENTS) {
      const s = state(dateToDay(ERA_DATE[def.id]), 2027);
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
      const s = state(dateToDay(ERA_DATE[def.id]), 2027);
      triggerEvent(s, def.id);
      const mail = s.mail[s.mail.length - 1];
      const last = def.choices!.length - 1;
      const cash = s.cash;
      expect(applyChoice(s, mail.id, last).ok, def.id).toBe(true);
      expect(s.cash, def.id).toBe(cash);
    }
  });

  it('последний вариант выбирается сам, если не ответить', () => {
    for (const def of ERA_EVENTS) {
      const s = state(dateToDay(ERA_DATE[def.id]), 2027);
      triggerEvent(s, def.id);
      const mail = s.mail[s.mail.length - 1];
      expect(mail.defaultChoice, def.id).toBe(def.choices!.length - 1);
    }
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
