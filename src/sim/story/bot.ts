// Режим «История»: простой бот для проверки баланса главы и быстрой перемотки при отладке.

import { CARD_MODELS, FAN_PRICE, RIG_STAGE_DEFS } from '../../data/story/hardware';
import { sceneDef } from '../../data/story/scenes';
import { chooseScene } from './chapter';
import { buyOffer, buyProblem, haggle, offerOpen } from './flea';
import { playerPay, takeJob, takeProblem } from './jobs';
import { buyFan, buyShopCard, buyStage, cardModel, effectiveTflops, loadWatts, nextStage, placeProblem, powerLevel, powerLimit, roomTemp, shopCards, setEco } from './rig';
import { storyBlocked, storyDay } from './tick';
import type { StoryState } from './types';

export interface BotOptions {
  /** Номер выбора в сценах (если такого нет - первый). */
  choice?: number;
  /** Запас денег, который бот не тратит на железо. */
  reserve?: number;
}

/** Один ход бота: сцены, заказы, покупки. */
export function botAct(s: StoryState, opts: BotOptions = {}): void {
  const reserve = opts.reserve ?? 250;
  while (s.scenes.current) {
    const def = sceneDef(s.scenes.current);
    const n = def?.choices?.length ?? 0;
    chooseScene(s, n === 0 ? -1 : Math.min(opts.choice ?? 0, n - 1));
  }

  // Заказы: ручной, если рук свободны; на картах - если успеваем к сроку.
  const tf = Math.max(1, effectiveTflops(s));
  for (const j of [...s.jobs.board].sort((a, b) => playerPay(s, b) / b.days - playerPay(s, a) / a.days)) {
    if (takeProblem(s, j)) continue;
    if (j.kind === 'compute') {
      const queued = s.jobs.active.filter((x) => x.kind !== 'manual').reduce((sum, x) => sum + Math.max(0, x.work - x.done), 0);
      if ((queued + j.work) / tf > j.days * 0.9) continue;
    }
    takeJob(s, j.id);
  }

  // Железо: место, вентилятор, карты.
  if (s.rig.cards.length >= RIG_STAGE_DEFS[s.rig.stage].slots) {
    const next = nextStage(s);
    if (next && next !== 'rack' && s.cash - RIG_STAGE_DEFS[next].price > reserve) buyStage(s, next);
  }
  if (!s.rig.fan && roomTemp(s) > 31 && s.cash > FAN_PRICE + reserve) buyFan(s);
  for (const o of [...s.flea.offers]) {
    if (!offerOpen(s, o) || o.delivery !== 'meet' || cardModel(o.model).server) continue;
    if (o.chat.length === 0) haggle(s, o.id, Math.round(o.ask * 0.85));
    if (offerOpen(s, o) && !buyProblem(s, o) && s.cash - o.ask > reserve && powerAfter(s, o.model)) buyOffer(s, o.id);
  }
  const shop = shopCards(s)
    .filter((m) => m.retail !== null && !placeProblem(s, m.id) && powerAfter(s, m.id))
    .sort((a, b) => b.tflops / (b.retail ?? 1) - a.tflops / (a.retail ?? 1));
  for (const m of shop) {
    if (m.retail !== null && s.cash - m.retail > reserve * 2) {
      buyShopCard(s, m.id);
      break;
    }
  }
  if (powerLevel(s) === 'over') setEco(s, true);
}

/** Хватит ли сети, если добавить ещё одну карту такой модели. */
function powerAfter(s: StoryState, model: keyof typeof CARD_MODELS): boolean {
  const extra = CARD_MODELS[model].watts * (s.rig.eco ? 0.7 : 1);
  return loadWatts(s, true) + extra <= powerLimit(s);
}

/** Прожить до n дней ботом (ход раз в день). Возвращает число дней. */
export function botPlay(s: StoryState, days: number, opts: BotOptions = {}): number {
  let done = 0;
  while (done < days && !s.chapterDone) {
    botAct(s, opts);
    if (s.chapterDone) break;
    if (storyBlocked(s)) continue;
    storyDay(s);
    done++;
  }
  botAct(s, opts);
  return done;
}
