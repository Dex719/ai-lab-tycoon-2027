// Окно «Модели», эпоха 2025-2027: решение «держать внутри или выпустить», mini-версия, кто учится на модели.
// Отдельный файл, чтобы окно «Модели» менялось только точками подключения.

import { useState, type ReactNode } from 'react';
import { pool } from '../../sim/compute';
import { MINI_ELO_DROP, MINI_PARAMS_DIV } from '../../sim/constants';
import {
  currentLearners,
  deployPreview,
  DISTILL_MARGIN,
  miniError,
  miniEstimate,
  miniName,
  teacherModel,
  type DeployPreview,
  type DistillRow,
} from '../../sim/deploy';
import { agentsModel, agentsMultiplier, agentsUnlocked, eraStarted } from '../../sim/era';
import {
  ONLINE_FLAGS,
  ONLINE_MAX,
  ONLINE_THEFT_MULT,
  onlineCost,
  onlineNextGain,
  onlinePower,
  onlineStartError,
  onlineState,
  onlineUnlocked,
  startOnline,
  stopOnline,
} from '../../sim/eraOnline';
import { formatDate } from '../../sim/time';
import type { GameState, PlayerModel } from '../../sim/types';
import { Alert, ConfirmDialog, ErrorText, GuardButton } from '../components/common';
import { fmtDays, fmtElo, fmtH100e, fmtMoney, fmtMult, fmtParams, fmtPrice, ruPlural } from '../format';
import { actions, store } from '../store';

const mult = (x: number): string => `×${fmtMult(Math.round(x * 10) / 10)}`;

/** Эпоха началась: в окне «Модели» видно решение о выпуске. */
export function deployShown(s: GameState): boolean {
  return eraStarted(s);
}

/** Строка состояния в списке моделей для невыпущенной модели в эпохе: «Внутри лаборатории» и агенты на ней. */
export function eraListState(s: GameState, m: PlayerModel): { text: string; agents: string | null } | null {
  if (!deployShown(s) || m.releasedDay !== null) return null;
  const onThis = agentsUnlocked(s) && pool(s, 'agents') > 0 && agentsModel(s)?.id === m.id;
  return { text: 'Внутри лаборатории', agents: onThis ? `Агенты: ${mult(agentsMultiplier(s))}` : null };
}

/** «DeepSeak-R2 +24 Эло в месяц, Kimo K2 +12 и ещё 2». */
function distillText(rows: DistillRow[]): string {
  const shown = rows.slice(0, 2).map((r, i) => (i === 0 ? `${r.name} +${r.gain} Эло в месяц` : `${r.name} +${r.gain}`));
  const more = rows.length - shown.length;
  return `${shown.join(', ')}${more > 0 ? ` и ещё ${more}` : ''}`;
}

function Line({ tone, children }: { tone: 'good' | 'bad' | 'flat'; children: ReactNode }) {
  return (
    <li className={`mw-way-line ${tone}`}>
      <span className="mw-way-mark" aria-hidden="true">
        {tone === 'good' ? '+' : tone === 'bad' ? '-' : '·'}
      </span>
      <span>{children}</span>
    </li>
  );
}

/** Что агенты делают с этой моделью сейчас (для карточки «Держать внутри»). */
function agentsInside(s: GameState, m: PlayerModel, p: DeployPreview): { tone: 'good' | 'flat'; text: string } {
  if (!agentsUnlocked(s)) return { tone: 'flat', text: 'Агентов пока нет: нужно исследование «Агенты-исследователи»' };
  if (pool(s, 'agents') <= 0) return { tone: 'flat', text: 'Агенты без мощности: доля «Агенты» равна 0 %' };
  if (p.agentsOnThis) return { tone: 'good', text: `Агенты ускоряют исследования ${mult(p.agentsNow)}` };
  const other = agentsModel(s);
  return { tone: 'flat', text: `Агенты работают на «${other?.name ?? m.name}» (${mult(p.agentsNow)})` };
}

