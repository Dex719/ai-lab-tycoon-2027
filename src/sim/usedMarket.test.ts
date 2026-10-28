// Тесты рынка б/у видеокарт: детерминированные объявления, торг, покупка и обман, поломки, цена против аренды, место, сохранения.

import { describe, expect, it } from 'vitest';
import { GPUS } from '../data/gpus';
import { findEvent } from '../data/events';
import { USED_MODELS, USED_MODEL_IDS, USED_SELLERS } from '../data/usedGpus';
import { newGame } from './actions';
import { cheapestH100eDay, totalH100e } from './compute';
import { applyChoice, openChoices, pendingChoice, triggerEvent } from './events';
import { deserialize, serialize } from './save';
import { staffEffect } from './staffEffects';
import { advanceDay } from './tick';
import { dateToDay } from './time';
import type { GameState, UsedOffer } from './types';
import {
  buyUsedLot,
  ensureUsedMarket,
  generateUsedOffer,
  haggleUsed,
  usedCardPrice,
  usedFailuresMonth,
  usedFreeSlots,
  usedMarketDay,
  usedModelAvailable,
  usedUpkeepPerDay,
} from './usedMarket';

/** Отвечает на письма с выбором первым вариантом, пока игра не пойдёт дальше (как автоигра в интерфейсе). */
function answerChoices(s: GameState): void {
  for (let i = 0; i < 1000; i++) {
    const pending = pendingChoice(s) ?? openChoices(s)[0] ?? null;
    if (!pending) return;
    applyChoice(s, pending.id, 0);
  }
}

/** Идёт вперёд до дня, отвечая на письма с выбором (advanceDays останавливается на выборе, этот цикл - нет). */
function runTo(s: GameState, day: number): void {
  for (let i = 0; i < 20000 && s.day < day && !s.outcome; i++) {
    answerChoices(s);
    if (s.day < day) advanceDay(s);
  }
}

/** Прожить n дней, отвечая на письма с выбором. */
function runDays(s: GameState, n: number): void {
  runTo(s, s.day + n);
}

/** Игра на августе 2017 с открытым рынком. */
function market(seed: number): GameState {
  const s = newGame('Тест', seed);
  s.day = dateToDay('2017-08-01');
  ensureUsedMarket(s);
  return s;
}

/** Объявление, нарисованное вручную: для проверки торга и покупки. */
function handOffer(s: GameState, over: Partial<UsedOffer> = {}): UsedOffer {
  const m = ensureUsedMarket(s);
  const o: UsedOffer = {
    id: 'u900',
    seller: 'average',
    model: 'gtx1080ti',
    count: 16,
    ask: 10000,
    askStart: 10000,
    floor: 8000,
    patience: 4,
    haggles: 0,
    failPerMonth: 0.05,
    delivery: 'cod',
    deliveryDays: 5,
    appearedDay: s.day,
    expiresDay: s.day + 10,
    ...over,
  };
  m.offers.push(o);
  return o;
}

describe('рынок б/у карт: объявления', () => {
  it('одно зерно - одни и те же объявления; цена не ниже границы торга, срок в будущем', () => {
    const a = market(42);
    const b = market(42);
    for (let i = 0; i < 5; i++) {
      generateUsedOffer(a);
      generateUsedOffer(b);
    }
    expect(a.usedMarket).toEqual(b.usedMarket);
    expect(a.usedMarket!.offers).toHaveLength(5);
    for (const o of a.usedMarket!.offers) {
      expect(o.floor).toBeLessThanOrEqual(o.ask);
      expect(o.expiresDay).toBeGreaterThan(a.day);
    }
  });

  it('генератор рынка не трогает s.rng: объявления, покупка и 60 дней рынка его не сдвигают', () => {
    const s = market(7);
    s.cash = 1e9;
    const rngBefore = s.rng;
    const marketRngBefore = s.usedMarket!.rng;
    const o = generateUsedOffer(s);
    expect(buyUsedLot(s, o.id)).toEqual({ ok: true });
    for (let i = 0; i < 60; i++) {
      s.day++;
      usedMarketDay(s);
    }
    expect(s.rng).toBe(rngBefore);
    expect(s.usedMarket!.rng).not.toBe(marketRngBefore);
  });

  it('просроченное объявление снимается', () => {
    const s = market(3);
    const o = generateUsedOffer(s);
    s.day = o.expiresDay + 1;
    usedMarketDay(s);
    expect(s.usedMarket!.offers.find((x) => x.id === o.id)).toBeUndefined();
  });

  it('p100 в данных совпадает с GPUS по h100e', () => {
    expect(USED_MODELS.p100.h100e).toBe(GPUS.find((g) => g.id === 'p100')!.h100e);
  });
});

