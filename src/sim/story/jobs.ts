// Режим «История»: биржа заказов, работа карт над заказами, соревнование «Кегл».

import { CONTEST_PLACES, JOB_TEMPLATES, STORY_JOBS, type JobTemplate } from '../../data/story/jobs';
import { nextRandom, randInt, randRange } from '../rng';
import { maxVram, ramGb } from './rig';
import { addLog, clamp, earn, usd } from './state';
import type { Job, StoryResult, StoryState } from './types';

export const BOARD_MAX = 6;
/** Сколько compute-заказов можно вести одновременно. */
export const ACTIVE_COMPUTE_MAX = 3;
/** Доля Тимура с compute-заказов, если он партнёр. */
export const PARTNER_CUT = 0.25;
export const RATING_UP = 0.15;
export const RATING_DOWN = 0.5;
export const RATING_CANCEL = 0.3;

/** Множитель оплаты от рейтинга: 3 звезды - 0,85, 5 звёзд - 1,15. */
export function ratingMult(rating: number): number {
  return 0.85 + (rating - 3) * 0.15;
}

/** Сколько получит игрок с заказа (за вычетом доли партнёра). */
export function playerPay(s: StoryState, j: Job): number {
  if (j.kind === 'compute' && s.scenes.flags.partner) return Math.round(j.pay * (1 - PARTNER_CUT));
  return j.pay;
}

function pickTemplate(s: StoryState): JobTemplate {
  const open = JOB_TEMPLATES.filter((t) => s.rating >= t.minRating);
  const total = open.reduce((sum, t) => sum + t.weight, 0);
  let r = nextRandom(s) * total;
  for (const t of open) {
    r -= t.weight;
    if (r < 0) return t;
  }
  return open[0];
}

const round10 = (v: number) => Math.round(v / 10) * 10;

export function makeJob(s: StoryState, t: JobTemplate): Job {
  const work = randInt(s, t.work[0], t.work[1]);
  const pay = round10(work * t.rate * ratingMult(s.rating) * randRange(s, 0.9, 1.15));
  const days = t.kind === 'manual' ? work + 4 : Math.ceil((work / t.refTflops) * 1.4) + 3;
  const title = t.titles[Math.floor(nextRandom(s) * t.titles.length)];
  const client = t.clients[Math.floor(nextRandom(s) * t.clients.length)];
  return {
    id: `j${s.jobs.nextNum++}`,
    template: t.id,
    title,
    client,
    kind: t.kind,
    work,
    done: 0,
    vramGb: t.vramGb,
    ramGb: t.ramGb,
    days,
    pay,
    appearedDay: s.day,
    expiresDay: s.day + randInt(s, 5, 9),
    takenDay: null,
    deadlineDay: null,
  };
}

/** Сюжетный заказ на бирже. */
export function addStoryJob(s: StoryState, key: keyof typeof STORY_JOBS): Job {
  const d = STORY_JOBS[key];
  const job: Job = {
    id: `j${s.jobs.nextNum++}`,
    template: d.template,
    title: d.title,
    client: d.client,
    kind: d.kind,
    work: d.work,
    done: 0,
    vramGb: d.vramGb,
    ramGb: d.ramGb,
    days: d.days,
    pay: d.pay,
    appearedDay: s.day,
    expiresDay: s.day + 30,
    takenDay: null,
    deadlineDay: null,
    story: true,
  };
  s.jobs.board.unshift(job);
  return job;
}

/** Ежедневно: снять просроченные заказы с биржи и раз в несколько дней добавить новые. */
export function boardDay(s: StoryState): void {
  s.jobs.board = s.jobs.board.filter((j) => j.story || s.day <= j.expiresDay);
  if (!s.scenes.flags.jobsOpen || s.day < s.jobs.nextBoardDay) return;
  const count = 1 + (nextRandom(s) < 0.5 ? 1 : 0) + (s.scenes.flags.partner ? 1 : 0);
  for (let i = 0; i < count && s.jobs.board.length < BOARD_MAX; i++) s.jobs.board.push(makeJob(s, pickTemplate(s)));
  s.jobs.nextBoardDay = s.day + randInt(s, 2, 3);
}

/** Почему заказ нельзя взять, или null. */
export function takeProblem(s: StoryState, j: Job): string | null {
  if (j.kind === 'manual') {
    return s.jobs.active.some((x) => x.kind === 'manual') ? 'Вы уже размечаете данные: руки одни' : null;
  }
  if (j.kind === 'compute' && s.jobs.active.filter((x) => x.kind === 'compute').length >= ACTIVE_COMPUTE_MAX) {
    return `Больше ${ACTIVE_COMPUTE_MAX} заказов карты не потянут`;
  }
  if (maxVram(s) < j.vramGb) return `Нужна карта с памятью от ${j.vramGb} ГБ`;
  if (ramGb(s) < j.ramGb) return `Нужно ОЗУ от ${j.ramGb} ГБ, в компьютере ${ramGb(s)} ГБ`;
  return null;
}

