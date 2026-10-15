// Письма эпохи по главам AI 2027: даты не раньше глав, только 2025-2027 годы, тексты без длинных тире и настоящих
// названий лабораторий, варианты - история с последствием, в партии до 2024 года писем нет.

import { describe, expect, it } from 'vitest';
// Сначала общий список писем: data/eraChapters подключается через него (иначе цикл модулей).
import { findEvent } from '../data/events';
import { ERA_EVENTS } from '../data/eraEvents';
import { ERA_CHAPTER_DATE, ERA_CHAPTER_EVENTS, ERA_CHAPTER_OF } from '../data/eraChapters';
import { newGame } from './actions';
import { applyChoice, pendingChoice, triggerEvent } from './events';
import { dateToDay, END_DAY, END_DAY_2027 } from './time';

const D = dateToDay;
const BAD = /[–—]|OpenAI|Anthropic|Google|DeepMind|DeepSeek|Pentagon/;

describe('письма эпохи по главам AI 2027', () => {
  it('от 10 до 15 писем, все в списке писем эпохи и находятся по id', () => {
    expect(ERA_CHAPTER_EVENTS.length).toBeGreaterThanOrEqual(10);
    expect(ERA_CHAPTER_EVENTS.length).toBeLessThanOrEqual(15);
    for (const e of ERA_CHAPTER_EVENTS) {
      expect(ERA_EVENTS).toContain(e);
      expect(findEvent(e.id)).toBe(e);
    }
  });

  it('дата письма - не раньше главы сценария, в 2025-2027 годах; в партии до 2024 года окно не наступает', () => {
    for (const e of ERA_CHAPTER_EVENTS) {
      const day = D(ERA_CHAPTER_DATE[e.id]);
      expect(day, e.id).toBeGreaterThanOrEqual(D(ERA_CHAPTER_OF[e.id]));
      expect(day, e.id).toBeGreaterThan(END_DAY);
      expect(day + 60, e.id).toBeLessThanOrEqual(END_DAY_2027);
      const s = newGame('Тест', 1, 'normal', 2024);
      for (const d of [0, END_DAY]) {
        s.day = d;
        expect('check' in e.when && e.when.check(s), e.id).toBe(false);
      }
      s.day = day;
      expect('check' in e.when && e.when.check(s), e.id).toBe(true);
    }
  });

  it('тексты простые: без длинных тире и настоящих названий, у каждого варианта фраза-последствие', () => {
    for (const e of ERA_CHAPTER_EVENTS) {
      const s = newGame('Тест', 1, 'normal', 2027);
      s.day = D(ERA_CHAPTER_DATE[e.id]);
      const m = e.mail(s);
      expect(`${m.title} ${m.body}`, e.id).not.toMatch(BAD);
      expect(e.choices!.length, e.id).toBeGreaterThanOrEqual(2);
      for (const c of e.choices!) {
        const story = typeof c.story === 'function' ? c.story(s) : c.story;
        expect(story, `${e.id}: ${c.label}`).toBeTruthy();
        expect(`${c.label} ${story} ${c.hint} ${c.hintFn ? c.hintFn(s) : ''}`, e.id).not.toMatch(BAD);
      }
    }
  });

  it('письмо приходит, выбор применяется, денежные суммы - в единице года', () => {
    const s = newGame('Тест', 1, 'normal', 2027);
    s.day = D('2026-12-15');
    s.cash = 1e9;
    triggerEvent(s, 'era-pentagon');
    const mail = pendingChoice(s)!;
    expect(mail.eventId).toBe('era-pentagon');
    const cash = s.cash;
    expect(applyChoice(s, mail.id, 1).ok).toBe(true);
    expect(s.cash - cash).toBe(40_000_000); // 2 единицы 2026 года ($20 млн)
  });
});
