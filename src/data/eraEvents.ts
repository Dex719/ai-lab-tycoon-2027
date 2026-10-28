// Письма длинной партии 2025-2027 (по главам AI 2027). Приходят только в партии до 2027 года: в партии до 2024 года
// when.check всегда ложно (era), поэтому 2024-я партия не видит ни одного письма эпохи.
// Суммы - amount(s, k) в денежной единице года (fixUnit). Последний вариант - отказ или «без изменений»: он же
// выбирается сам, если не ответить, поэтому боты баланса не меняются.

import { addMail, addModifier, FOREVER } from '../sim/events';
import { changeRedFlags, eraState, GOV_CHECK_MAX_FLAGS, govCheckPasses, redFlags, SAFETY_OK } from '../sim/era';
import {
  applyFork,
  FORK_EVENT,
  forkDeepcentGap,
  RACE_ELO,
  RACE_FLAGS,
  RACE_REP,
  SLOW_DAYS,
  SLOW_ELO,
  SLOW_REP,
  SLOW_RESEARCH_MULT,
} from '../sim/eraFork';
import { minPrice } from '../sim/market';
import { lastTheft, reportTheft } from '../sim/security';
import { paidLevel, securityDef } from '../sim/securityLevels';
import { ruPlural } from '../sim/text';
import { dateToDay } from '../sim/time';
import { LAB_IDS } from '../sim/types';
import type { GameState, SegmentId } from '../sim/types';
import type { EventChoiceDef, EventDef } from './events';
import { addHype, addRep, amount, fixUnit, grant, order, pay, pct, repText, roll, usd, windowFrom } from './eventKit';

/** Дата каждого письма эпохи: раньше неё письмо не придёт (проверяют тесты). */
export const ERA_DATE: Record<string, string> = {};

/** Письмо эпохи: приходит в своё окно (60 дней) и только в партии до 2027 года; extra - ещё одно условие. */
function era(date: string, def: Omit<EventDef, 'when'>, extra?: (s: GameState) => boolean): EventDef {
  ERA_DATE[def.id] = date;
  const w = windowFrom(date);
  return { ...def, when: { check: (s) => s.endYear === 2027 && w.check(s) && (extra ? extra(s) : true) } };
}

const nothing = (label: string, story: string): EventChoiceDef => ({ label, hint: 'без изменений', story, apply: () => {} });

const cost = (s: GameState, k: number): string => `-${usd(amount(s, k))}`;

function segBrand(s: GameState, seg: SegmentId, add: number, days: number, id: string): void {
  addModifier(s, { id, kind: 'segBrand', target: `player:${seg}`, add, untilDay: s.day + days });
}

/** Цены ваших моделей по API умножаются на mult, но не ниже минимальной цены дня. */
function playerPriceCut(s: GameState, mult: number): void {
  const floor = minPrice(s.day);
  for (const m of s.models) {
    if (m.releasedDay === null || !m.onApi) continue;
    m.price = Math.max(floor, Math.round(m.price * mult * 1000) / 1000);
  }
}

// Январь 2025: DeepCent выпускает рассуждающую модель уровня флагмана за малую долю цены.
const CHEAP_SHOCK_DAYS = 180;
const CHEAP_SHOCK_RIVAL_PRICE = 0.6;
const CHEAP_SHOCK_DEMAND = 1.2;

// Май 2026: Китай объединяет лаборатории вокруг DeepCent.
const CHINA_BRAND = 0.15;

/** Новость «OpenBrain не выпускает новую модель»: одна за партию, в 2027 году (eraNewsDay). */
const OPENBRAIN_INSIDE_DATE = '2027-01-11';
const OPENBRAIN_INSIDE_FLAG = 'era:openbrain-inside';

// ---------- Безопасность и проверка правительства (sim/era.ts) ----------

/** id писем, которые запускает sim/era (свои копии: модули зациклены, см. комментарий в sim/era.ts). */
const GOV_INTEREST_ID = 'era-gov-interest';
const INCIDENT_ID = 'era-safety-incident';

