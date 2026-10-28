// Длинная партия 2025-2027 (эпоха): агенты-исследователи и безопасность. Всё здесь неактивно в партии до 31.12.2024:
// эпоха включается только если партия кончается в 2027 году, и её механики начинаются с 01.01.2025.
// Случайность эпохи - свой поток s.era.rng: основной поток игры (s.rng) не сдвигается.
// Письма эпохи (src/data/eraEvents.ts) зависят отсюда; из data/* берутся только размеры и площадки дата-центров.

import { DC_SIZES, DC_SITES } from '../data/datacenters';
import { pool } from './compute';
import { addMail, awaitingEvent, triggerEvent } from './events';
import { spend } from './finance';
import { forkMonth } from './eraFork';
import { nextRandom } from './rng';
import { securityDay, securityMonth, securityOpenMail } from './security';
import { dateToDay, formatDate } from './time';
import type { EraState, GameState, PlayerModel, Result, TechId } from './types';

export const ERA_START_DATE = '2025-01-01';
export const ERA_START_DAY = dateToDay(ERA_START_DATE);

/** Исследования эпохи: на карте только в партии до 2027 года, начать можно с 2025 года. */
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

/** Состояние эпохи для новой партии до 2027 года (поток случайных чисел - от зерна, но не основной). */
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

/** Агенты открыты: исследование «Агенты-исследователи» завершено. */
export function agentsUnlocked(s: GameState): boolean {
  return s.research.done.includes('agents');
}

/**
 * Множитель скорости исследований от агентов: 1 + (предел − 1) × (1 − e^(−мощность / AGENTS_POOL_REF)).
 * Предел - по модели агентов (agentsModel): у невыпущенной модели он выше в INTERNAL_AGENTS_BOOST раз.
 * Без исследования, без моделей или без доли «Агенты» - 1. asReleased - прогноз: как будто эта модель уже выпущена.
 */
export function agentsMultiplier(s: GameState, asReleased?: string): number {
  if (!agentsUnlocked(s) || s.models.length === 0) return 1;
  const p = pool(s, 'agents');
  if (!(p > 0)) return 1;
  const m = agentsModel(s, asReleased);
  if (!m) return 1;
  return 1 + (modelAgentsCap(m, asReleased) - 1) * (1 - Math.exp(-p / AGENTS_POOL_REF));
}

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

/** id письма инцидента безопасности: запускает только eraMonth (triggerEvent), по дате не приходит. */
export const INCIDENT_EVENT = 'era-safety-incident';
/** id письма о первой проверке правительства: по нему интерфейс узнаёт, была ли проверка. */
export const GOV_EVENT = 'era-gov-interest';
/** Флаг: письмо «Доля «Безопасность»» уже отправлено (один раз за партию). */
const SAFETY_OPEN_FLAG = 'era:safety-open';

