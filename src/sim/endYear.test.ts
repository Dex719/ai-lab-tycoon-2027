// Конец партии на выбор: 31.12.2024 (по умолчанию) или 31.12.2027. Старые сохранения читаются как 2024 год.

import { describe, expect, it } from 'vitest';
import { newGame } from './actions';
import { FINALE_START, finaleStart, lastPushDay } from './finale';
import { lastReviewYear } from './goals';
import { deserialize, serialize } from './save';
import { dateToDay, END_DAY, gameEndDay } from './time';
import { withEnd } from '../ui/endText';

describe('конец партии', () => {
  it('без поля конец - 31.12.2024', () => {
    expect(gameEndDay({})).toBe(END_DAY);
  });

  it('2027 год - 31.12.2027', () => {
    expect(gameEndDay({ endYear: 2027 })).toBe(dateToDay('2027-12-31'));
  });

  it('новая игра по умолчанию - 2024 год', () => {
    expect(newGame('Т', 1).endYear).toBe(2024);
  });

  it('новая игра до 2027 года', () => {
    expect(newGame('Т', 1, 'normal', undefined, { endYear: 2027 }).endYear).toBe(2027);
  });

  it('финал 2027 года начинается 1 октября 2027', () => {
    expect(finaleStart({ endYear: 2027 })).toBe(dateToDay('2027-10-01'));
  });

  it('последний рывок 2027 года - 20 декабря 2027', () => {
    expect(lastPushDay({ endYear: 2027 })).toBe(dateToDay('2027-12-20'));
  });

  it('финал 2024 года не сдвинут', () => {
    expect(finaleStart({})).toBe(FINALE_START);
    expect(lastPushDay({})).toBe(dateToDay('2024-12-20'));
  });

  it('последний год итогов: 2023 в партии до 2024 года, 2026 - до 2027', () => {
    expect(lastReviewYear({})).toBe(2023);
    expect(lastReviewYear({ endYear: 2027 })).toBe(2026);
  });

  it('текст с датой конца: подставляется год партии', () => {
    expect(withEnd({ endYear: 2027 }, 'Цель: 1-е место на 31.12.2024')).toBe('Цель: 1-е место на 31.12.2027');
    expect(withEnd({}, 'Цель: 1-е место на 31.12.2024')).toBe('Цель: 1-е место на 31.12.2024');
  });

  it('сохранение без поля конца читается как 2024 год', () => {
    const s = newGame('Т', 1);
    delete s.endYear;
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.endYear).toBe(2024);
  });

  it('сохранение 2027 года сохраняет конец', () => {
    const s = newGame('Т', 1, 'normal', undefined, { endYear: 2027 });
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.endYear).toBe(2027);
  });

  it('неизвестный конец отклоняется', () => {
    const s = newGame('Т', 1);
    const json = serialize(s).replace('"endYear":2024', '"endYear":2030');
    const r = deserialize(json);
    expect(r.ok).toBe(false);
  });
});