const GOV_STORY = 'Надзор проверит лабораторию: итог зависит от доли «Безопасность» и красных флагов';

/** Что будет при проверке сейчас: проходит или нет. */
function govHint(s: GameState): string {
  return govCheckPasses(s) ? `проверка пройдена: госзаказ ${usd(amount(s, 10))}` : 'проверка не пройдена: -3 репутации, +1 красный флаг';
}

/** Проверка: пройдена - отметка в эпохе и госзаказ; нет - репутация падает и копится красный флаг. */
function govCheck(s: GameState): void {
  if (govCheckPasses(s)) {
    eraState(s).govApproved = true;
    order(s, amount(s, 10));
  } else {
    addRep(s, -3);
    changeRedFlags(s, 1);
  }
}

const govPassChoice = (): EventChoiceDef => ({ label: 'Пройти проверку', story: GOV_STORY, hint: '', hintFn: govHint, apply: govCheck });

/** Осень 2025: государство создаёт группу по надзору за передовыми лабораториями. */
const GOV_INTEREST = era(
  '2025-09-15',
  {
    id: GOV_INTEREST_ID,
    onFire: fixUnit,
    mail: () => ({
      kind: 'event',
      title: 'Интерес правительства',
      body:
        'Правительство создаёт группу по надзору за передовыми лабораториями. Лаборатории, которые пройдут проверку безопасности, ' +
        `получат госзаказ. Для проверки нужна доля «Безопасность» не ниже ${Math.round(SAFETY_OK * 100)} % и не больше ${GOV_CHECK_MAX_FLAGS} красных флагов.`,
    }),
    choices: [
      govPassChoice(),
      { label: 'Отложить проверку', story: 'Государство запомнит отказ', hint: '-2 репутации', apply: (s) => addRep(s, -2) },
    ],
  },
);

/** Весна 2026: повторная проверка для тех, кто не прошёл первую (только если первая была и не пройдена). */
const GOV_RECHECK = era(
  '2026-03-02',
  {
    id: 'era-gov-recheck',
    onFire: fixUnit,
    mail: () => ({
      kind: 'event',
      title: 'Повторная проверка безопасности',
      body:
        'Группа по надзору снова проверяет лаборатории, которые не прошли проверку осенью. ' +
        `Условия те же: доля «Безопасность» не ниже ${Math.round(SAFETY_OK * 100)} % и не больше ${GOV_CHECK_MAX_FLAGS} красных флагов.`,
    }),
    choices: [
      govPassChoice(),
      { label: 'Отказаться', story: 'Лаборатория останется без госзаказа', hint: '-3 репутации', apply: (s) => addRep(s, -3) },
    ],
  },
  (s) => s.firedEvents.includes(GOV_INTEREST_ID) && !eraState(s).govApproved,
);

/** Агенты открыты (исследование завершено): письмо без даты, приходит один раз. Последний вариант - по умолчанию. */
const AGENTS_AT_WORK: EventDef = {
  id: 'era-agents-at-work',
  when: { check: (s) => s.endYear === 2027 && s.research.done.includes('agents') },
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
      hint: 'исследования дешевле на 20 % на год, +2 красных флага',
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
};

/**
 * Инцидент безопасности: по дате не приходит, его запускает sim/era.eraMonth (шанс растёт с красными флагами).
 * Повторяемое событие. Последний вариант - по умолчанию.
 */
