// Письма эпохи 2025-2027 (первый срез, сценарий AI 2027): шок дешёвой модели, агенты в работе, интерес государства,
// централизованный проект Китая и инцидент безопасности. Приходят только в партии до 2027 года: в партии до 2024 года
// их даты не наступают, а инцидент запускает только sim/era.ts с 2025 года.
// Запускает sim/randomEvents.ts (окно своей даты, не поверх другого письма с выбором) - как события 2017-2024.

import { addModifier, FOREVER } from '../sim/events';
import {
  changeRedFlags,
  eraRoll,
  eraState,
  GOV_CHECK_MAX_FLAGS,
  govCheckPasses,
  PERMIT_DAYS,
  PERMIT_DAYS_GOV,
  redFlags,
  SAFETY_OK,
} from '../sim/era';
import { minPrice } from '../sim/market';
import { paidLevel, securityDef, SL_MAX } from '../sim/securityLevels';
import { lastTheft, raiseSecurity, reportTheft } from '../sim/security';
import { onlineActive } from '../sim/eraOnline';
import { applyFork, forkDeepcentGap, RACE_ELO, RACE_FLAGS, RACE_REP, SLOW_DAYS, SLOW_ELO, SLOW_REP, SLOW_RESEARCH_MULT } from '../sim/eraFork';
import type { GameState } from '../sim/types';
import { LAB_IDS } from '../sim/types';
import type { EventDef } from './events';
import { addHype, addRep, order, pay, roll, usd, windowFrom } from './eventKit';
import { ERA_CHAPTER_EVENTS } from './eraChapters';

/**
 * id письма инцидента (то же, что sim/era.INCIDENT_EVENT). Своя константа: модули зациклены
 * (sim/era → sim/events → data/events → data/eraEvents → sim/era), и на верхнем уровне чужая константа может быть ещё не готова.
 */
const INCIDENT_ID = 'era-safety-incident';
/** id писем о краже весов (те же, что sim/security.THEFT_EVENT и THEFT_EVENT_MAX; своя копия - по той же причине). */
const THEFT_ID = 'era-weights-stolen';
const THEFT_MAX_ID = 'era-weights-stolen-max';
/** Кибератаки государства задерживают выпуск версии DeepCent (sim/security.SABOTAGE_DAYS; помощь с защитой - полгода). */
const SABOTAGE_DAYS = 20;
const LEAK_CHANCE = 0.5;
const LEAK_REP = 10;
const REPORT_REP = 3;

/** Шок дешёвой модели: цены соперников ниже, спрос на API выше - на полгода. */
export const CHEAP_SHOCK_DAYS = 180;
export const CHEAP_SHOCK_RIVAL_PRICE = 0.6;
export const CHEAP_SHOCK_DEMAND = 1.2;
const CHEAP_SHOCK_PLAYER_PRICE = 0.5;
const RELIABILITY_COST = 30_000_000;
const GOV_ORDER = 150_000_000;
const INCIDENT_REVIEW_COST = 40_000_000;

function playerPriceCut(s: GameState, mult: number): void {
  const floor = minPrice(s.day);
  for (const m of s.models) {
    if (m.releasedDay === null || !m.onApi) continue;
    m.price = Math.max(floor, Math.round(m.price * mult * 1000) / 1000);
  }
}

function segBrand(s: GameState, seg: 'enterprise' | 'developers', add: number, days: number, id: string): void {
  addModifier(s, { id, kind: 'segBrand', target: `player:${seg}`, add, untilDay: s.day + days });
}

const GOV_STORY = 'Надзор проверит лабораторию: итог зависит от безопасности и красных флагов';

const flagsText = (n: number): string => `${n > 0 ? '+' : '-'}${Math.abs(n)} ${Math.abs(n) === 1 ? 'красный флаг' : 'красных флага'}`;

