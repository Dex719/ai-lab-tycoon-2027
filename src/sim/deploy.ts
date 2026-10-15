// Эпоха 2025-2027: держать модель внутри лаборатории или выпустить (AI 2027, «Late 2025 - February 2027»).
// - Внутри: агенты-исследователи получают предел ускорения в INTERNAL_AGENTS_BOOST раз выше (era.ts), соперники модель
//   не видят. Выпуск даёт выручку и шумиху, но соперники покупают ответы модели через API и учатся на них
//   (дистилляция): их лучшие модели каждый месяц подтягиваются к её уровню.
// - Mini-версия (как Agent-1-mini): дистилляция своей модели в модель в 10 раз меньше - в 10 раз дешевле обслуживание,
//   Эло ниже на MINI_ELO_DROP. Выручка без раскрытия передней модели: соперники учатся только до уровня mini.
// Случайности здесь нет.

import { pool, rentPerDay } from './compute';
import { ELO_PER_CAP, MAX_TRAININGS, MINI_ELO_DROP, MINI_PARAMS_DIV, TRAIN_FLOP_PER_H100E_DAY } from './constants';
import { agentsModel, agentsMultiplier, agentsUnlocked, eraStarted, eraState } from './era';
import { addMail } from './events';
import { releaseHypeBonus } from './leaderboard';
import { findRivalDef } from './rivals';
import { rivalDayIn, rivalEloIn } from './rivalry';
import { gameEndDay } from './time';
import { archFor, planFlop, tierOf, trainingPoolPerRun, trainOverhead } from './training';
import type { DomainId, GameState, LabId, PlayerModel, Result, RivalModelDef, TrainingPlan } from './types';
import { DOMAINS } from './types';

// ---------- Дистилляция выпущенных моделей ----------

/** Какую долю разрыва до уровня учителя модель соперника закрывает за месяц. */
export const DISTILL_RATE = 0.2;
/** Больше стольких Эло в месяц одна модель от дистилляции не получает. */
export const DISTILL_MAX_MONTH = 25;
/** Ученик остаётся слабее учителя хотя бы на столько Эло. */
export const DISTILL_MARGIN = 20;
/** В последние дни партии соперники не усиливаются (как в rivalry.ts): планка победы не уплывает. */
export const DISTILL_QUIET_DAYS = 90;
/** Учится только свежая модель лаборатории: вышла не раньше чем столько дней назад. */
export const DISTILL_FRESH_DAYS = 365;
/** Одна модель соперника получает от дистилляции не больше стольких Эло за всё время. */
export const DISTILL_MODEL_MAX = 60;

/** Модель игрока в продаже (API или подписка): её ответы видят клиенты, а с ними и соперники. */
function onSale(m: PlayerModel): boolean {
  return m.releasedDay !== null && (m.onApi || m.onSubs);
}

/** Самая сильная модель игрока в продаже: на ней учатся соперники (null - ничего не продаётся). */
export function teacherModel(s: GameState): PlayerModel | null {
  let best: PlayerModel | null = null;
  for (const m of s.models) if (onSale(m) && (!best || m.arenaElo > best.arenaElo)) best = m;
  return best;
}

/** Эло, до которого соперники могут учиться на моделях игрока: лучшая модель в продаже (0 - ничего не продаётся). */
export function publicElo(s: GameState): number {
  return teacherModel(s)?.arenaElo ?? 0;
}

export interface LabFrontier {
  lab: LabId;
  def: RivalModelDef;
  elo: number;
}

/**
 * Лучшая свежая модель каждой лаборатории по API (вышла за последние DISTILL_FRESH_DAYS дней; Эло с поправками
 * и прибавками эпохи). Лаборатория без свежих моделей на ответах игрока не учится.
 */
export function labFrontiers(s: GameState): LabFrontier[] {
  const best = new Map<LabId, LabFrontier>();
  for (const id of s.rivalsReleased) {
    const def = findRivalDef(id);
    if (!def || !def.api || def.announcedOnly) continue;
    if (s.day - rivalDayIn(s, def) > DISTILL_FRESH_DAYS) continue;
    const elo = rivalEloIn(s, def);
    const cur = best.get(def.lab);
    if (!cur || elo > cur.elo) best.set(def.lab, { lab: def.lab, def, elo });
  }
  return [...best.values()];
}

/**
 * Сколько Эло модель соперника с Эло rivalElo получит за месяц, если открытая модель игрока - teacherElo;
 * already - сколько она уже получила (всего не больше DISTILL_MODEL_MAX).
 */
export function distillGain(rivalElo: number, teacherElo: number, already = 0): number {
  const gap = teacherElo - DISTILL_MARGIN - rivalElo;
  const room = DISTILL_MODEL_MAX - already;
  if (!(gap > 0) || !(room > 0)) return 0;
  return Math.min(DISTILL_MAX_MONTH, room, Math.max(1, Math.round(gap * DISTILL_RATE)));
}

