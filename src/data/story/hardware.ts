// Режим «История», глава 1: видеокарты для дома (Fermi Systems - прототип Nvidia), подставки и мелочи.
// Мощность - практическая скорость обучения в TFLOPS (с учётом тензорных ядер у RTX), а не паспортные цифры.
// Цены магазина - розница 2019 года в долларах. Даты - когда карта появилась в продаже.

export type CardModelId =
  | 'gtx1070'
  | 'gtx1080'
  | 'gtx1080ti'
  | 'rtx2060'
  | 'rtx2070'
  | 'rtx2070s'
  | 'rtx2080ti'
  | 'titanrtx'
  | 'teslak80'
  | 'teslap100';

export const CARD_MODEL_IDS: readonly CardModelId[] = [
  'gtx1070',
  'gtx1080',
  'gtx1080ti',
  'rtx2060',
  'rtx2070',
  'rtx2070s',
  'rtx2080ti',
  'titanrtx',
  'teslak80',
  'teslap100',
];

export interface CardModel {
  id: CardModelId;
  name: string;
  tflops: number;
  vramGb: number;
  watts: number;
  /** Серверная карта: без своих вентиляторов, нужна стойка с продувом. */
  server: boolean;
  /** Цена нового в магазине, $; null - в магазине не продаётся (только с рук). */
  retail: number | null;
  /** С какого дня продаётся в магазине (ISO). */
  shopFrom?: string;
  /** До какого дня продаётся в магазине (ISO, включительно). */
  shopUntil?: string;
  /** Типичная цена с рук летом 2019, $: от неё считаются объявления на барахолке. */
  usedPrice: number;
  /** Вентиляторов на кожухе (для 3D-сцены); 0 - пассивная серверная карта. */
  fans: 0 | 1 | 2 | 3;
  /** Цвет кожуха в 3D-сцене. */
  shroud: string;
}

export const CARD_MODELS: Record<CardModelId, CardModel> = {
  gtx1070: { id: 'gtx1070', name: 'Fermi GTX 1070', tflops: 6.5, vramGb: 8, watts: 150, server: false, retail: null, usedPrice: 240, fans: 2, shroud: '#3b3f46' },
  gtx1080: { id: 'gtx1080', name: 'Fermi GTX 1080', tflops: 8.9, vramGb: 8, watts: 180, server: false, retail: null, usedPrice: 330, fans: 2, shroud: '#3b3f46' },
  gtx1080ti: { id: 'gtx1080ti', name: 'Fermi GTX 1080 Ti', tflops: 11.3, vramGb: 11, watts: 250, server: false, retail: null, usedPrice: 520, fans: 2, shroud: '#34373d' },
  rtx2060: { id: 'rtx2060', name: 'Fermi RTX 2060', tflops: 13, vramGb: 6, watts: 160, server: false, retail: 349, shopFrom: '2019-01-15', usedPrice: 280, fans: 2, shroud: '#4a4e55' },
  rtx2070: { id: 'rtx2070', name: 'Fermi RTX 2070', tflops: 16, vramGb: 8, watts: 175, server: false, retail: 499, shopFrom: '2018-10-17', shopUntil: '2019-07-08', usedPrice: 400, fans: 2, shroud: '#4a4e55' },
  rtx2070s: { id: 'rtx2070s', name: 'Fermi RTX 2070 Super', tflops: 18, vramGb: 8, watts: 215, server: false, retail: 499, shopFrom: '2019-07-09', usedPrice: 450, fans: 2, shroud: '#55585f' },
  rtx2080ti: { id: 'rtx2080ti', name: 'Fermi RTX 2080 Ti', tflops: 26, vramGb: 11, watts: 250, server: false, retail: 1199, shopFrom: '2018-09-27', usedPrice: 950, fans: 2, shroud: '#4a4e55' },
  titanrtx: { id: 'titanrtx', name: 'Fermi Titan RTX', tflops: 32, vramGb: 24, watts: 280, server: false, retail: 2499, shopFrom: '2018-12-18', usedPrice: 2100, fans: 2, shroud: '#8a7a4e' },
  teslak80: { id: 'teslak80', name: 'Fermi Tesla K80', tflops: 8, vramGb: 24, watts: 300, server: true, retail: null, usedPrice: 450, fans: 0, shroud: '#8d939b' },
  teslap100: { id: 'teslap100', name: 'Fermi Tesla P100', tflops: 19, vramGb: 16, watts: 250, server: true, retail: null, usedPrice: 2400, fans: 0, shroud: '#8d939b' },
};

/** Где стоят карты: корпус ПК, открытый стенд, маленькая стойка. */
export type RigStage = 'case' | 'bench' | 'rack';
export const RIG_STAGES: readonly RigStage[] = ['case', 'bench', 'rack'];

export interface RigStageDef {
  id: RigStage;
  name: string;
  slots: number;
  price: number;
  /** Можно ставить серверные карты (нужен продув стойки). */
  server: boolean;
  description: string;
}

export const RIG_STAGE_DEFS: Record<RigStage, RigStageDef> = {
  case: { id: 'case', name: 'Корпус ПК', slots: 3, price: 0, server: false, description: 'До трёх карт в обычном корпусе, если на плате хватает слотов.' },
  bench: { id: 'bench', name: 'Открытый стенд', slots: 4, price: 120, server: false, description: 'Рама с райзерами на 4 карты. Карты переезжают из корпуса, слоты на плате всё равно нужны.' },
  rack: { id: 'rack', name: 'Маленькая стойка', slots: 6, price: 380, server: true, description: 'Стойка с продувом на 6 карт. Подходит для серверных карт.' },
};

/** Напольный вентилятор: минус 4 градуса в комнате. */
export const FAN_PRICE = 25;
export const FAN_COOLING = 4;

/** Компьютер без видеокарт, монитор и лампа, Вт. */
export const BASE_PC_WATTS = 150;
/** Предел сети спальни, Вт: выше - выбивает автомат. */
export const ROOM_POWER_LIMIT = 1000;
/** Удлинитель с кухни добавляет столько ватт, но иногда автомат выбивает чайник. */
export const EXTENSION_WATTS = 400;
export const EXTENSION_TRIP_CHANCE = 0.06;
/** С какой доли предела показываем предупреждение. */
export const POWER_WARN_SHARE = 0.85;
/** Экономный режим карт: потребление и скорость. */
export const ECO_WATTS = 0.7;
export const ECO_SPEED = 0.8;
/** Карта без работы потребляет такую долю мощности. */
export const IDLE_SHARE = 0.15;
/** Цена электричества, $ за кВт·ч. */
export const KWH_PRICE = 0.12;
/** Комната: базовая температура и прибавка за каждые 100 Вт. */
export const ROOM_BASE_TEMP = 24;
export const TEMP_PER_100W = 1;
/** Выше этой температуры в комнате душно, и мама недовольна. Перегрев карт считается в parts.ts. */
export const THROTTLE_TEMP = 32;
/** Перегретые карты работают на такой доле скорости. */
export const THROTTLE_SPEED = 0.85;
/** Продать карту можно за такую долю её цены с рук. */
export const RESALE_SHARE = 0.6;
