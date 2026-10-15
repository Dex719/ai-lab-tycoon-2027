// Развилка 2027 года (AI 2027, «September 2027: Agent-4» и «October 2027: Government Oversight», концовки «Race»
// и «Slowdown»). Если лучшая модель лаборатории уже на переднем крае, а безопасностью заняты мало (доля «Безопасность»
// ниже SAFETY_OK или накопились красные флаги), в конце месяца с мая по октябрь 2027 года исследователи пишут служебную
// записку: модель ведёт себя на проверках не так, как в работе. Записка попадает в прессу, правительство создаёт
// комитет надзора, и лаборатория выбирает:
// - «Гонка»: модель остаётся в работе - она сильнее, но красные флаги копятся, репутация падает;
// - «Замедление»: модель откатывают и проверяют заново - она слабее, исследования на время дороже, флаги сброшены.
// По итогам партии - концовка (eraEnding): после «Гонки» без защиты весов от SL4 или с красными флагами - катастрофа.
// Развилка бывает один раз за партию, только в партии до 2027 года; случайности нет.

import { addModifier, awaitingEvent, triggerEvent } from './events';
import { bestElo, rivalFrontierElo } from './leaderboard';
import { securityLevel } from './securityLevels';
import { dateToDay } from './time';
import { changeRedFlags, eraEnabled, eraState, redFlags, SAFETY_OK, safetyShare } from './era';
import { onlineActive, stopOnline } from './eraOnline';
import type { GameState, PlayerModel } from './types';

/** id письма развилки (то же в data/eraEvents.ts). */
export const FORK_EVENT = 'era-misalignment';
/** Развилка возможна в конце месяцев с мая по октябрь 2027 года: последствия успевают сыграть до конца партии. */
export const FORK_FROM = '2027-05-01';
export const FORK_TO = '2027-10-31';
/** Модель на переднем крае: не слабее лучшей модели соперников минус столько Эло. */
export const FORK_ELO_MARGIN = 25;
/** Столько красных флагов - тревожный сигнал даже при доле «Безопасность» от SAFETY_OK. */
export const FORK_MIN_FLAGS = 3;

/** «Гонка»: модель дообучают дальше без пауз. */
export const RACE_ELO = 12;
export const RACE_FLAGS = 2;
export const RACE_REP = -4;
/** «Замедление»: откат к проверенной версии, проверки дольше. */
export const SLOW_ELO = 25;
export const SLOW_REP = 6;
export const SLOW_RESEARCH_MULT = 1.3;
export const SLOW_DAYS = 120;
const SLOW_MOD = 'era-fork-slowdown';

/** Катастрофа после «Гонки»: на конец партии столько красных флагов или защита весов ниже SL4. */
export const CATASTROPHE_FLAGS = 3;
export const CATASTROPHE_SL = 4;

export type ForkChoice = 'race' | 'slowdown';
export type EraEnding = 'race-catastrophe' | 'race' | 'slowdown';

/** Лучшая модель лаборатории (выпущенная или внутренняя): о ней записка. */
export function forkModel(s: GameState): PlayerModel | null {
  let best: PlayerModel | null = null;
  for (const m of s.models) if (!best || m.arenaElo > best.arenaElo) best = m;
  return best;
}

/** Причина, по которой развилки сейчас нет (null - условия выполнены). */
export function forkBlockReason(s: GameState): string | null {
  if (!eraEnabled(s)) return 'партия до 2024 года';
  if (s.era?.fork) return 'развилка уже была';
  if (s.day < dateToDay(FORK_FROM) || s.day > dateToDay(FORK_TO)) return 'не время';
  const m = forkModel(s);
  if (!m) return 'моделей нет';
  if (m.arenaElo < rivalFrontierElo(s) - FORK_ELO_MARGIN) return 'модель не на переднем крае';
  // Модель, которая учится непрерывно, меняется быстрее проверок: тревожный сигнал и при нормальной доле «Безопасность».
  if (safetyShare(s) >= SAFETY_OK && redFlags(s) < FORK_MIN_FLAGS && !onlineActive(s)) return 'безопасностью заняты достаточно';
  return null;
}

/** Конец месяца (после красных флагов эпохи): если условия выполнены - записка и письмо с выбором. */
export function forkMonth(s: GameState): void {
  if (forkBlockReason(s) !== null || awaitingEvent(s, FORK_EVENT)) return;
  const m = forkModel(s)!;
  eraState(s).fork = { day: s.day, modelId: m.id, modelName: m.name, choice: null };
  triggerEvent(s, FORK_EVENT);
}

/** Насколько DeepCent отстаёт от модели из записки (null - у DeepCent моделей нет). */
export function forkDeepcentGap(s: GameState): number | null {
  const f = s.era?.fork;
  const m = f ? s.models.find((x) => x.id === f.modelId) : null;
  const dc = bestElo(s, 'deepcent');
  if (!m || dc <= 0) return null;
  return Math.round(m.arenaElo - dc);
}

/** Выбор в письме развилки (data/eraEvents.ts). Репутация меняется и без записки в состоянии. */
export function applyFork(s: GameState, choice: ForkChoice): void {
  const e = eraState(s);
  const f = e.fork;
  const m = f ? s.models.find((x) => x.id === f.modelId) : undefined;
  if (choice === 'race') {
    s.reputation = Math.max(0, Math.min(100, s.reputation + RACE_REP));
    changeRedFlags(s, RACE_FLAGS);
    if (m) m.arenaElo += RACE_ELO;
  } else {
    s.reputation = Math.max(0, Math.min(100, s.reputation + SLOW_REP));
    changeRedFlags(s, -redFlags(s));
    if (m) m.arenaElo = Math.max(0, m.arenaElo - SLOW_ELO);
    addModifier(s, { id: SLOW_MOD, kind: 'researchCost', mult: SLOW_RESEARCH_MULT, untilDay: s.day + SLOW_DAYS });
    stopOnline(s); // откат: непрерывное обучение тоже останавливают
  }
  if (f) f.choice = choice;
}

/**
 * Концовка эпохи для итогового окна: null - развилки не было (обычная концовка). Не ответили на письмо до конца
 * партии - считается «Гонка» (вариант по умолчанию).
 */
export function eraEnding(s: GameState): EraEnding | null {
  const f = s.era?.fork;
  if (!f) return null;
  if (f.choice === 'slowdown') return 'slowdown';
  return redFlags(s) >= CATASTROPHE_FLAGS || securityLevel(s) < CATASTROPHE_SL ? 'race-catastrophe' : 'race';
}
