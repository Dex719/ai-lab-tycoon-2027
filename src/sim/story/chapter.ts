// Режим «История», глава 1: цели, условия сцен, применение выборов.

import { CARDS_GOAL, CHAPTER1_GOALS, EARN_GOAL, sceneDef, type SceneEffect } from '../../data/story/scenes';
import { formatMonth, dayToDate } from '../time';
import { addGoshaServerOffer, generateOffer } from './flea';
import { addStoryJob, takeJob } from './jobs';
import { installedCards, refreshTrip } from './rig';
import { addLog, clamp, earn, spend, STORY_START_DAY, usd } from './state';
import type { StoryResult, StoryState } from './types';

/** Выполнена ли цель главы сейчас. */
export function goalMet(s: StoryState, id: string): boolean {
  switch (id) {
    case 'firstJob':
      return s.jobs.computeCompleted >= 1;
    case 'flea':
      return s.flea.bought >= 1;
    case 'four':
      return installedCards(s).length >= CARDS_GOAL;
    case 'earn':
      return s.earned >= EARN_GOAL;
    case 'kegl':
      return s.contest.place !== null && s.contest.place <= 3;
    default:
      return false;
  }
}

/** Отметить выполненные цели (выполненная цель остаётся выполненной, даже если карту потом продали). */
export function updateGoals(s: StoryState): void {
  for (const g of CHAPTER1_GOALS) {
    if (s.goals[g.id] === undefined && goalMet(s, g.id)) {
      s.goals[g.id] = s.day;
      addLog(s, `Цель выполнена: ${g.label}`, 'good');
    }
  }
}

export function requiredGoalsDone(s: StoryState): boolean {
  return CHAPTER1_GOALS.every((g) => !g.required || s.goals[g.id] !== undefined);
}

/** Условия сцен по порядку проверки. Сцена показывается один раз. */
const TRIGGERS: { id: string; when: (s: StoryState) => boolean }[] = [
  { id: 'intro', when: () => true },
  { id: 'firstClient', when: (s) => !!s.scenes.flags.flowersDone },
  { id: 'gosha', when: (s) => s.day >= STORY_START_DAY + 9 || s.jobs.computeCompleted >= 1 },
  { id: 'bill', when: (s) => !!s.scenes.flags.billArrived },
  { id: 'breaker', when: (s) => s.power.trips >= 1 },
  { id: 'scam', when: (s) => !!s.scenes.flags.scammed },
  { id: 'server', when: (s) => seen(s, 'gosha') && s.day >= STORY_START_DAY + 40 && s.cash >= 300 },
  { id: 'kegl', when: (s) => s.day >= STORY_START_DAY + 50 && s.jobs.computeCompleted >= 2 },
  { id: 'ultimatum', when: (s) => s.momPatience <= 25 },
  { id: 'kirill', when: (s) => s.earned >= 4000 },
  { id: 'finale', when: (s) => requiredGoalsDone(s) && seen(s, 'kirill') },
];

export const SCENE_ORDER = TRIGGERS.map((t) => t.id);

export function seen(s: StoryState, id: string): boolean {
  return s.scenes.seen.includes(id);
}

/** Поставить в очередь сцены, условия которых выполнились. */
export function queueScenes(s: StoryState): void {
  for (const t of TRIGGERS) {
    if (seen(s, t.id) || s.scenes.queue.includes(t.id) || s.scenes.current === t.id) continue;
    if (t.when(s)) s.scenes.queue.push(t.id);
  }
  if (!s.scenes.current && s.scenes.queue.length > 0) s.scenes.current = s.scenes.queue.shift()!;
}

/** Применить эффект сцены или выбора. */
export function applyEffect(s: StoryState, e: SceneEffect): void {
  if (e.cash) {
    if (e.cash > 0) earn(s, e.cash, 'jobs');
    else spend(s, -e.cash, 'other');
  }
  if (e.rating) s.rating = clamp(s.rating + e.rating, 1, 5);
  if (e.mom) s.momPatience = clamp(s.momPatience + e.mom, 0, 100);
  for (const f of e.flags ?? []) s.scenes.flags[f] = true;
  if (e.eco !== undefined) s.rig.eco = e.eco;
  if (e.extension !== undefined) s.rig.extension = e.extension;
  if (e.momPaysHalf !== undefined) s.power.momPaysHalf = e.momPaysHalf;
  for (const j of e.jobs ?? []) addStoryJob(s, j);
  if (e.goshaOffer) generateOffer(s, 'gosha');
  if (e.goshaServer) addGoshaServerOffer(s);
  if (e.eco !== undefined || e.extension !== undefined) refreshTrip(s);
  if (e.contest) {
    const job = addStoryJob(s, 'contest');
    takeJob(s, job.id);
  }
  if (e.endChapter) s.chapterDone = true;
}

/** Действие: закрыть текущую сцену с выбором (или без него - choice = -1). */
export function chooseScene(s: StoryState, choice: number): StoryResult {
  const id = s.scenes.current;
  if (!id) return { ok: false, error: 'Сцены нет' };
  const def = sceneDef(id);
  if (!def) return { ok: false, error: 'Сцены нет' };
  const choices = def.choices ?? [];
  if (choices.length > 0 && (choice < 0 || choice >= choices.length)) return { ok: false, error: 'Выберите вариант' };
  if (def.effect) applyEffect(s, def.effect);
  if (choices.length > 0) applyEffect(s, choices[choice].effect);
  s.scenes.seen.push(id);
  s.scenes.current = null;
  if (s.scenes.queue.length > 0) s.scenes.current = s.scenes.queue.shift()!;
  else queueScenes(s);
  s.autosaveDue = true;
  return { ok: true };
}

/** Подстановки в тексте сцены. */
export function sceneText(s: StoryState, text: string): string {
  const d = dayToDate(s.day);
  return text
    .replaceAll('{name}', s.playerName)
    .replaceAll('{bill}', usd(s.power.lastBill))
    .replaceAll('{cash}', usd(s.cash))
    .replaceAll('{month}', formatMonth(d.year, d.month));
}
