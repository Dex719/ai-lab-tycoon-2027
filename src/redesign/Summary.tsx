// Раздел «Сводка»: страница журнала. Сверху гонка одной шкалой, ниже две колонки текста и тонких линеек:
// что в работе и цели года слева, касса, распределение мощности и почта справа.

import { ALLOC_KEYS, totalH100e } from '../sim/compute';
import { MAX_TRAININGS } from '../sim/constants';
import { goalProgress } from '../sim/goals';
import { researchDaysLeft, rpPerDay } from '../sim/research';
import { dayToDate, formatDateShort, formatMonth } from '../sim/time';
import type { Allocation, ExpenseKind, GameState, IncomeKind } from '../sim/types';
import { TIER_NAMES } from '../sim/types';
import { fmtH100e, fmtMoney } from '../ui/format';
import { fmtValue, metricTitle, metricUnit, ordinal, runEta, techName, type RaceView } from './lens';
import type { SectionId } from './Play';
import { RaceAxis } from './RaceAxis';

const INCOME: Record<IncomeKind, string> = { api: 'Продажи по API', subs: 'Подписки', contracts: 'Контракты', investors: 'Инвесторы' };
const EXPENSE: Record<ExpenseKind, string> = {
  rent: 'Аренда карт',
  overhead: 'Зарплаты и офис',
  labelers: 'Разметчики',
  penalties: 'Штрафы',
  review: 'Внешняя проверка',
  capex: 'Вложения',
  power: 'Электричество',
};
const ALLOC: Record<keyof Allocation, string> = {
  training: 'Обучение',
  contracts: 'Контракты',
  experiments: 'Исследования',
  api: 'Клиенты API',
  subs: 'Чат',
};

