// Рынок б/у видеокарт 2017-2020: модели и продавцы. Названия моделей намеренно без GTX и RTX (чужой бренд).
// h100e совпадает с data/gpus.ts для той же карты; цены - в sim/usedMarket.ts (от аренды, не от этих чисел).

import type { UsedModelId, UsedSellerId } from '../sim/types';

export interface UsedModelDef {
  id: UsedModelId;
  name: string;
  /** Мощность в H100e, как у GPUS. */
  h100e: number;
  /** С какого дня карту вообще продают б/у: YYYY-MM-DD. */
  from: string;
  /** Срок окупаемости: цена партии - столько дней аренды такой же мощности (с минимумом minPrice). */
  paybackDays: number;
  /** Минимальная цена одной карты, $. */
  minPrice: number;
  /** Электричество и охлаждение одной карты, $ в день. */
  upkeepPerDay: number;
}

export const USED_MODELS: Record<UsedModelId, UsedModelDef> = {
  gtx1070: { id: 'gtx1070', name: 'Fermi 1070', h100e: 0.0065, from: '2016-06-10', paybackDays: 40, minPrice: 150, upkeepPerDay: 1.2 },
  gtx1080ti: { id: 'gtx1080ti', name: 'Fermi 1080 Ti', h100e: 0.0114, from: '2017-03-10', paybackDays: 45, minPrice: 250, upkeepPerDay: 1.5 },
  rtx2080ti: { id: 'rtx2080ti', name: 'Fermi 2080 Ti', h100e: 0.027, from: '2018-11-01', paybackDays: 50, minPrice: 400, upkeepPerDay: 2 },
  p100: { id: 'p100', name: 'Fermi P100', h100e: 0.0214, from: '2016-06-20', paybackDays: 60, minPrice: 900, upkeepPerDay: 2.5 },
};

export const USED_MODEL_IDS: readonly UsedModelId[] = ['gtx1070', 'gtx1080ti', 'rtx2080ti', 'p100'];

export interface UsedSellerDef {
  id: UsedSellerId;
  name: string;
  /** Подпись в объявлении. */
  note: string;
  /** Какие карты продаёт. */
  models: readonly UsedModelId[];
  /** Сколько карт в партии. */
  count: readonly [number, number];
  /** Цена объявления к цене по умолчанию. */
  priceMult: readonly [number, number];
  /** Нижняя граница торга к цене объявления. */
  floorMult: readonly [number, number];
  /** Сколько раз можно торговаться, прежде чем продавец снимет объявление. */
  patience: number;
  /** Оплата: при получении или вперёд. */
  delivery: 'cod' | 'prepay';
  /** Сколько дней едет партия. */
  deliveryDays: number;
  /** Шанс обмана при предоплате. */
  scam: number;
  /** Шанс отказа карты в месяц. */
  failPerMonth: number;
  /** Вес при выборе продавца. */
  weight: number;
  /** Реплики: принял цену, встречное предложение, обиделся, снял объявление. {price} - новая цена. */
  lines: {
    accept: readonly string[];
    counter: readonly string[];
    offended: readonly string[];
    gone: readonly string[];
  };
}

export const USED_SELLERS: Record<UsedSellerId, UsedSellerDef> = {
  honest: {
    id: 'honest',
    name: 'Облачный провайдер',
    note: 'Распродажа старых стоек',
    models: ['p100'],
    count: [8, 24],
    priceMult: [0.9, 1.0],
    floorMult: [0.88, 0.94],
    patience: 3,
    delivery: 'cod',
    deliveryDays: 7,
    scam: 0,
    failPerMonth: 0.015,
    weight: 2,
    lines: {
      accept: ['Согласны. Счёт пришлём сегодня.', 'Хорошо, по этой цене отгрузим.'],
      counter: ['Можем уступить до {price}, ниже не получится.'],
      offended: ['Это ниже нашей себестоимости.'],
      gone: ['Партию забрал другой покупатель.'],
    },
  },
  average: {
    id: 'average',
    name: 'Майнинговая ферма',
    note: 'Разбирают ферму после падения курса',
    models: ['gtx1070', 'gtx1080ti', 'gtx1080ti', 'rtx2080ti'],
    count: [16, 48],
    priceMult: [0.8, 0.95],
    floorMult: [0.82, 0.9],
    patience: 2,
    delivery: 'cod',
    deliveryDays: 5,
    scam: 0,
    failPerMonth: 0.05,
    weight: 3,
    lines: {
      accept: ['Договорились, забирайте всю партию.', 'Ладно, ферму всё равно разбираем.'],
      counter: ['{price}, меньше не можем: сами брали дороже.', 'Давайте {price}, и партия ваша.'],
      offended: ['За такие деньги проще оставить их майнить.'],
      gone: ['Партию уже купили.'],
    },
  },
  shady: {
    id: 'shady',
    name: 'Продавец без отзывов',
    note: 'Аккаунт создан на этой неделе',
    models: ['gtx1080ti', 'rtx2080ti'],
    count: [24, 64],
    priceMult: [0.5, 0.62],
    floorMult: [0.95, 1],
    patience: 1,
    delivery: 'prepay',
    deliveryDays: 4,
    scam: 0.4,
    failPerMonth: 0.06,
    weight: 1,
    lines: {
      accept: ['Хорошо. Переведите деньги, отправим сегодня.'],
      counter: ['Цена и так ниже рынка. {price}, только предоплата.'],
      offended: ['Не интересно.'],
      gone: ['Объявление удалено.'],
    },
  },
};

export const USED_SELLER_IDS: readonly UsedSellerId[] = ['honest', 'average', 'shady'];