function distilled(s: GameState, id: string): number {
  return s.era?.distill?.[id] ?? 0;
}

export interface DistillRow {
  lab: LabId;
  name: string;
  elo: number;
  /** Прибавка за первый месяц. */
  gain: number;
  /** Выше этого Эло модель от дистилляции не поднимется. */
  ceiling: number;
}

/**
 * Прогноз для решения о выпуске: модели соперников, которые начнут учиться на модели с Эло teacherElo (или будут
 * учиться быстрее, чем на нынешней открытой модели). Сначала самые большие прибавки.
 */
export function distillPreview(s: GameState, teacherElo: number): DistillRow[] {
  const now = publicElo(s);
  const out: DistillRow[] = [];
  for (const f of labFrontiers(s)) {
    const already = distilled(s, f.def.id);
    const gain = distillGain(f.elo, teacherElo, already);
    if (gain <= 0 || gain <= distillGain(f.elo, now, already)) continue;
    const ceiling = Math.min(teacherElo - DISTILL_MARGIN, f.elo + DISTILL_MODEL_MAX - already);
    out.push({ lab: f.lab, name: f.def.gameName, elo: f.elo, gain, ceiling });
  }
  return out.sort((a, b) => b.gain - a.gain || a.name.localeCompare(b.name));
}

/** Кто учится на открытой модели игрока прямо сейчас: модели соперников и прибавка за следующий месяц. */
export function currentLearners(s: GameState): { name: string; lab: LabId; gain: number }[] {
  const teacher = teacherModel(s);
  if (!teacher || !eraStarted(s) || s.day > gameEndDay(s) - DISTILL_QUIET_DAYS) return [];
  const out: { name: string; lab: LabId; gain: number }[] = [];
  for (const f of labFrontiers(s)) {
    const gain = distillGain(f.elo, teacher.arenaElo, distilled(s, f.def.id));
    if (gain > 0) out.push({ name: f.def.gameName, lab: f.lab, gain });
  }
  return out.sort((a, b) => b.gain - a.gain || a.name.localeCompare(b.name));
}

/**
 * Конец месяца (с 2025 года): лучшая модель каждой лаборатории ниже открытой модели игрока подтягивается к ней
 * (distillGain). Первый раз для каждой открытой модели - письмо. В последние DISTILL_QUIET_DAYS дней ничего не меняется.
 */
export function distillMonth(s: GameState): void {
  if (!eraStarted(s) || s.day > gameEndDay(s) - DISTILL_QUIET_DAYS) return;
  const teacher = teacherModel(s);
  if (!teacher) return;
  const e = eraState(s);
  const rows: string[] = [];
  for (const f of labFrontiers(s)) {
    const gain = distillGain(f.elo, teacher.arenaElo, distilled(s, f.def.id));
    if (gain <= 0) continue;
    e.distill = e.distill ?? {};
    e.distill[f.def.id] = (e.distill[f.def.id] ?? 0) + gain;
    rows.push(`${f.def.gameName} +${gain} Эло`);
  }
  if (rows.length === 0) return;
  const mailed = (e.distillMailed = e.distillMailed ?? []);
  if (mailed.includes(teacher.id)) return;
  mailed.push(teacher.id);
  addMail(s, {
    kind: 'rival',
    title: `Соперники учатся на «${teacher.name}»`,
    body:
      `Лаборатории покупают ответы модели «${teacher.name}» через API и обучают на них свои модели. ` +
      `За месяц: ${rows.join(', ')}. Пока «${teacher.name}» в продаже, их модели подтягиваются к её уровню, ` +
      `но не выше ${Math.round(teacher.arenaElo - DISTILL_MARGIN)} Эло.`,
  });
}

// ---------- Решение о выпуске ----------

export interface DeployPreview {
  /** Множитель скорости исследований от агентов сейчас и после выпуска модели. */
  agentsNow: number;
  agentsAfter: number;
  /** Агенты работают на этой модели. */
  agentsOnThis: boolean;
  /** Шумиха от выпуска. */
  hype: number;
  /** Кто начнёт учиться на модели. */
  distill: DistillRow[];
}

/** Шумиха, которую даст выпуск модели сегодня (как в actions.releaseModel). */
export function releaseHypePreview(s: GameState, m: PlayerModel): number {
  if (m.releasedDay !== null) return 0;
  const saved = { releasedDay: m.releasedDay, onApi: m.onApi };
  m.releasedDay = s.day;
  m.onApi = true;
  try {
    return releaseHypeBonus(s, { kind: 'player', id: m.id });
  } finally {
    m.releasedDay = saved.releasedDay;
    m.onApi = saved.onApi;
  }
}

