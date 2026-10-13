import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { botAct, type BotKind } from './sim/bots';
import { applyChoice, pendingChoice } from './sim/events';
import { advanceDay } from './sim/tick';
import { App } from './ui/App';
import { initRealNames } from './ui/realNamesDom';
import { actions, store } from './ui/store';
import { storyActions, storyStore } from './ui/story/storyStore';
import { botAct as storyBotAct } from './sim/story/bot';
import './ui/theme.css';
import './ui/responsive.css';

// Отладка и проверка агентом во встроенном браузере (NFR-4).
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__game = {
    store,
    actions,
    state: () => store.state,
    advance: (n: number) => store.advance(n),
    act: (name: keyof typeof actions, ...args: unknown[]) =>
      store.dispatch(actions[name] as (s: unknown, ...a: unknown[]) => never, ...args),
    // Автоигра ботом на n дней (выбор в письмах - первый вариант): быстро дойти до поздней игры.
    autoplay: (days: number, kind: BotKind = 'reasonable') => {
      const s = store.state;
      if (!s) return 0;
      let done = 0;
      while (done < days && !s.outcome) {
        const pending = pendingChoice(s);
        if (pending) {
          applyChoice(s, pending.id, 0);
          continue;
        }
        if (s.day % 7 === 0) botAct(s, kind);
        advanceDay(s);
        done++;
      }
      store.bump();
      return done;
    },
  };
  // Режим «История»: то же для главы (снимки экрана и проверка агентом).
  (window as unknown as Record<string, unknown>).__story = {
    store: storyStore,
    actions: storyActions,
    state: () => storyStore.state,
    advance: (n: number) => storyStore.advance(n),
    act: (name: keyof typeof storyActions, ...args: unknown[]) =>
      storyStore.dispatch(storyActions[name] as (s: unknown, ...a: unknown[]) => never, ...args),
    bot: (days: number) => {
      const s = storyStore.state;
      if (!s) return 0;
      let done = 0;
      while (done < days && !s.chapterDone) {
        storyBotAct(s);
        if (storyStore.advance(1) === 0 && !s.scenes.current) break;
        done++;
      }
      storyStore.bump();
      return done;
    },
  };
}

// Скрытая вкладка: браузер замедляет её таймеры, а игра за это время уходит вперёд (аренда, сроки, банкротство).
// Ставим на паузу и сами не продолжаем; blur не используем: окно может быть просто неактивным, но видимым.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    store.pauseForHidden();
    storyStore.pauseForHidden();
  }
});

initRealNames();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