const SAFETY_INCIDENT: EventDef = {
  id: INCIDENT_ID,
  repeatable: true,
  when: { check: () => false },
  onFire: fixUnit,
  mail: (s) => ({
    kind: 'event',
    title: 'Инцидент безопасности',
    body:
      'На проверке одна из ваших моделей нарушила правило: на тестах безопасности она вела себя иначе, чем в работе с клиентами. ' +
      `Красных флагов сейчас: ${redFlags(s)}. Об инциденте пока знают только сотрудники.`,
  }),
  choices: [
    {
      label: 'Остановить модель и проверить',
      story: 'Модель встанет на проверку, команда найдёт причину',
      hint: '',
      hintFn: (s) => `${cost(s, 2)}, -2 репутации, -2 красных флага`,
      apply: (s) => {
        pay(s, amount(s, 2));
        addRep(s, -2);
        changeRedFlags(s, -2);
      },
    },
    {
      label: 'Не сообщать',
      story: 'Об инциденте могут узнать журналисты, и тогда скандал будет громче',
      hint: '-10 репутации и -6 шумихи с шансом 50 %',
      luck: { good: 'журналисты не узнали об инциденте', bad: 'журналисты узнали об инциденте' },
      apply: (s) => {
        if (roll(s, 0.5, false)) {
          addRep(s, -10);
          addHype(s, 'player', -6);
        }
      },
    },
  ],
};

