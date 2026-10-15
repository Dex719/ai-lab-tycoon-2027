// Эпоха 2025-2027 (первый срез, .kiro/specs/era-2025/pitch.md): агенты-исследователи, доля «Безопасность»,
// красные флаги и инциденты, разрешение на подключение большого дата-центра к сети.
// Всё здесь работает только в партии до 31.12.2027 и только с 01.01.2025: партия до 2024 года идёт как раньше.
// Случайность - свой поток s.era.rng: основной поток игры (s.rng) не сдвигается.

import { DC_SIZES } from '../data/datacenters';
import { pool } from './compute';
import { addMail, awaitingEvent, triggerEvent } from './events';
import { spend } from './finance';
import { nextRandom } from './rng';
import { dateToDay, formatDate } from './time';
import { distillMonth } from './deploy';
import { securityDay, securityMonth } from './security';
import { forkMonth } from './eraFork';
import { onlineMonth } from './eraOnline';
import type { EraState, GameState, PlayerModel, Result, TechId } from './types';

export const ERA_START_DATE = '2025-01-01';
const ERA_START_DAY = dateToDay(ERA_START_DATE);

/** Исследования эпохи: на карте видны только в партии до 2027 года, начать можно с 2025 года. */
export const ERA_TECHS: readonly TechId[] = ['agents', 'interp'];

// ---------- Агенты-исследователи ----------

/** Мощность агентов, при которой они дают ~63 % своего предела (1 − e⁻¹), H100e. */
export const AGENTS_POOL_REF = 12000;
/**
 * Предел ускорения исследований по Эло лучшей модели лаборатории (лог-линейно между точками):
 * слабая модель - ×1,5, сильная - ×3, модель уровня 1500 Эло - ×10 (AI 2027: агенты ускоряют работу над ИИ).
 */
export const AGENTS_CAP_BY_ELO: readonly (readonly [number, number])[] = [
  [1250, 1.5],
  [1350, 3],
  [1500, 10],
];

// ---------- Безопасность ----------

/** Доля «Безопасность», при которой красные флаги не копятся, а убывают. */
export const SAFETY_OK = 0.05;
/** Доля, при которой лаборатория получает репутацию каждый месяц, а шанс инцидента вдвое ниже. */
export const SAFETY_HIGH = 0.1;
/** Шанс инцидента в месяц за каждый красный флаг и его предел. */
export const INCIDENT_PER_FLAG = 0.04;
export const INCIDENT_MAX = 0.5;
/** Больше стольких флагов не копится. */
export const RED_FLAGS_MAX = 12;
/** Государственная проверка проходит при доле «Безопасность» не ниже SAFETY_OK и флагах не больше этого числа. */
export const GOV_CHECK_MAX_FLAGS = 2;

// ---------- Большие дата-центры ----------

/** Размеры дата-центров эпохи, МВт; от PERMIT_MW нужно разрешение на подключение к сети. */
export const BIG_DC_SIZES: readonly number[] = [300, 1000];
export const PERMIT_MW = 300;
export const PERMIT_FEE = 20_000_000;
export const PERMIT_DAYS = 180;
/** С пройденной государственной проверкой разрешение выдают быстрее. */
export const PERMIT_DAYS_GOV = 90;

export const INCIDENT_EVENT = 'era-safety-incident';

/** Размеры дата-центров на выбор: с 2025 года в партии до 2027 года - ещё 300 и 1000 МВт. */
export function dcSizesFor(s: Pick<GameState, 'endYear' | 'day'>): readonly number[] {
  return eraStarted(s) ? [...DC_SIZES, ...BIG_DC_SIZES] : DC_SIZES;
}

/** Нужна ли площадке под дата-центр такой мощности заявка на подключение к сети. */
export function needsPermit(mw: number): boolean {
  return mw >= PERMIT_MW;
}

export function emptyEra(seed: number): EraState {
  return { rng: (seed ^ 0x2027c0de) >>> 0, redFlags: 0, incidents: 0, govApproved: false, permits: {} };
}

/** Состояние эпохи; старое сохранение получает его при первом обращении. */
export function eraState(s: GameState): EraState {
  if (!s.era) s.era = emptyEra(s.seed);
  return s.era;
}

/** Партия идёт до 31.12.2027. */
export function eraEnabled(s: Pick<GameState, 'endYear'>): boolean {
  return s.endYear === 2027;
}

/** Эпоха началась: партия до 2027 года и уже 2025 год. */
export function eraStarted(s: Pick<GameState, 'endYear' | 'day'>): boolean {
  return eraEnabled(s) && s.day >= ERA_START_DAY;
}

export function redFlags(s: GameState): number {
  return s.era?.redFlags ?? 0;
}