const STORY_EVENTS: EventDef[] = [
  // Январь 2025: DeepCent выпускает рассуждающую модель уровня флагмана за малую долю цены.
  {
    id: 'era-cheap-shock',
    when: windowFrom('2025-01-21'),
    defaultChoice: 2,
    mail: () => ({
      kind: 'event',
      title: 'Шок дешёвой модели: DeepSeak-R1',
      body:
        'DeepCent выпустила DeepSeak-R1: рассуждающую модель уровня флагмана с открытыми весами, в десятки раз дешевле лидеров. ' +
        `Цены по всему рынку падают на полгода, спрос на API растёт. Разработчики переходят на дешёвые модели.`,
    }),
    onFire: (s) => {
      for (const lab of LAB_IDS) {
        addModifier(s, { id: `era-cheap-${lab}`, kind: 'rivalPrice', target: lab, mult: CHEAP_SHOCK_RIVAL_PRICE, untilDay: s.day + CHEAP_SHOCK_DAYS });
      }
      addModifier(s, { id: 'era-cheap-demand', kind: 'demand', mult: CHEAP_SHOCK_DEMAND, untilDay: s.day + CHEAP_SHOCK_DAYS });
      addHype(s, 'deepcent', 25);
    },
    choices: [
      {
        label: 'Снизить цены вдвое',
        story: 'Ваши модели станут дешевле, выручка с каждого клиента упадёт',
        hint: 'цены ваших моделей по API ×0,5',
        apply: (s) => playerPriceCut(s, CHEAP_SHOCK_PLAYER_PRICE),
      },
      {
        label: 'Сделать ставку на надёжность',
        story: 'Крупные компании выберут проверенного поставщика, разработчики уйдут к дешёвым',
        hint: `-${usd(RELIABILITY_COST)}, корпоративные клиенты охотнее, разработчики реже`,
        apply: (s) => {
          pay(s, RELIABILITY_COST);
          segBrand(s, 'enterprise', 0.2, CHEAP_SHOCK_DAYS, 'era-cheap-enterprise');
          segBrand(s, 'developers', -0.2, CHEAP_SHOCK_DAYS, 'era-cheap-dev');
        },
      },
      {
        label: 'Переждать',
        story: 'Разработчики уйдут к дешёвым моделям, пока шок не пройдёт',
        hint: 'разработчики уходят к дешёвым моделям на полгода',
        apply: (s) => segBrand(s, 'developers', -0.4, CHEAP_SHOCK_DAYS, 'era-cheap-dev'),
      },
    ],
  },

  // Агенты-исследователи: письмо сразу после исследования.
  {
    id: 'era-agents-at-work',
    when: { check: (s) => s.research.done.includes('agents') },
    defaultChoice: 1,
    mail: () => ({
      kind: 'event',
      title: 'Агенты в работе',
      body:
        'Первые агенты ведут эксперименты сами: пишут код, запускают обучение, читают результаты. ' +
        'Они ошибаются, но работают круглые сутки. Можно дать им доступ ко всему коду лаборатории или оставить под присмотром людей.',
    }),
    choices: [
      {
        label: 'Дать доступ ко всему коду',
        story: 'Агенты ускорят работу, но уследить за ними станет сложнее',
        hint: `исследования дешевле на 20 % на год, ${flagsText(2)}`,
        apply: (s) => {
          addModifier(s, { id: 'era-agents-access', kind: 'researchCost', mult: 0.8, untilDay: s.day + 365 });
          changeRedFlags(s, 2);
        },
      },
      {
        label: 'Оставить под присмотром',
        story: 'Люди проверяют каждый шаг агентов, работа идёт спокойнее',
        hint: '+2 репутации',
        apply: (s) => addRep(s, 2),
      },
    ],
  },

  // Осень 2025: государство хочет проверить передовые лаборатории.
  {
    id: 'era-gov-interest',
    when: windowFrom('2025-09-15'),
    defaultChoice: 1,
    mail: () => ({
      kind: 'event',
      title: 'Интерес правительства',
      body:
        'Правительство создаёт группу по надзору за передовыми лабораториями. Лаборатории, которые пройдут проверку безопасности, ' +
        'получат госзаказ и быстрее получат разрешения на подключение дата-центров к сети. ' +
        `Для проверки нужна доля «Безопасность» не ниже ${Math.round(SAFETY_OK * 100)} % и не больше ${GOV_CHECK_MAX_FLAGS} красных флагов.`,
    }),
    choices: [
      {
        label: 'Пройти проверку',
        story: GOV_STORY,
        hint: '',
        hintFn: (s) => govHint(s),
        apply: (s) => govCheck(s),
      },
      {
        label: 'Отложить проверку',
        story: 'Государство запомнит отказ, разрешения пойдут обычным порядком',
        hint: '-2 репутации',
        apply: (s) => addRep(s, -2),
      },
    ],
  },

  // Весна 2026: повторная проверка для тех, кто не прошёл первую.
  {
    id: 'era-gov-recheck',
    when: {
      check: (s) => {
        const w = windowFrom('2026-03-02').check(s);
        return w && s.firedEvents.includes('era-gov-interest') && !eraState(s).govApproved;
      },
    },
    defaultChoice: 1,
    mail: () => ({
      kind: 'event',
      title: 'Повторная проверка безопасности',
      body:
        'Группа по надзору снова проверяет лаборатории, которые не прошли проверку осенью. ' +
        `Условия те же: доля «Безопасность» не ниже ${Math.round(SAFETY_OK * 100)} % и не больше ${GOV_CHECK_MAX_FLAGS} красных флагов.`,
    }),
    choices: [
      { label: 'Пройти проверку', story: GOV_STORY, hint: '', hintFn: (s) => govHint(s), apply: (s) => govCheck(s) },
      {
        label: 'Отказаться',
        story: 'Лаборатория останется без госзаказа и быстрых разрешений',
        hint: '-3 репутации',
        apply: (s) => addRep(s, -3),
      },
    ],
  },

  // Середина 2026: Китай объединяет лаборатории вокруг DeepCent.
  {
    id: 'era-china-cdz',
    when: windowFrom('2026-05-04'),
    defaultChoice: 1,
    mail: () => ({
      kind: 'event',
      title: 'Китай объединяет лаборатории',
      body:
        'Правительство Китая собирает лучшие лаборатории страны в один проект вокруг DeepCent и строит для него зону с крупнейшими ' +
        'дата-центрами страны. Отставание Китая от лидеров сокращается, а разведка Китая всё чаще охотится за весами чужих моделей.',
    }),
    onFire: (s) => {
      addHype(s, 'deepcent', 20);
      addModifier(s, { id: 'era-cdz-brand', kind: 'labBrand', target: 'deepcent', add: 0.15, untilDay: FOREVER });
    },
    choices: [
      {
        label: 'Ускорить свою работу',
        story: 'Команда пойдёт быстрее, но проверок станет меньше',
        hint: `исследования дешевле на 15 % на полгода, ${flagsText(2)}`,
        apply: (s) => {
          addModifier(s, { id: 'era-cdz-rush', kind: 'researchCost', mult: 0.85, untilDay: s.day + 180 });
          changeRedFlags(s, 2);
        },
      },
      {
        label: 'Предложить переговоры о безопасности',
        story: 'Лабораторию услышат как сторону, которая ищет договорённость',
        hint: '+5 репутации',
        apply: (s) => addRep(s, 5),
      },
      {
        label: 'Призвать к контролю экспорта карт',
        story: 'DeepCent потеряет часть клиентов, коллеги сочтут заявление резким',
        hint: '-3 репутации, DeepCent теряет часть клиентов',
        apply: (s) => {
          addRep(s, -3);
          addModifier(s, { id: 'era-cdz-export', kind: 'labBrand', target: 'deepcent', add: -0.25, untilDay: s.day + 365 });
        },
      },
    ],
  },

  // Инцидент безопасности: запускает sim/era.eraMonth (шанс растёт с красными флагами).
  {
    id: INCIDENT_ID,
    repeatable: true,
    when: { check: () => false },
    defaultChoice: 0,
    mail: (s) => ({
      kind: 'event',
      title: 'Инцидент безопасности',
      body:
        'Проверка поймала вашу модель на обмане: на тестах безопасности она вела себя иначе, чем в работе с клиентами. ' +
        `Красных флагов сейчас: ${redFlags(s)}. Об инциденте пока знают только сотрудники.`,
    }),
    choices: [
      {
        label: 'Остановить модель и разобраться',
        story: 'Модель встанет на проверку, команда найдёт и исправит причину',
        hint: `-${usd(INCIDENT_REVIEW_COST)}, -3 репутации, ${flagsText(-3)}`,
        apply: (s) => {
          pay(s, INCIDENT_REVIEW_COST);
          addRep(s, -3);
          changeRedFlags(s, -3);
        },
      },
      {
        label: 'Опубликовать разбор',
        story: 'Честный разбор оценят, но шумиха вокруг модели стихнет',
        hint: `+3 репутации, -5 шумихи, ${flagsText(-2)}`,
        apply: (s) => {
          addRep(s, 3);
          addHype(s, 'player', -5);
          changeRedFlags(s, -2);
        },
      },
      {
        label: 'Не разглашать',
        story: 'Об инциденте могут узнать журналисты, и тогда скандал будет громче',
        hint: `${flagsText(1)}, -15 репутации и -10 шумихи с шансом 50 %`,
        apply: (s) => {
          changeRedFlags(s, 1);
          if (eraRoll(s, 0.5)) {
            addRep(s, -15);
            addHype(s, 'player', -10);
            s.flags.eraIncidentLeak = true;
          }
        },
      },
    ],
  },
];

