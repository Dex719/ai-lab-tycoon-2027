// Режим «История», глава 1: комплектующие системного блока - материнские платы, блоки питания, кулеры, ОЗУ, вентиляторы.
// Цены - розница 2019 года в долларах. Названия - узнаваемые, но изменённые, как у карт Fermi.

export type PartKind = 'board' | 'psu' | 'cooler' | 'ram' | 'fan';

export type PartId =
  | 'mb_h310'
  | 'mb_b450'
  | 'mb_mining'
  | 'mb_x399'
  | 'psu650'
  | 'psu850'
  | 'psu1200'
  | 'psu1600'
  | 'cool_box'
  | 'cool_212'
  | 'cool_d15'
  | 'ram8'
  | 'ram16'
  | 'fan120';

export interface PartDef {
  id: PartId;
  kind: PartKind;
  name: string;
  /** Цена нового в магазине, $; null - в магазине не продаётся. */
  retail: number | null;
  /** Типичная цена с рук, $. */
  usedPrice: number;
  /** Материнская плата: слоты PCIe под видеокарты, слоты ОЗУ, процессор в комплекте, вид платы в 3D. */
  pcie?: number;
  ramSlots?: number;
  cpu?: string;
  form?: 'matx' | 'atx' | 'mining' | 'eatx';
  /** Блок питания: мощность, Вт. */
  watts?: number;
  /** Кулер процессора: на сколько процессор под нагрузкой горячее комнаты, °C. */
  cpuDelta?: number;
  /** ОЗУ: объём одной планки, ГБ. */
  gb?: number;
}

export const PARTS: Record<PartId, PartDef> = {
  mb_h310: { id: 'mb_h310', kind: 'board', name: 'Gigabait H310M', retail: 65, usedPrice: 40, pcie: 2, ramSlots: 2, cpu: 'AMB Ryzon 5 2600', form: 'matx' },
  mb_b450: { id: 'mb_b450', kind: 'board', name: 'MCI B450 Tomahawk', retail: 115, usedPrice: 75, pcie: 3, ramSlots: 4, cpu: 'AMB Ryzon 5 2600', form: 'atx' },
  mb_mining: { id: 'mb_mining', kind: 'board', name: 'AsBrick H110 Pro BTC+', retail: 140, usedPrice: 70, pcie: 6, ramSlots: 2, cpu: 'Intol Celeron G3930', form: 'mining' },
  mb_x399: { id: 'mb_x399', kind: 'board', name: 'Asis Prime X399 и Threadripper 1920X', retail: 590, usedPrice: 420, pcie: 4, ramSlots: 8, cpu: 'AMB Threadripper 1920X', form: 'eatx' },
  psu650: { id: 'psu650', kind: 'psu', name: 'Aerokul VX 650', retail: 55, usedPrice: 30, watts: 650 },
  psu850: { id: 'psu850', kind: 'psu', name: 'Corsar RM850x', retail: 130, usedPrice: 80, watts: 850 },
  psu1200: { id: 'psu1200', kind: 'psu', name: 'Seasonix Prime 1200', retail: 260, usedPrice: 160, watts: 1200 },
  psu1600: { id: 'psu1600', kind: 'psu', name: 'EVGO SuperNova 1600', retail: 360, usedPrice: 230, watts: 1600 },
  cool_box: { id: 'cool_box', kind: 'cooler', name: 'Боксовый кулер AMB Wraith', retail: null, usedPrice: 5, cpuDelta: 56 },
  cool_212: { id: 'cool_212', kind: 'cooler', name: 'Cooler Mister Hyper 212', retail: 35, usedPrice: 20, cpuDelta: 42 },
  cool_d15: { id: 'cool_d15', kind: 'cooler', name: 'Noctoa NH-D15', retail: 90, usedPrice: 60, cpuDelta: 36 },
  ram8: { id: 'ram8', kind: 'ram', name: 'Corsar Vendetta 8 ГБ DDR4', retail: 40, usedPrice: 25, gb: 8 },
  ram16: { id: 'ram16', kind: 'ram', name: 'Corsar Vendetta 16 ГБ DDR4', retail: 75, usedPrice: 45, gb: 16 },
  fan120: { id: 'fan120', kind: 'fan', name: 'Корпусный вентилятор Arctik P12', retail: 8, usedPrice: 4 },
};

export const PART_IDS = Object.keys(PARTS) as PartId[];

/** Что лежит в системном блоке в начале главы. */
export const START_PC = { board: 'mb_h310', psu: 'psu650', cooler: 'cool_box', ram: 'ram8', ramCount: 2, fans: 1 } as const;

/** Компьютер без видеокарт под нагрузкой (процессор, плата, диски), Вт: считается для блока питания. */
export const PC_CORE_WATTS = 100;
/** Больше корпусных вентиляторов не поставить. */
export const MAX_CASE_FANS = 4;
/** Видеокарты под нагрузкой горячее комнаты на столько, °C. */
export const GPU_DELTA = 46;
/** Каждая следующая карта в тесном корпусе греет соседей, °C. */
export const GPU_CROWD = 7;
/** Каждый корпусный вентилятор охлаждает карты в корпусе на столько, °C. */
export const FAN_GPU_COOLING = 3;
/** Каждый корпусный вентилятор охлаждает процессор на столько, °C. */
export const FAN_CPU_COOLING = 1.5;
/** Выше этой температуры карты сбрасывают частоты. */
export const GPU_THROTTLE_TEMP = 83;
/** Выше этой температуры процессор сбрасывает частоты, и данные подаются картам медленнее. */
export const CPU_THROTTLE_TEMP = 88;
export const CPU_THROTTLE_SPEED = 0.9;
/** Threadripper греется сильнее обычного процессора, °C. */
export const HOT_CPU_EXTRA = 6;
/** Детали из коробки продаются за такую долю цены с рук. */
export const PART_RESALE_SHARE = 0.8;
/** Детали, которые бывают на барахолке. */
export const FLEA_PART_IDS: readonly PartId[] = ['mb_b450', 'mb_mining', 'psu850', 'psu1200', 'cool_212', 'ram8', 'ram16'];