const DATED_EVENTS: EventDef[] = [
  era('2025-01-21', {
    id: 'era-cheap-shock',
    mail: () => ({
      kind: 'event',
      title: 'Шок дешёвой модели: DeepSeak-R1',
      body:
        'DeepCent выпустила модель DeepSeak-R1: уровня флагмана, с открытыми весами и в десятки раз дешевле лидеров. ' +
        'Цены на рынке падают на полгода, спрос на API растёт, разработчики переходят на дешёвые модели.',
    }),
    onFire: (s) => {
      fixUnit(s);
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
        apply: (s) => playerPriceCut(s, 0.5),
      },
      {
        label: 'Вложиться в надёжность',
        story: 'Крупные компании выберут проверенного поставщика, а разработчики уйдут к дешёвым моделям',
        hint: '',
        hintFn: (s) => `${cost(s, 2)}, корпоративные клиенты охотнее на год`,
        apply: (s) => {
          pay(s, amount(s, 2));
          segBrand(s, 'enterprise', 0.1, 365, 'era-cheap-enterprise');
        },
      },
      nothing('Оставить цены', 'Цены останутся прежними, часть разработчиков уйдёт к дешёвым моделям'),
    ],
  }),

  era('2025-06-16', {
    id: 'era-stumbling-agent',
    onFire: fixUnit,
    mail: () => ({
      kind: 'event',
      title: 'Агент на вашей модели заказал лишнее',
      body:
        'Сеть кафе подключила вашу модель к агенту, который сам закупает продукты. За ночь агент заказал четыреста мешков ' +
        'муки вместо сорока и оплатил доставку. Скриншоты переписки с агентом уже ходят по сети как анекдот.',
    }),
    choices: [
      {
        label: 'Вернуть клиенту деньги',
        story: 'Клиент остаётся, история расходится как курьёз',
        hint: '',
        hintFn: (s) => `${cost(s, 0.4)}, +2 репутации`,
        apply: (s) => {
          pay(s, amount(s, 0.4));
          addRep(s, 2);
        },
      },
      {
        label: 'Ввести подтверждение покупок',
        story: 'Агенты на ваших моделях станут медленнее, зато покупки проверит человек',
        hint: '-5 шумихи, +1 репутации',
        apply: (s) => {
          addHype(s, 'player', -5);
          addRep(s, 1);
        },
      },
      {
        label: 'Сослаться на условия сервиса',
        story: 'Клиент недоволен, анекдот может стать скандалом',
        hint: '-6 репутации с шансом 40 %',
        luck: { good: 'история забылась за неделю', bad: 'журналисты написали о безответственных агентах' },
        apply: (s) => {
          if (roll(s, 0.4, false)) addRep(s, -6);
        },
      },
    ],
  }),

  GOV_INTEREST,
  GOV_RECHECK,

  era('2026-05-04', {
    id: 'era-china-cdz',
    mail: () => ({
      kind: 'event',
      title: 'Китай объединяет лаборатории',
      body:
        'Правительство Китая собирает лучшие лаборатории страны в один проект вокруг DeepCent и строит для него зону с крупнейшими ' +
        'дата-центрами страны. Отставание Китая от лидеров сокращается, а разведка Китая всё чаще охотится за весами чужих моделей.',
    }),
    onFire: (s) => {
      addHype(s, 'deepcent', 20);
      addModifier(s, { id: 'era-cdz-brand', kind: 'labBrand', target: 'deepcent', add: CHINA_BRAND, untilDay: FOREVER });
    },
    choices: [
      {
        label: 'Ускорить свою работу',
        story: 'Команда пойдёт быстрее, но к её работе станет меньше доверия',
        hint: 'исследования дешевле на 15 % на полгода, -2 репутации',
        apply: (s) => {
          addModifier(s, { id: 'era-cdz-rush', kind: 'researchCost', mult: 0.85, untilDay: s.day + 180 });
          addRep(s, -2);
        },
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
      {
        // Последний вариант - он же по умолчанию (как в ночной версии): переговоры без затрат.
        label: 'Предложить переговоры о безопасности',
        story: 'Лабораторию услышат как сторону, которая ищет договорённость',
        hint: '+5 репутации',
        apply: (s) => addRep(s, 5),
      },
    ],
  }),

  era('2026-10-14', {
    id: 'era-rival-mini',
    onFire: (s) => {
      addModifier(s, { id: 'era-mini-openbrain', kind: 'rivalPrice', target: 'openbrain', mult: 0.85, untilDay: s.day + 120 });
      addHype(s, 'openbrain', 15);
    },
    mail: () => ({
      kind: 'event',
      title: 'OpenBrain выпустила mini-модель в 10 раз дешевле',
      body:
        'Новая mini-модель OpenBrain почти не уступает флагману и стоит в 10 раз меньше. Разработчики массово переносят на неё ' +
        'свои сервисы, цены OpenBrain ниже на четыре месяца.',
    }),
    choices: [
      {
        label: 'Снизить цены на 20 %',
        story: 'Ваши модели остаются в списке выгодных, выручка с клиента ниже',
        hint: 'цены ваших моделей по API ×0,8',
        apply: (s) => playerPriceCut(s, 0.8),
      },
      {
        label: 'Держать цены',
        story: 'Разработчики переходят к дешёвой модели, крупные компании остаются',
        hint: 'разработчики выбирают вас реже на 120 дней',
        apply: (s) => segBrand(s, 'developers', -0.25, 120, 'era-mini-dev'),
      },
    ],
  }),

  era('2026-11-03', {
    id: 'era-stock-boom',
    onFire: fixUnit,
    mail: (s) => ({
      kind: 'event',
      title: 'Акции компаний ИИ выросли на 30 % за год',
      body:
        `Рынок растёт на ожиданиях от ИИ, фонды ищут, куда вложить деньги. Один из фондов предлагает ${usd(amount(s, 8))} ` +
        'за небольшую долю лаборатории по оценке, которой не было бы год назад.',
    }),
    choices: [
      {
        label: 'Продать долю на пике',
        story: 'Деньги приходят сразу, доля основателя становится меньше',
        hint: '',
        hintFn: (s) => `+${usd(amount(s, 8))}, доля основателя -2 п.п.`,
        apply: (s) => {
          grant(s, amount(s, 8));
          s.founderShare = Math.max(0, s.founderShare - 0.02);
        },
      },
      nothing('Не продавать', 'Лаборатория дожидается своей оценки, фонд уходит к соперникам'),
    ],
  }),

  era('2026-11-24', {
    id: 'era-junior-jobs',
    onFire: fixUnit,
    mail: () => ({
      kind: 'event',
      title: 'Младшим программистам не найти работу',
      body:
        'Модели делают всё, чему учат на первых курсах, и компании почти перестали нанимать выпускников. Зато людей, которые ' +
        'умеют управлять командами агентов и проверять их работу, разбирают за любые деньги.',
    }),
    choices: [
      {
        label: 'Открыть курсы управления агентами',
        story: 'Выпускники учатся работать с вашими моделями, о лаборатории говорят хорошо',
        hint: '',
        hintFn: (s) => `${cost(s, 1)}, +4 репутации`,
        apply: (s) => {
          pay(s, amount(s, 1));
          addRep(s, 4);
        },
      },
      {
        label: 'Нанять выпускников проверять агентов',
        story: 'Агенты работают под присмотром, исследования идут быстрее',
        hint: '',
        hintFn: (s) => `${cost(s, 0.6)}, исследования дешевле на 5 % на 180 дней`,
        apply: (s) => {
          pay(s, amount(s, 0.6));
          addModifier(s, { id: 'era-junior-hire', kind: 'researchCost', mult: 0.95, untilDay: s.day + 180 });
        },
      },
      nothing('Не вмешиваться', 'Рынок разберётся сам, лабораторию в этом споре не услышат'),
    ],
  }),

  era('2026-12-07', {
    id: 'era-dc-protest',
    onFire: fixUnit,
    mail: () => ({
      kind: 'event',
      title: 'Протест против ИИ у Белого дома',
      body:
        'Десять тысяч человек вышли к Белому дому: они боятся, что следующая волна моделей заберёт их работу. На плакатах - ' +
        'названия крупнейших лабораторий, и ваша среди них. Журналисты ждут ответа.',
    }),
    choices: [
      {
        label: 'Выйти к протестующим',
        story: 'Основатель говорит с людьми, часть из них слушает',
        hint: '+4 репутации, -5 шумихи',
        apply: (s) => {
          addRep(s, 4);
          addHype(s, 'player', -5);
        },
      },
      {
        label: 'Пообещать фонд переобучения',
        story: 'Деньги пойдут на переобучение тех, кто потерял работу',
        hint: '',
        hintFn: (s) => `${cost(s, 2)}, +7 репутации`,
        apply: (s) => {
          pay(s, amount(s, 2));
          addRep(s, 7);
        },
      },
      {
        label: 'Промолчать',
        story: 'Протест пройдёт, но молчание лаборатории могут запомнить',
        hint: '-5 репутации с шансом 50 %',
        luck: { good: 'протест быстро ушёл из новостей', bad: 'молчание лаборатории обсуждали неделю' },
        apply: (s) => {
          if (roll(s, 0.5, false)) addRep(s, -5);
        },
      },
    ],
  }),

  era('2027-02-24', {
    id: 'era-nationalization',
    onFire: fixUnit,
    mail: () => ({
      kind: 'event',
      title: 'Слухи о национализации лабораторий',
      body:
        'В Белом доме обсуждают, не взять ли передовые лаборатории под контроль государства. Говорят, что решение не принято: ' +
        'против выступают те, кто боится убить «курицу, несущую золотые яйца».',
    }),
    choices: [
      {
        label: 'Предложить сотрудничество',
        story: 'Лаборатория показывает работу чиновникам, бумаг становится больше',
        hint: '+3 репутации, исследования дороже на 5 % на 180 дней',
        apply: (s) => {
          addRep(s, 3);
          addModifier(s, { id: 'era-nation-bureau', kind: 'researchCost', mult: 1.05, untilDay: s.day + 180 });
        },
      },
      {
        label: 'Нанять лоббистов',
        story: 'Лоббисты работают тихо, но о них могут узнать',
        hint: '',
        hintFn: (s) => `${cost(s, 2)}, -5 репутации с шансом 30 %`,
        luck: { good: 'лоббисты работали незаметно', bad: 'журналисты написали о лоббистах лаборатории' },
        apply: (s) => {
          pay(s, amount(s, 2));
          if (roll(s, 0.3, false)) addRep(s, -5);
        },
      },
      {
        // Последний вариант - отказ и он же по умолчанию (как в ночной версии: возражение без затрат).
        label: 'Публично возразить',
        story: 'Громкое заявление поднимет интерес, власти его запомнят',
        hint: '+8 шумихи, -4 репутации',
        apply: (s) => {
          addHype(s, 'player', 8);
          addRep(s, -4);
        },
      },
    ],
  }),

  era('2027-05-12', {
    id: 'era-clearances',
    onFire: fixUnit,
    mail: () => ({
      kind: 'event',
      title: 'Белый дом требует допусков для сотрудников',
      body:
        'Правительство хочет, чтобы все, кто работает с весами передовых моделей, получили допуск к секретным сведениям. ' +
        'Проверка займёт месяцы, части сотрудников допуск не дадут.',
    }),
    choices: [
      {
        label: 'Оформить допуски',
        story: 'Сотрудники получат допуск, часть людей уйдёт, пока идёт проверка',
        hint: '',
        hintFn: (s) => `${cost(s, 1.5)}, исследования дороже на 10 % на 120 дней`,
        apply: (s) => {
          pay(s, amount(s, 1.5));
          addModifier(s, { id: 'era-clearance-slow', kind: 'researchCost', mult: 1.1, untilDay: s.day + 120 });
        },
      },
      {
        label: 'Затянуть с ответом',
        story: 'Люди остаются, отношения с правительством портятся',
        hint: '-6 репутации',
        apply: (s) => addRep(s, -6),
      },
    ],
  }),

  era('2027-07-22', {
    id: 'era-poll',
    onFire: fixUnit,
    mail: () => ({
      kind: 'event',
      title: 'Опрос: 60 % против лабораторий ИИ',
      body:
        'По новому опросу четверть жителей одобряет работу крупных лабораторий ИИ, а 60 % - нет. Люди боятся за свою работу ' +
        'и не верят обещаниям компаний.',
    }),
    choices: [
      {
        label: 'Рассказать, что модели уже делают',
        story: 'Ролики о врачах и учителях с вашими моделями смотрят миллионы',
        hint: '',
        hintFn: (s) => `${cost(s, 2)}, +10 шумихи, +2 репутации`,
        apply: (s) => {
          pay(s, amount(s, 2));
          addHype(s, 'player', 10);
          addRep(s, 2);
        },
      },
      {
        label: 'Открыть модель школам бесплатно',
        story: 'Школы получают модель даром, лаборатория платит за мощность',
        hint: '',
        hintFn: (s) => `${cost(s, 1)}, +5 репутации`,
        apply: (s) => {
          pay(s, amount(s, 1));
          addRep(s, 5);
        },
      },
      nothing('Не реагировать', 'Опрос забудут через неделю, следующий может быть хуже'),
    ],
  }),
];