describe('рынок б/у карт: торг', () => {
  it('выше границы - принято, чуть ниже - встречная, сильно ниже - обида; реплика сохраняется', () => {
    const s = market(1);
    const o = handOffer(s); // $10 000, граница $8 000, терпение 4
    expect(haggleUsed(s, o.id, 10000)).toEqual({ ok: false, error: 'Это не ниже цены продавца' });
    const r1 = haggleUsed(s, o.id, 7000); // 7000 >= 8000 × 0,85 = 6800: встречная
    expect(r1.outcome).toBe('counter');
    expect(o.ask).toBe(9000); // половина пути к границе, кратно $100
    expect(o.patience).toBe(3);
    expect(o.reply).toMatch(/\$9\s000/);
    const r2 = haggleUsed(s, o.id, 4000); // обида: минус 2 терпения
    expect(r2.outcome).toBe('offended');
    expect(o.patience).toBe(1);
    expect(USED_SELLERS.average.lines.offended).toContain(o.reply);
    const r3 = haggleUsed(s, o.id, 8100);
    expect(r3.outcome).toBe('accepted');
    expect(o.ask).toBe(8100);
    expect(USED_SELLERS.average.lines.accept).toContain(o.reply);
    expect(o.haggles).toBe(3);
  });

  it('терпение кончилось - продавец снял объявление, покупка невозможна', () => {
    const s = market(2);
    s.cash = 1e9;
    const o = handOffer(s, { patience: 1 });
    const r = haggleUsed(s, o.id, 4000);
    expect(r.outcome).toBe('gone');
    expect(o.patience).toBe(0);
    expect(USED_SELLERS.average.lines.gone).toContain(o.reply);
    expect(buyUsedLot(s, o.id)).toEqual({ ok: false, error: 'Предложение снято' });
  });
});

