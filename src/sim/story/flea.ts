// Режим «История»: «Барахолка» - объявления с рук, торг, предоплата и обман. Всё детерминировано генератором состояния.

import { CARD_MODELS, type CardModelId } from '../../data/story/hardware';
import { GOSHA_SERVER_OFFER, SELLER_IDS, SELLERS, type SellerDef } from '../../data/story/sellers';
import { nextRandom, randInt, randRange } from '../rng';
import { cardModel, installCard, slotsOf } from './rig';
import { addLog, spend, usd } from './state';
import type { FleaOffer, SellerId, StoryResult, StoryState } from './types';

/** Больше объявлений одновременно не бывает. */
export const FLEA_MAX_OFFERS = 4;
/** Предоплата: сколько дней едет посылка. */
export const PREPAY_DAYS = 3;
/** Ниже этой доли от нижней границы продавец обижается, а не торгуется. */
const COUNTER_ZONE = 0.85;

const round5 = (v: number) => Math.max(5, Math.round(v / 5) * 5);

function weightedSeller(s: StoryState): SellerDef {
  const total = SELLER_IDS.reduce((sum, id) => sum + SELLERS[id].weight, 0);
  let r = nextRandom(s) * total;
  for (const id of SELLER_IDS) {
    r -= SELLERS[id].weight;
    if (r < 0) return SELLERS[id];
  }
  return SELLERS.gosha;
}

/** Номер объявления из id (для выбора реплик без случайных чисел). */
function offerNum(o: FleaOffer): number {
  return Number(o.id.slice(1)) || 0;
}

function line(o: FleaOffer, kind: keyof SellerDef['lines'], price?: number): string {
  const lines = SELLERS[o.seller].lines[kind];
  const text = lines[(offerNum(o) + o.chat.length) % lines.length];
  return price === undefined ? text : text.replace('{price}', usd(price));
}

/** Текст объявления. */
export function offerBlurb(o: FleaOffer): string {
  if (o.story) return GOSHA_SERVER_OFFER.blurb;
  const b = SELLERS[o.seller].blurb;
  return b[offerNum(o) % b.length];
}

/** Объявление открыто для торга и покупки. */
export function offerOpen(s: StoryState, o: FleaOffer): boolean {
  return o.patience > 0 && s.day <= o.expiresDay;
}

/** Новое случайное объявление (если барахолка открыта и есть место). */
export function generateOffer(s: StoryState, sellerId?: SellerId): FleaOffer {
  let seller = sellerId ? SELLERS[sellerId] : weightedSeller(s);
  // Продавец без отзывов бывает один за раз: иначе барахолка выглядит сплошным обманом.
  if (!sellerId && seller.id === 'noname' && s.flea.offers.some((o) => o.seller === 'noname')) seller = SELLERS.stas;
  const model = seller.models[Math.floor(nextRandom(s) * seller.models.length)];
  const ask = round5(CARD_MODELS[model].usedPrice * randRange(s, seller.priceMult[0], seller.priceMult[1]));
  const floor = round5(ask * randRange(s, seller.floorMult[0], seller.floorMult[1]));
  const offer: FleaOffer = {
    id: `f${s.flea.nextNum++}`,
    seller: seller.id,
    model,
    ask,
    askStart: ask,
    floor: Math.min(floor, ask),
    patience: seller.patience,
    delivery: seller.delivery,
    failPerMonth: seller.failPerMonth,
    appearedDay: s.day,
    expiresDay: s.day + randInt(s, 6, 10),
    chat: [],
  };
  s.flea.offers.push(offer);
  return offer;
}

/** Сюжетное объявление Гоши: серверная карта. */
export function addGoshaServerOffer(s: StoryState): FleaOffer {
  const g = GOSHA_SERVER_OFFER;
  const offer: FleaOffer = {
    id: `f${s.flea.nextNum++}`,
    seller: 'gosha',
    model: g.model,
    ask: g.ask,
    askStart: g.ask,
    floor: g.floor,
    patience: g.patience,
    delivery: 'meet',
    failPerMonth: g.failPerMonth,
    appearedDay: s.day,
    expiresDay: s.day + 14,
    chat: [],
    story: true,
  };
  s.flea.offers.push(offer);
  return offer;
}

