// Письма длинной партии 2025-2027 (по главам AI 2027). Приходят только в партии до 2027 года: в партии до 2024 года
// when.check всегда ложно (era), поэтому 2024-я партия не видит ни одного письма эпохи.
// Суммы - amount(s, k) в денежной единице года (fixUnit). Последний вариант - отказ или «без изменений»: он же
// выбирается сам, если не ответить, поэтому боты баланса не меняются.

import { addMail, addModifier, FOREVER } from '../sim/events';
import { minPrice } from '../sim/market';
import { dateToDay } from '../sim/time';
import { LAB_IDS } from '../sim/types';
import type { GameState, SegmentId } from '../sim/types';
import type { EventChoiceDef, EventDef } from './events';
import { addHype, addRep, amount, fixUnit, grant, pay, roll, usd, windowFrom } from './eventKit';

/** Дата каждого письма эпохи: раньше неё письмо не придёт (проверяют тесты). */
export const ERA_DATE: Record<string, string> = {};

/** Письмо эпохи: приходит в своё окно (60 дней) и только в партии до 2027 года. */
function era(date: string, def: Omit<EventDef, 'when'>): EventDef {
  ERA_DATE[def.id] = date;
  const w = windowFrom(date);
  return { ...def, when: { check: (s) => s.endYear === 2027 && w.check(s) } };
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

export const ERA_EVENTS: EventDef[] = [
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