function Rule({ value, mine }: { value: number; mine?: boolean }) {
  return (
    <div className="rd-rule" aria-hidden="true">
      <div className={mine ? 'mine' : undefined} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}

export function Summary({ s, race, go }: { s: GameState; race: RaceView | null; go: (id: SectionId) => void }) {
  const st = race?.standing ?? null;
  const today = dayToDate(s.day);
  const ledger = s.finance.month;
  const incomes = (Object.keys(INCOME) as IncomeKind[]).filter((k) => ledger.income[k] > 0);
  const expenses = (Object.keys(EXPENSE) as ExpenseKind[]).filter((k) => ledger.expense[k] > 0);
  const inSum = incomes.reduce((a, k) => a + ledger.income[k], 0);
  const outSum = expenses.reduce((a, k) => a + ledger.expense[k], 0);
  const waiting = s.models.filter((m) => m.releasedDay === null);
  const cur = s.research.current;
  const resDays = cur ? researchDaysLeft(s, cur, rpPerDay(s)) : Infinity;
  const total = totalH100e(s);
  const mail = [...s.mail].slice(-4).reverse();

  return (
    <div className="rd-page">
      <section className="rd-sec rd-sec-race">
        <h2 className="rd-h">
          <span className="rd-h-n">1</span>Гонка {race ? metricTitle(race.metric) : ''}
        </h2>
        {race && race.labs.length > 0 ? (
          <>
            <p className="rd-lead">
              {st ? (
                <>
                  «{st.modelName}» на <b className={st.rank === 1 ? 'mine' : undefined}>{ordinal(st.rank)} месте</b>.{' '}
                  {st.above
                    ? `До ${st.above.name} не хватает ${fmtValue(st.metric, st.above.gap)} ${metricUnit(st.metric)}`
                    : 'Выше никого нет'}
                  {st.below ? `, ${st.below.name} отстаёт на ${fmtValue(st.metric, st.below.gap)} ${metricUnit(st.metric)}.` : '.'}
                </>
              ) : race.labs.every((l) => l.owner === 'player') ? (
                'Соперники ещё не выпустили ни одной модели: пока вы одни на шкале.'
              ) : (
                'У вас нет модели в зачёте гонки: выпустите модель по API.'
              )}
            </p>
            <RaceAxis metric={race.metric} labs={race.labs} />
          </>
        ) : (
          <p className="rd-lead">Гонка начнётся, когда выйдет первый общий тест и первые модели соперников.</p>
        )}
      </section>

      <div className="rd-cols">
        <div className="rd-col">
          <section className="rd-sec">
            <h2 className="rd-h">
              <span className="rd-h-n">2</span>В работе
            </h2>
            {s.trainings.map((t) => {
              const frac = t.flopTotal > 0 ? t.flopDone / t.flopTotal : 0;
              const eta = runEta(s, t);
              return (
                <div key={t.id} className="rd-item">
                  <div className="rd-item-top">
                    <span>
                      Обучение «{t.plan.name}» <span className="muted">· {TIER_NAMES[t.plan.tier].toLowerCase()}</span>
                    </span>
                    <span className="num">{Math.floor(frac * 100)} %</span>
                  </div>
                  <Rule value={frac} mine />
                  <div className="rd-item-sub">
                    {t.failed ? 'стоит: срыв, решение в почте' : eta !== null ? `готово ${formatDateShort(s.day + eta)}` : 'стоит: нет мощности на обучение'}
                  </div>
                </div>
              );
            })}
            {cur && (
              <div className="rd-item">
                <div className="rd-item-top">
                  <span>Исследование «{techName(cur)}»</span>
                  <span className="num">{Number.isFinite(resDays) ? `${resDays} дн.` : 'стоит'}</span>
                </div>
                <div className="rd-item-sub">
                  {Number.isFinite(resDays) ? `готово ${formatDateShort(s.day + resDays)}` : 'нет мощности на исследования'}
                </div>
              </div>
            )}
            {waiting.map((m) => (
              <div key={m.id} className="rd-item">
                <div className="rd-item-top">
                  <span>«{m.name}» обучена и ждёт выпуска</span>
                  <button type="button" className="rd-link" onClick={() => go('models')}>
                    К моделям
                  </button>
                </div>
              </div>
            ))}
            {s.trainings.length < MAX_TRAININGS && (
              <button type="button" className="rd-btn rd-btn-ink rd-btn-wide" onClick={() => go('train')}>
                Заложить новую модель
                <small>{s.trainings.length === 0 ? 'оба места для обучения свободны' : 'свободно одно место из двух'}</small>
              </button>
            )}
          </section>

          <section className="rd-sec">
            <h2 className="rd-h">
              <span className="rd-h-n">3</span>Цели {today.year} года
            </h2>
            {s.yearly.goals.map((g) => {
              const v = goalProgress(s, g);
              if (!v) return null;
              return (
                <div key={g.id} className={`rd-goal${g.done ? ' done' : ''}`}>
                  <span className="rd-check" aria-hidden="true">
                    {g.done ? '×' : ''}
                  </span>
                  <div>
                    <div>{v.title}</div>
                    <div className="rd-item-sub">{v.progress.text}</div>
                    {!g.done && <Rule value={v.progress.fraction} />}
                  </div>
                </div>
              );
            })}
          </section>
        </div>

        <div className="rd-col">
          <section className="rd-sec">
            <h2 className="rd-h">
              <span className="rd-h-n">4</span>Касса, {formatMonth(today.year, today.month).toLowerCase()}
            </h2>
            <table className="rd-ledger">
              <tbody>
                {incomes.map((k) => (
                  <tr key={k}>
                    <td>{INCOME[k]}</td>
                    <td className="num">+{fmtMoney(ledger.income[k])}</td>
                  </tr>
                ))}
                {incomes.length === 0 && (
                  <tr>
                    <td className="muted">Поступлений пока нет</td>
                    <td />
                  </tr>
                )}
                {expenses.map((k) => (
                  <tr key={k}>
                    <td>{EXPENSE[k]}</td>
                    <td className="num">{fmtMoney(-ledger.expense[k])}</td>
                  </tr>
                ))}
                <tr className="rd-ledger-total">
                  <td>Итог месяца на {today.day}-е число</td>
                  <td className={`num${inSum - outSum < 0 ? ' bad' : ''}`}>
                    {inSum - outSum >= 0 ? '+' : ''}
                    {fmtMoney(inSum - outSum)}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="rd-sec">
            <h2 className="rd-h">
              <span className="rd-h-n">5</span>Мощность, {fmtH100e(total)} H100e
            </h2>
            <div className="rd-split" aria-hidden="true">
              {ALLOC_KEYS.map((k) => (
                <div key={k} className={`rd-split-${k}`} style={{ width: `${s.compute.alloc[k] * 100}%` }} />
              ))}
            </div>
            <div className="rd-split-legend">
              {ALLOC_KEYS.filter((k) => s.compute.alloc[k] > 0).map((k) => (
                <span key={k}>
                  <i className={`rd-split-${k}`} />
                  {ALLOC[k]} {Math.round(s.compute.alloc[k] * 100)} %
                </span>
              ))}
            </div>
            <button type="button" className="rd-link" onClick={() => go('compute')}>
              Арендовать карты и поделить мощность
            </button>
          </section>

          <section className="rd-sec">
            <h2 className="rd-h">
              <span className="rd-h-n">6</span>Почта
            </h2>
            {mail.map((m) => (
              <div key={m.id} className={`rd-mail${m.read ? '' : ' unread'}`}>
                <span className="rd-mail-d num">{formatDateShort(m.day).slice(0, 5)}</span>
                <span>{m.title}</span>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
