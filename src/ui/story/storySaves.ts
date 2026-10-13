// Режим «История»: ячейки сохранений в браузере (свои ключи, сохранения основной игры не трогаются).

import { deserializeStory, serializeStory } from '../../sim/story/save';
import type { StoryState } from '../../sim/story/types';

export type StorySlotId = 'auto' | 1 | 2 | 3;
export const STORY_SLOTS: readonly StorySlotId[] = ['auto', 1, 2, 3];
export const STORY_MANUAL_SLOTS: readonly StorySlotId[] = [1, 2, 3];

const PREFIX = 'ailab.story.slot.';

export interface StorySlotMeta {
  labName: string;
  playerName: string;
  day: number;
  cash: number;
  chapter: number;
  chapterDone: boolean;
  savedAt: number;
}

export interface StorySlotInfo {
  id: StorySlotId;
  meta: StorySlotMeta | null;
  broken: boolean;
}

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function metaOf(s: StoryState): StorySlotMeta {
  return { labName: s.labName, playerName: s.playerName, day: s.day, cash: s.cash, chapter: s.chapter, chapterDone: s.chapterDone, savedAt: Date.now() };
}

export function writeStorySlot(id: StorySlotId, s: StoryState): boolean {
  try {
    localStorage.setItem(PREFIX + id, `{"v":1,"meta":${JSON.stringify(metaOf(s))},"state":${serializeStory(s)}}`);
    return true;
  } catch {
    return false;
  }
}

function readRaw(id: StorySlotId): { meta: StorySlotMeta | null; state: unknown; broken: boolean } {
  const raw = get(PREFIX + id);
  if (!raw) return { meta: null, state: null, broken: false };
  try {
    const d = JSON.parse(raw) as { v?: number; meta?: StorySlotMeta; state?: unknown };
    if (d.v === 1 && d.meta && d.state) return { meta: d.meta, state: d.state, broken: false };
  } catch {
    // ниже - повреждено
  }
  return { meta: null, state: null, broken: true };
}

export function listStorySlots(): StorySlotInfo[] {
  return STORY_SLOTS.map((id) => {
    const r = readRaw(id);
    return { id, meta: r.meta, broken: r.broken };
  });
}

/** Самая свежая ячейка истории (для «Продолжить историю») или null. */
export function latestStorySlot(): StorySlotId | null {
  let best: StorySlotInfo | null = null;
  for (const slot of listStorySlots()) {
    if (!slot.meta) continue;
    if (!best || slot.meta.savedAt > best.meta!.savedAt) best = slot;
  }
  return best?.id ?? null;
}

export function readStorySlot(id: StorySlotId): { ok: true; state: StoryState } | { ok: false; error: string } {
  const r = readRaw(id);
  if (r.broken) return { ok: false, error: 'Сохранение повреждено.' };
  if (!r.state) return { ok: false, error: 'Ячейка пуста.' };
  return deserializeStory(JSON.stringify(r.state));
}