/** Действие: взять заказ с биржи. */
export function takeJob(s: StoryState, id: string): StoryResult {
  const j = s.jobs.board.find((x) => x.id === id);
  if (!j) return { ok: false, error: 'Заказ уже снят' };
  const problem = takeProblem(s, j);
  if (problem) return { ok: false, error: problem };
  s.jobs.board = s.jobs.board.filter((x) => x.id !== id);
  j.takenDay = s.day;
  j.deadlineDay = s.day + j.days;
  s.jobs.active.push(j);
  if (j.kind === 'contest') s.contest.state = 'joined';
  addLog(s, `Взят заказ: ${j.title}`, 'info');
  return { ok: true };
}

/** Действие: отказаться от взятого заказа (рейтинг падает). */
export function cancelJob(s: StoryState, id: string): StoryResult {
  const j = s.jobs.active.find((x) => x.id === id);
  if (!j) return { ok: false, error: 'Заказа нет' };
  s.jobs.active = s.jobs.active.filter((x) => x.id !== id);
  if (j.kind === 'contest') {
    s.contest.state = 'declined';
  } else {
    s.rating = clamp(s.rating - RATING_CANCEL, 1, 5);
  }
  addLog(s, `Отказ от заказа: ${j.title}`, 'warn');
  return { ok: true };
}

/** Мощность, которую сегодня получит каждый заказ (TFLOPS-дни), по id. */
export function jobShares(s: StoryState, tflops: number): Record<string, number> {
  const vram = maxVram(s);
  const ram = ramGb(s);
  const gpuJobs = s.jobs.active.filter((j) => j.kind !== 'manual' && j.vramGb <= vram && j.ramGb <= ram);
  const out: Record<string, number> = {};
  for (const j of gpuJobs) out[j.id] = gpuJobs.length > 0 ? tflops / gpuJobs.length : 0;
  return out;
}

/** Место в соревновании по сделанной работе (null - вне тройки). */
export function contestPlace(work: number): { place: number; prize: number } | null {
  for (const p of CONTEST_PLACES) if (work >= p.work) return p;
  return null;
}

/** Ежедневно: работа над заказами, оплата готовых, провал просроченных, итог соревнования. */
export function progressJobs(s: StoryState, tflops: number, powerOk: boolean): void {
  const shares = powerOk ? jobShares(s, tflops) : {};
  for (const j of [...s.jobs.active]) {
    if (j.kind === 'manual') j.done += 1;
    else j.done += shares[j.id] ?? 0;

    if (j.kind === 'contest') {
      if (j.deadlineDay !== null && s.day >= j.deadlineDay) finishContest(s, j);
      continue;
    }
    if (j.done >= j.work - 1e-9) {
      completeJob(s, j);
    } else if (j.deadlineDay !== null && s.day >= j.deadlineDay) {
      s.jobs.active = s.jobs.active.filter((x) => x.id !== j.id);
      s.jobs.failed += 1;
      s.rating = clamp(s.rating - RATING_DOWN, 1, 5);
      addLog(s, `Срок вышел: «${j.title}» не сдан. Рейтинг упал`, 'bad');
    }
  }
}

function completeJob(s: StoryState, j: Job): void {
  s.jobs.active = s.jobs.active.filter((x) => x.id !== j.id);
  const pay = playerPay(s, j);
  earn(s, pay, 'jobs');
  s.jobs.completed += 1;
  if (j.kind === 'compute') s.jobs.computeCompleted += 1;
  s.rating = clamp(s.rating + RATING_UP, 1, 5);
  if (j.template === 'small' && j.story) s.scenes.flags.flowersDone = true;
  const cut = pay < j.pay ? ` (Тимуру ${usd(j.pay - pay)})` : '';
  addLog(s, `Заказ сдан: «${j.title}», +${usd(pay)}${cut}`, 'good');
}

function finishContest(s: StoryState, j: Job): void {
  s.jobs.active = s.jobs.active.filter((x) => x.id !== j.id);
  const res = contestPlace(j.done);
  s.contest.state = 'done';
  if (res) {
    s.contest.place = res.place;
    earn(s, res.prize, 'prizes');
    s.rating = clamp(s.rating + 0.3, 1, 5);
    addLog(s, `«Кегл»: ${res.place}-е место, приз ${usd(res.prize)}`, 'good');
  } else {
    s.contest.place = 40 + Math.round((1 - Math.min(1, j.done / j.work)) * 300);
    addLog(s, `«Кегл»: ${s.contest.place}-е место. Призов нет, но опыт есть`, 'info');
  }
}
