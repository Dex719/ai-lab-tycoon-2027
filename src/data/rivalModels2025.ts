// Модели соперников 2025-2027 (эпоха 2025-2027, первый срез). Пишется руками, в отличие от rivalModels.ts.
// Названия - в том же стиле (номер версии 1:1). Эло, цены и баллы - оценка по трендам: все модели помечены
// arenaEstimated, у моделей после 2025 года и баллы, и даты условные. В партии до 2024 года эти модели не выходят.

import type { RivalModelDef } from '../sim/types';

export const RIVAL_MODELS_2025: RivalModelDef[] = [
  {
    id: 'deepseak-r1', lab: 'deepcent', gameName: 'DeepSeak-R1', realName: 'DeepSeek-R1', released: '2025-01-20',
    api: true, openWeights: true, chat: true, paramsB: 671, priceIn: 0.55, priceOut: 2.19,
    scores: { mmlu: 90.8, gpqa: 71.5, swebench: 49.2 }, arenaElo: 1362, arenaEstimated: true, contaminated: false, context: 128000,
    notes: 'Открытая рассуждающая модель уровня флагмана по цене в десятки раз ниже. Эло - оценка.',
  },
  {
    id: 'clade-3-7-sonet', lab: 'antropik', gameName: 'Clade 3.7 Sonet', realName: 'Claude 3.7 Sonnet', released: '2025-02-24',
    api: true, openWeights: false, chat: true, paramsB: null, priceIn: 3, priceOut: 15,
    scores: { gpqa: 68, swebench: 62.3 }, arenaElo: 1372, arenaEstimated: true, contaminated: false, context: 200000,
    notes: 'Модель с режимом рассуждения; сильна в коде. Эло - оценка.',
  },
  {
    id: 'gemeni-2-5-pro', lab: 'gogle', gameName: 'Gemeni 2.5 Pro', realName: 'Gemini 2.5 Pro', released: '2025-03-25',
    api: true, openWeights: false, chat: true, paramsB: null, priceIn: 1.25, priceOut: 10,
    scores: { gpqa: 84, swebench: 63.8 }, arenaElo: 1440, arenaEstimated: true, contaminated: false, context: 1048576,
    notes: 'Рассуждающая модель с контекстом в 1 млн токенов. Эло - оценка.',
  },
  {
    id: 'clade-4-opos', lab: 'antropik', gameName: 'Clade 4 Opos', realName: 'Claude 4 Opus', released: '2025-05-22',
    api: true, openWeights: false, chat: true, paramsB: null, priceIn: 15, priceOut: 75,
    scores: { gpqa: 79.6, swebench: 72.5 }, arenaElo: 1420, arenaEstimated: true, contaminated: false, context: 200000,
    notes: 'Флагман для агентов: долгие задачи по коду. Эло - оценка.',
  },
  {
    id: 'kimo-k2', lab: 'moonshoot', gameName: 'Kimo K2', realName: 'Kimi K2', released: '2025-07-11',
    api: true, openWeights: true, chat: true, paramsB: 1000, priceIn: 0.6, priceOut: 2.5,
    scores: { swebench: 65.8, gpqa: 75.1 }, arenaElo: 1400, arenaEstimated: true, contaminated: false, context: 128000,
    notes: 'Открытая смесь экспертов на 1 трлн параметров. Эло - оценка.',
  },
  {
    id: 'gtp-5', lab: 'openbrain', gameName: 'GTP-5', realName: 'GPT-5', released: '2025-08-07',
    api: true, openWeights: false, chat: true, paramsB: null, priceIn: 1.25, priceOut: 10,
    scores: { gpqa: 87.3, swebench: 74.9 }, arenaElo: 1460, arenaEstimated: true, contaminated: false, context: 400000,
    notes: 'Одна модель вместо линейки: сама решает, когда рассуждать. Эло - оценка.',
  },
  {
    id: 'gemeni-3-pro', lab: 'gogle', gameName: 'Gemeni 3 Pro', realName: 'Gemini 3 Pro', released: '2025-11-18',
    api: true, openWeights: false, chat: true, paramsB: null, priceIn: 2, priceOut: 12,
    scores: { gpqa: 91.9, swebench: 76.2 }, arenaElo: 1495, arenaEstimated: true, contaminated: false, context: 1048576,
    notes: 'Эло - оценка.',
  },
  {
    id: 'deepseak-r2', lab: 'deepcent', gameName: 'DeepSeak-R2', realName: 'DeepSeek-R2', released: '2026-03-02',
    api: true, openWeights: true, chat: true, paramsB: 1200, priceIn: 0.5, priceOut: 2,
    scores: { gpqa: 85, swebench: 72 }, arenaElo: 1490, arenaEstimated: true, contaminated: false, context: 256000,
    notes: 'Условная модель: дата, цена, баллы и Эло - оценка по трендам.',
  },
  {
    id: 'gtp-6', lab: 'openbrain', gameName: 'GTP-6', realName: 'GPT-6', released: '2026-10-06',
    api: true, openWeights: false, chat: true, paramsB: null, priceIn: 2, priceOut: 15,
    scores: { gpqa: 92, swebench: 84 }, arenaElo: 1555, arenaEstimated: true, contaminated: false, context: 1000000,
    notes: 'Условная модель: дата, цена, баллы и Эло - оценка по трендам.',
  },
  {
    id: 'clade-5-opos', lab: 'antropik', gameName: 'Clade 5 Opos', realName: 'Claude 5 Opus', released: '2027-03-15',
    api: true, openWeights: false, chat: true, paramsB: null, priceIn: 10, priceOut: 50,
    scores: { gpqa: 93, swebench: 88 }, arenaElo: 1560, arenaEstimated: true, contaminated: false, context: 1000000,
    notes: 'Условная модель: дата, цена, баллы и Эло - оценка по трендам.',
  },
];
