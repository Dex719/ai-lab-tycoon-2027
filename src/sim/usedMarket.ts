// Рынок б/у видеокарт 2017-2020: объявления продавцов, торг, партии в пути, предоплата с риском обмана
// и поломки карт по месяцам. Логика перенесена из режима «История» (барахолка), адаптирована к GameState.
// Все случайные числа берём только из генератора рынка (s.usedMarket.rng), не из s.rng: рынок не сдвигает остальную игру.

import { usd } from '../data/eventKit';
import { USED_MODELS, USED_SELLERS, USED_SELLER_IDS, type UsedModelDef, type UsedSellerDef } from '../data/usedGpus';
import { cheapestH100eDay, usedH100e } from './compute';
import { addMail } from './events';
import { spend } from './finance';
import { nextRandom, randInt, randRange } from './rng';
import { dateToDay, isMonthStart } from './time';
import type { GameState, Result, UsedMarketState, UsedModelId, UsedOffer, UsedSellerId } from './types';

const exactUsd = (n: number): string => `$${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Math.round(n))}`;

/** Рынок открывается в июле 2017 года и закрывается с началом 2021-го: дальше б/у карты не предлагают. */
export const USED_MARKET_OPEN = '2017-07-03';
export const USED_MARKET_CLOSE = '2021-01-01';
/** Одновременно объявлений не больше трёх. */
export const USED_MAX_OFFERS = 3;
/** Сколько карт помещается в серверной вместе с работающими и едущими партиями. */
export const USED_MAX_CARDS = 160;
/** Ниже этой доли от нижней границы продавец обижается, а не торгуется. */
export const USED_COUNTER_ZONE = 0.85;

/** Округление денег до сотни, не ниже $100. */
export const round100 = (v: number): number => Math.max(100, Math.round(v / 100) * 100);

export function usedModel(id: UsedModelId): UsedModelDef {
  return USED_MODELS[id];
}

export function usedSeller(id: UsedSellerId): UsedSellerDef {
  return USED_SELLERS[id];
}

/** Модель уже продаётся б/у (с даты из данных). */
export function usedModelAvailable(s: GameState, id: UsedModelId): boolean {
  return s.day >= dateToDay(USED_MODELS[id].from);
}

/**
 * Цена одной б/у карты, $: окупается за paybackDays дней аренды такой же мощности, но не дешевле minPrice.
 * Так карта дешевле аренды в любой год.
 */
export function usedCardPrice(s: GameState, id: UsedModelId): number {
  const d = USED_MODELS[id];
  return Math.max(d.minPrice, Math.round((d.h100e * cheapestH100eDay(s) * d.paybackDays) / 10) * 10);
}

/** Рынок заводится при первом открытии; генератор рынка - от зерна игры, но отдельный от s.rng. */
export function ensureUsedMarket(s: GameState): UsedMarketState {
  if (!s.usedMarket) {
    s.usedMarket = {
      unlockedDay: s.day,
      rng: (Math.imul(s.seed, 2654435761) ^ 0x75ed) >>> 0,
      nextNum: 1,
      nextOfferDay: s.day,
      offers: [],
      deliveries: [],
      lots: [],
      lostTotal: 0,
      scammed: 0,
    };
  }
  return s.usedMarket;
}

/** Сколько б/у карт работает сейчас. */
export function usedCardsOwned(s: GameState): number {
  return (s.usedMarket?.lots ?? []).reduce((a, l) => a + l.count, 0);
}

/** Сколько карт едет. Посылки с обманом считаем тоже: игрок о них не знает до прихода. */
export function usedCardsIncoming(s: GameState): number {
  return (s.usedMarket?.deliveries ?? []).reduce((a, d) => a + d.count, 0);
}

/** Свободные места в серверной под б/у карты. */
export function usedFreeSlots(s: GameState): number {
  return USED_MAX_CARDS - usedCardsOwned(s) - usedCardsIncoming(s);
}