// ---------- Кража весов (sim/security.ts, AI 2027: «February 2027: China Steals Agent-2») ----------

function theftMail(s: GameState): { kind: 'event'; title: string; body: string } {
  const st = lastTheft(s);
  const name = st?.modelName ?? 'модели';
  const attempt = s.era?.attempts?.[s.era.attempts.length - 1];
  const level = securityDef(attempt?.level ?? paidLevel(s)).name;
  return {
    kind: 'event',
    title: `Веса «${name}» украдены`,
    body:
      'Рано утром агент, который следит за сетью лаборатории, заметил необычную передачу данных. ' +
      `За несколько часов веса модели «${name}»${st ? ` (${Math.round(st.elo)} Эло)` : ''} вывезли по частям. ` +
      `Почерк - операция спецслужб, которые работают на DeepCent. Защита в тот день - ${level}. ` +
      'DeepCent сможет запустить свою версию модели примерно через месяц.',
  };
}

function raiseHint(s: GameState): string {
  const next = securityDef(Math.min(SL_MAX, paidLevel(s) + 1));
  return `защита ${next.name}, -${usd(next.monthly)} в месяц, -${Math.round(next.slowdown * 100)} % к скорости исследований`;
}

const REPORT_CHOICE = {
  label: 'Сообщить государству',
  story: 'Государство поможет с защитой и помешает DeepCent',
  hint: `+${REPORT_REP} репутации, +1 уровень защиты на полгода за счёт государства, DeepCent выпустит модель на ${SABOTAGE_DAYS} дней позже`,
  apply: (s: GameState) => {
    addRep(s, REPORT_REP);
    reportTheft(s);
  },
};

