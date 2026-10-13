// Режим «История»: железо в спальне - карты, подставки, сеть, температура, магазин.

import {
  BASE_PC_WATTS,
  CARD_MODELS,
  ECO_SPEED,
  ECO_WATTS,
  EXTENSION_WATTS,
  FAN_COOLING,
  FAN_PRICE,
  IDLE_SHARE,
  POWER_WARN_SHARE,
  RESALE_SHARE,
  RIG_STAGE_DEFS,
  RIG_STAGES,
  ROOM_BASE_TEMP,
  ROOM_POWER_LIMIT,
  TEMP_PER_100W,
  THROTTLE_SPEED,
  THROTTLE_TEMP,
  type CardModel,
  type CardModelId,
  type RigStage,
} from '../../data/story/hardware';
import { dateToDay, dayToDate } from '../time';
import { addLog, spend, usd } from './state';
import type { OwnedCard, StoryResult, StoryState } from './types';

export function cardModel(id: CardModelId): CardModel {
  return CARD_MODELS[id];
}

/** Карты, которые включены. */
export function workingCards(s: StoryState): OwnedCard[] {
  return s.rig.cards.filter((c) => c.on);
}

export function slotsOf(s: StoryState): number {
  return RIG_STAGE_DEFS[s.rig.stage].slots;
}

/** Есть работа для карт: взят compute-заказ или идёт соревнование. */
export function cardsBusy(s: StoryState): boolean {
  return s.jobs.active.some((j) => j.kind !== 'manual');
}

/** Потребление из розетки, Вт. busy - карты под нагрузкой (по умолчанию - есть ли работа). */
export function loadWatts(s: StoryState, busy = cardsBusy(s)): number {
  let w = BASE_PC_WATTS;
  const eco = s.rig.eco ? ECO_WATTS : 1;
  for (const c of workingCards(s)) w += cardModel(c.model).watts * eco * (busy ? 1 : IDLE_SHARE);
  return Math.round(w);
}

/** Сколько ватт выдерживает сеть комнаты. */
export function powerLimit(s: StoryState): number {
  return ROOM_POWER_LIMIT + (s.rig.extension ? EXTENSION_WATTS : 0);
}

/** Нагрузка на сеть под работой, доля предела (по всем включённым картам). */
export function powerShare(s: StoryState): number {
  return loadWatts(s, true) / powerLimit(s);
}

export type PowerLevel = 'ok' | 'warn' | 'over';

/** ok - запас есть; warn - на грани (85 % и выше); over - под нагрузкой выбьет автомат. */
export function powerLevel(s: StoryState): PowerLevel {
  const share = powerShare(s);
  if (share > 1) return 'over';
  if (share >= POWER_WARN_SHARE) return 'warn';
  return 'ok';
}

/** Поправка температуры по сезону: летом жарче. */
function seasonOffset(day: number): number {
  const m = dayToDate(day).month;
  if (m >= 6 && m <= 8) return 2;
  if (m === 9) return 0;
  if (m === 10 || m === 11) return -3;
  if (m === 12 || m <= 2) return -5;
  return -1;
}

/** Температура в комнате, °C (с округлением до целого). */
export function roomTemp(s: StoryState): number {
  const servers = workingCards(s).filter((c) => cardModel(c.model).server).length;
  const t = ROOM_BASE_TEMP + seasonOffset(s.day) + (loadWatts(s) / 100) * TEMP_PER_100W + servers * 1.5 - (s.rig.fan ? FAN_COOLING : 0);
  return Math.round(t);
}

export function throttled(s: StoryState): boolean {
  return roomTemp(s) > THROTTLE_TEMP;
}

/** Рабочая мощность, TFLOPS: включённые карты с учётом экономного режима и перегрева. */
export function effectiveTflops(s: StoryState): number {
  let sum = 0;
  for (const c of workingCards(s)) sum += cardModel(c.model).tflops;
  if (s.rig.eco) sum *= ECO_SPEED;
  if (throttled(s)) sum *= THROTTLE_SPEED;
  return Math.round(sum * 10) / 10;
}

/** Самая большая видеопамять среди включённых карт, ГБ. */
export function maxVram(s: StoryState): number {
  return workingCards(s).reduce((m, c) => Math.max(m, cardModel(c.model).vramGb), 0);
}

// ---------- Магазин ----------

/** Карты, которые сейчас продаются в магазине. */
export function shopCards(s: StoryState): CardModel[] {
  return Object.values(CARD_MODELS).filter((m) => {
    if (m.retail === null || !m.shopFrom) return false;
    if (s.day < dateToDay(m.shopFrom)) return false;
    if (m.shopUntil && s.day > dateToDay(m.shopUntil)) return false;
    return true;
  });
}

/** День, с которого карта в продаже (для значка «Новое»). */
export function shopSince(m: CardModel): number {
  return m.shopFrom ? dateToDay(m.shopFrom) : 0;
}