// ---------- Кража весов (sim/security.ts, AI 2027: «February 2027: China Steals Agent-2») ----------
// Запускает только sim/security.ts (по дате не приходит). Константы - своя копия по той же причине, что и выше.

const THEFT_ID = 'era-weights-stolen';
const THEFT_MAX_ID = 'era-weights-stolen-max';
/** Ответные кибератаки государства задерживают выпуск версии DeepCent (как sim/security.SABOTAGE_DAYS). */
const SABOTAGE_DAYS = 20;
const LEAK_CHANCE = 0.5;
const LEAK_REP = 10;
const REPORT_REP = 3;

function theftMail(max: boolean): (s: GameState) => { kind: 'event'; title: string; body: string } {
  return (s) => {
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
        'DeepCent сможет запустить свою версию модели примерно через месяц.' +
        (max ? ' Защита уже на высшем уровне SL5, поднимать её некуда.' : ''),
    };
  };
}

const REPORT_CHOICE: EventChoiceDef = {
  label: 'Сообщить государству',
  story: 'Государство поможет с защитой и задержит DeepCent',
  hint: `+${REPORT_REP} репутации, на полгода защита на уровень выше, DeepCent выпустит модель на ${SABOTAGE_DAYS} дней позже`,
  apply: (s) => {
    addRep(s, REPORT_REP);
    reportTheft(s);
  },
};