/** Решение по невыпущенной модели: держать внутри, выпустить или сделать mini-версию. */
export function DeployBlock({ s, m }: { s: GameState; m: PlayerModel }) {
  const [askMini, setAskMini] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const p = deployPreview(s, m);
  const inside = agentsInside(s, m, p);
  const agentsDrop = p.agentsNow - p.agentsAfter > 0.05;
  const mini = miniEstimate(s, m);
  const miniBlock = miniError(s, m);
  const miniRun = s.trainings.find((t) => t.miniOf === m.id);
  const miniModel = s.models.find((x) => x.miniOf === m.id);

  function startMini() {
    const r = store.dispatch(actions.startMini, m.id);
    setErr(r.ok ? null : r.error);
    setAskMini(false);
  }

  return (
    <section>
      <h3 className="mw-h">Внутри или на рынок</h3>
      <div className={`mw-ways${m.miniOf ? ' two' : ''}`}>
        <div className="mw-way on">
          <div className="mw-way-top">
            <b>Держать внутри</b>
            <span className="mw-way-now">сейчас</span>
          </div>
          <ul>
            <Line tone={inside.tone}>{inside.text}</Line>
            <Line tone="good">Соперники не видят модель и не учатся на ней</Line>
            <Line tone="bad">Выручки нет</Line>
          </ul>
        </div>
        <div className="mw-way">
          <div className="mw-way-top">
            <b>Выпустить</b>
          </div>
          <ul>
            <Line tone="good">Выручка по API{p.hype > 0 ? `, шумиха +${Math.round(p.hype)}` : ''}</Line>
            {agentsDrop && (
              <Line tone="bad">
                Агенты: {mult(p.agentsAfter)} вместо {mult(p.agentsNow)}
              </Line>
            )}
            {p.distill.length > 0 ? (
              <Line tone="bad">Соперники учатся на ответах: {distillText(p.distill)}</Line>
            ) : (
              <Line tone="good">Свежие модели соперников сильнее этой: учиться им нечему</Line>
            )}
          </ul>
          <span className="mw-way-foot">Цены и каналы - ниже, в «Выпуске на рынок»</span>
        </div>
        {!m.miniOf && (
          <div className="mw-way">
            <div className="mw-way-top">
              <b>Mini-версия</b>
            </div>
            {miniRun ? (
              <ul>
                <Line tone="flat">
                  «{miniRun.plan.name}» обучается: {Math.floor((miniRun.flopTotal > 0 ? miniRun.flopDone / miniRun.flopTotal : 0) * 100)} %
                </Line>
                <Line tone="flat">Эло ≈ {fmtElo(mini.elo)}, обслуживание в {MINI_PARAMS_DIV} раз дешевле</Line>
              </ul>
            ) : miniModel ? (
              <ul>
                <Line tone="good">
                  «{miniModel.name}» готова: {fmtElo(miniModel.arenaElo)} Эло
                </Line>
                <Line tone="flat">{miniModel.releasedDay !== null ? 'В продаже, эта модель остаётся внутри' : 'Ещё не выпущена'}</Line>
              </ul>
            ) : (
              <>
                <ul>
                  <Line tone="good">Обслуживание в {MINI_PARAMS_DIV} раз дешевле, эта модель остаётся внутри</Line>
                  <Line tone="good">Соперники учатся только до уровня mini</Line>
                  <Line tone="bad">
                    Эло ≈ {fmtElo(mini.elo)}, на {MINI_ELO_DROP} ниже
                  </Line>
                  <Line tone="bad">
                    {mini.days !== null ? `${fmtDays(mini.days)} на доле «Обучение»` : 'Нет мощности на обучение'}
                    {mini.cost !== null ? `, ≈ ${fmtMoney(mini.cost)}` : ''}
                  </Line>
                </ul>
                <GuardButton className="btn small" reason={miniBlock} onClick={() => setAskMini(true)}>
                  Сделать mini-версию
                </GuardButton>
              </>
            )}
          </div>
        )}
      </div>
      <ErrorText error={err} />
      {askMini && (
        <ConfirmDialog title={`Mini-версия «${m.name}»`} confirmLabel="Начать дистилляцию" onConfirm={startMini} onClose={() => setAskMini(false)}>
          <div className="kv">
            <span>Новая модель</span>
            <span>{miniName(m)}</span>
            <span>Размер</span>
            <span>
              {fmtParams(mini.paramsB)} параметров (в {MINI_PARAMS_DIV} раз меньше)
            </span>
            <span>Эло</span>
            <span>≈ {fmtElo(mini.elo)}</span>
            <span>Обслуживание</span>
            <span>в {MINI_PARAMS_DIV} раз дешевле</span>
            <span>Срок</span>
            <span>{mini.days !== null ? fmtDays(mini.days) : 'нет мощности на обучение'}</span>
            <span>Мощность</span>
            <span>{fmtH100e(mini.power)} H100e из доли «Обучение»</span>
            <span>Аренда за срок</span>
            <span>{mini.cost !== null ? `≈ ${fmtMoney(mini.cost)}` : '-'}</span>
          </div>
        </ConfirmDialog>
      )}
    </section>
  );
}