/** Мощность работающих б/у карт, H100e (определена в compute.ts; здесь - для импорта из рынка и интерфейса). */
export { usedH100e };

/** Электричество и обслуживание б/у карт в день, $. */
export function usedUpkeepPerDay(s: GameState): number {
  return (s.usedMarket?.lots ?? []).reduce((a, l) => a + l.count * USED_MODELS[l.model].upkeepPerDay, 0);
}

/** Слово «карта» в нужной форме по числу: 1 карта, 2 карты, 5 карт. */
function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Продавец по весу, как в барахолке. */
function weightedSeller(m: UsedMarketState): UsedSellerId {
  const total = USED_SELLER_IDS.reduce((sum, id) => sum + USED_SELLERS[id].weight, 0);
  let r = nextRandom(m) * total;
  for (const id of USED_SELLER_IDS) {
    r -= USED_SELLERS[id].weight;
    if (r < 0) return id;
  }
  return USED_SELLER_IDS[USED_SELLER_IDS.length - 1];
}

/** Номер объявления из id (для выбора реплик без случайных чисел). */
function offerNum(o: UsedOffer): number {
  return Number(o.id.slice(1)) || 0;
}

/** Реплика продавца; индекс зависит от номера объявления и числа торгов, без случайных чисел. */
function sellerLine(o: UsedOffer, kind: keyof UsedSellerDef['lines'], price?: number): string {
  const lines = USED_SELLERS[o.seller].lines[kind];
  const text = lines[(offerNum(o) + o.haggles) % lines.length];
  return price === undefined ? text : text.replace('{price}', exactUsd(price));
}

/** Новое объявление о партии: продавец по весу (или заданный), модель, число карт, цена и нижняя граница торга. */
export function generateUsedOffer(s: GameState, sellerId?: UsedSellerId): UsedOffer {
  const m = ensureUsedMarket(s);
  const seller = USED_SELLERS[sellerId ?? weightedSeller(m)];
  const available = seller.models.filter((id) => usedModelAvailable(s, id));
  const pool: readonly UsedModelId[] = available.length > 0 ? available : ['gtx1080ti'];
  const model = pool[Math.floor(nextRandom(m) * pool.length)];
  // Партии кратны четырём: карты продают по несколько штук, не по одной.
  const count = Math.max(4, Math.floor(randInt(m, seller.count[0], seller.count[1]) / 4) * 4);
  const ask = round100(count * usedCardPrice(s, model) * randRange(m, seller.priceMult[0], seller.priceMult[1]));
  const floor = Math.min(ask, round100(ask * randRange(m, seller.floorMult[0], seller.floorMult[1])));
  const offer: UsedOffer = {
    id: `u${m.nextNum++}`,
    seller: seller.id,
    model,
    count,
    ask,
    askStart: ask,
    floor,
    patience: seller.patience,
    haggles: 0,
    failPerMonth: seller.failPerMonth,
    delivery: seller.delivery,
    deliveryDays: seller.deliveryDays,
    appearedDay: s.day,
    expiresDay: s.day + randInt(m, 10, 20),
  };
  m.offers.push(offer);
  return offer;
}

/** Объявление открыто для торга и покупки. */
export function usedOfferOpen(s: GameState, o: UsedOffer): boolean {
  return o.patience > 0 && s.day <= o.expiresDay;
}

export type UsedHaggleOutcome = 'accepted' | 'counter' | 'offended' | 'gone';

/**
 * Действие: предложить цену. Не ниже нижней границы - продавец соглашается; чуть ниже - называет свою
 * (половина пути к границе); сильно ниже - обижается. Терпение кончилось - объявление снято.
 */
