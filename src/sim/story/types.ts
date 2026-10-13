// Режим «История»: состояние главы целиком сериализуется в JSON (сохранения), поэтому здесь только данные.
// Время - те же дни от 01.01.2017, что и в основной игре (sim/time.ts), случайные числа - тот же mulberry32.

import type { CardModelId, RigStage } from '../../data/story/hardware';
import type { PartId } from '../../data/story/parts';

export type StoryResult = { ok: true } | { ok: false; error: string };

/** Карта игрока. */
export interface OwnedCard {
  id: string; // 'c1', 'c2'…
  model: CardModelId;
  used: boolean; // куплена с рук
  /** Шанс отказа в месяц (у новых 0). */
  failPerMonth: number;
  on: boolean; // включена игроком
  /** Стоит в слоте; false - лежит в коробке. */
  installed: boolean;
  boughtDay: number;
  paid: number;
}

export type SellerId = 'gosha' | 'stas' | 'dmitry' | 'noname';

/** Объявление на барахолке. */
export interface FleaOffer {
  id: string; // 'f1'…
  seller: SellerId;
  /** Что продают: видеокарту (model) или деталь (part). Задано ровно одно. */
  model?: CardModelId;
  part?: PartId;
  /** Цена в объявлении сейчас (снижается при торге). */
  ask: number;
  /** Первоначальная цена. */
  askStart: number;
  /** Ниже этой цены продавец не уступит (скрыта от игрока). */
  floor: number;
  /** Сколько раз продавец ещё стерпит торг; 0 - снимает объявление. */
  patience: number;
  /** Встреча лично (без риска обмана) или предоплата с доставкой. */
  delivery: 'meet' | 'prepay';
  /** Шанс отказа карты в месяц после покупки. */
  failPerMonth: number;
  appearedDay: number;
  expiresDay: number;
  /** Реплики торга по порядку (для окна торга). */
  chat: { from: 'player' | 'seller'; text: string }[];
  /** Объявление из сюжета (серверная карта от Гоши). */
  story?: boolean;
}

/** Покупка с предоплатой: едет до arriveDay; scam - внутри окажется кирпич. */
export interface Delivery {
  id: string;
  model?: CardModelId;
  part?: PartId;
  seller: SellerId;
  paid: number;
  failPerMonth: number;
  arriveDay: number;
  scam: boolean;
}

export type JobKind = 'manual' | 'compute' | 'contest';

/** Заказ на бирже или в работе. */
export interface Job {
  id: string; // 'j1'…
  template: string;
  title: string;
  client: string;
  kind: JobKind;
  /** Объём: для compute - TFLOPS-дни, для manual - дни ручной работы. Для конкурса - порог 3-го места. */
  work: number;
  done: number;
  /** Сколько видеопамяти нужно на одной карте, ГБ (0 - видеокарта не нужна). */
  vramGb: number;
  /** Сколько ОЗУ нужно в компьютере, ГБ (0 - не важно). */
  ramGb: number;
  /** Срок на выполнение после того, как заказ взят, дней. */
  days: number;
  pay: number;
  appearedDay: number;
  expiresDay: number; // на бирже до этого дня
  takenDay: number | null;
  deadlineDay: number | null;
  /** Заказ из сюжета: не исчезает с биржи сам. */
  story?: boolean;
}

/** Сообщение в журнале (лента справа и окно «Сообщения»). */
export interface StoryLog {
  day: number;
  text: string;
  tone: 'good' | 'bad' | 'info' | 'warn';
}

export interface StoryLedger {
  jobs: number;
  prizes: number;
  hardware: number;
  power: number;
  other: number;
}

/** Комплектующие системного блока. */
export interface PcBuild {
  board: PartId;
  psu: PartId;
  cooler: PartId;
  /** Планки ОЗУ: все одного вида. */
  ram: PartId;
  ramCount: number;
  /** Корпусные вентиляторы, штук. */
  fans: number;
}

export interface StoryState {
  kind: 'story';
  version: 2;
  chapter: 1;
  seed: number;
  rng: number;
  day: number;
  labName: string;
  playerName: string;
  cash: number;
  /** Заработано на заказах и призах за всё время, $. */
  earned: number;
  /** Рейтинг на бирже фриланса, 1..5. */
  rating: number;
  /** Терпение мамы, 0..100. */
  momPatience: number;
  rig: {
    stage: RigStage;
    cards: OwnedCard[];
    nextCardNum: number;
    eco: boolean;
    fan: boolean;
    extension: boolean; // удлинитель с кухни
    /** Системный блок: что стоит внутри. */
    pc: PcBuild;
    /** Коробка с запасными деталями (снятые и купленные с рук). */
    spare: PartId[];
  };
  power: {
    /** кВт·ч с начала месяца. */
    kwhMonth: number;
    /** Автомат выбит сегодня (работы нет, свет погас). */
    tripped: boolean;
    trips: number;
    lastTripDay: number | null;
    /** Мама платит половину счёта (выбор в сцене «Счёт за свет»). */
    momPaysHalf: boolean;
    lastBill: number;
  };
  flea: {
    offers: FleaOffer[];
    deliveries: Delivery[];
    nextNum: number;
    nextOfferDay: number;
    bought: number;
    scammed: number;
  };
  jobs: {
    board: Job[];
    active: Job[];
    nextNum: number;
    nextBoardDay: number;
    completed: number;
    computeCompleted: number;
    failed: number;
  };
  /** Соревнование «Кегл»: заявлено ли участие и чем кончилось. */
  contest: { state: 'none' | 'open' | 'joined' | 'declined' | 'done'; place: number | null };
  scenes: {
    seen: string[];
    /** Сцена, которая сейчас на экране (игра стоит). */
    current: string | null;
    /** Сцены в очереди. */
    queue: string[];
    flags: Record<string, boolean>;
  };
  /** Состояние целей главы (id → день выполнения). */
  goals: Record<string, number>;
  log: StoryLog[];
  month: StoryLedger;
  /** Глава пройдена (финальная сцена закрыта). */
  chapterDone: boolean;
  /** Автосохранение нужно сделать после шага. */
  autosaveDue: boolean;
}
