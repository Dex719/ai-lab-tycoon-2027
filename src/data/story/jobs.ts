// Режим «История», глава 1: заказы на бирже фриланса. Объём compute-заказа - в TFLOPS-днях:
// одна GTX 1080 Ti (11,3 TFLOPS) делает 11,3 TFLOPS-дня за сутки.

import type { JobKind } from '../../sim/story/types';

export interface JobTemplate {
  id: string;
  kind: JobKind;
  titles: readonly string[];
  clients: readonly string[];
  /** Объём: compute - TFLOPS-дни, manual - дни ручной работы. */
  work: readonly [number, number];
  vramGb: number;
  /** Оплата за единицу объёма, $. */
  rate: number;
  /** Мощность, под которую считается срок: срок = объём / refTflops × 1,4 + 3. */
  refTflops: number;
  /** С какого рейтинга заказ появляется на бирже. */
  minRating: number;
  /** Вес при выборе. */
  weight: number;
}

export const JOB_TEMPLATES: readonly JobTemplate[] = [
  {
    id: 'label',
    kind: 'manual',
    titles: ['Разметка отзывов о доставке', 'Разметка фото товаров', 'Расшифровка коротких аудио', 'Проверка ответов чат-бота'],
    clients: ['Сервис доставки «Быстро»', 'Интернет-магазин «Всё для дачи»', 'Колл-центр «Линия»', 'Студия «Пиксель»'],
    work: [5, 8],
    vramGb: 0,
    rate: 17,
    refTflops: 1,
    minRating: 0,
    weight: 2,
  },
  {
    id: 'small',
    kind: 'compute',
    titles: ['Классификатор заявок', 'Сортировка фото по категориям', 'Определение спама в комментариях', 'Тональность отзывов'],
    clients: ['Автосервис «Гараж 24»', 'Пекарня «Колосок»', 'Форум садоводов', 'Сеть химчисток «Блеск»'],
    work: [140, 240],
    vramGb: 8,
    rate: 1.8,
    refTflops: 11,
    minRating: 0,
    weight: 3,
  },
  {
    id: 'mid',
    kind: 'compute',
    titles: ['Чат-бот для ответов на частые вопросы', 'Распознавание номеров на парковке', 'Поиск брака на фото с конвейера', 'Подбор товаров «похожие на этот»'],
    clients: ['Торговый центр «Орбита»', 'Мебельная фабрика «Дуб»', 'Маркетплейс «Полка»', 'Стоматология «Улыбка»'],
    work: [450, 800],
    vramGb: 11,
    rate: 1.9,
    refTflops: 20,
    minRating: 3.4,
    weight: 3,
  },
  {
    id: 'big',
    kind: 'compute',
    titles: ['Распознавание речи для колл-центра', 'Модель описаний товаров', 'Перевод инструкций с китайского'],
    clients: ['Банк «Северный»', 'Маркетплейс «Полка»', 'Импортёр «Восток-Деталь»'],
    work: [1300, 2200],
    vramGb: 11,
    rate: 2,
    refTflops: 34,
    minRating: 3.8,
    weight: 2,
  },
  {
    id: 'huge',
    kind: 'compute',
    titles: ['Большая языковая модель для юристов', 'Генерация текстов для каталога'],
    clients: ['Юридическая фирма «Параграф»', 'Издательство «Буква»'],
    work: [2600, 4000],
    vramGb: 16,
    rate: 2.2,
    refTflops: 45,
    minRating: 4.2,
    weight: 1,
  },
];

/** Сюжетные заказы: появляются по сценам. */
export const STORY_JOBS = {
  firstLabel: {
    template: 'label',
    kind: 'manual' as const,
    title: 'Разметка 2 000 отзывов',
    client: 'Сервис доставки «Быстро»',
    work: 5,
    vramGb: 0,
    days: 9,
    pay: 120,
  },
  flowers: {
    template: 'small',
    kind: 'compute' as const,
    title: 'Классификатор заказов для цветочного магазина',
    client: 'Лариса Петровна, «Цветы у дома»',
    work: 170,
    vramGb: 8,
    days: 24,
    pay: 380,
  },
  contest: {
    template: 'contest',
    kind: 'contest' as const,
    title: 'Соревнование «Кегл»: прогноз спроса в магазинах',
    client: 'Платформа «Кегл»',
    work: 350, // порог 3-го места
    vramGb: 8,
    days: 30,
    pay: 0,
  },
};

/** Пороги и призы соревнования (TFLOPS-дни к концу срока). */
export const CONTEST_PLACES: readonly { place: number; work: number; prize: number }[] = [
  { place: 1, work: 1000, prize: 3500 },
  { place: 2, work: 650, prize: 2000 },
  { place: 3, work: 350, prize: 1000 },
];