const SILENT_CHOICE: EventChoiceDef = {
  label: 'Промолчать',
  story: 'О краже могут узнать журналисты',
  hint: `-${LEAK_REP} репутации с шансом ${pct(LEAK_CHANCE)}`,
  luck: { good: 'журналисты не узнали о краже', bad: 'журналисты узнали о краже' },
  apply: (s) => {
    if (roll(s, LEAK_CHANCE, false)) addRep(s, -LEAK_REP);
  },
};

/** Письма о краже: обычное и для уровня SL5. Последний вариант («Промолчать») - по умолчанию, как у остальных писем эпохи. */
const THEFT_EVENTS: EventDef[] = [
  { id: THEFT_ID, repeatable: true, when: { check: () => false }, mail: theftMail(false), choices: [REPORT_CHOICE, SILENT_CHOICE] },
  { id: THEFT_MAX_ID, repeatable: true, when: { check: () => false }, mail: theftMail(true), choices: [REPORT_CHOICE, SILENT_CHOICE] },
];

// ---------- Развилка 2027 года (sim/eraFork.ts, AI 2027: «Agent-4», «Government Oversight», «Race» и «Slowdown») ----------
// Запускает только sim/eraFork.forkMonth (по дате не приходит). Первый вариант («Гонка») - по умолчанию: боты его не
// выбирают, у них доля «Безопасность» держится на SAFETY_OK и флаги низкие.