describe('рынок б/у карт: покупка и продавцы', () => {
  it('продавец с оплатой при получении никогда не обманывает (сиды 1..30): деньги ушли, партия в серверной', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = market(seed);
      s.cash = 1e9;
      const o = generateUsedOffer(s, seed % 2 ? 'honest' : 'average');
      expect(o.delivery).toBe('cod');
      const cashBefore = s.cash;
      expect(buyUsedLot(s, o.id)).toEqual({ ok: true });
      expect(s.cash).toBe(cashBefore - o.ask);
      s.day += o.deliveryDays;
      usedMarketDay(s);
      const m = s.usedMarket!;
      expect(m.scammed).toBe(0);
      expect(m.deliveries).toHaveLength(0);
      expect(m.lots).toHaveLength(1);
      expect(m.lots[0]).toMatchObject({ model: o.model, count: o.count });
    }
  });

  it('предоплата у продавца без отзывов: доля кирпичей близка к его шансу обмана (сиды 1..40), одно зерно - один результат', () => {
    const shadyScam = (seed: number): boolean => {
      const s = market(seed);
      s.cash = 1e9;
      const o = generateUsedOffer(s, 'shady');
      expect(o.delivery).toBe('prepay');
      expect(buyUsedLot(s, o.id)).toEqual({ ok: true });
      return s.usedMarket!.deliveries[0].scam;
    };
    const flags: boolean[] = [];
    for (let seed = 1; seed <= 40; seed++) flags.push(shadyScam(seed));
    const scams = flags.filter(Boolean).length;
    const p = USED_SELLERS.shady.scam;
    expect(scams).toBeGreaterThan(40 * p * 0.5);
    expect(scams).toBeLessThan(40 * p * 1.5);
    for (let seed = 1; seed <= 40; seed++) expect(shadyScam(seed)).toBe(flags[seed - 1]);
  });

  it('письмо о кирпичах: сумма точная, без двойной точки и тире', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = market(seed);
      s.cash = 1e9;
      const o = generateUsedOffer(s, 'shady');
      expect(buyUsedLot(s, o.id)).toEqual({ ok: true });
      const d = s.usedMarket!.deliveries[0];
      if (!d.scam) continue;
      s.day = d.arriveDay;
      usedMarketDay(s);
      const mail = s.mail.find((x) => x.title === 'Партия б/у карт не пришла');
      expect(mail).toBeDefined();
      expect(mail!.body).toMatch(/Потеряно \$[\d  ]+\.$/);
      expect(mail!.body).not.toMatch(/\.\./);
      expect(mail!.body).not.toMatch(/[—–]/);
      return;
    }
    throw new Error('на сидах 1..40 нет кирпичей: проверьте шанс обмана');
  });

  it('сверх свободных мест покупка отказана с числом мест; без мест - отдельный текст', () => {
    const s = market(5);
    s.cash = 1e9;
    const m = s.usedMarket!;
    m.lots.push({ id: 'd0', model: 'p100', count: 150, bought: 150, paid: 1, failPerMonth: 0, boughtDay: 0 });
    const o = handOffer(s, { count: 24, model: 'p100', seller: 'honest' });
    expect(usedFreeSlots(s)).toBe(10);
    expect(buyUsedLot(s, o.id)).toEqual({ ok: false, error: 'Места в серверной хватит ещё на 10 карт' });
    m.lots[0].count = 160;
    expect(buyUsedLot(s, o.id)).toEqual({ ok: false, error: 'В серверной нет места для новых карт' });
  });
});

describe('рынок б/у карт: поломки и цена', () => {
  it('партия 100 карт при 5 % в месяц за 12 месяцев теряет 25-70 карт, детерминированно, с письмом', () => {
    const run = (seed: number): GameState => {
      const s = market(seed);
      s.usedMarket!.lots.push({ id: 'd1', model: 'p100', count: 100, bought: 100, paid: 90000, failPerMonth: 0.05, boughtDay: 0 });
      for (let i = 0; i < 12; i++) usedFailuresMonth(s);
      return s;
    };
    const s = run(11);
    const left = s.usedMarket!.lots.reduce((a, l) => a + l.count, 0);
    const lost = 100 - left;
    expect(lost).toBeGreaterThanOrEqual(25);
    expect(lost).toBeLessThanOrEqual(70);
    expect(s.usedMarket!.lostTotal).toBe(lost);
    expect(run(11).usedMarket!.lostTotal).toBe(lost);
    expect(s.mail.some((m) => m.title.startsWith('Б/у карты вышли из строя'))).toBe(true);
  });

  it('партия, купленная в этом месяце, не ломается; в месяц без поломок письма нет', () => {
    const s = market(12);
    s.usedMarket!.lots.push({ id: 'd2', model: 'gtx1070', count: 40, bought: 40, paid: 5000, failPerMonth: 0.5, boughtDay: s.day });
    const mailBefore = s.mail.length;
    usedFailuresMonth(s);
    expect(s.usedMarket!.lots[0].count).toBe(40);
    expect(s.mail.length).toBe(mailBefore);
  });

  it('б/у карта дешевле аренды: цена не больше 130 дней аренды такой же карты в 2017-2020 (p100 в 2020 упирается в минимальную цену)', () => {
    for (const year of [2017, 2018, 2019, 2020]) {
      const s = newGame('Тест', 1);
      s.day = dateToDay(`${year}-03-01`);
      for (const id of USED_MODEL_IDS) {
        if (!usedModelAvailable(s, id)) continue;
        const rentDay = USED_MODELS[id].h100e * cheapestH100eDay(s);
        expect(usedCardPrice(s, id) / rentDay).toBeLessThanOrEqual(130);
      }
    }
  });
});

