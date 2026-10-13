// Режим «История»: хранилище главы для React - состояние, скорость, игровой цикл, автосохранение, автопауза.

import { useSyncExternalStore } from 'react';
import * as storyActions from '../../sim/story/actions';
import { updateGoals } from '../../sim/story/chapter';
import { storyBlocked, storyDay, storyDays } from '../../sim/story/tick';
import type { StoryResult, StoryState } from '../../sim/story/types';
import type { Speed } from '../../sim/types';
import { getSettings } from '../settings';
import { readStorySlot, writeStorySlot, type StorySlotId } from './storySaves';

/** Миллисекунд на игровой день: глава короче основной игры, поэтому дни идут медленнее. */
export const STORY_TICK_MS: Record<1 | 2 | 4, number> = { 1: 1600, 2: 800, 4: 350 };

type Listener = () => void;

export class StoryStore {
  state: StoryState | null = null;
  speed: Speed = 0;
  lastSpeed: Exclude<Speed, 0> = 1;
  version = 0;
  pauseReason: string | null = null;
  autosaveError: string | null = null;
  /** Сцена остановила идущую игру: после неё время пойдёт само. */
  private resumeAfterScene = false;
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | null = null;

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getVersion = (): number => this.version;

  bump(): void {
    this.version++;
    for (const l of this.listeners) l();
  }

  start(s: StoryState): void {
    this.state = s;
    this.pauseReason = null;
    this.autosaveError = null;
    this.setSpeed(0);
    this.bump();
  }

  newStory(labName: string, playerName: string, seed = (Date.now() ^ 0x51077) >>> 0): void {
    this.start(storyActions.newStory(labName, playerName, seed));
  }

  loadSlot(id: StorySlotId): string | null {
    const r = readStorySlot(id);
    if (!r.ok) return r.error;
    this.start(r.state);
    return null;
  }

  saveToSlot(id: StorySlotId): boolean {
    return !!this.state && writeStorySlot(id, this.state);
  }

  quit(): void {
    this.setSpeed(0);
    this.state = null;
    this.pauseReason = null;
    this.bump();
  }

  dispatch<A extends unknown[]>(fn: (s: StoryState, ...args: A) => StoryResult | void, ...args: A): StoryResult {
    if (!this.state) return { ok: false, error: 'История не начата' };
    const r = fn(this.state, ...args) ?? { ok: true };
    updateGoals(this.state); // цель «купить карту» отмечается сразу, а не на следующий день
    this.afterChange();
    return r;
  }

  setSpeed(speed: Speed): void {
    this.speed = speed;
    if (speed !== 0) {
      this.lastSpeed = speed;
      this.pauseReason = null;
    }
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (speed !== 0) this.timer = setInterval(() => this.tick(), STORY_TICK_MS[speed]);
    this.bump();
  }

  togglePause(): void {
    const s = this.state;
    if (!s || storyBlocked(s)) return;
    this.setSpeed(this.speed === 0 ? this.lastSpeed : 0);
  }

  pauseForHidden(): void {
    if (!this.state || this.speed === 0 || !getSettings().pauseOnHidden) return;
    this.pauseReason = 'Вкладка была скрыта';
    this.setSpeed(0);
  }

  private tick(): void {
    const s = this.state;
    if (!s || storyBlocked(s)) return;
    const day = s.day;
    storyDay(s);
    // Плохие новости дня (сгорела карта, выбило автомат, сорван срок, обман) ставят на паузу.
    const bad = s.log.filter((l) => l.day === day && l.tone === 'bad');
    if (bad.length > 0 && getSettings().pauseOnImportant) {
      this.pauseReason = bad[0].text;
      this.setSpeed(0);
    }
    this.afterChange();
  }

  /** Перемотка на n дней (отладка и снимки экрана). */
  advance(n: number): number {
    if (!this.state) return 0;
    const done = storyDays(this.state, n);
    this.afterChange();
    return done;
  }

  private afterChange(): void {
    const s = this.state;
    if (!s) return;
    if (s.autosaveDue) {
      s.autosaveDue = false;
      this.autosaveError = writeStorySlot('auto', s) ? null : 'Автосохранение не удалось: хранилище браузера переполнено.';
    }
    if (storyBlocked(s) && this.speed !== 0) {
      // Сцена: время стоит, но скорость запомнена - после сцены игра продолжится сама.
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.speed = 0;
      this.resumeAfterScene = true;
    } else if (!storyBlocked(s) && this.resumeAfterScene) {
      this.resumeAfterScene = false;
      if (!s.chapterDone) {
        this.setSpeed(this.lastSpeed);
        return;
      }
    }
    this.bump();
  }
}

export const storyStore = new StoryStore();

export function useStory(): StoryState | null {
  useSyncExternalStore(storyStore.subscribe, storyStore.getVersion);
  return storyStore.state;
}

export function useStorySpeed(): Speed {
  useSyncExternalStore(storyStore.subscribe, storyStore.getVersion);
  return storyStore.speed;
}

export { storyActions };