/** Почему карту нельзя поставить (места нет или нужна стойка) или null. */
export function placeProblem(s: StoryState, model: CardModelId): string | null {
  if (s.rig.cards.length >= slotsOf(s)) {
    const next = RIG_STAGES[RIG_STAGES.indexOf(s.rig.stage) + 1];
    return next ? `Места нет. Нужен «${RIG_STAGE_DEFS[next].name}»` : 'Мест в стойке больше нет';
  }
  if (cardModel(model).server && !RIG_STAGE_DEFS[s.rig.stage].server) return 'Серверной карте нужна стойка с продувом';
  return null;
}

/** Поставить карту в сборку (деньги списываются отдельно). */
export function installCard(s: StoryState, model: CardModelId, opts: { used: boolean; failPerMonth: number; paid: number }): OwnedCard {
  const card: OwnedCard = {
    id: `c${s.rig.nextCardNum++}`,
    model,
    used: opts.used,
    failPerMonth: opts.failPerMonth,
    on: true,
    boughtDay: s.day,
    paid: opts.paid,
  };
  s.rig.cards.push(card);
  return card;
}

/** Действие: купить новую карту в магазине. */
export function buyShopCard(s: StoryState, model: CardModelId): StoryResult {
  const m = cardModel(model);
  if (!shopCards(s).some((x) => x.id === model) || m.retail === null) return { ok: false, error: 'Этой карты нет в продаже' };
  const problem = placeProblem(s, model);
  if (problem) return { ok: false, error: problem };
  if (s.cash < m.retail) return { ok: false, error: `Не хватает ${usd(m.retail - s.cash)}` };
  spend(s, m.retail, 'hardware');
  installCard(s, model, { used: false, failPerMonth: 0, paid: m.retail });
  addLog(s, `Куплена ${m.name} за ${usd(m.retail)}`, 'good');
  return { ok: true };
}

/** Следующая подставка (или null, если стойка уже стоит). */
export function nextStage(s: StoryState): RigStage | null {
  return RIG_STAGES[RIG_STAGES.indexOf(s.rig.stage) + 1] ?? null;
}

/** Действие: купить следующую подставку (стенд, затем стойку). */
export function buyStage(s: StoryState, stage: RigStage): StoryResult {
  if (nextStage(s) !== stage) return { ok: false, error: 'Сначала нужна предыдущая подставка' };
  const def = RIG_STAGE_DEFS[stage];
  if (s.cash < def.price) return { ok: false, error: `Не хватает ${usd(def.price - s.cash)}` };
  spend(s, def.price, 'hardware');
  s.rig.stage = stage;
  addLog(s, `${def.name}: карты переехали, мест теперь ${def.slots}`, 'good');
  return { ok: true };
}

/** Действие: купить напольный вентилятор. */
export function buyFan(s: StoryState): StoryResult {
  if (s.rig.fan) return { ok: false, error: 'Вентилятор уже стоит' };
  if (s.cash < FAN_PRICE) return { ok: false, error: `Не хватает ${usd(FAN_PRICE - s.cash)}` };
  spend(s, FAN_PRICE, 'hardware');
  s.rig.fan = true;
  addLog(s, `Куплен напольный вентилятор: в комнате на ${FAN_COOLING} °C прохладнее`, 'good');
  return { ok: true };
}

/** Действие: включить или выключить карту. */
export function toggleCard(s: StoryState, id: string): StoryResult {
  const c = s.rig.cards.find((x) => x.id === id);
  if (!c) return { ok: false, error: 'Карты нет' };
  c.on = !c.on;
  return { ok: true };
}

/** Действие: экономный режим карт. */
export function setEco(s: StoryState, on: boolean): StoryResult {
  s.rig.eco = on;
  return { ok: true };
}

/** Сколько дадут за карту, если продать. */
export function resalePrice(c: OwnedCard): number {
  return Math.round((cardModel(c.model).usedPrice * RESALE_SHARE) / 5) * 5;
}

/** Действие: продать карту перекупщику. */
export function sellCard(s: StoryState, id: string): StoryResult {
  const i = s.rig.cards.findIndex((x) => x.id === id);
  if (i < 0) return { ok: false, error: 'Карты нет' };
  if (s.rig.cards.length === 1) return { ok: false, error: 'Последнюю карту продать нельзя' };
  const c = s.rig.cards[i];
  const price = resalePrice(c);
  s.rig.cards.splice(i, 1);
  s.cash += price; // продажа - не доход с заказов, в «заработано» не идёт
  addLog(s, `Продана ${cardModel(c.model).name} за ${usd(price)}`, 'info');
  return { ok: true };
}

/** Срок службы: в начале месяца каждая б/у карта может отказать (по своему шансу). */
export function monthlyFailures(s: StoryState, rand: () => number): OwnedCard[] {
  const dead: OwnedCard[] = [];
  for (const c of [...s.rig.cards]) {
    if (c.failPerMonth > 0 && rand() < c.failPerMonth) {
      dead.push(c);
      s.rig.cards = s.rig.cards.filter((x) => x.id !== c.id);
    }
  }
  return dead;
}
