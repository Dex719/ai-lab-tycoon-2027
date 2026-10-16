// Концепт нового оформления «Ведомость»: отдельная страница redesign.html, та же симуляция и то же хранилище,
// что у основной игры. Основная игра (index.html, src/ui) не меняется.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { botAct, type BotKind } from '../sim/bots';
import { applyChoice, pendingChoice } from '../sim/events';
import { advanceDay } from '../sim/tick';
import { actions, store } from '../ui/store';
import { App } from './App';
import './redesign.css';

// Отладка и проверка агентом: тот же крючок, что в основной игре.
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__game = {
    store,
    actions,
    state: () => store.state,
    advance: (n: number) => store.advance(n),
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
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) store.pauseForHidden();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