/** Последствия выпуска невыпущенной модели: агенты, шумиха, дистилляция. */
export function deployPreview(s: GameState, m: PlayerModel): DeployPreview {
  const agentsNow = agentsMultiplier(s);
  return {
    agentsNow,
    agentsAfter: agentsMultiplier(s, m.id),
    agentsOnThis: agentsUnlocked(s) && pool(s, 'agents') > 0 && agentsModel(s)?.id === m.id,
    hype: releaseHypePreview(s, m),
    distill: distillPreview(s, m.arenaElo),
  };
}

// ---------- Mini-версия ----------

/** Название mini-версии: «Имя-mini», не длиннее 40 символов. */
export function miniName(parent: Pick<PlayerModel, 'name'>): string {
  const tail = '-mini';
  return `${parent.name.slice(0, 40 - tail.length)}${tail}`;
}

/** План дистилляции: в MINI_PARAMS_DIV раз меньше параметров, те же данные и контекст, без RLHF и подгонки (их даёт учитель). */
export function miniPlan(s: GameState, parent: PlayerModel): TrainingPlan {
  const paramsB = parent.plan.paramsB / MINI_PARAMS_DIV;
  return {
    name: miniName(parent),
    paramsB,
    tokensB: parent.plan.tokensB,
    mix: { ...parent.plan.mix },
    benchShare: 0,
    benchTargets: [],
    rlhf: false,
    context: parent.plan.context,
    tier: tierOf(paramsB, s.day),
  };
}

/** Почему mini-версию сейчас не сделать (null - можно). */
export function miniError(s: GameState, parent: PlayerModel): string | null {
  if (!eraStarted(s)) return 'Mini-версии пока недоступны.';
  if (parent.miniOf) return 'Это уже mini-версия.';
  if (s.models.some((m) => m.miniOf === parent.id)) return 'Mini-версия этой модели уже есть.';
  if (s.trainings.some((t) => t.miniOf === parent.id)) return 'Mini-версия этой модели уже обучается.';
  if (!s.research.done.includes('distill')) return 'Нужно исследование «Дистилляция».';
  if (s.trainings.length >= MAX_TRAININGS) return 'Одновременно идут не больше двух проектов обучения.';
  return null;
}

export interface MiniEstimate {
  /** Срок при нынешней доле «Обучение» (null - нет мощности). */
  days: number | null;
  /** Аренда доли «Обучение» за срок, которая придётся на этот проект. */
  cost: number | null;
  /** Мощность на проект, H100e. */
  power: number;
  elo: number;
  paramsB: number;
}

export function miniEstimate(s: GameState, parent: PlayerModel): MiniEstimate {
  const plan = miniPlan(s, parent);
  const flop = planFlop(plan, trainOverhead(s.day));
  const power = trainingPoolPerRun(s, 1);
  const perDay = power * TRAIN_FLOP_PER_H100E_DAY;
  const days = perDay > 0 && flop > 0 ? Math.max(1, Math.ceil(flop / perDay)) : null;
  const rentDay = (rentPerDay(s) * s.compute.alloc.training) / (s.trainings.length + 1);
  return { days, cost: days !== null ? rentDay * days : null, power, elo: parent.arenaElo - MINI_ELO_DROP, paramsB: plan.paramsB };
}

/** Действие: начать дистилляцию mini-версии модели parentId (проект обучения на доле «Обучение»). */
export function startMini(s: GameState, parentId: string): Result {
  const parent = s.models.find((m) => m.id === parentId);
  if (!parent) return { ok: false, error: 'Нет такой модели.' };
  const err = miniError(s, parent);
  if (err) return { ok: false, error: err };
  const plan = miniPlan(s, parent);
  s.trainings.push({
    id: `t${s.nextRunNum++}`,
    failed: false,
    plan,
    arch: archFor(s),
    algoLevel: parent.algoLevel,
    techs: [...(parent.techs ?? [])],
    flopTotal: planFlop(plan, trainOverhead(s.day)),
    flopDone: 0,
    startedDay: s.day,
    failAtFraction: null, // дистилляция готовой модели не срывается
    failPenalty: 0,
    miniOf: parent.id,
  });
  return { ok: true };
}

/** Способности mini-версии: у учителя минус MINI_ELO_DROP / ELO_PER_CAP в каждой области (Эло ниже ровно на MINI_ELO_DROP). */
export function miniCaps(parent: PlayerModel): Record<DomainId, number> {
  const drop = MINI_ELO_DROP / ELO_PER_CAP;
  const caps = {} as Record<DomainId, number>;
  for (const d of DOMAINS) caps[d] = Math.max(0, parent.caps[d] - drop);
  return caps;
}