/** Ежедневно: снять просроченные и закрытые объявления, дать новое, довезти посылки. */
export function fleaDay(s: StoryState): void {
  s.flea.offers = s.flea.offers.filter((o) => {
    if (o.patience <= 0) return false;
    if (s.day > o.expiresDay) {
      if (o.story) addLog(s, 'Гоша продал серверную карту кому-то другому', 'info');
      return false;
    }
    return true;
  });
  if (s.scenes.flags.fleaOpen && s.day >= s.flea.nextOfferDay) {
    if (s.flea.offers.length < FLEA_MAX_OFFERS) generateOffer(s);
    s.flea.nextOfferDay = s.day + randInt(s, 3, 6);
  }
  for (const d of [...s.flea.deliveries]) {
    if (s.day < d.arriveDay) continue;
    s.flea.deliveries = s.flea.deliveries.filter((x) => x.id !== d.id);
    const name = cardModel(d.model).name;
    if (d.scam) {
      s.flea.scammed += 1;
      s.scenes.flags.scammed = true;
      addLog(s, `Посылка пришла: вместо ${name} в коробке кирпич. Продавец удалил аккаунт. Минус ${usd(d.paid)}`, 'bad');
    } else {
      installCard(s, d.model, { used: true, failPerMonth: d.failPerMonth, paid: d.paid });
      s.flea.bought += 1;
      addLog(s, `Посылка пришла: ${name} рабочая`, 'good');
    }
  }
}

export type HaggleOutcome = 'accepted' | 'counter' | 'offended' | 'gone';

/** Действие: предложить цену. Продавец соглашается, называет свою или обижается. */
export function haggle(s: StoryState, offerId: string, price: number): StoryResult & { outcome?: HaggleOutcome } {
  const o = s.flea.offers.find((x) => x.id === offerId);
  if (!o || !offerOpen(s, o)) return { ok: false, error: 'Объявление снято' };
  if (!Number.isInteger(price) || price <= 0) return { ok: false, error: 'Введите цену в долларах' };
  if (price >= o.ask) return { ok: false, error: 'Это не ниже цены в объявлении' };
  o.chat.push({ from: 'player', text: `Отдадите за ${usd(price)}?` });
  let outcome: HaggleOutcome;
  if (price >= o.floor) {
    o.ask = price;
    o.chat.push({ from: 'seller', text: line(o, 'accept') });
    outcome = 'accepted';
  } else if (price >= o.floor * COUNTER_ZONE) {
    o.patience -= 1;
    o.ask = Math.max(o.floor, round5(o.ask - (o.ask - o.floor) * 0.5));
    outcome = 'counter';
    o.chat.push({ from: 'seller', text: o.patience > 0 ? line(o, 'counter', o.ask) : line(o, 'gone') });
  } else {
    o.patience -= 2;
    outcome = 'offended';
    o.chat.push({ from: 'seller', text: o.patience > 0 ? line(o, 'offended') : line(o, 'gone') });
  }
  if (o.patience <= 0) {
    o.patience = 0;
    outcome = 'gone';
    addLog(s, `${SELLERS[o.seller].name} снял объявление после торга`, 'warn');
  }
  return { ok: true, outcome };
}

/** Сколько мест займут уже купленные карты, которые ещё едут. */
function incoming(s: StoryState): number {
  return s.flea.deliveries.length;
}

/** Почему объявление нельзя купить сейчас, или null. */
export function buyProblem(s: StoryState, o: FleaOffer): string | null {
  if (!offerOpen(s, o)) return 'Объявление снято';
  if (s.rig.cards.length + incoming(s) >= slotsOf(s)) return 'Места нет: сначала купите подставку побольше';
  if (cardModel(o.model).server && s.rig.stage !== 'rack') return 'Серверной карте нужна стойка с продувом';
  if (s.cash < o.ask) return `Не хватает ${usd(o.ask - s.cash)}`;
  return null;
}

/** Действие: купить по текущей цене. Встреча - карта сразу; предоплата - посылка через PREPAY_DAYS, возможен обман. */
export function buyOffer(s: StoryState, offerId: string): StoryResult {
  const o = s.flea.offers.find((x) => x.id === offerId);
  if (!o) return { ok: false, error: 'Объявление снято' };
  const problem = buyProblem(s, o);
  if (problem) return { ok: false, error: problem };
  const seller = SELLERS[o.seller];
  spend(s, o.ask, 'hardware');
  s.flea.offers = s.flea.offers.filter((x) => x.id !== o.id);
  const name = cardModel(o.model).name;
  if (o.delivery === 'meet') {
    installCard(s, o.model, { used: true, failPerMonth: o.failPerMonth, paid: o.ask });
    s.flea.bought += 1;
    addLog(s, `Встреча у метро: ${name} за ${usd(o.ask)}, карта рабочая`, 'good');
  } else {
    const scam = nextRandom(s) < seller.scam;
    s.flea.deliveries.push({
      id: `d${o.id.slice(1)}`,
      model: o.model,
      seller: o.seller,
      paid: o.ask,
      failPerMonth: o.failPerMonth,
      arriveDay: s.day + PREPAY_DAYS,
      scam,
    });
    addLog(s, `Оплачено ${usd(o.ask)} за ${name}. Посылка придёт через ${PREPAY_DAYS} дня`, 'info');
  }
  return { ok: true };
}

/** Модель в объявлении (для интерфейса). */
export function offerModel(o: FleaOffer): (typeof CARD_MODELS)[CardModelId] {
  return CARD_MODELS[o.model];
}

export function sellerOf(id: SellerId): SellerDef {
  return SELLERS[id];
}
