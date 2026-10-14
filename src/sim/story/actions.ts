// Режим «История»: действия игрока одним списком (для хранилища интерфейса и отладки).

import { queueScenes } from './chapter';
import { createStoryState } from './state';
import type { StoryResult, StoryState } from './types';

export { buyFan, buyShopCard, buyStage, sellCard, setEco, toggleCard } from './rig';
export { buyOffer, haggle } from './flea';
export { buyPart, installSpare, mountCard, sellSpare, setRam, swapCard, unmountCard } from './pc';
export { cancelJob, takeJob } from './jobs';
export { chooseScene } from './chapter';

/** Новая глава 1: состояние и первая сцена на экране. */
export function newStory(labName: string, playerName: string, seed: number): StoryState {
  const s = createStoryState(labName, playerName, seed);
  queueScenes(s);
  return s;
}

/** Действие: остаться в главе после финала (свободная игра до главы 2). */
export function stayInChapter(s: StoryState): StoryResult {
  if (!s.chapterDone) return { ok: false, error: 'Глава ещё идёт' };
  s.scenes.flags.freePlay = true;
  return { ok: true };
}
