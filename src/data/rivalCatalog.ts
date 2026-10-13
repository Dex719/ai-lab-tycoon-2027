// Весь каталог моделей соперников: сгенерированный 2018-2024 (rivalModels.ts, руками не правится) и 2025-2027
// (rivalModels2025.ts). Модели после 31.12.2024 выходят только в партии до 2027 года: игра до 2024 года на них не доходит.

import { RIVAL_MODELS } from './rivalModels';
import { RIVAL_MODELS_2025 } from './rivalModels2025';
import type { RivalModelDef } from '../sim/types';

export const ALL_RIVAL_MODELS: RivalModelDef[] = [...RIVAL_MODELS, ...RIVAL_MODELS_2025];
