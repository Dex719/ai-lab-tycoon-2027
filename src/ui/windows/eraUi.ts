// Общие числа эпохи 2025-2027 для окон (метки «Новое» и т. п.).

import { ERA_START_DATE } from '../../sim/era';
import { dateToDay } from '../../sim/time';

export const ERA_START_DAY_UI = dateToDay(ERA_START_DATE);