/** Подтверждение выпуска в эпохе: каналы и цены, шумиха, агенты, кто начнёт учиться на модели. */
export function ReleaseConfirm(props: {
  s: GameState;
  m: PlayerModel;
  apiPrice: number | null;
  subsPrice: number | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { s, m } = props;
  const p = deployPreview(s, m);
  const channels = [props.apiPrice !== null ? `API ${fmtPrice(props.apiPrice)} за 1 млн токенов` : '', props.subsPrice !== null ? `подписка ${fmtPrice(props.subsPrice)} в месяц` : '']
    .filter(Boolean)
    .join(', ');
  return (
    <ConfirmDialog title={`Выпуск «${m.name}»`} confirmLabel="Выпустить" onConfirm={props.onConfirm} onClose={props.onClose}>
      <div className="kv">
        <span>Каналы</span>
        <span>{channels || '-'}</span>
        <span>Шумиха</span>
        <span>{p.hype > 0 ? `+${Math.round(p.hype)}` : 'нет'}</span>
        <span>Агенты</span>
        <span>{p.agentsNow - p.agentsAfter > 0.05 ? `${mult(p.agentsNow)} → ${mult(p.agentsAfter)}` : 'без изменений'}</span>
        <span>Соперники учатся</span>
        <span>{p.distill.length > 0 ? `${p.distill.length} ${ruPlural(p.distill.length, 'модель', 'модели', 'моделей')}` : 'нет'}</span>
      </div>
      {p.distill.length > 0 && (
        <ul className="mw-confirm-list">
          {p.distill.slice(0, 4).map((r) => (
            <li key={r.name}>
              {r.name}: +{r.gain} Эло в месяц, до {fmtElo(r.ceiling)} Эло
            </li>
          ))}
        </ul>
      )}
    </ConfirmDialog>
  );
}

/** Для выпущенной модели, на которой учатся соперники: кто учится сейчас и сколько получит за месяц. */
export function DistillNote({ s, m }: { s: GameState; m: PlayerModel }) {
  if (!deployShown(s) || teacherModel(s)?.id !== m.id) return null;
  const rows = currentLearners(s);
  if (rows.length === 0) return null;
  const shown = rows.slice(0, 3).map((r, i) => (i === 0 ? `${r.name} +${r.gain} Эло в месяц` : `${r.name} +${r.gain}`));
  const more = rows.length - shown.length;
  return (
    <Alert tone="warn">
      На ответах «{m.name}» учатся соперники: {shown.join(', ')}
      {more > 0 ? ` и ещё ${more}` : ''}. Выше {fmtElo(m.arenaElo - DISTILL_MARGIN)} Эло они так не поднимутся.
    </Alert>
  );
}

/** Строка в коллекции: модель учится непрерывно (эпоха 2025-2027, sim/eraOnline.ts). */
export function onlineListText(s: GameState, m: PlayerModel): string | null {
  const o = onlineState(s);
  return o && o.modelId === m.id ? `Учится непрерывно: +${o.gained} Эло` : null;
}

const fmtTimes = (x: number): string => `в ${String(x).replace('.', ',')} раза`;

/** Непрерывное обучение модели: что даёт и чем платит, включение и выключение через подтверждение. */
export function OnlineBlock({ s, m }: { s: GameState; m: PlayerModel }) {
  const [ask, setAsk] = useState<'start' | 'stop' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const o = onlineState(s);
  const mine = o?.modelId === m.id;
  if (!onlineUnlocked(s) && !mine) return null;
  const cost = onlineCost(s);
  const next = onlineNextGain(s, mine ? o : null);
  const power = onlinePower(s);
  const block = mine ? null : onlineStartError(s, m.id);

  function run(kind: 'start' | 'stop') {
    const r = kind === 'start' ? store.dispatch(startOnline, m.id) : store.dispatch(stopOnline);
    setErr(r.ok ? null : r.error);
    setAsk(null);
  }

  return (
    <section>
      <h3 className="mw-h">Непрерывное обучение</h3>
      <div className="mw-panel">
        {mine && o ? (
          <div className="kv mw-online">
            <span>Включено</span>
            <span>{formatDate(o.since)}</span>
            <span>Прибавка за всё время</span>
            <span className="good">
              +{o.gained} Эло из {ONLINE_MAX}
            </span>
            <span>В прошлом месяце</span>
            <span>{o.lastGain !== undefined ? `+${o.lastGain} Эло` : '-'}</span>
            <span>В следующем месяце</span>
            <span className={next > 0 ? undefined : 'bad'}>
              {next > 0 ? `≈ +${next} Эло` : o.gained >= ONLINE_MAX ? 'рост закончился' : 'роста не будет: нет мощности в доле «Обучение»'}
            </span>
            <span>Мощность</span>
            <span>{fmtH100e(power)} H100e из доли «Обучение»</span>
            <span>Красные флаги</span>
            <span className="bad">+{ONLINE_FLAGS} в месяц сверх обычного</span>
            <span>Попытки кражи весов</span>
            <span className="bad">{fmtTimes(ONLINE_THEFT_MULT)} чаще</span>
          </div>
        ) : (
          <div className="kv mw-online">
            <span>Рост</span>
            <span className="good">
              ≈ +{onlineNextGain(s, null)} Эло в первый месяц, дальше меньше, всего до {ONLINE_MAX}
            </span>
            <span>Мощность</span>
            <span>{fmtH100e(power)} H100e из доли «Обучение», как ещё один проект</span>
            <span>Красные флаги</span>
            <span className="bad">+{ONLINE_FLAGS} в месяц сверх обычного</span>
            <span>Попытки кражи весов</span>
            <span className="bad">{fmtTimes(ONLINE_THEFT_MULT)} чаще</span>
            <span>Подготовка данных</span>
            <span className="bad">{fmtMoney(cost)}</span>
          </div>
        )}
        <div className="mw-panel-foot">
          <span className="mw-sub">Модель учится на данных, которые готовит её прошлая версия.</span>
          {mine ? (
            <button type="button" className="btn small" onClick={() => setAsk('stop')}>
              Выключить
            </button>
          ) : (
            <GuardButton className="btn small" reason={block} onClick={() => setAsk('start')}>
              Включить за {fmtMoney(cost)}
            </GuardButton>
          )}
        </div>
        <ErrorText error={err} />
      </div>
      {ask === 'start' && (
        <ConfirmDialog title={`Непрерывное обучение «${m.name}»`} confirmLabel="Включить" onConfirm={() => run('start')} onClose={() => setAsk(null)}>
          <div className="kv">
            <span>Цена</span>
            <span>{fmtMoney(cost)} сразу</span>
            <span>Срок</span>
            <span>пока не выключите</span>
            <span>Рост</span>
            <span>≈ +{onlineNextGain(s, null)} Эло в первый месяц, всего до {ONLINE_MAX}</span>
            <span>Мощность</span>
            <span>доля «Обучение» делится и на эту модель</span>
            <span>Красные флаги</span>
            <span>+{ONLINE_FLAGS} в месяц</span>
            <span>Деньги после оплаты</span>
            <span>{fmtMoney(s.cash - cost)}</span>
          </div>
        </ConfirmDialog>
      )}
      {ask === 'stop' && o && (
        <ConfirmDialog title={`Выключить непрерывное обучение «${m.name}»`} confirmLabel="Выключить" onConfirm={() => run('stop')} onClose={() => setAsk(null)}>
          <div className="kv">
            <span>Цена</span>
            <span>нет</span>
            <span>Набранное Эло</span>
            <span>остаётся: +{o.gained}</span>
            <span>Доля «Обучение»</span>
            <span>снова только для проектов</span>
            <span>Включить снова</span>
            <span>за {fmtMoney(cost)}, рост - с первого месяца</span>
          </div>
        </ConfirmDialog>
      )}
    </section>
  );
}