export function haggleUsed(s: GameState, offerId: string, price: number): Result & { outcome?: UsedHaggleOutcome } {
  const o = s.usedMarket?.offers.find((x) => x.id === offerId);
  if (!o || !usedOfferOpen(s, o)) return { ok: false, error: 'Предложение снято' };
  if (!Number.isInteger(price) || price <= 0) return { ok: false, error: 'Введите цену в долларах' };
  if (price >= o.ask) return { ok: false, error: 'Это не ниже цены продавца' };
  let outcome: UsedHaggleOutcome;
  let kind: keyof UsedSellerDef['lines'];
  if (price >= o.floor) {
    o.ask = price;
    outcome = 'accepted';
    kind = 'accept';
  } else if (price >= o.floor * USED_COUNTER_ZONE) {
    o.patience -= 1;
    // Не выше прежней цены: округление до сотни не должно поднять её.
    o.ask = Math.min(o.ask, Math.max(o.floor, round100(o.ask - (o.ask - o.floor) * 0.5)));
    outcome = 'counter';
    kind = 'counter';
  } else {
    o.patience -= 2;
    outcome = 'offended';
    kind = 'offended';
  }
  if (o.patience <= 0) {
    o.patience = 0;
    outcome = 'gone';
    kind = 'gone';
  }
  o.reply = sellerLine(o, kind, kind === 'counter' ? o.ask : undefined);
  o.haggles += 1;
  return { ok: true, outcome };
}

/** Почему партию нельзя купить сейчас, или null. */
export function usedBuyProblem(s: GameState, o: UsedOffer): string | null {
  if (!usedOfferOpen(s, o)) return 'Предложение снято';
  const free = usedFreeSlots(s);
  if (o.count > free) {
    return free <= 0
      ? 'В серверной нет места для новых карт'
      : `Места в серверной хватит ещё на ${free} ${plural(free, 'карту', 'карты', 'карт')}`;
  }
  if (s.cash < o.ask) return `Не хватает ${usd(o.ask - s.cash)}`;
  return null;
}

/**
 * Действие: купить партию по текущей цене. Деньги уходят сразу (капитальные расходы), партия едет deliveryDays дней.
 * Предоплата у продавца с обманом может прийти кирпичами: это решает генератор рынка при покупке.
 */
export function buyUsedLot(s: GameState, offerId: string): Result {
  const m = s.usedMarket;
  const o = m?.offers.find((x) => x.id === offerId);
  if (!m || !o) return { ok: false, error: 'Предложение снято' };
  const problem = usedBuyProblem(s, o);
  if (problem) return { ok: false, error: problem };
  spend(s, 'capex', o.ask);
  m.offers = m.offers.filter((x) => x.id !== o.id);
  m.deliveries.push({
    id: `d${o.id.slice(1)}`,
    seller: o.seller,
    model: o.model,
    count: o.count,
    paid: o.ask,
    failPerMonth: o.failPerMonth,
    arriveDay: s.day + o.deliveryDays,
    scam: o.delivery === 'prepay' ? nextRandom(m) < USED_SELLERS[o.seller].scam : false,
  });
  return { ok: true };
}

/**
 * Разовое предложение из письма (продавец без объявления в рынке): деньги уходят сразу, партия едет days дней.
 * Лимит мест не проверяем: письмо приходит рано в игре, когда карт ещё нет. Обмана нет: продавец честный.
 */
export function buyStoryLot(s: GameState, opts: { model: UsedModelId; count: number; price: number; failPerMonth: number; days: number }): void {
  const m = ensureUsedMarket(s);
  spend(s, 'capex', opts.price);
  m.deliveries.push({
    id: `d${m.nextNum++}`,
    seller: 'average',
    model: opts.model,
    count: opts.count,
    paid: opts.price,
    failPerMonth: opts.failPerMonth,
    arriveDay: s.day + opts.days,
    scam: false,
  });
}

