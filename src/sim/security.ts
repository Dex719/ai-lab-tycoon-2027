// Эпоха 2025-2027: защита весов и кражи (AI 2027, «Mid 2026: China Wakes Up» и «February 2027: China Steals Agent-2»).
// Раз в месяц разведка, работающая на DeepCent, может попытаться украсть веса лучшей модели лаборатории. Попытка
// тем вероятнее, чем сильнее модель обгоняет модели DeepCent и чем быстрее агенты ведут исследования; удаётся она
// тем реже, чем выше уровень защиты (SL2-SL5, securityLevels.ts). Украденная модель через месяц выходит у DeepCent
// (data/eraStolenModels.ts) почти на уровне оригинала и ещё несколько месяцев растёт. Свой поток случайных чисел - s.era.rng.

import { STOLEN_MODELS } from '../data/eraStolenModels';
import { agentsMultiplier, eraStarted, eraState } from './era';
import { STOLEN_ELO_LOSS } from './eraBoost';
import { onlineActive, ONLINE_THEFT_MULT } from './eraOnline';
import { addMail, awaitingEvent, triggerEvent } from './events';
import { releaseHypeBonus } from './leaderboard';
import { nextRandom } from './rng';
import { findRivalDef, rivalPrice } from './rivals';
import { rivalEloIn } from './rivalry';
import { paidLevel, securityDef, securityLevel, SL_MAX, SL_MIN } from './securityLevels';
import { formatDate, gameEndDay } from './time';
import type { GameState, PlayerModel, Result, StolenModel } from './types';

/** Попыток нет, пока лучшая модель лаборатории обгоняет лучшую модель DeepCent меньше чем на столько Эло. */
export const THEFT_MIN_LEAD = 20;
/** Шанс попытки в месяц: основа, за каждые 100 Эло отрыва от DeepCent и за каждую единицу ускорения агентов сверх ×1. */
export const THEFT_BASE = 0.04;
export const THEFT_PER_100_ELO = 0.1;
export const THEFT_PER_AGENTS = 0.01;
export const THEFT_ATTEMPT_MAX = 0.3;
/** Пока Китай не собрал лаборатории вокруг DeepCent (письмо «Китай объединяет лаборатории»), попытки вдвое реже. */
export const THEFT_BEFORE_CDZ = 0.5;
export const CDZ_EVENT = 'era-china-cdz';
/** Через столько дней после кражи DeepCent выпускает свою версию модели. */
export const THEFT_DEPLOY_DAYS = 30;
/** После выпуска версия DeepCent растёт на столько Эло в месяц, но не больше чем на THEFT_GROWTH_MAX. */
export const THEFT_GROWTH_MONTH = 8;
export const THEFT_GROWTH_MAX = 24;
/** За столько дней до конца партии попыток уже нет: версия DeepCent должна выйти до тихих последних 90 дней. */
export const THEFT_QUIET_DAYS = 120;
/** Тихие дни в конце партии: соперники не усиливаются (как в rivalry.ts). */
const QUIET_END_DAYS = 90;
/** Государство помогает с защитой столько дней (письмо о краже, «Сообщить государству»). */
export const GUARD_DAYS = 180;
/** Ответные кибератаки государства задерживают выпуск версии DeepCent на столько дней. */
export const SABOTAGE_DAYS = 20;

/** Письма о краже: обычное и для уровня SL5 (поднимать уже некуда). */
export const THEFT_EVENT = 'era-weights-stolen';
export const THEFT_EVENT_MAX = 'era-weights-stolen-max';

// ---------- Шансы ----------

/** Модель, которую украдут: самая сильная у лаборатории (выпущенная или нет). */
export function theftTarget(s: GameState): PlayerModel | null {
  let best: PlayerModel | null = null;
  for (const m of s.models) if (!best || m.arenaElo > best.arenaElo) best = m;
  return best;
}

/**
 * Лучшая модель DeepCent (с поправками и версиями украденных моделей); null - моделей нет. Версия украденной модели,
 * которую DeepCent ещё готовит (pending), тоже считается: второй раз ту же модель не крадут.
 */
