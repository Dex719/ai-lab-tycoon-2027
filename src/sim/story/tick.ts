// Режим «История»: один игровой день главы.

import { EXTENSION_TRIP_CHANCE, KWH_PRICE, ROOM_POWER_LIMIT } from '../../data/story/hardware';
import { chance, nextRandom } from '../rng';
import { isMonthStart } from '../time';
import { queueScenes, updateGoals } from './chapter';
import { boardDay, progressJobs } from './jobs';
import { fleaDay } from './flea';
import { cardModel, cardsBusy, effectiveTflops, loadWatts, monthlyFailures, powerLevel, powerLimit, psuOver, roomTemp } from './rig';
import { addLog, clamp, emptyStoryLedger, spend, STORY_START_DAY, usd } from './state';
import type { StoryState } from './types';

/** Сколько терпения мамы уходит за выбитый автомат. */
export const TRIP_MOM_PENALTY = 8;

/** День не идёт: на экране сцена или глава закончена (и игрок не остался в ней). */
export function storyBlocked(s: StoryState): boolean {
  return s.scenes.current !== null || (s.chapterDone && !s.scenes.flags.freePlay);
}

/** Начало месяца: счёт за свет за прошлый месяц и износ б/у карт. */
function monthStart(s: StoryState): void {
  const bill = Math.round(s.power.kwhMonth * KWH_PRICE);
  const paid = s.power.momPaysHalf ? Math.round(bill / 2) : bill;
  s.month = emptyStoryLedger();
  if (bill > 0) {
    spend(s, paid, 'power');
    s.power.lastBill = bill;
    s.scenes.flags.billArrived = true;
    addLog(s, `Счёт за свет: ${usd(bill)}${paid < bill ? `, вы платите ${usd(paid)}` : ''}`, 'warn');
    if (bill > 60) s.momPatience = clamp(s.momPatience - 5, 0, 100);
  }
  s.power.kwhMonth = 0;
  const dead = monthlyFailures(s, () => nextRandom(s));
  for (const c of dead) addLog(s, `Отказала ${cardModel(c.model).name} с рук: запах гари и тишина`, 'bad');
  s.autosaveDue = true;
}

/** Продвинуть главу на один день. Ничего не делает, если идёт сцена или глава закончена. */
export function storyDay(s: StoryState): void {
  if (storyBlocked(s)) return;
  if (isMonthStart(s.day) && s.day !== STORY_START_DAY) monthStart(s);
  fleaDay(s);
  boardDay(s);

  const busy = cardsBusy(s);
  const watts = loadWatts(s, busy);
  let tripped = watts > powerLimit(s);
  let kettle = false;
  // Удлинитель с кухни: если карты берут больше обычного предела, мамин чайник иногда выбивает автомат.
  if (!tripped && s.rig.extension && watts > ROOM_POWER_LIMIT && chance(s, EXTENSION_TRIP_CHANCE)) {
    tripped = true;
    kettle = true;
  }
  s.power.tripped = tripped;
  if (tripped) {
    s.power.trips += 1;
    s.power.lastTripDay = s.day;
    s.momPatience = clamp(s.momPatience - TRIP_MOM_PENALTY, 0, 100);
    addLog(
      s,
      kettle
        ? 'Мама включила чайник, и автомат выбило. Сегодня карты не работали'
        : `Выбило автомат: ${watts} Вт при пределе ${powerLimit(s)} Вт. Сегодня карты не работали`,
      'bad',
    );
  }
  if (!tripped && busy && psuOver(s)) addLog(s, 'Блок питания не тянет карты: компьютер выключается под нагрузкой', 'bad');
  progressJobs(s, effectiveTflops(s), !tripped);
  s.power.kwhMonth += ((tripped ? 0 : watts) * 24) / 1000;

  // Терпение мамы: тихо и прохладно - понемногу отходит, жарко - понемногу кончается.
  const level = powerLevel(s);
  if (!tripped && level === 'ok') s.momPatience = clamp(s.momPatience + 0.05, 0, 100);
  if (level !== 'ok' || roomTemp(s) > 32) s.momPatience = clamp(s.momPatience - 0.25, 0, 100);

  updateGoals(s);
  s.day += 1;
  queueScenes(s);
}

/** Продвинуть до n дней; останавливается на сцене. Возвращает число прожитых дней. */
export function storyDays(s: StoryState, n: number): number {
  let done = 0;
  while (done < n && !storyBlocked(s)) {
    storyDay(s);
    done++;
  }
  return done;
}
