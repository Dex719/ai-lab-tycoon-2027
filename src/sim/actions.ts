// Действия игрока - единая точка входа для интерфейса и ботов.

import { BENCHMARKS } from '../data/benchmarks';
import { setAllocation, setRent } from './compute';
import { SUBS_PRICE_MAX, SUBS_PRICE_MIN, TIER_SUBS_PRICE } from './constants';
import { applyTender, cancelContract, setAutoApply } from './contracts';
import { buildDatacenter, buyDcGpus, sellDcGpus, writeOffDcGpus } from './datacenters';
import { requestPermit } from './era';
import { setSecurityLevel } from './security';
import { addMail, applyChoice, deferChoice, markRead } from './events';
import { ackYearReview } from './goals';
import { cancelRound, raiseRound } from './investors';
export { buyBackStake } from './investors';
export { launchTranslator } from './translator';
export { startRedTeam } from './redteam';
export { launchCoder } from './products';
import { boardBlock } from './board';
import { applyCofounder, dispute, releaseDisputed } from './cofounder';
import { releaseHypeBonus, updateSaturation } from './leaderboard';
import { minPrice, subsOpen } from './market';
import { queueResearch, setResearch, unqueueResearch } from './research';
import { applyDifficultyModifiers } from './rivalry';
import type { Difficulty } from './rivalry';
import { applyChallenges } from './challenges';
import { applyCountryStart, COUNTRIES, countryPerks } from './country';
import { createInitialState } from './state';
import { dateToDay, formatDate, START_DAY } from './time';
import { cancelTraining, reviewReason, reviewTerms, startReview, startTraining } from './training';
import { refreshCandidates } from './staff';
// Действия окна «Команда».
export { fireEmployee, hireCandidate, promoteEmployee, trainEmployee } from './staff';
import type { ChallengeId, CofounderId, CountryId, EndYear, GameState, Result, WorldModId } from './types';

/** Новая игра: сложность из главного меню ставит модификаторы аренды и разоблачения навсегда (только Лёгкая и Сложная). */
export function newGame(
  labName: string,
  seed: number,
  difficulty: Difficulty = 'normal',
  country?: CountryId,
  extra: { challenges?: readonly ChallengeId[]; worldMods?: readonly WorldModId[]; cofounder?: CofounderId; endYear?: EndYear } = {},
): GameState {
  const s = createInitialState(labName, seed, difficulty, extra.endYear ?? 2024);
  applyDifficultyModifiers(s);
  if (country) applyCountryStart(s, country);
  applyChallenges(s, extra.challenges ?? [], extra.worldMods ?? []);
  if (extra.cofounder) applyCofounder(s, extra.cofounder);
  for (const b of BENCHMARKS) if (dateToDay(b.introduced) < START_DAY) s.benchmarks[b.id].introduced = true;
  refreshCandidates(s); // первые кандидаты в команду - сразу, а не через месяц
  addMail(s, {
    kind: 'news',
    title: `Лаборатория «${s.labName}» основана`,
    body:
      (country ? `Штаб-квартира: ${COUNTRIES[country].city}, ${COUNTRIES[country].name}. ${countryPerks(country)} ` : '') +
      `Капитал: $3 млн. Цель: к концу ${s.endYear ?? 2024} года занять 1-е место на «Арене». ` +
      'Сначала арендуйте видеокарты в окне «Мощности». ' +
      'Конкуренты опубликуют механизм внимания в июне 2017 года. Лаборатория может изучить его раньше в окне «Исследования». ' +
      'Первый доход дают тендеры в окне «Контракты». Заявку подают выпущенной моделью.',
  });
  return s;
}

function findModel(s: GameState, modelId: string) {
  return s.models.find((m) => m.id === modelId);
}

/** Конец «раннего» рынка API: с 11.06.2020 (GTP-3 по API) спрос вырастает в разы (constants.DEMAND_TOKENS). */
const EARLY_API_END = '2020-06-11';

const MAX_PRICE = 10_000; // $ за 1 млн токенов

/** «$1», «$0,6», «$0,025», «$10 000». */
function fmtPrice(x: number): string {
  if (x >= 1000) return `$${String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`;
  return `$${String(Number(x.toFixed(3))).replace('.', ',')}`;
}