export function deepcentBest(s: GameState): { name: string; elo: number; pending: boolean } | null {
  let best: { name: string; elo: number; pending: boolean } | null = null;
  for (const id of s.rivalsReleased) {
    const def = findRivalDef(id);
    if (!def || def.lab !== 'deepcent' || def.announcedOnly) continue;
    const elo = rivalEloIn(s, def);
    if (!best || elo > best.elo) best = { name: def.gameName, elo, pending: false };
  }
  for (const st of s.era?.stolen ?? []) {
    if (s.rivalsReleased.includes(st.id)) continue;
    const elo = st.elo - STOLEN_ELO_LOSS + st.growth;
    if (!best || elo > best.elo) best = { name: findRivalDef(st.id)?.gameName ?? st.id, elo, pending: true };
  }
  return best;
}

/** Отрыв лучшей модели лаборатории от лучшей модели DeepCent, Эло (минус - DeepCent впереди). */
export function theftLead(s: GameState): number {
  const target = theftTarget(s);
  if (!target) return Number.NEGATIVE_INFINITY;
  return target.arenaElo - (deepcentBest(s)?.elo ?? 0);
}

function quietNow(s: GameState): boolean {
  return s.day > gameEndDay(s) - THEFT_QUIET_DAYS;
}

/** Причина, по которой попыток сейчас нет (для интерфейса), или null - попытки возможны. */
export function theftQuietReason(s: GameState): string | null {
  if (!eraStarted(s)) return 'Кражи весов начнутся позже';
  if (!theftTarget(s)) return 'У лаборатории пока нет моделей';
  if ((s.era?.stolen?.length ?? 0) >= STOLEN_MODELS.length) return 'DeepCent больше не охотится за весами';
  if (quietNow(s)) return 'До конца партии меньше 120 дней: новых попыток не будет';
  const lead = theftLead(s);
  if (lead < 0) return 'Модели DeepCent сильнее вашей: красть нечего';
  if (lead < THEFT_MIN_LEAD) return `Ваша модель обгоняет DeepCent меньше чем на ${THEFT_MIN_LEAD} Эло: красть нечего`;
  return null;
}

/** Шанс попытки кражи в этом месяце. */
export function theftAttemptChance(s: GameState): number {
  if (theftQuietReason(s) !== null) return 0;
  const lead = Math.min(3, theftLead(s) / 100);
  const a = THEFT_BASE + THEFT_PER_100_ELO * lead + THEFT_PER_AGENTS * Math.max(0, agentsMultiplier(s) - 1);
  // Модель, которая учится непрерывно, ценнее для воров: её веса каждый день новые (sim/eraOnline.ts).
  const online = onlineActive(s) ? ONLINE_THEFT_MULT : 1;
  return Math.min(THEFT_ATTEMPT_MAX, a * online) * (s.firedEvents.includes(CDZ_EVENT) ? 1 : THEFT_BEFORE_CDZ);
}

/** Доля попыток, которые удаются при уровне защиты level (по умолчанию - действующий уровень). */
export function theftSuccessChance(s: GameState, level = securityLevel(s)): number {
  return securityDef(level).success;
}

/** Шанс, что веса украдут в этом месяце: попытка × успех. */
export function theftChance(s: GameState, level = securityLevel(s)): number {
  return theftAttemptChance(s) * theftSuccessChance(s, level);
}

// ---------- Действия ----------

export function securityLevelError(s: GameState, level: number): string | null {
  if (!eraStarted(s)) return 'Уровни защиты пока недоступны.';
  if (!Number.isInteger(level) || level < SL_MIN || level > SL_MAX) return 'Нет такого уровня защиты.';
  if (level === paidLevel(s)) return 'Этот уровень уже выбран.';
  return null;
}

/** Действие: выбрать уровень защиты. Расходы - с завтрашнего дня, в «Зарплатах и офисе». */
export function setSecurityLevel(s: GameState, level: number): Result {
  const err = securityLevelError(s, level);
  if (err) return { ok: false, error: err };
  eraState(s).sl = level;
  return { ok: true };
}

// ---------- Месяц и день ----------