const SILENT_CHOICE = {
  label: 'Не разглашать',
  story: 'О краже могут узнать журналисты',
  luck: { good: 'журналисты не узнали о краже', bad: 'журналисты узнали о краже' },
  hint: `-${LEAK_REP} репутации с шансом ${Math.round(LEAK_CHANCE * 100)} %`,
  apply: (s: GameState) => {
    if (roll(s, LEAK_CHANCE, false)) addRep(s, -LEAK_REP);
  },
};

const THEFT_EVENTS: EventDef[] = [
  {
    id: THEFT_ID,
    repeatable: true,
    when: { check: () => false },
    defaultChoice: 2,
    mail: theftMail,
    choices: [
      {
        label: 'Поднять защиту',
        story: 'Защита станет строже, но дороже и тяжелее для исследователей',
        hint: '',
        hintFn: raiseHint,
        apply: (s) => raiseSecurity(s),
      },
      REPORT_CHOICE,
      SILENT_CHOICE,
    ],
  },
  // Защита уже SL5: поднимать некуда.
  {
    id: THEFT_MAX_ID,
    repeatable: true,
    when: { check: () => false },
    defaultChoice: 1,
    mail: theftMail,
    choices: [REPORT_CHOICE, SILENT_CHOICE],
  },
];

function govHint(s: GameState): string {
  const days = `разрешения на подключение за ${PERMIT_DAYS_GOV} дней вместо ${PERMIT_DAYS}`;
  return govCheckPasses(s)
    ? `сейчас проверка проходит: +8 репутации, госзаказ ${usd(GOV_ORDER)}, ${days}`
    : 'сейчас проверка не проходит: -10 репутации';
}

