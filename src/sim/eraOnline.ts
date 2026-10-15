// Непрерывное обучение (AI 2027, «January 2027: Agent-2 Never Finishes Learning»): веса модели обновляются каждый день
// на данных, которые сгенерировала её прошлая версия. В эпохе - режим для одной модели игрока с 2026 года, после
// «Агентов-исследователей» (данные готовят агенты):
// - модель каждый месяц растёт в Эло с убывающей отдачей (ONLINE_GAIN × ONLINE_DECAY^месяц, всего не больше ONLINE_MAX);
// - постоянно занимает долю «Обучение» как ещё один проект (training.trainingPoolPerRun делит долю и на неё);
// - меняется быстрее, чем её успевают проверять: +1 красный флаг в месяц сверх обычного;
// - ценнее для воров: шанс попытки кражи выше (security.theftAttemptChance), с ней возможна развилка 2027 года
//   даже при нормальной доле «Безопасность» (eraFork.forkBlockReason), «Замедление» режим выключает.
// Включение стоит денег (подготовка конвейера данных), выключение бесплатно; набранное Эло остаётся. Случайности нет.

import { pool } from './compute';
import { changeRedFlags, eraStarted, eraState } from './era';
import { spend } from './finance';
import { dateToDay, yearOf } from './time';
import type { GameState, PlayerModel, Result } from './types';

/** С этого дня (и после «Агентов-исследователей») режим доступен. */
export const ONLINE_FROM = '2026-01-01';
/** Прибавка первого месяца, Эло; дальше каждый месяц в ONLINE_DECAY раз меньше. */
export const ONLINE_GAIN = 7;
export const ONLINE_DECAY = 0.85;
/** Больше стольких Эло режим одной модели не даёт. */
export const ONLINE_MAX = 40;
/** Мощность проекта, при которой прибавка полная, H100e; меньше - прибавка пропорционально меньше. */
export const ONLINE_POWER_REF = 20_000;
/** Сверх обычных красных флагов в месяц. */
export const ONLINE_FLAGS = 1;
/** Во сколько раз чаще попытки кражи, пока модель учится непрерывно. */
export const ONLINE_THEFT_MULT = 1.5;
/** Подготовка конвейера данных по году включения. */
const ONLINE_COST: Record<number, number> = { 2026: 80_000_000, 2027: 120_000_000 };

export type OnlineState = NonNullable<NonNullable<GameState['era']>['online']>;

/** Режим идёт (модель есть). */
export function onlineState(s: GameState): OnlineState | null {
  const o = s.era?.online;
  return o && s.models.some((m) => m.id === o.modelId) ? o : null;
}

export function onlineActive(s: GameState): boolean {
  return onlineState(s) !== null;
}

export function onlineModel(s: GameState): PlayerModel | null {
  const o = onlineState(s);
  return o ? (s.models.find((m) => m.id === o.modelId) ?? null) : null;
}

/** Режим открыт: партия до 2027 года, 2026 год или позже, изучены «Агенты-исследователи». */
export function onlineUnlocked(s: GameState): boolean {
  return eraStarted(s) && s.day >= dateToDay(ONLINE_FROM) && s.research.done.includes('agents');
}

export function onlineCost(s: GameState): number {
  return ONLINE_COST[Math.max(2026, Math.min(2027, yearOf(s.day)))];
}

/** Мощность, которая достаётся режиму: доля «Обучение», поделённая на проекты и сам режим. */
export function onlinePower(s: GameState): number {
  return pool(s, 'training') / (s.trainings.length + 1);
}

/** Прибавка за следующий закрытый месяц (с учётом предела и мощности). */
export function onlineNextGain(s: GameState, o: Pick<OnlineState, 'months' | 'gained'> | null = onlineState(s)): number {
  const months = o?.months ?? 0;
  const gained = o?.gained ?? 0;
  const power = Math.min(1, onlinePower(s) / ONLINE_POWER_REF);
  const raw = Math.round(ONLINE_GAIN * ONLINE_DECAY ** months * power);
  return Math.max(0, Math.min(ONLINE_MAX - gained, raw));
}

export function onlineStartError(s: GameState, modelId: string): string | null {
  if (!onlineUnlocked(s)) return 'Непрерывное обучение пока недоступно.';
  // После «Замедления» в развилке 2027 года (sim/eraFork.ts) комитет надзора режим не разрешает: иначе концовка
  // «Замедление» доставалась бы и лаборатории, которая сразу вернулась к гонке.
  if (s.era?.fork?.choice === 'slowdown') return 'После замедления комитет надзора не разрешает непрерывное обучение.';
  const m = s.models.find((x) => x.id === modelId);
  if (!m) return 'Нет такой модели.';
  const cur = onlineModel(s);
  if (cur) return cur.id === modelId ? 'Модель уже учится непрерывно.' : `Непрерывно учится «${cur.name}»: сначала выключите режим у неё.`;
  if (s.cash < onlineCost(s)) return 'Не хватает денег на подготовку данных.';
  return null;
}

/** Действие: включить непрерывное обучение модели. Деньги сразу, рост - с конца месяца. */
export function startOnline(s: GameState, modelId: string): Result {
  const err = onlineStartError(s, modelId);
  if (err) return { ok: false, error: err };
  spend(s, 'capex', onlineCost(s));
  eraState(s).online = { modelId, since: s.day, months: 0, gained: 0 };
  return { ok: true };
}

/** Действие: выключить режим. Набранное Эло остаётся, доля «Обучение» снова только для проектов. */
export function stopOnline(s: GameState): Result {
  if (!s.era?.online) return { ok: false, error: 'Непрерывного обучения нет.' };
  delete s.era.online;
  return { ok: true };
}

/** Конец месяца (из era.eraMonth): прибавка Эло и лишний красный флаг. */
export function onlineMonth(s: GameState): void {
  const o = onlineState(s);
  if (!o) return;
  const m = onlineModel(s)!;
  const gain = onlineNextGain(s, o);
  m.arenaElo += gain;
  o.gained += gain;
  o.months += 1;
  o.lastDay = s.day;
  o.lastGain = gain;
  changeRedFlags(s, ONLINE_FLAGS);
}