/** Последняя кража (для письма и газетной полосы). */
export function lastTheft(s: GameState): StolenModel | null {
  const list = s.era?.stolen ?? [];
  return list.length > 0 ? list[list.length - 1] : null;
}

/**
 * Конец месяца (с 2025 года): версии украденных моделей у DeepCent растут; бросок на попытку кражи и на её успех.
 * Пока игрок не ответил на письмо о прошлой краже, новых попыток нет.
 */
export function securityMonth(s: GameState): void {
  if (!eraStarted(s)) return;
  const e = eraState(s);
  for (const st of e.stolen ?? []) {
    if (st.deployDay <= s.day && s.day <= gameEndDay(s) - QUIET_END_DAYS && st.growth < THEFT_GROWTH_MAX) {
      st.growth = Math.min(THEFT_GROWTH_MAX, st.growth + THEFT_GROWTH_MONTH);
    }
  }
  if (awaitingEvent(s, THEFT_EVENT) || awaitingEvent(s, THEFT_EVENT_MAX)) return;
  const attempt = theftAttemptChance(s);
  if (!(attempt > 0) || nextRandom(e) >= attempt) return;
  const target = theftTarget(s) as PlayerModel;
  const level = securityLevel(s);
  const stolen = nextRandom(e) < theftSuccessChance(s, level);
  (e.attempts = e.attempts ?? []).push({ day: s.day, stolen, modelName: target.name, level });
  if (!stolen) {
    addMail(s, {
      kind: 'event',
      title: 'Попытка кражи весов отражена',
      body:
        `Защита ${securityDef(level).name} остановила попытку вывезти веса модели «${target.name}». ` +
        'Следы ведут к группе, которая работает на DeepCent.',
    });
    return;
  }
  const def = STOLEN_MODELS[(e.stolen ?? []).length];
  (e.stolen = e.stolen ?? []).push({
    id: def.id,
    modelId: target.id,
    modelName: target.name,
    elo: target.arenaElo,
    day: s.day,
    deployDay: s.day + THEFT_DEPLOY_DAYS,
    growth: 0,
  });
  triggerEvent(s, level >= SL_MAX ? THEFT_EVENT_MAX : THEFT_EVENT);
}

/** Ежедневно: DeepCent выпускает версию украденной модели в её день. */
export function securityDay(s: GameState): void {
  for (const st of s.era?.stolen ?? []) {
    if (st.deployDay > s.day || s.rivalsReleased.includes(st.id)) continue;
    const def = findRivalDef(st.id);
    if (!def) continue;
    s.rivalry.extra[st.id] = s.day;
    s.rivalsReleased.push(st.id);
    const bonus = releaseHypeBonus(s, { kind: 'rival', id: st.id });
    s.hype.deepcent = Math.min(100, (s.hype.deepcent ?? 0) + bonus);
    addMail(s, {
      kind: 'rival',
      important: true,
      title: `DeepCent выпустила ${def.gameName}`,
      body:
        `Модель построена на весах «${st.modelName}», украденных ${formatDate(st.day)}. ` +
        `Эло на «Арене» - ≈${Math.round(rivalEloIn(s, def))}, цена API - $${String(Math.round(rivalPrice(def, s.day) * 100) / 100).replace('.', ',')} за 1 млн токенов. ` +
        'DeepCent продолжает дообучать её на своих данных.',
    });
  }
}

/** Эло версии DeepCent на день выпуска для письма о краже. */
export function stolenStartElo(st: StolenModel): number {
  return st.elo - STOLEN_ELO_LOSS;
}

/** Для письма о краже: «Сообщить государству» - государство держит защиту на уровень выше, атаки задерживают DeepCent. */
export function reportTheft(s: GameState): void {
  const e = eraState(s);
  e.guardUntil = s.day + GUARD_DAYS;
  const st = lastTheft(s);
  if (st && !s.rivalsReleased.includes(st.id)) st.deployDay += SABOTAGE_DAYS;
}

/** Для письма о краже: поднять защиту на уровень (если есть куда). */
export function raiseSecurity(s: GameState): void {
  const e = eraState(s);
  e.sl = Math.min(SL_MAX, paidLevel(s) + 1);
}
