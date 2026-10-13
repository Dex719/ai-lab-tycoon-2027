// Режим «История»: железо в спальне - карты, подставки, системный блок, сеть, температура, магазин.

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
  type CardModel,
  type CardModelId,
  type RigStage,
} from '../../data/story/hardware';
import {
  CPU_THROTTLE_SPEED,
  CPU_THROTTLE_TEMP,
  FAN_CPU_COOLING,
  FAN_GPU_COOLING,
  GPU_CROWD,
  GPU_DELTA,
  GPU_THROTTLE_TEMP,
  HOT_CPU_EXTRA,
  PARTS,
  PC_CORE_WATTS,
  type PartDef,
} from '../../data/story/parts';
import { dateToDay, dayToDate } from '../time';
import { addLog, spend, usd } from './state';
import type { OwnedCard, StoryResult, StoryState } from './types';

export function cardModel(id: CardModelId): CardModel {
  return CARD_MODELS[id];
}

/** Карты, которые стоят в слотах и включены. */
export function workingCards(s: StoryState): OwnedCard[] {
  return s.rig.cards.filter((c) => c.on && c.installed);
}

/** Карты в слотах (включённые и выключенные). */
export function installedCards(s: StoryState): OwnedCard[] {
  return s.rig.cards.filter((c) => c.installed);
}

/** Карты в коробке. */
export function boxedCards(s: StoryState): OwnedCard[] {
  return s.rig.cards.filter((c) => !c.installed);
}

export function boardOf(s: StoryState): PartDef {
  return PARTS[s.rig.pc.board];
}

export function psuOf(s: StoryState): PartDef {
  return PARTS[s.rig.pc.psu];
}

/** Мест под карты: меньшее из мест подставки и слотов PCIe на плате. */
export function slotsOf(s: StoryState): number {
  return Math.min(RIG_STAGE_DEFS[s.rig.stage].slots, boardOf(s).pcie ?? 0);
}

