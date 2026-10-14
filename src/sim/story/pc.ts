// Режим «История»: системный блок - замена материнской платы, блока питания, кулера, ОЗУ, вентиляторов
// и перестановка видеокарт между слотами и коробкой. Снятые детали кладутся в коробку, их можно поставить обратно или продать.

import { MAX_CASE_FANS, PART_RESALE_SHARE, PARTS, type PartDef, type PartId } from '../../data/story/parts';
import { boardOf, cardModel, installedCards, placeProblem, psuLoad, refreshTrip, slotsOf } from './rig';
import { ruPlural } from '../text';
import { addLog, spend, usd } from './state';
import type { StoryResult, StoryState } from './types';

export function partDef(id: PartId): PartDef {
  return PARTS[id];
}

/** Детали, которые продаются в магазине. */
export function shopParts(): PartDef[] {
  return Object.values(PARTS).filter((p) => p.retail !== null);
}

/** Сколько дадут за деталь из коробки. */
export function partResale(id: PartId): number {
  return Math.max(5, Math.round((PARTS[id].usedPrice * PART_RESALE_SHARE) / 5) * 5);
}

/** Сколько таких деталей в коробке. */
export function spareCount(s: StoryState, id: PartId): number {
  return s.rig.spare.filter((x) => x === id).length;
}

/** Деталь этого вида, которая сейчас стоит в компьютере. */
function currentOf(s: StoryState, p: PartDef): PartId | null {
  if (p.kind === 'board') return s.rig.pc.board;
  if (p.kind === 'psu') return s.rig.pc.psu;
  if (p.kind === 'cooler') return s.rig.pc.cooler;
  return null;
}

/** Почему деталь нельзя поставить вместо текущей, или null. ОЗУ ставится через setRam. */
export function partProblem(s: StoryState, id: PartId): string | null {
  const p = PARTS[id];
  if (p.kind === 'ram') return 'Планки ОЗУ меняются в разделе «Оперативная память»';
  if (p.kind === 'fan') return s.rig.pc.fans >= MAX_CASE_FANS ? `Больше ${MAX_CASE_FANS} вентиляторов в корпус не поставить` : null;
  if (currentOf(s, p) === id) return 'Эта деталь уже стоит';
  if (p.kind === 'psu' && psuLoad(s) > (p.watts ?? 0)) return `Не потянет: карты и компьютер берут ${psuLoad(s)} Вт`;
  return null;
}

/** Что изменится при замене платы: сколько карт и планок уйдёт в коробку. */
export function boardSwapLoss(s: StoryState, id: PartId): { cards: number; sticks: number } {
  const b = PARTS[id];
  const was = s.rig.pc.board;
  s.rig.pc.board = id;
  const cards = Math.max(0, installedCards(s).length - slotsOf(s));
  s.rig.pc.board = was;
  return { cards, sticks: Math.max(0, s.rig.pc.ramCount - (b.ramSlots ?? 0)) };
}

/** Поставить деталь (без проверки и оплаты): старая уходит в коробку. */
function mount(s: StoryState, id: PartId): void {
  const p = PARTS[id];
  if (p.kind === 'fan') {
    s.rig.pc.fans += 1;
    return;
  }
  const old = currentOf(s, p);
  if (old) s.rig.spare.push(old);
  if (p.kind === 'psu') s.rig.pc.psu = id;
  if (p.kind === 'cooler') s.rig.pc.cooler = id;
  if (p.kind === 'board') {
    s.rig.pc.board = id;
    // Лишние карты и планки - в коробку.
    const extra = installedCards(s).slice(slotsOf(s));
    for (const c of extra) c.installed = false;
    const slots = p.ramSlots ?? 0;
    while (s.rig.pc.ramCount > slots) {
      s.rig.pc.ramCount -= 1;
      s.rig.spare.push(s.rig.pc.ram);
    }
    if (extra.length > 0) addLog(s, `На новой плате меньше слотов: ${extra.length} карт(ы) в коробке`, 'warn');
    refreshTrip(s);
  }
}

