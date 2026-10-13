// Режим «История»: сохранение главы в JSON и проверка формы при загрузке.
// Сохранение основной игры сюда не подходит (и наоборот): у состояния главы kind = 'story'.

import { CARD_MODEL_IDS, CARD_MODELS, RIG_STAGES, type CardModelId } from '../../data/story/hardware';
import { JOB_RAM_BY_TEMPLATE } from '../../data/story/jobs';
import { PART_IDS, PARTS, PC_CORE_WATTS, START_PC, type PartId } from '../../data/story/parts';
import { SELLER_IDS } from '../../data/story/sellers';
import type { StoryState } from './types';

export function serializeStory(s: StoryState): string {
  return JSON.stringify(s);
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isNumOrNull = (v: unknown) => v === null || isNum(v);
const isPart = (v: unknown, kind?: string): boolean => PART_IDS.includes(v as PartId) && (!kind || PARTS[v as PartId].kind === kind);
/** Товар объявления или посылки: ровно одно из model и part. */
const isItem = (o: Record<string, unknown>): boolean =>
  o.part === undefined ? CARD_MODEL_IDS.includes(o.model as never) : o.model === undefined && isPart(o.part);

/**
 * Сохранение версии 1 (до системного блока): все карты стоят в слотах, плата и блок питания подбираются так,
 * чтобы купленные карты остались на местах; у заказов появляется требование к ОЗУ.
 */
function migrateV1(d: Record<string, unknown>): void {
  const rig = d.rig as Record<string, unknown> | undefined;
  if (isRec(rig) && Array.isArray(rig.cards)) {
    const cards = rig.cards as Record<string, unknown>[];
    for (const c of cards) if (isRec(c) && c.installed === undefined) c.installed = true;
    if (!isRec(rig.pc)) {
      const n = cards.length;
      const board: PartId = rig.stage === 'case' ? (n <= 2 ? 'mb_h310' : 'mb_b450') : 'mb_mining';
      let load = PC_CORE_WATTS;
      for (const c of cards) if (isRec(c) && c.on && CARD_MODEL_IDS.includes(c.model as never)) load += CARD_MODELS[c.model as CardModelId].watts;
      const psu = (['psu650', 'psu850', 'psu1200', 'psu1600'] as PartId[]).find((p) => (PARTS[p].watts ?? 0) >= load) ?? 'psu1600';
      rig.pc = { ...START_PC, board, psu };
    }
    if (!Array.isArray(rig.spare)) rig.spare = [];
  }
  const j = d.jobs;
  if (isRec(j)) {
    for (const list of [j.board, j.active]) {
      if (!Array.isArray(list)) continue;
      for (const x of list) if (isRec(x) && x.ramGb === undefined) x.ramGb = JOB_RAM_BY_TEMPLATE[x.template as string] ?? 0;
    }
  }
  d.version = 2;
}

/** Первое поле, которое не подошло, или null. */
function problem(d: Record<string, unknown>): string | null {
  const need: [string, boolean][] = [
    ['seed', isNum(d.seed)],
    ['rng', isNum(d.rng)],
    ['day', isNum(d.day)],
    ['labName', isStr(d.labName)],
    ['playerName', isStr(d.playerName)],
    ['cash', isNum(d.cash)],
    ['earned', isNum(d.earned)],
    ['rating', isNum(d.rating)],
    ['momPatience', isNum(d.momPatience)],
    ['chapterDone', isBool(d.chapterDone)],
  ];
  for (const [k, ok] of need) if (!ok) return k;

  const rig = d.rig;
  if (!isRec(rig) || !RIG_STAGES.includes(rig.stage as never) || !Array.isArray(rig.cards) || !isNum(rig.nextCardNum)) return 'rig';
  if (!isBool(rig.eco) || !isBool(rig.fan) || !isBool(rig.extension)) return 'rig';
  for (const c of rig.cards) {
    if (!isRec(c) || !isStr(c.id) || !CARD_MODEL_IDS.includes(c.model as never) || !isBool(c.on) || !isBool(c.installed) || !isNum(c.failPerMonth) || !isNum(c.paid)) return 'rig.cards';
  }
  const pc = rig.pc;
  if (!isRec(pc) || !isPart(pc.board, 'board') || !isPart(pc.psu, 'psu') || !isPart(pc.cooler, 'cooler') || !isPart(pc.ram, 'ram')) return 'rig.pc';
  if (!isNum(pc.ramCount) || !isNum(pc.fans)) return 'rig.pc';
  if (!Array.isArray(rig.spare) || !rig.spare.every((x) => isPart(x))) return 'rig.spare';

  const p = d.power;
  if (!isRec(p) || !isNum(p.kwhMonth) || !isBool(p.tripped) || !isNum(p.trips) || !isNumOrNull(p.lastTripDay) || !isBool(p.momPaysHalf) || !isNum(p.lastBill)) return 'power';

  const f = d.flea;
  if (!isRec(f) || !Array.isArray(f.offers) || !Array.isArray(f.deliveries) || !isNum(f.nextNum) || !isNum(f.nextOfferDay)) return 'flea';
  for (const o of f.offers) {
    if (!isRec(o) || !isStr(o.id) || !SELLER_IDS.includes(o.seller as never) || !isItem(o)) return 'flea.offers';
    if (!isNum(o.ask) || !isNum(o.floor) || !isNum(o.patience) || !isNum(o.expiresDay) || !Array.isArray(o.chat)) return 'flea.offers';
  }
  for (const x of f.deliveries) {
    if (!isRec(x) || !isItem(x) || !isNum(x.arriveDay) || !isBool(x.scam) || !isNum(x.paid)) return 'flea.deliveries';
  }

  const j = d.jobs;
  if (!isRec(j) || !Array.isArray(j.board) || !Array.isArray(j.active) || !isNum(j.nextNum) || !isNum(j.nextBoardDay)) return 'jobs';
  for (const x of [...j.board, ...j.active]) {
    if (!isRec(x) || !isStr(x.id) || !isStr(x.title) || !['manual', 'compute', 'contest'].includes(x.kind as string)) return 'jobs.list';
    if (!isNum(x.work) || !isNum(x.done) || !isNum(x.pay) || !isNum(x.vramGb) || !isNum(x.ramGb) || !isNum(x.days) || !isNumOrNull(x.deadlineDay)) return 'jobs.list';
  }

  const c = d.contest;
  if (!isRec(c) || !isStr(c.state) || !isNumOrNull(c.place)) return 'contest';
  const sc = d.scenes;
  if (!isRec(sc) || !Array.isArray(sc.seen) || !Array.isArray(sc.queue) || !(sc.current === null || isStr(sc.current)) || !isRec(sc.flags)) return 'scenes';
  if (!isRec(d.goals) || !Array.isArray(d.log) || !isRec(d.month)) return 'goals';
  return null;
}

/** Разобрать сохранение главы: состояние или понятная ошибка. */
export function deserializeStory(raw: string): { ok: true; state: StoryState } | { ok: false; error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Сохранение повреждено.' };
  }
  if (!isRec(data) || data.kind !== 'story') return { ok: false, error: 'Это не сохранение истории.' };
  if ((data.version !== 1 && data.version !== 2) || data.chapter !== 1) return { ok: false, error: 'Сохранение от другой версии игры.' };
  if (data.version === 1) migrateV1(data);
  const bad = problem(data);
  if (bad) return { ok: false, error: `Сохранение повреждено (${bad}).` };
  const s = data as unknown as StoryState;
  s.autosaveDue = false;
  return { ok: true, state: s };
}