/** Причина, по которой цена не годится, или null. Нижняя граница - minPrice(day): опорная цена / 100. */
function priceError(s: GameState, price: number): string | null {
  if (!Number.isFinite(price)) return 'Цена не указана';
  const min = minPrice(s.day);
  if (price < min) return `Цена не может быть ниже ${fmtPrice(min)} за 1 млн токенов.`;
  if (price > MAX_PRICE) return `Цена не может быть выше ${fmtPrice(MAX_PRICE)} за 1 млн токенов.`;
  return null;
}

/** Цена подписки в границах SUBS_PRICE_MIN…SUBS_PRICE_MAX, округлённая до центов; иначе текст ошибки. */
function subsPriceOrError(price: number): { price: number } | { error: string } {
  if (!Number.isFinite(price)) return { error: 'Цена подписки не указана' };
  if (price < SUBS_PRICE_MIN || price > SUBS_PRICE_MAX) {
    return { error: `Цена подписки - от ${fmtPrice(SUBS_PRICE_MIN)} до ${fmtPrice(SUBS_PRICE_MAX)} в месяц.` };
  }
  return { price: Math.round(price * 100) / 100 };
}

export interface ReleaseOptions {
  onSubs?: boolean; // включить подписку сразу (только после чат-момента и без внешней проверки)
  subsPrice?: number; // $ в месяц; по умолчанию - цена уровня модели
}

/**
 * Выпустить обученную модель на рынок: API по цене за 1 млн токенов, подписка - по желанию (opts.onSubs), если канал открыт
 * и модели не нужна внешняя проверка. Нужна ли проверка, решается здесь один раз (передний край только растёт).
 */
export function releaseModel(s: GameState, modelId: string, price: number, opts: ReleaseOptions = {}): Result {
  const m = findModel(s, modelId);
  if (!m) return { ok: false, error: 'Нет такой модели' };
  if (m.releasedDay !== null) return { ok: false, error: 'Модель уже выпущена' };
  const ousted = boardBlock(s);
  if (ousted) return { ok: false, error: ousted };
  if (m.redTeam) return { ok: false, error: `Идёт ред-тиминг до ${formatDate(m.redTeam.endDay)}: выпустить можно после отчёта` };
  const bad = priceError(s, price);
  if (bad !== null) return { ok: false, error: bad };
  const subs = subsPriceOrError(opts.subsPrice ?? TIER_SUBS_PRICE[m.plan.tier] ?? TIER_SUBS_PRICE.mid);
  if ('error' in subs) return { ok: false, error: subs.error };
  if (releaseDisputed(s, m)) dispute(s, ['holes']);
  m.releasedDay = s.day;
  m.onApi = true;
  m.price = price;
  m.subsPrice = subs.price;
  // Проверка нужна только для подписок: пока канал не открыт, метки и платы за неё нет.
  const reason = subsOpen(s.day) ? reviewReason(s, m) : null;
  m.review = reason === null ? 'none' : 'required';
  m.reviewEndDay = null;
  m.onSubs = !!opts.onSubs && subsOpen(s.day) && m.review === 'none';
  const bonus = releaseHypeBonus(s, { kind: 'player', id: m.id });
  s.hype.player = Math.min(100, s.hype.player + bonus);
  addMail(s, {
    kind: 'news',
    read: true, // выпуск показывает карточка модели
    title: `Модель «${m.name}» выпущена`,
    body: `Модель доступна клиентам по API${m.onSubs ? ' и по подписке' : ''}. Шумиха от выпуска: +${Math.round(bonus)}.`,
  });
  // Первая модель до 2020 года: объяснить, почему выручка API пока мала (плейтест 17.10 - игрок ждал денег от API).
  if (s.models.filter((x) => x.releasedDay !== null).length === 1 && s.day < dateToDay(EARLY_API_END)) {
    addMail(s, {
      kind: 'finance',
      title: 'Откуда деньги в первые годы',
      body:
        'Рынок API пока маленький: по API языковые модели почти никто не покупает, весь рынок - несколько тысяч долларов в день. ' +
        'Первая модель нужна прежде всего для тендеров: клиенты платят сотни тысяч и миллионы за модель с нужным баллом. ' +
        'Остальное - раунды инвесторов. Выручка API вырастет с выходом GTP-3 по API в 2020 году и с качеством ваших моделей.',
    });
  }
  if (reason !== null) {
    addMail(s, {
      kind: 'training',
      title: `Нужна внешняя проверка: «${m.name}»`,
      body:
        `Модель заметно сильнее переднего края (${reason}). ` +
        'До проверки её можно продавать только по API корпоративным клиентам и разработчикам. ' +
        `${reviewTerms(s, m)}; начать её можно в окне «Модели».`,
    });
  }
  updateSaturation(s);
  return { ok: true };
}

