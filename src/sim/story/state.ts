// Режим «История»: начальное состояние главы 1 и мелкие общие помощники.

import { CARD_MODELS } from '../../data/story/hardware';
import { START_PC } from '../../data/story/parts';
import { dateToDay } from '../time';
import type { StoryLedger, StoryLog, StoryState } from './types';

export const STORY_START_DATE = '2019-06-01';
export const STORY_START_DAY = dateToDay(STORY_START_DATE);
export const STORY_START_CASH = 1000;
/** Сколько сообщений журнала храним. */
const LOG_MAX = 60;

export function emptyStoryLedger(): StoryLedger {
  return { jobs: 0, prizes: 0, hardware: 0, power: 0, other: 0 };
}

export function createStoryState(labName: string, playerName: string, seed: number): StoryState {
  return {
    kind: 'story',
    version: 2,
    chapter: 1,
    seed,
    rng: seed >>> 0,
    day: STORY_START_DAY,
    labName: labName.trim() || 'Нейрон',
    playerName: playerName.trim() || 'Саша',
    cash: STORY_START_CASH,
    earned: 0,
    rating: 3,
    momPatience: 80,
    rig: {
      stage: 'case',
      cards: [
        {
          id: 'c1',
          model: 'gtx1080ti',
          used: false,
          failPerMonth: 0,
          on: true,
          installed: true,
          boughtDay: STORY_START_DAY - 400,
          paid: CARD_MODELS.gtx1080ti.usedPrice,
        },
      ],
      nextCardNum: 2,
      eco: false,
      fan: false,
      extension: false,
      pc: { ...START_PC },
      spare: [],
    },
    power: { kwhMonth: 0, tripped: false, trips: 0, lastTripDay: null, momPaysHalf: false, lastBill: 0 },
    flea: { offers: [], deliveries: [], nextNum: 1, nextOfferDay: STORY_START_DAY + 10, bought: 0, scammed: 0 },
    jobs: { board: [], active: [], nextNum: 1, nextBoardDay: STORY_START_DAY + 3, completed: 0, computeCompleted: 0, failed: 0 },
    contest: { state: 'none', place: null },
    scenes: { seen: [], current: null, queue: [], flags: {} },
    goals: {},
    log: [],
    month: emptyStoryLedger(),
    chapterDone: false,
    autosaveDue: false,
  };
}

export function addLog(s: StoryState, text: string, tone: StoryLog['tone'] = 'info'): void {
  s.log.push({ day: s.day, text, tone });
  if (s.log.length > LOG_MAX) s.log.splice(0, s.log.length - LOG_MAX);
}

/** Деньги: доход. */
export function earn(s: StoryState, amount: number, kind: 'jobs' | 'prizes' | 'other'): void {
  s.cash += amount;
  if (kind !== 'other') s.earned += amount;
  s.month[kind] += amount;
}

/** Деньги: расход. */
export function spend(s: StoryState, amount: number, kind: 'hardware' | 'power' | 'other'): void {
  s.cash -= amount;
  s.month[kind] += amount;
}

/** $1 199, −$45 */
export function usd(n: number): string {
  const a = Math.round(Math.abs(n));
  // Разряды через неразрывный пробел: сумма не разрывается между строками.
  const body = String(a).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return `${n < 0 ? '−' : ''}$${body}`;
}

/** Целое в рамках. */
export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