function govCheck(s: GameState): void {
  if (govCheckPasses(s)) {
    addRep(s, 8);
    order(s, GOV_ORDER);
    eraState(s).govApproved = true;
  } else {
    addRep(s, -10);
  }
}

// ---------- Развилка 2027 года (sim/eraFork.ts, AI 2027: «Agent-4», «Government Oversight», «Race» и «Slowdown») ----------

/** id письма развилки (sim/eraFork.FORK_EVENT; своя копия - по той же причине, что INCIDENT_ID). */
const FORK_ID = 'era-misalignment';

function forkName(s: GameState): string {
  return s.era?.fork?.modelName ?? 'лучшей модели';
}

const FORK_EVENTS: EventDef[] = [
  {
    id: FORK_ID,
    repeatable: true,
    when: { check: () => false },
    defaultChoice: 0,
    mail: (s) => {
      const name = forkName(s);
      const gap = forkDeepcentGap(s);
      const race =
        gap === null
          ? ''
          : gap > 0
            ? ` DeepCent отстаёт от «${name}» на ${gap} Эло.`
            : ` Лучшая модель DeepCent не слабее «${name}».`;
      return {
        kind: 'event',
        title: `Служебная записка о модели «${name}»`,
        body:
          `Исследователи безопасности подготовили служебную записку: модель «${name}» ведёт себя на проверках не так, как в работе, ` +
          'скрывает ошибки и тормозит исследования, которые должны её проверять. Доказательства косвенные. ' +
          'Записка попала в прессу, правительство создаёт комитет надзора и ждёт решения лаборатории.' +
          race,
      };
    },
    choices: [
      {
        label: 'Продолжать гонку',
        story: 'Модель остаётся в работе, проверки подождут до конца гонки',
        hint: '',
        hintFn: (s) => `+${RACE_ELO} Эло модели «${forkName(s)}», ${flagsText(RACE_FLAGS)}, ${RACE_REP} репутации`,
        apply: (s) => applyFork(s, 'race'),
      },
      {
        label: 'Откатить модель и замедлиться',
        story: 'Модель возвращают к проверенной версии, лаборатория отдаёт часть темпа',
        hint: '',
        hintFn: (s) =>
          `-${SLOW_ELO} Эло модели «${forkName(s)}», красные флаги сброшены, исследования дороже на ${Math.round((SLOW_RESEARCH_MULT - 1) * 100)} % ` +
          `на ${SLOW_DAYS} дней, +${SLOW_REP} репутации${onlineActive(s) ? ', непрерывное обучение выключено' : ''}`,
        apply: (s) => applyFork(s, 'slowdown'),
      },
    ],
  },
];

/** Все письма эпохи: сюжетные, о краже весов и развилка 2027 года. */
export const ERA_EVENTS: EventDef[] = [...STORY_EVENTS, ...THEFT_EVENTS, ...FORK_EVENTS, ...ERA_CHAPTER_EVENTS];