/** Доля «Безопасность» в долях мощности (0..1); нет поля - 0. */
export function safetyShare(s: GameState): number {
  const v = s.compute.alloc.safety ?? 0;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Красные флаги безопасности: 0 до эпохи и в партии до 2027 года. */
export function redFlags(s: GameState): number {
  return s.era?.redFlags ?? 0;
}

/** Шанс инцидента в этом месяце при текущих флагах и доле «Безопасность»: вдвое ниже от SAFETY_HIGH. */
export function incidentChance(s: GameState): number {
  const p = Math.min(INCIDENT_MAX, INCIDENT_PER_FLAG * redFlags(s));
  return safetyShare(s) >= SAFETY_HIGH ? p / 2 : p;
}

/** Государственную проверку сейчас можно пройти. */
export function govCheckPasses(s: GameState): boolean {
  return safetyShare(s) >= SAFETY_OK && redFlags(s) <= GOV_CHECK_MAX_FLAGS;
}

/** Изменить число красных флагов в пределах 0..RED_FLAGS_MAX. */
export function changeRedFlags(s: GameState, delta: number): void {
  const e = eraState(s);
  e.redFlags = Math.max(0, Math.min(RED_FLAGS_MAX, e.redFlags + delta));
}

/** Бросок в потоке эпохи (свой поток, основной s.rng не трогаем). */
export function eraRoll(s: GameState, p: number): boolean {
  return nextRandom(eraState(s)) < p;
}

/**
 * Конец месяца (с 2025 года): красные флаги, репутация за безопасность, бросок на инцидент.
 * Доля ниже SAFETY_OK - флаги копятся: +1, а при агентах втрое быстрее и выше - +2. Иначе флаги убывают на 1,
 * с «Интерпретируемостью» - на 2. Без письма инцидента в ожидании ответа - бросок по шансу incidentChance.
 */
export function eraMonth(s: GameState): void {
  if (!eraStarted(s)) return;
  const e = eraState(s);
  const safety = safetyShare(s);
  if (safety < SAFETY_OK) changeRedFlags(s, agentsMultiplier(s) >= 3 ? 2 : 1);
  else changeRedFlags(s, s.research.done.includes('interp') ? -2 : -1);
  if (safety >= SAFETY_HIGH) s.reputation = Math.min(100, s.reputation + 1);
  if (!awaitingEvent(s, INCIDENT_EVENT)) {
    const p = incidentChance(s);
    if (p > 0 && eraRoll(s, p)) {
      e.incidents += 1;
      triggerEvent(s, INCIDENT_EVENT);
    }
  }
  securityMonth(s); // попытка кражи весов (sim/security.ts): свой поток эпохи, основной не трогаем
  forkMonth(s); // 2027 год: записка о модели и развилка «Гонка» или «Замедление» (без случайности)
}

// ---------- Разрешение на подключение к сети ----------

/** Размеры дата-центров эпохи, МВт: от PERMIT_MW нужно разрешение на подключение к сети площадки. */
export const BIG_DC_SIZES: readonly number[] = [300, 1000];
/** Дата-центр от этой мощности строят только на площадке с готовым разрешением. */
export const PERMIT_MW = 300;
/** Взнос за заявку на подключение, $: сразу, статья «Разовые вложения». */
export const PERMIT_FEE = 20_000_000;
/** Срок рассмотрения заявки, дней. */
export const PERMIT_DAYS = 180;
/** С пройденной государственной проверкой заявку рассматривают быстрее. */
export const PERMIT_DAYS_GOV = 90;

/** Размеры дата-центров на выбор: с 2025 года в партии до 2027 года - ещё 300 и 1000 МВт; до того - как обычно. */
export function dcSizesFor(s: Pick<GameState, 'endYear' | 'day'>): readonly number[] {
  return eraStarted(s) ? [...DC_SIZES, ...BIG_DC_SIZES] : DC_SIZES;
}

/** Нужна ли площадке под дата-центр такой мощности заявка на подключение к сети. */
export function needsPermit(mw: number): boolean {
  return mw >= PERMIT_MW;
}

/** Состояние заявки на площадку: не подана, рассматривается, получено. */
export type PermitStatus = 'none' | 'pending' | 'granted';

export function permitStatus(s: GameState, site: string): PermitStatus {
  const day = s.era?.permits[site];
  if (day === undefined) return 'none';
  return s.day >= day ? 'granted' : 'pending';
}

/** День, когда разрешение на площадку готово; нет заявки - null. */
export function permitReadyDay(s: GameState, site: string): number | null {
  return s.era?.permits[site] ?? null;
}

/** «12 июня 2025»: день готовности разрешения для интерфейса (день игры). Нет заявки - пустая строка. */
export function permitReadyText(s: GameState, site: string): string {
  const d = permitReadyDay(s, site);
  return d === null ? '' : formatDate(d);
}

/** Срок рассмотрения заявки, дней: 90 с пройденной государственной проверкой, иначе 180. */
export function permitDays(s: GameState): number {
  return s.era?.govApproved ? PERMIT_DAYS_GOV : PERMIT_DAYS;
}

/** Причина, почему заявку на площадку подать нельзя, или null. */
export function permitError(s: GameState, site: string): string | null {
  if (!eraStarted(s)) return 'Большие дата-центры пока недоступны';
  if (s.datacenters.unlockedDay === null) return 'Дата-центры пока недоступны';
  if (!DC_SITES.some((d) => d.id === site)) return 'Неизвестная площадка';
  if (permitStatus(s, site) !== 'none') return 'Заявка на эту площадку уже подана';
  if (s.cash - PERMIT_FEE < 0) return 'Не хватает денег на заявку';
  return null;
}

/** Действие: подать заявку на подключение площадки к сети. Взнос сразу, разрешение - через permitDays дней. */
export function requestPermit(s: GameState, site: string): Result {
  const err = permitError(s, site);
  if (err) return { ok: false, error: err };
  spend(s, 'capex', PERMIT_FEE);
  eraState(s).permits[site] = s.day + permitDays(s);
  return { ok: true };
}

/** Письмо о готовом разрешении: в день готовности, по площадке. */
function permitReadyMail(s: GameState): void {
  for (const [site, day] of Object.entries(s.era?.permits ?? {})) {
    if (day !== s.day) continue;
    const name = DC_SITES.find((d) => d.id === site)?.name ?? site;
    addMail(s, {
      kind: 'finance',
      title: 'Разрешение на подключение к сети получено',
      body: `Энергокомпания подключит площадку «${name}» к сети. Теперь там можно строить дата-центр на ${PERMIT_MW} МВт и больше.`,
    });
  }
}

/**
 * Ежедневно: в партии до 2027 года - письмо о готовом разрешении на подключение и одно письмо о доле «Безопасность»
 * (с 2025 года). В других партиях ничего не делает.
 */
export function eraDay(s: GameState): void {
  if (!eraEnabled(s) || s.day < ERA_START_DAY) return;
  permitReadyMail(s);
  securityDay(s); // версия украденной модели у DeepCent выходит в её день (sim/security.ts)
  if (s.day === ERA_START_DAY) securityOpenMail(s); // окно «Безопасность» открывается в первый день эпохи
  if (s.flags[SAFETY_OPEN_FLAG]) return;
  s.flags[SAFETY_OPEN_FLAG] = true;
  addMail(s, {
    kind: 'news',
    title: 'Доля «Безопасность»',
    body:
      'Модели стали достаточно сильными, чтобы обходить проверки. В окне «Мощности» появилась доля «Безопасность»: ' +
      'если она ниже 5 %, копятся красные флаги, а с ними растёт шанс инцидента.',
  });
}
