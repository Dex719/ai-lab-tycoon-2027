// Данные для концепта, собранные из симуляции: гонка по лабораториям, отметки на линейке времени, подписи.
// Ничего не считает заново: только группирует то, что уже отдают sim/ и ui/race.ts.

import { LABS } from '../data/labs';
import { TRAIN_FLOP_PER_H100E_DAY } from '../sim/constants';
import { TECHS } from '../sim/research';
import { trainingPoolPerRun } from '../sim/training';
import { arenaStanding, type ArenaStanding, type RaceMetric } from '../sim/leaderboard';
import { findRivalDefIn, rivalDayIn } from '../sim/rivalry';
import type { GameState, HypeOwner, TrainingRun } from '../sim/types';
import { raceMetricOf, raceRows } from '../ui/race';

export function labName(s: GameState, owner: HypeOwner): string {
  if (owner === 'player') return s.labName;
  return LABS.find((l) => l.id === owner)?.name ?? owner;
}

export interface LabMark {
  owner: HypeOwner;
  lab: string;
  model: string;
  value: number;
  rank: number | null;
}

export interface RaceView {
  metric: RaceMetric;
  /** Лучшая модель каждой лаборатории в зачёте, по убыванию показателя. */
  labs: LabMark[];
  standing: ArenaStanding | null;
}

function safe<T>(f: () => T): T | null {
  try {
    return f();
  } catch {
    return null;
  }
}

export function raceView(s: GameState): RaceView | null {
  const metric = raceMetricOf(s);
  if (!metric) return null;
  const rows = raceRows(s, metric).filter((r) => r.counted);
  const seen = new Set<HypeOwner>();
  const labs: LabMark[] = [];
  for (const r of rows) {
    if (seen.has(r.owner)) continue;
    seen.add(r.owner);
    labs.push({ owner: r.owner, lab: labName(s, r.owner), model: r.row.name, value: r.value, rank: r.rank });
  }
  return { metric, labs, standing: safe(() => arenaStanding(s)) };
}

export function metricUnit(m: RaceMetric): string {
  return m.kind === 'arena' ? 'Эло' : 'балла';
}

export function metricTitle(m: RaceMetric): string {
  return m.kind === 'arena' ? 'по Эло на «Арене»' : `по тесту ${m.name}`;
}

export function fmtValue(m: RaceMetric, v: number): string {
  return m.kind === 'arena' ? String(Math.round(v)) : v.toFixed(1).replace('.', ',');
}

/** Отметки на линейке времени: выходы моделей соперников (снизу) и ваших моделей (сверху). */
export interface TimeMark {
  day: number;
  label: string;
  mine: boolean;
}

export function timeMarks(s: GameState): TimeMark[] {
  const out: TimeMark[] = [];
  for (const id of s.rivalsReleased) {
    const def = findRivalDefIn(id);
    if (!def || def.announcedOnly) continue;
    out.push({ day: rivalDayIn(s, def), label: def.gameName, mine: false });
  }
  for (const m of s.models) out.push({ day: m.releasedDay ?? m.trainedDay, label: m.name, mine: true });
  return out;
}

/** «3-е», «1-е». */
export function ordinal(n: number): string {
  return `${n}-е`;
}

/** Дней до конца обучения при текущей доле «Обучение»; null - мощности нет. */
export function runEta(s: GameState, t: TrainingRun): number | null {
  const perDay = trainingPoolPerRun(s) * TRAIN_FLOP_PER_H100E_DAY;
  const left = Math.max(0, t.flopTotal - t.flopDone);
  return perDay > 0 ? Math.max(1, Math.ceil(left / perDay)) : null;
}

export function techName(id: string): string {
  return TECHS.find((t) => t.id === id)?.name ?? id;
}