/** Действие: купить деталь в магазине и сразу поставить. */
export function buyPart(s: StoryState, id: PartId): StoryResult {
  const p = PARTS[id];
  if (p.retail === null) return { ok: false, error: 'Этой детали нет в продаже' };
  const problem = partProblem(s, id);
  if (problem) return { ok: false, error: problem };
  if (s.cash < p.retail) return { ok: false, error: `Не хватает ${usd(p.retail - s.cash)}` };
  spend(s, p.retail, 'hardware');
  mount(s, id);
  addLog(s, `Куплено и поставлено: ${p.name} за ${usd(p.retail)}`, 'good');
  return { ok: true };
}

/** Действие: поставить деталь из коробки. */
export function installSpare(s: StoryState, id: PartId): StoryResult {
  const i = s.rig.spare.indexOf(id);
  if (i < 0) return { ok: false, error: 'В коробке такой детали нет' };
  if (PARTS[id].kind === 'ram') {
    const slots = boardOf(s).ramSlots ?? 0;
    return setRam(s, id, Math.min(slots, id === s.rig.pc.ram ? s.rig.pc.ramCount + 1 : spareCount(s, id)));
  }
  const problem = partProblem(s, id);
  if (problem) return { ok: false, error: problem };
  s.rig.spare.splice(i, 1);
  mount(s, id);
  addLog(s, `Поставлено из коробки: ${PARTS[id].name}`, 'info');
  return { ok: true };
}

/** Действие: продать деталь из коробки. */
export function sellSpare(s: StoryState, id: PartId): StoryResult {
  const i = s.rig.spare.indexOf(id);
  if (i < 0) return { ok: false, error: 'В коробке такой детали нет' };
  const price = partResale(id);
  s.rig.spare.splice(i, 1);
  s.cash += price;
  addLog(s, `Продано из коробки: ${PARTS[id].name} за ${usd(price)}`, 'info');
  return { ok: true };
}

// ---------- ОЗУ ----------

export interface RamPlan {
  ram: PartId;
  count: number;
  /** Купить новых планок. */
  buy: number;
  /** Взять планок из коробки. */
  fromBox: number;
  /** Снятых планок в коробку. */
  toBox: number;
  cost: number;
  gb: number;
}

/** Во что обойдётся набор count планок вида ram: купленные, из коробки, снятые. */
export function ramPlan(s: StoryState, ram: PartId, count: number): RamPlan {
  const p = PARTS[ram];
  const same = s.rig.pc.ram === ram ? s.rig.pc.ramCount : 0;
  const boxed = spareCount(s, ram);
  let buy = 0;
  let fromBox = 0;
  let toBox = s.rig.pc.ram === ram ? 0 : s.rig.pc.ramCount;
  if (count <= same) toBox += same - count;
  else {
    const need = count - same;
    fromBox = Math.min(need, boxed);
    buy = need - fromBox;
  }
  return { ram, count, buy, fromBox, toBox, cost: buy * (p.retail ?? 0), gb: (p.gb ?? 0) * count };
}

/** Наборы ОЗУ, которые можно поставить на эту плату (кроме текущего). */
export function ramOptions(s: StoryState): RamPlan[] {
  const slots = boardOf(s).ramSlots ?? 0;
  const out: RamPlan[] = [];
  for (const ram of ['ram8', 'ram16'] as PartId[]) {
    for (const count of [2, 4, 8]) {
      if (count > slots) continue;
      if (ram === s.rig.pc.ram && count === s.rig.pc.ramCount) continue;
      out.push(ramPlan(s, ram, count));
    }
  }
  return out;
}