export function setModelPrice(s: GameState, modelId: string, price: number): Result {
  const m = findModel(s, modelId);
  if (!m) return { ok: false, error: 'Нет такой модели' };
  const bad = priceError(s, price);
  if (bad !== null) return { ok: false, error: bad };
  m.price = price;
  return { ok: true };
}

/** Снять модель с продажи по API или вернуть её (только выпущенные). */
export function setOnApi(s: GameState, modelId: string, onApi: boolean): Result {
  const m = findModel(s, modelId);
  if (!m) return { ok: false, error: 'Нет такой модели' };
  if (m.releasedDay === null) return { ok: false, error: 'Модель ещё не выпущена' };
  const hold = onApi ? s.modifiers.find((x) => x.kind === 'apiHold' && x.target === m.id && x.untilDay >= s.day) : undefined;
  if (hold) return { ok: false, error: `Модель снята с продажи до ${formatDate(hold.untilDay)}: идёт проверка баллов.` };
  m.onApi = onApi;
  return { ok: true };
}

/** Включить или выключить подписку (чат): только выпущенные модели, после чат-момента, без незавершённой внешней проверки. */
export function setOnSubs(s: GameState, modelId: string, onSubs: boolean): Result {
  const m = findModel(s, modelId);
  if (!m) return { ok: false, error: 'Нет такой модели' };
  if (m.releasedDay === null) return { ok: false, error: 'Модель ещё не выпущена' };
  if (onSubs) {
    if (!subsOpen(s.day)) return { ok: false, error: 'Подписки появятся позже.' };
    if (m.review === 'required' || m.review === 'pending') return { ok: false, error: 'Сначала пройдите внешнюю проверку.' };
  }
  m.onSubs = onSubs;
  return { ok: true };
}

/** Цена подписки, $ в месяц: от SUBS_PRICE_MIN до SUBS_PRICE_MAX, до центов. */
export function setSubsPrice(s: GameState, modelId: string, price: number): Result {
  const m = findModel(s, modelId);
  if (!m) return { ok: false, error: 'Нет такой модели' };
  const subs = subsPriceOrError(price);
  if ('error' in subs) return { ok: false, error: subs.error };
  m.subsPrice = subs.price;
  return { ok: true };
}

export function renameModel(s: GameState, modelId: string, name: string): Result {
  const m = findModel(s, modelId);
  if (!m) return { ok: false, error: 'Нет такой модели' };
  if (!name.trim()) return { ok: false, error: 'Название не указано' };
  m.name = name.trim().slice(0, 40);
  return { ok: true };
}

export function markMailRead(s: GameState, mailId: string): Result {
  markRead(s, mailId);
  return { ok: true };
}

export function markAllRead(s: GameState): Result {
  for (const m of s.mail) if (!m.choices || m.chosen !== undefined) m.read = true;
  return { ok: true };
}

export {
  ackYearReview,
  applyTender,
  buildDatacenter,
  buyDcGpus,
  cancelContract,
  cancelTraining,
  applyChoice as chooseOption,
  deferChoice,
  queueResearch,
  raiseRound,
  requestPermit,
  setSecurityLevel,
  cancelRound,
  setAllocation,
  setAutoApply,
  setRent,
  sellDcGpus,
  setResearch,
  startReview,
  startTraining,
  unqueueResearch,
  writeOffDcGpus,
};
