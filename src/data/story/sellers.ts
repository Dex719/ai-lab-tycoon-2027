// Режим «История», глава 1: продавцы на «Барахолке». Реплики - разговорные, это речь персонажей.

import type { CardModelId } from './hardware';
import type { SellerId } from '../../sim/story/types';

export interface SellerDef {
  id: SellerId;
  name: string;
  /** Подпись в объявлении: отзывы и рейтинг. */
  reviews: string;
  /** Какие карты продаёт. */
  models: readonly CardModelId[];
  /** Цена объявления к цене с рук. */
  priceMult: readonly [number, number];
  /** Нижняя граница торга к цене объявления. */
  floorMult: readonly [number, number];
  patience: number;
  delivery: 'meet' | 'prepay';
  /** Шанс обмана при предоплате. */
  scam: number;
  /** Шанс отказа карты в месяц. */
  failPerMonth: number;
  /** Вес при выборе продавца. */
  weight: number;
  /** Реплики: принял цену, встречное предложение, обиделся, снял объявление. */
  lines: {
    accept: readonly string[];
    counter: readonly string[];
    offended: readonly string[];
    gone: readonly string[];
  };
  /** Текст объявления. */
  blurb: readonly string[];
}

export const SELLERS: Record<SellerId, SellerDef> = {
  gosha: {
    id: 'gosha',
    name: 'Гоша',
    reviews: '212 отзывов, 4,6 из 5',
    models: ['gtx1080', 'gtx1080ti', 'rtx2070', 'rtx2080ti'],
    priceMult: [1.08, 1.2],
    floorMult: [0.8, 0.86],
    patience: 3,
    delivery: 'meet',
    scam: 0,
    failPerMonth: 0.02,
    weight: 3,
    lines: {
      accept: ['Ну, по рукам. Только ради тебя, брат.', 'Забирай. Себе в убыток, но забирай.', 'Договорились. Коробку не дам, коробка нужна.'],
      counter: ['Слушай, сам брал дороже. Давай {price}, и разошлись.', 'Ну ты жёсткий. {price}, последнее слово. Почти.', 'За такие деньги только фото карты. {price} - и твоя.'],
      offended: ['Ты серьёзно? Я на бензин больше трачу.', 'Брат, это не торг, это грабёж.'],
      gone: ['Всё, неинтересно. Уже другой человек едет.'],
    },
    blurb: ['Состояние идеальное, в играх не была. Почти.', 'Карта огонь, торг уместен, но не сильно.', 'Привёз из Москвы, в работе проверена.'],
  },
  stas: {
    id: 'stas',
    name: 'Стас_майнер',
    reviews: '38 отзывов, 4,1 из 5',
    models: ['gtx1070', 'gtx1070', 'gtx1080', 'gtx1080ti'],
    priceMult: [0.85, 0.95],
    floorMult: [0.86, 0.92],
    patience: 2,
    delivery: 'meet',
    scam: 0,
    failPerMonth: 0.05,
    weight: 3,
    lines: {
      accept: ['Ок, забирай. Ферму всё равно разбираю.', 'Договорились. Термопасту менял, честно.'],
      counter: ['{price}, меньше не могу, курс упал, сам понимаешь.', 'Давай {price}. Карта работала круглосуточно, но аккуратно.'],
      offended: ['Не, за столько я её лучше дальше майнить оставлю.'],
      gone: ['Продал другому, извини.'],
    },
    blurb: ['После майнинга, работала на пониженном питании.', 'Разбираю ферму, все карты рабочие.'],
  },
  dmitry: {
    id: 'dmitry',
    name: 'Дмитрий, переезд',
    reviews: '6 отзывов, 5 из 5',
    models: ['gtx1080', 'rtx2060', 'rtx2070', 'gtx1080ti'],
    priceMult: [0.95, 1.02],
    floorMult: [0.9, 0.95],
    patience: 2,
    delivery: 'meet',
    scam: 0,
    failPerMonth: 0.015,
    weight: 2,
    lines: {
      accept: ['Хорошо, договорились. Заберёте завтра?', 'Согласен. Чек и коробка есть.'],
      counter: ['Могу уступить до {price}, ниже не готов.'],
      offended: ['Нет, это слишком мало.'],
      gone: ['Извините, уже отдал соседу.'],
    },
    blurb: ['Уезжаю, продаю компьютер по частям. Играл по выходным.', 'Продаю, потому что пересел на ноутбук.'],
  },
  noname: {
    id: 'noname',
    name: 'Продавец без отзывов',
    reviews: '0 отзывов, аккаунт создан вчера',
    models: ['rtx2080ti', 'titanrtx', 'rtx2070s'],
    priceMult: [0.5, 0.6],
    floorMult: [0.95, 1],
    patience: 1,
    delivery: 'prepay',
    scam: 0.6,
    failPerMonth: 0.02,
    weight: 1,
    lines: {
      accept: ['Ок. Переводите на карту, отправлю сегодня.'],
      counter: ['Цена и так ниже рынка. {price}, только предоплата.'],
      offended: ['Не интересно.'],
      gone: ['Объявление удалено.'],
    },
    blurb: ['Срочно! Новая, в плёнке. Только предоплата, отправлю почтой.', 'Подарили, не нужна. Отправка сразу после оплаты.'],
  },
};

export const SELLER_IDS: readonly SellerId[] = ['gosha', 'stas', 'dmitry', 'noname'];

/** Серверная карта от Гоши из сюжета. */
export const GOSHA_SERVER_OFFER = {
  model: 'teslak80' as CardModelId,
  ask: 480,
  floor: 380,
  patience: 4,
  failPerMonth: 0.03,
  blurb: 'Серверная, 24 гига. В дата-центре стояла, ни дня не майнила. Ну, почти.',
};
