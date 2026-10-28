// Уровни защиты весов (эпоха 2025-2027): шкала RAND SL2-SL5 из сценария AI 2027 («A Playbook for Securing AI Model
// Weights», RAND, 2024). Отдельный модуль без зависимостей от симуляции: его читают finance.ts (расходы в накладных)
// и research.ts (защита немного замедляет исследования), а security.ts - всё остальное. Так нет цикла модулей.

import type { GameState } from './types';

export interface SecurityLevelDef {
  level: number; // 2..5
  name: string; // «SL3»
  /** От кого защищает: одна строка для интерфейса. */
  against: string;
  /** Доля попыток кражи, которые удаются при этом уровне. */
  success: number;
  /** Расходы в месяц, $ (входят в «Зарплаты и офис»). */
  monthly: number;
  /** Насколько медленнее идут исследования: проверки доступа, закрытые сети, отдельные помещения. */
  slowdown: number;
}

export const SECURITY_LEVELS: readonly SecurityLevelDef[] = [
  { level: 2, name: 'SL2', against: 'Случайные взломщики', success: 0.6, monthly: 0, slowdown: 0 },
  { level: 3, name: 'SL3', against: 'Преступные группы и сотрудники', success: 0.3, monthly: 5_000_000, slowdown: 0.03 },
  { level: 4, name: 'SL4', against: 'Спецслужбы в обычных операциях', success: 0.08, monthly: 20_000_000, slowdown: 0.08 },
  { level: 5, name: 'SL5', against: 'Лучшие спецслужбы мира', success: 0.02, monthly: 60_000_000, slowdown: 0.15 },
];

export const SL_MIN = 2;
export const SL_MAX = 5;

export function securityDef(level: number): SecurityLevelDef {
  return SECURITY_LEVELS.find((d) => d.level === level) ?? SECURITY_LEVELS[0];
}

/** Уровень, за который лаборатория платит (выбор игрока). Нет эпохи или поля - SL2. */
export function paidLevel(s: Pick<GameState, 'era'>): number {
  const v = s.era?.sl;
  return typeof v === 'number' && v >= SL_MIN && v <= SL_MAX ? Math.round(v) : SL_MIN;
}

/** Государство держит защиту на уровень выше за свой счёт (после письма о краже). */
export function guardActive(s: Pick<GameState, 'era' | 'day'>): boolean {
  const until = s.era?.guardUntil;
  return typeof until === 'number' && s.day <= until;
}

/** Действующий уровень: выбранный плюс помощь государства, не выше SL5. */
export function securityLevel(s: Pick<GameState, 'era' | 'day'>): number {
  return Math.min(SL_MAX, paidLevel(s) + (guardActive(s) ? 1 : 0));
}

/** Расходы на защиту в день, $: платит лаборатория только за выбранный уровень. */
export function securityCostPerDay(s: Pick<GameState, 'era'>): number {
  return securityDef(paidLevel(s)).monthly / 30;
}

/** Множитель скорости исследований от защиты: 1 при SL2, 0,85 при SL5. */
export function securitySpeedMult(s: Pick<GameState, 'era' | 'day'>): number {
  return 1 - securityDef(securityLevel(s)).slowdown;
}
