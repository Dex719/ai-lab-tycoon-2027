import { describe, expect, it } from 'vitest';
import { SELLERS } from '../../data/story/sellers';
import { newStory } from './actions';
import { chooseScene } from './chapter';
import { addGoshaServerOffer, buyOffer, fleaDay, generateOffer, haggle, PREPAY_DAYS } from './flea';
import { buyPart } from './pc';
import { buyShopCard, buyStage, shopCards } from './rig';
import { dateToDay } from '../time';
import type { StoryState } from './types';

function fresh(seed = 1): StoryState {
  const s = newStory('Нейрон', 'Саша', seed);
  chooseScene(s, 1);
  return s;
}

describe('магазин', () => {
  it('в июне 2019 продаётся RTX 2070, с 09.07.2019 вместо неё 2070 Super', () => {
    const s = fresh();
    expect(shopCards(s).map((m) => m.id)).toContain('rtx2070');
    expect(shopCards(s).map((m) => m.id)).not.toContain('rtx2070s');
    s.day = dateToDay('2019-07-09');
    expect(shopCards(s).map((m) => m.id)).toContain('rtx2070s');
    expect(shopCards(s).map((m) => m.id)).not.toContain('rtx2070');
  });

  it('покупка списывает деньги и ставит карту; на стартовой плате 2 слота, дальше нужны плата, блок питания и стенд', () => {
    const s = fresh();
    s.cash = 5000;
    expect(buyShopCard(s, 'rtx2060').ok).toBe(true);
    expect(s.cash).toBe(5000 - 349);
    expect(s.rig.cards).toHaveLength(2);
    expect(buyShopCard(s, 'rtx2060')).toEqual({ ok: false, error: 'На материнской плате нет свободного слота PCIe' });
    expect(buyPart(s, 'mb_b450').ok).toBe(true); // 3 слота, в корпус влезает 3 карты
    expect(buyShopCard(s, 'rtx2060')).toEqual({ ok: false, error: 'Блок питания не потянет: нужно 670 Вт, а он на 650 Вт' });
    expect(buyPart(s, 'psu850').ok).toBe(true);
    expect(buyShopCard(s, 'rtx2060').ok).toBe(true);
    expect(buyShopCard(s, 'rtx2060')).toEqual({ ok: false, error: 'Места нет. Нужен «Открытый стенд»' });
    expect(buyStage(s, 'rack').ok).toBe(false); // сначала стенд
    expect(buyStage(s, 'bench').ok).toBe(true);
    expect(buyShopCard(s, 'rtx2060')).toEqual({ ok: false, error: 'На материнской плате нет свободного слота PCIe' });
  });

  it('без денег карта не покупается', () => {
    const s = fresh();
    s.cash = 100;
    const r = buyShopCard(s, 'rtx2080ti');
    expect(r.ok).toBe(false);
    expect(s.rig.cards).toHaveLength(1);
  });
});

describe('барахолка', () => {
  it('объявления детерминированы: одно зерно - одни и те же объявления', () => {
    const a = fresh(42);
    const b = fresh(42);
    a.scenes.flags.fleaOpen = b.scenes.flags.fleaOpen = true;
    for (let i = 0; i < 5; i++) {
      generateOffer(a);
      generateOffer(b);
    }
    expect(a.flea.offers).toEqual(b.flea.offers);
    for (const o of a.flea.offers) {
      expect(o.floor).toBeLessThanOrEqual(o.ask);
      expect(o.expiresDay).toBeGreaterThan(a.day);
    }
  });

  it('просроченное объявление снимается', () => {
    const s = fresh();
    const o = generateOffer(s, 'stas');
    s.day = o.expiresDay + 1;
    fleaDay(s);
    expect(s.flea.offers.find((x) => x.id === o.id)).toBeUndefined();
  });

  it('торг: цена не ниже порога принимается, чуть ниже - встречная, сильно ниже - обида', () => {
    const s = fresh();
    const o = addGoshaServerOffer(s); // $480, порог $380, терпение 4
    expect(haggle(s, o.id, 500).ok).toBe(false); // не ниже цены объявления
    const r1 = haggle(s, o.id, 340); // 340 >= 380 × 0,85 = 323: встречная
    expect(r1.outcome).toBe('counter');
    expect(o.ask).toBe(430); // половина пути к порогу, кратно $5
    expect(o.patience).toBe(3);
    const r2 = haggle(s, o.id, 200); // обида: минус 2 терпения
    expect(r2.outcome).toBe('offended');
    expect(o.patience).toBe(1);
    const r3 = haggle(s, o.id, 390);
    expect(r3.outcome).toBe('accepted');
    expect(o.ask).toBe(390);
    expect(o.chat.filter((m) => m.from === 'seller')).toHaveLength(3);
  });

  it('продавец снимает объявление, когда терпение кончилось', () => {
    const s = fresh();
    const o = addGoshaServerOffer(s);
    haggle(s, o.id, 100);
    const r = haggle(s, o.id, 100);
    expect(r.outcome).toBe('gone');
    expect(buyOffer(s, o.id)).toEqual({ ok: false, error: 'Объявление снято' });
    fleaDay(s);
    expect(s.flea.offers).toHaveLength(0);
  });

  it('серверной карте нужна стойка', () => {
    const s = fresh();
    s.cash = 5000;
    const o = addGoshaServerOffer(s);
    expect(buyOffer(s, o.id)).toEqual({ ok: false, error: 'Серверной карте нужна стойка с продувом' });
    buyStage(s, 'bench');
    buyStage(s, 'rack');
    expect(buyOffer(s, o.id).ok).toBe(true);
    expect(s.rig.cards.map((c) => c.model)).toContain('teslak80');
    expect(s.flea.bought).toBe(1);
  });

  it('встреча лично никогда не обманывает', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = fresh(seed);
      s.cash = 5000;
      const o = generateOffer(s, 'gosha');
      expect(buyOffer(s, o.id).ok).toBe(true);
      expect(s.rig.cards).toHaveLength(2);
      expect(s.flea.deliveries).toHaveLength(0);
    }
  });

  it('предоплата продавцу без отзывов: часть посылок - кирпич, результат зависит только от зерна', () => {
    const outcomes: boolean[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const run = () => {
        const s = fresh(seed);
        s.cash = 5000;
        buyStage(s, 'bench');
        const o = generateOffer(s, 'noname');
        expect(o.delivery).toBe('prepay');
        expect(buyOffer(s, o.id).ok).toBe(true);
        expect(s.cash).toBe(5000 - 120 - o.ask); // деньги ушли сразу
        s.day += PREPAY_DAYS;
        fleaDay(s);
        return s.flea.scammed > 0;
      };
      const a = run();
      expect(run()).toBe(a);
      outcomes.push(a);
    }
    const scams = outcomes.filter(Boolean).length;
    const p = SELLERS.noname.scam;
    expect(scams).toBeGreaterThan(40 * p * 0.5);
    expect(scams).toBeLessThan(40 * p * 1.5);
  });

  it('обман ставит в очередь сцену «Кирпич»', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = fresh(seed);
      s.cash = 5000;
      const o = generateOffer(s, 'noname');
      buyOffer(s, o.id);
      if (!s.flea.deliveries[0]?.scam) continue;
      s.day += PREPAY_DAYS;
      fleaDay(s);
      expect(s.scenes.flags.scammed).toBe(true);
      expect(s.rig.cards).toHaveLength(1);
      return;
    }
    throw new Error('не нашлось зерна с обманом');
  });
});