describe('рынок б/у карт: сохранения', () => {
  it('игра с объявлениями, партиями и торгом сохраняется и загружается', () => {
    const s = market(9);
    s.cash = 1e9;
    generateUsedOffer(s);
    generateUsedOffer(s, 'shady');
    const bought = generateUsedOffer(s, 'honest');
    buyUsedLot(s, bought.id);
    const first = s.usedMarket!.offers[0];
    haggleUsed(s, first.id, Math.max(1, first.floor - 100));
    s.usedMarket!.lots.push({ id: 'd7', model: 'rtx2080ti', count: 8, bought: 8, paid: 3000, failPerMonth: 0.02, boughtDay: 0 });
    const r = deserialize(serialize(s));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.usedMarket).toEqual(s.usedMarket);
  });

  it('старое сохранение без рынка загружается, испорченный рынок отклоняется', () => {
    const s = newGame('Тест', 3);
    const data = JSON.parse(serialize(s)) as Record<string, unknown>;
    delete data.usedMarket;
    expect(deserialize(JSON.stringify(data)).ok).toBe(true);

    const s2 = market(4);
    generateUsedOffer(s2);
    const bad = JSON.parse(serialize(s2)) as { usedMarket: { offers: { seller: string }[] } };
    bad.usedMarket.offers[0].seller = 'bogus';
    expect(deserialize(JSON.stringify(bad)).ok).toBe(false);
  });
});

describe('рынок б/у карт: подключение к игре', () => {
  it('в июле 2017 рынок открывается: письмо и одно-три объявления', () => {
    const s = newGame('Тест', 21);
    runTo(s, dateToDay('2017-07-04'));
    expect(s.day).toBe(dateToDay('2017-07-04'));
    expect(s.usedMarket).toBeDefined();
    expect(s.mail.some((m) => m.title === 'Рынок б/у видеокарт')).toBe(true);
    const n = s.usedMarket!.offers.length;
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(3);
  });

  it('купленная партия через срок доставки добавляет мощность; электричество списывается каждый день', () => {
    const s = market(31); // 1 августа 2017
    s.cash = 1e9;
    const o = generateUsedOffer(s, 'honest');
    expect(o.delivery).toBe('cod');
    o.failPerMonth = 0; // этот тест про доставку и электричество, не про поломки
    const before = totalH100e(s);
    expect(buyUsedLot(s, o.id)).toEqual({ ok: true });
    // Партия приходит в день arriveDay: через deliveryDays дней она уже в серверной (один ход на саму доставку).
    runDays(s, o.deliveryDays + 1);
    expect(s.usedMarket!.lots).toHaveLength(1);
    expect(s.usedMarket!.deliveries).toHaveLength(0);
    // Мощность растёт на count × h100e с поправкой на инфраструктуру в команде (как в totalH100e).
    const added = totalH100e(s) - before;
    expect(added).toBeCloseTo(o.count * USED_MODELS[o.model].h100e * (1 + staffEffect(s, 'infra')), 9);
    // Электричество: за один день расход «power» растёт ровно на суточный расход партии.
    const upkeep = usedUpkeepPerDay(s);
    expect(upkeep).toBeGreaterThan(0);
    answerChoices(s);
    const powerBefore = s.finance.month.expense.power;
    advanceDay(s);
    expect(s.finance.month.expense.power - powerBefore).toBeCloseTo(upkeep, 6);
  });

  it('после 1 января 2021 года предложений нет и новые не появляются', () => {
    const s = newGame('Тест', 41);
    s.day = dateToDay('2020-12-01');
    ensureUsedMarket(s);
    generateUsedOffer(s);
    runDays(s, 40);
    expect(s.day).toBeGreaterThan(dateToDay('2021-01-01'));
    expect(s.usedMarket!.offers).toHaveLength(0);
  });

  it('игра на феврале 2021 года без рынка его не заводит, и после загрузки тоже', () => {
    const s = newGame('Тест', 51);
    s.day = dateToDay('2021-02-01');
    runDays(s, 30);
    expect(s.day).toBeGreaterThan(dateToDay('2021-02-01'));
    expect(s.usedMarket).toBeUndefined();
    const loaded = deserialize(serialize(s));
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      runDays(loaded.state, 30);
      expect(loaded.state.usedMarket).toBeUndefined();
    }
  });
});