/** ОЗУ в компьютере, ГБ. */
export function ramGb(s: StoryState): number {
  return (PARTS[s.rig.pc.ram].gb ?? 0) * s.rig.pc.ramCount;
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

/** Нагрузка на блок питания под работой, Вт: процессор с платой и включённые карты (+ extraWatts). */
export function psuLoad(s: StoryState, extraWatts = 0, eco = s.rig.eco): number {
  const k = eco ? ECO_WATTS : 1;
  let w = PC_CORE_WATTS + extraWatts;
  for (const c of workingCards(s)) w += cardModel(c.model).watts * k;
  return Math.round(w);
}

/** Блок питания перегружен: под нагрузкой компьютер выключается. */
export function psuOver(s: StoryState): boolean {
  return psuLoad(s) > (psuOf(s).watts ?? 0);
}

/** Почему блок питания не потянет ещё extraWatts, или null. */
export function psuProblem(s: StoryState, extraWatts: number): string | null {
  const need = psuLoad(s, extraWatts);
  const have = psuOf(s).watts ?? 0;
  return need > have ? `Блок питания не потянет: нужно ${need} Вт, а он на ${have} Вт` : null;
}

/** Мощность карты в сети с учётом экономного режима, Вт. */
export function cardWatts(s: StoryState, model: CardModelId): number {
  return cardModel(model).watts * (s.rig.eco ? ECO_WATTS : 1);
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

/** Температура видеокарт под нагрузкой, °C: комната, теснота в корпусе, корпусные вентиляторы. */
export function gpuTemp(s: StoryState): number {
  let t = roomTemp(s) + GPU_DELTA;
  if (s.rig.stage === 'case') {
    const n = workingCards(s).length;
    t += GPU_CROWD * Math.max(0, n - 1) - FAN_GPU_COOLING * s.rig.pc.fans;
  } else if (s.rig.stage === 'rack') {
    t -= 2; // продув стойки
  }
  return Math.round(t);
}

/** Температура процессора под нагрузкой, °C: комната, кулер, корпусные вентиляторы. */
export function cpuTemp(s: StoryState): number {
  const hot = s.rig.pc.board === 'mb_x399' ? HOT_CPU_EXTRA : 0;
  return Math.round(roomTemp(s) + (PARTS[s.rig.pc.cooler].cpuDelta ?? 50) + hot - FAN_CPU_COOLING * s.rig.pc.fans);
}

/** Карты перегреты и сбрасывают частоты. */
export function throttled(s: StoryState): boolean {
  return workingCards(s).length > 0 && gpuTemp(s) > GPU_THROTTLE_TEMP;
}

/** Процессор перегрет: данные подаются картам медленнее. */
export function cpuThrottled(s: StoryState): boolean {
  return cpuTemp(s) > CPU_THROTTLE_TEMP;
}

/** Рабочая мощность, TFLOPS: включённые карты с учётом экономного режима и перегрева. */
export function effectiveTflops(s: StoryState): number {
  if (psuOver(s)) return 0; // блок питания уходит в защиту
  let sum = 0;
  for (const c of workingCards(s)) sum += cardModel(c.model).tflops;
  if (s.rig.eco) sum *= ECO_SPEED;
  if (throttled(s)) sum *= THROTTLE_SPEED;
  if (cpuThrottled(s)) sum *= CPU_THROTTLE_SPEED;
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

/** Почему нет свободного места под карту (с учётом ещё reserved карт в пути), или null. */
export function slotProblem(s: StoryState, reserved = 0): string | null {
  if (installedCards(s).length + reserved < slotsOf(s)) return null;
  const stage = RIG_STAGE_DEFS[s.rig.stage];
  if ((boardOf(s).pcie ?? 0) < stage.slots) return 'На материнской плате нет свободного слота PCIe';
  const next = RIG_STAGES[RIG_STAGES.indexOf(s.rig.stage) + 1];
  return next ? `Места нет. Нужен «${RIG_STAGE_DEFS[next].name}»` : 'Мест в стойке больше нет';
}

/** Почему карту нельзя поставить в слот (места нет, нужна стойка, не тянет блок питания) или null. */
export function placeProblem(s: StoryState, model: CardModelId, reserved = 0): string | null {
  const slot = slotProblem(s, reserved);
  if (slot) return slot;
  if (cardModel(model).server && !RIG_STAGE_DEFS[s.rig.stage].server) return 'Серверной карте нужна стойка с продувом';
  return psuProblem(s, cardWatts(s, model));
}

/** Новая карта игрока (деньги списываются отдельно): в слот, если можно, иначе в коробку. */
export function installCard(s: StoryState, model: CardModelId, opts: { used: boolean; failPerMonth: number; paid: number }): OwnedCard {
  const card: OwnedCard = {
    id: `c${s.rig.nextCardNum++}`,
    model,
    used: opts.used,
    failPerMonth: opts.failPerMonth,
    on: true,
    installed: placeProblem(s, model) === null,
    boughtDay: s.day,
    paid: opts.paid,
  };
  s.rig.cards.push(card);
  return card;
}

/** Автомат включили обратно: если нагрузка уже в пределах сети, предупреждение «Выбило» снимается в тот же день. */
export function refreshTrip(s: StoryState): void {
  if (s.power.tripped && loadWatts(s, true) <= powerLimit(s)) {
    s.power.tripped = false;
    addLog(s, 'Автомат включили обратно: нагрузка в пределах сети', 'info');
  }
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
  addLog(s, `${def.name}: карты переехали, мест теперь ${slotsOf(s)}`, 'good');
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
  if (!c.on && c.installed) {
    const problem = psuProblem(s, cardWatts(s, c.model));
    if (problem) return { ok: false, error: problem };
  }
  c.on = !c.on;
  refreshTrip(s);
  return { ok: true };
}

/** Действие: экономный режим карт. Выключить нельзя, если без него не тянет блок питания. */
export function setEco(s: StoryState, on: boolean): StoryResult {
  if (!on && s.rig.eco) {
    const need = psuLoad(s, 0, false);
    const have = psuOf(s).watts ?? 0;
    if (need > have) return { ok: false, error: `Без экономного режима нужен блок питания от ${need} Вт` };
  }
  s.rig.eco = on;
  refreshTrip(s);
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
  refreshTrip(s);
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