/** Почему набор ОЗУ поставить нельзя, или null. */
export function ramProblem(s: StoryState, ram: PartId, count: number): string | null {
  if (PARTS[ram].kind !== 'ram') return 'Это не ОЗУ';
  const slots = boardOf(s).ramSlots ?? 0;
  if (!Number.isInteger(count) || count < 1) return 'Нужна хотя бы одна планка';
  if (count > slots) return `На плате ${slots} ${ruPlural(slots, 'слот', 'слота', 'слотов')} под ОЗУ`;
  const plan = ramPlan(s, ram, count);
  if (s.cash < plan.cost) return `Не хватает ${usd(plan.cost - s.cash)}`;
  return null;
}

/** Действие: поставить count планок вида ram (недостающие покупаются, снятые - в коробку). */
export function setRam(s: StoryState, ram: PartId, count: number): StoryResult {
  const problem = ramProblem(s, ram, count);
  if (problem) return { ok: false, error: problem };
  const plan = ramPlan(s, ram, count);
  if (plan.cost > 0) spend(s, plan.cost, 'hardware');
  if (s.rig.pc.ram !== ram) {
    for (let i = 0; i < s.rig.pc.ramCount; i++) s.rig.spare.push(s.rig.pc.ram);
  } else {
    for (let i = count; i < s.rig.pc.ramCount; i++) s.rig.spare.push(ram);
  }
  for (let i = 0; i < plan.fromBox; i++) s.rig.spare.splice(s.rig.spare.indexOf(ram), 1);
  s.rig.pc.ram = ram;
  s.rig.pc.ramCount = count;
  addLog(s, `ОЗУ: ${count} × ${PARTS[ram].gb} ГБ = ${plan.gb} ГБ${plan.cost > 0 ? `, куплено на ${usd(plan.cost)}` : ''}`, 'good');
  return { ok: true };
}

// ---------- Видеокарты: слот или коробка ----------

/** Действие: поставить карту из коробки в свободный слот. */
export function mountCard(s: StoryState, id: string): StoryResult {
  const c = s.rig.cards.find((x) => x.id === id);
  if (!c) return { ok: false, error: 'Карты нет' };
  if (c.installed) return { ok: false, error: 'Карта уже стоит' };
  c.on = true;
  const problem = placeProblem(s, c.model);
  if (problem) return { ok: false, error: problem };
  c.installed = true;
  addLog(s, `${cardModel(c.model).name} поставлена в слот`, 'info');
  return { ok: true };
}

/** Действие: снять карту в коробку. */
export function unmountCard(s: StoryState, id: string): StoryResult {
  const c = s.rig.cards.find((x) => x.id === id);
  if (!c) return { ok: false, error: 'Карты нет' };
  if (!c.installed) return { ok: false, error: 'Карта уже в коробке' };
  c.installed = false;
  refreshTrip(s);
  addLog(s, `${cardModel(c.model).name} снята и лежит в коробке`, 'info');
  return { ok: true };
}

/**
 * Действие: заменить карту в слоте картой из коробки. Снятая карта уходит в коробку, новая встаёт в тот же слот.
 * Если новая не подходит (питание, стойка), всё остаётся как было.
 */
export function swapCard(s: StoryState, outId: string, inId: string): StoryResult {
  const out = s.rig.cards.find((x) => x.id === outId);
  const inc = s.rig.cards.find((x) => x.id === inId);
  if (!out || !inc) return { ok: false, error: 'Карты нет' };
  if (!out.installed) return { ok: false, error: 'Эта карта не стоит в слоте' };
  if (inc.installed) return { ok: false, error: 'Карта уже стоит' };
  out.installed = false;
  const wasOn = inc.on;
  inc.on = true;
  const problem = placeProblem(s, inc.model);
  if (problem) {
    out.installed = true;
    inc.on = wasOn;
    return { ok: false, error: problem };
  }
  inc.installed = true;
  // Новая карта занимает место снятой в общем списке: порядок слотов не меняется.
  const list = s.rig.cards;
  list.splice(list.indexOf(inc), 1);
  list.splice(list.indexOf(out), 0, inc);
  refreshTrip(s);
  addLog(s, `${cardModel(inc.model).name} встала вместо ${cardModel(out.model).name}, снятая карта в коробке`, 'info');
  return { ok: true };
}