/** Партии, которые пришли сегодня: установлены в серверной или оказались кирпичами. */
export function usedDeliveriesDay(s: GameState): void {
  const m = s.usedMarket;
  if (!m) return;
  for (const d of [...m.deliveries]) {
    if (s.day < d.arriveDay) continue;
    m.deliveries = m.deliveries.filter((x) => x.id !== d.id);
    const name = USED_MODELS[d.model].name;
    if (d.scam) {
      m.scammed += 1;
      addMail(s, {
        kind: 'finance',
        title: 'Партия б/у карт не пришла',
        body: `Вместо ${d.count} карт ${name} в коробках кирпичи. Продавец удалил аккаунт. Потеряно ${usd(d.paid)}.`,
      });
    } else {
      m.lots.push({
        id: d.id,
        model: d.model,
        count: d.count,
        bought: d.count,
        paid: d.paid,
        failPerMonth: d.failPerMonth,
        boughtDay: s.day,
      });
      addMail(s, {
        kind: 'news',
        title: 'Б/у карты пришли',
        body: `Партия ${d.count} × ${name} установлена в серверной и уже даёт мощность.`,
      });
    }
  }
}

/** Раз в месяц: каждая карта партии может сломаться с шансом failPerMonth. Партии, купленные в этом месяце, не ломаются. */
export function usedFailuresMonth(s: GameState): void {
  const m = s.usedMarket;
  if (!m) return;
  let lost = 0;
  for (const lot of m.lots) {
    if (lot.boughtDay >= s.day) continue;
    const count = lot.count;
    let gone = 0;
    for (let i = 0; i < count; i++) if (nextRandom(m) < lot.failPerMonth) gone++;
    lot.count -= gone;
    lost += gone;
  }
  m.lots = m.lots.filter((l) => l.count > 0);
  if (lost > 0) {
    m.lostTotal += lost;
    const word = plural(lost, 'карта', 'карты', 'карт');
    const left = usedCardsOwned(s);
    addMail(s, {
      kind: 'news',
      title: `Б/у карты вышли из строя: ${lost}`,
      body: `За месяц вышло из строя ${lost} ${word}. В работе осталось ${left} ${plural(left, 'карта', 'карты', 'карт')}.`,
    });
  }
}

/** Ежедневно: открыть рынок, снять закрытые объявления, дать новые, привезти партии, поломки и электричество. */
export function usedMarketDay(s: GameState): void {
  const open = dateToDay(USED_MARKET_OPEN);
  const close = dateToDay(USED_MARKET_CLOSE);
  if (!s.usedMarket) {
    if (s.day < open || s.day >= close) return;
    ensureUsedMarket(s);
    addMail(s, {
      kind: 'news',
      title: 'Рынок б/у видеокарт',
      body: 'Майнеры распродают фермы, облачные провайдеры - старые стойки. Партии б/у карт стоят дешевле аренды, но часть карт со временем ломается, а некоторые продавцы берут деньги вперёд и пропадают. Предложения - в окне «Б/у карты».',
    });
  }
  const m = ensureUsedMarket(s);
  // Закрытые (торг окончен, срок вышел) снимаются; после закрытия рынка - все.
  m.offers = s.day >= close ? [] : m.offers.filter((o) => usedOfferOpen(s, o));
  if (s.day < close && s.day >= m.nextOfferDay) {
    for (let made = 0; made < 2 && m.offers.length < USED_MAX_OFFERS; made++) generateUsedOffer(s);
    m.nextOfferDay = s.day + randInt(m, 6, 14);
  }
  usedDeliveriesDay(s);
  if (isMonthStart(s.day)) usedFailuresMonth(s);
  const upkeep = usedUpkeepPerDay(s);
  if (upkeep > 0) spend(s, 'power', upkeep);
}

/** День, с которого игрок видит рынок (для интерфейса); null - рынка нет или он закрыт и пуст. */
export function usedMarketOpenedDay(s: GameState): number | null {
  const m = s.usedMarket;
  if (!m) return null;
  if (s.day >= dateToDay(USED_MARKET_CLOSE) && m.lots.length === 0 && m.deliveries.length === 0) return null;
  return m.unlockedDay;
}