describe('рынок б/у карт: письмо Гоши-перекупщика', () => {
  /** Игра на 5 декабря 2017: письмо Гоши уже пришло (мелкое, отложенное, окно с 4 декабря). */
  function gosha(seed: number): { s: GameState; id: string } {
    const s = newGame('Тест', seed);
    runTo(s, dateToDay('2017-12-05'));
    const mail = s.mail.find((m) => m.eventId === 'early-gosha-mining');
    expect(mail).toBeDefined();
    return { s, id: mail!.id };
  }

  it('покупка: 18 000 долларов уходят в капитальные расходы, через 3 дня в серверной 24 карты 1080 Ti', () => {
    const { s, id } = gosha(7);
    const cash = s.cash;
    const capex = s.finance.month.expense.capex;
    expect(applyChoice(s, id, 0)).toEqual({ ok: true });
    expect(s.finance.month.expense.capex - capex).toBe(18_000);
    expect(s.cash).toBe(cash - 18_000);
    runDays(s, 4);
    const lots = s.usedMarket!.lots.filter((l) => l.model === 'gtx1080ti' && l.count === 24);
    expect(lots).toHaveLength(1);
    expect(lots[0].paid).toBe(18_000);
  });

  it('последний вариант («Отказаться») не меняет ни деньги, ни рынок', () => {
    const { s, id } = gosha(8);
    const def = findEvent('early-gosha-mining');
    expect(def?.choices?.at(-1)?.label).toBe('Отказаться');
    const cash = s.cash;
    const capex = s.finance.month.expense.capex;
    const market = JSON.stringify(s.usedMarket);
    expect(applyChoice(s, id, def!.choices!.length - 1)).toEqual({ ok: true });
    expect(s.cash).toBe(cash);
    expect(s.finance.month.expense.capex).toBe(capex);
    expect(JSON.stringify(s.usedMarket)).toBe(market);
  });

  it('торг: исход по жребию; сиды 1..20 дают и покупку, и отказ, одно зерно - один исход', () => {
    const run = (seed: number) => {
      const s = newGame('Тест', seed);
      s.day = dateToDay('2017-12-04');
      triggerEvent(s, 'early-gosha-mining');
      const m = s.mail.find((x) => x.eventId === 'early-gosha-mining')!;
      expect(applyChoice(s, m.id, 1)).toEqual({ ok: true });
      const bought = (s.usedMarket?.deliveries ?? []).some((d) => d.count === 24 && d.paid === 14_400);
      return { bought, lucky: m.outcome?.lucky ?? null };
    };
    const results = Array.from({ length: 20 }, (_, i) => run(i + 1));
    expect(results.some((r) => r.bought)).toBe(true);
    expect(results.some((r) => !r.bought)).toBe(true);
    for (const r of results) expect(r.bought).toBe(r.lucky);
    for (const seed of [1, 6, 13, 20]) expect(run(seed)).toEqual(results[seed - 1]);
  });
});