export function safetyShare(s: GameState): number {
  const v = s.compute.alloc.safety ?? 0;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Лучший Эло среди обученных моделей игрока (выпущенных и нет): агенты работают внутри лаборатории. */
export function bestOwnElo(s: GameState): number {
  return s.models.reduce((best, m) => Math.max(best, m.arenaElo), 0);
}

/**
 * Модель, которая работает только внутри лаборатории (не выпущена), даёт агентам предел в INTERNAL_AGENTS_BOOST раз
 * выше: вся её мощность и всё внимание команды идут на исследования (AI 2027: Agent-2 держат внутри ради исследований).
 */
export const INTERNAL_AGENTS_BOOST = 1.4;

/** Модель не выпущена: работает только внутри лаборатории. */
export function isInternal(m: Pick<PlayerModel, 'releasedDay'>): boolean {
  return m.releasedDay === null;
}

/** Предел ускорения от одной модели; asReleased - считать модель выпущенной (прогноз для решения о выпуске). */
export function modelAgentsCap(m: Pick<PlayerModel, 'id' | 'arenaElo' | 'releasedDay'>, asReleased?: string): number {
  const internal = isInternal(m) && m.id !== asReleased;
  return agentsCap(m.arenaElo) * (internal ? INTERNAL_AGENTS_BOOST : 1);
}

/** Модель, на которой работают агенты: с наибольшим пределом (null - моделей нет). */
export function agentsModel(s: GameState, asReleased?: string): PlayerModel | null {
  let best: PlayerModel | null = null;
  let bestCap = 0;
  for (const m of s.models) {
    const cap = modelAgentsCap(m, asReleased);
    if (cap > bestCap) {
      best = m;
      bestCap = cap;
    }
  }
  return best;
}

/** Предел ускорения при данном Эло (AGENTS_CAP_BY_ELO, лог-линейно, за краями - крайние значения). */
export function agentsCap(elo: number): number {
  const pts = AGENTS_CAP_BY_ELO;
  if (elo <= pts[0][0]) return pts[0][1];
  const last = pts[pts.length - 1];
  if (elo >= last[0]) return last[1];
  let i = 0;
  while (elo > pts[i + 1][0]) i++;
  const t = (elo - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
  return Math.exp(Math.log(pts[i][1]) + (Math.log(pts[i + 1][1]) - Math.log(pts[i][1])) * t);
}

/** Агенты открыты: исследование «Агенты-исследователи» завершено. */
export function agentsUnlocked(s: GameState): boolean {
  return s.research.done.includes('agents');
}

/**
 * Множитель скорости исследований от агентов: 1 + (предел − 1) × (1 − e^(−мощность / AGENTS_POOL_REF)).
 * Предел - по модели агентов (agentsModel): у невыпущенной модели он выше в INTERNAL_AGENTS_BOOST раз.
 * Без исследования или без доли «Агенты» - 1. asReleased - прогноз: как будто эта модель уже выпущена.
 */
export function agentsMultiplier(s: GameState, asReleased?: string): number {
  if (!agentsUnlocked(s)) return 1;
  const p = pool(s, 'agents');
  if (!(p > 0)) return 1;
  const m = agentsModel(s, asReleased);
  const cap = m ? modelAgentsCap(m, asReleased) : agentsCap(0);
  return 1 + (cap - 1) * (1 - Math.exp(-p / AGENTS_POOL_REF));
}

/** Шанс инцидента в этом месяце при текущих флагах и доле «Безопасность». */
export function incidentChance(s: GameState): number {
  const p = Math.min(INCIDENT_MAX, INCIDENT_PER_FLAG * redFlags(s));
  return safetyShare(s) >= SAFETY_HIGH ? p / 2 : p;
}

/** Государственную проверку сейчас можно пройти. */
export function govCheckPasses(s: GameState): boolean {
  return safetyShare(s) >= SAFETY_OK && redFlags(s) <= GOV_CHECK_MAX_FLAGS;
}

function addFlags(s: GameState, delta: number): void {
  const e = eraState(s);
  e.redFlags = Math.max(0, Math.min(RED_FLAGS_MAX, e.redFlags + delta));
}

/** Для писем: изменить число красных флагов. */
export function changeRedFlags(s: GameState, delta: number): void {
  addFlags(s, delta);
}

/** Бросок в потоке эпохи. */
export function eraRoll(s: GameState, p: number): boolean {
  return nextRandom(eraState(s)) < p;
}

/**
 * Конец месяца (с 2025 года): красные флаги, репутация за безопасность, бросок на инцидент.
 * Флаги копятся, если доля «Безопасность» ниже SAFETY_OK: +1, а при агентах ×3 и быстрее - +2.
 * Иначе флаги убывают на 1, с «Интерпретируемостью» - на 2.
 */
export function eraMonth(s: GameState): void {
  if (!eraStarted(s)) return;
  const e = eraState(s);
  const safety = safetyShare(s);
  if (safety < SAFETY_OK) addFlags(s, agentsMultiplier(s) >= 3 ? 2 : 1);
  else addFlags(s, s.research.done.includes('interp') ? -2 : -1);
  if (safety >= SAFETY_HIGH) s.reputation = Math.min(100, s.reputation + 1);
  distillMonth(s); // соперники учатся на ответах выпущенных моделей (без случайности)
  if (!awaitingEvent(s, INCIDENT_EVENT)) {
    const p = incidentChance(s);
    if (p > 0 && nextRandom(e) < p) {
      e.incidents += 1;
      triggerEvent(s, INCIDENT_EVENT);
    }
  }
  securityMonth(s); // попытка кражи весов (бросок после инцидента: поток эпохи не меняет прежних бросков)
  onlineMonth(s); // непрерывное обучение: прибавка Эло и лишний красный флаг (без случайности)
  forkMonth(s); // 2027 год: записка о модели и развилка «Гонка» или «Замедление» (без случайности)
}

// ---------- Разрешение на подключение к сети ----------

export type PermitStatus = 'none' | 'pending' | 'granted';

export function permitStatus(s: GameState, site: string): PermitStatus {
  const day = s.era?.permits[site];
  if (day === undefined) return 'none';
  return s.day >= day ? 'granted' : 'pending';
}

export function permitReadyDay(s: GameState, site: string): number | null {
  return s.era?.permits[site] ?? null;
}

/** Срок рассмотрения заявки, дней. */
export function permitDays(s: GameState): number {
  return s.era?.govApproved ? PERMIT_DAYS_GOV : PERMIT_DAYS;
}

export function permitError(s: GameState, site: string): string | null {
  if (!eraStarted(s)) return 'Большие дата-центры пока недоступны';
  if (s.datacenters.unlockedDay === null) return 'Дата-центры пока недоступны';
  if (permitStatus(s, site) !== 'none') return 'Заявка на эту площадку уже подана';
  if (s.cash < PERMIT_FEE) return 'Не хватает денег на заявку';
  return null;
}

/** Действие: подать заявку на подключение площадки к сети (для дата-центров от PERMIT_MW). Взнос сразу. */
export function requestPermit(s: GameState, site: string): Result {
  const err = permitError(s, site);
  if (err) return { ok: false, error: err };
  spend(s, 'capex', PERMIT_FEE);
  eraState(s).permits[site] = s.day + permitDays(s);
  return { ok: true };
}

/** Январь 2027 (AI 2027, «Agent-2 Never Finishes Learning»): OpenBrain держит новую модель внутри. Новость без выбора. */
export const OPENBRAIN_INSIDE_DATE = '2027-01-11';
const OPENBRAIN_INSIDE_FLAG = 'era:openbrain-inside';

function openbrainInsideNews(s: GameState): void {
  const day = dateToDay(OPENBRAIN_INSIDE_DATE);
  if (!eraEnabled(s) || s.flags[OPENBRAIN_INSIDE_FLAG] || s.day < day || s.day > day + 60) return;
  s.flags[OPENBRAIN_INSIDE_FLAG] = true;
  addMail(s, {
    kind: 'news',
    title: 'OpenBrain не выпускает новую модель',
    body:
      'OpenBrain дообучает новую модель каждый день и не продаёт её: модель работает только внутри лаборатории и втрое ' +
      'ускоряет её исследования. О настоящих возможностях модели знают руководство, небольшая группа сотрудников и несколько ' +
      'чиновников.',
  });
}

/** Ежедневно: письмо о готовом разрешении, выпуск версии украденной модели у DeepCent, новости эпохи без выбора. */
export function eraDay(s: GameState): void {
  openbrainInsideNews(s);
  if (!s.era) return;
  securityDay(s);
  for (const [site, day] of Object.entries(s.era.permits)) {
    if (day !== s.day) continue;
    addMail(s, {
      kind: 'finance',
      title: 'Разрешение на подключение к сети получено',
      body: `Энергокомпания подключит площадку ${SITE_NAMES[site] ?? site} к сети. Теперь там можно строить дата-центр на ${PERMIT_MW} МВт и больше.`,
    });
  }
}

/** Названия площадок в письме (родительный падеж не нужен: «площадку Абилин, Техас»). */
const SITE_NAMES: Record<string, string> = {
  abilene: '«Абилин, Техас»',
  ashburn: '«Эшберн, Вирджиния»',
  lulea: '«Лулео, Швеция»',
  quincy: '«Куинси, Вашингтон»',
};

/** «12 июня 2025»: день готовности разрешения для интерфейса (день игры, не историческая дата). */
export function permitReadyText(s: GameState, site: string): string {
  const d = permitReadyDay(s, site);
  return d === null ? '' : formatDate(d);
}