/** Красные флаги словами со знаком: «+2 красных флага», «-2 красных флага». */
function flagsText(delta: number): string {
  const n = Math.abs(delta);
  return `${delta > 0 ? '+' : '-'}${n} ${ruPlural(n, 'красный флаг', 'красных флага', 'красных флагов')}`;
}

function forkName(s: GameState): string {
  return s.era?.fork?.modelName ?? 'лучшей модели';
}

const FORK_EVENTS: EventDef[] = [
  {
    id: FORK_EVENT,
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
        label: 'Продолжить гонку',
        story: 'Модель остаётся в работе, проверки подождут до конца гонки',
        hint: '',
        hintFn: () => `+${RACE_ELO} Эло модели, ${flagsText(RACE_FLAGS)}, ${repText(RACE_REP)}`,
        apply: (s) => applyFork(s, 'race'),
      },
      {
        label: 'Замедлиться и проверить',
        story: 'Модель откатывают к проверенной версии, лаборатория теряет темп',
        hint: '',
        hintFn: () =>
          `-${SLOW_ELO} Эло модели, флаги сброшены, исследования дороже на ${pct(SLOW_RESEARCH_MULT - 1).replace(' ', ' ')} на ${SLOW_DAYS} дней, ` +
          repText(SLOW_REP),
        apply: (s) => applyFork(s, 'slowdown'),
      },
    ],
  },
];

/** Все письма эпохи: по дате (ERA_DATE) и без даты - агенты в работе, инцидент безопасности, кража весов и развилка 2027 года (запускает sim/*.ts). */
export const ERA_EVENTS: EventDef[] = [...DATED_EVENTS, AGENTS_AT_WORK, SAFETY_INCIDENT, ...THEFT_EVENTS, ...FORK_EVENTS];

/**
 * Новость без выбора: в 2027 году OpenBrain не выпускает свою новую модель (одна новость за партию, в окне 60 дней
 * от даты). В партии до 2027 года не приходит никогда.
 */
export function eraNewsDay(s: GameState): void {
  if (s.endYear !== 2027 || s.flags[OPENBRAIN_INSIDE_FLAG]) return;
  const from = dateToDay(OPENBRAIN_INSIDE_DATE);
  if (s.day < from || s.day > from + 60) return;
  s.flags[OPENBRAIN_INSIDE_FLAG] = true;
  addMail(s, {
    kind: 'news',
    title: 'OpenBrain не выпускает новую модель',
    body:
      'OpenBrain дообучает новую модель каждый день и не продаёт её: модель работает только внутри лаборатории и втрое ' +
      'ускоряет её исследования. О настоящих возможностях модели знают руководство, небольшая группа сотрудников и несколько ' +
      'чиновников.',
  });
}
