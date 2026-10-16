// То, что держит время: письмо с выбором, итоги года, выбор целей года. Показываются на месте раздела,
// как вклеенный в журнал лист, а не всплывающим окном. Решения идут через те же действия симуляции.

import { useState } from 'react';
import { pendingChoice } from '../sim/events';
import { GOALS_PER_YEAR, chooseGoals, goalOfferOpen, goalRewardShort, goalTitle, unseenReview } from '../sim/goals';
import { formatDate } from '../sim/time';
import type { GameState } from '../sim/types';
import { fmtMoney } from '../ui/format';
import { actions, store } from '../ui/store';

export function Blockers({ s }: { s: GameState }) {
  const review = unseenReview(s);
  if (review) {
    return (
      <div className="rd-page rd-sheet">
        <div className="rd-sheet-kicker">Итоги года</div>
        <h1 className="rd-title-h">{review.year} год</h1>
        <p className="rd-lead">{review.comment}</p>
        <table className="rd-ledger">
          <tbody>
            <tr>
              <td>Выручка</td>
              <td className="num">{fmtMoney(review.revenue)}</td>
            </tr>
            <tr>
              <td>Расходы</td>
              <td className="num">{fmtMoney(-review.expense)}</td>
            </tr>
            <tr>
              <td>Выпущено моделей</td>
              <td className="num">{review.models}</td>
            </tr>
            <tr>
              <td>Место на конец года</td>
              <td className="num">{review.bestRank ?? '-'}</td>
            </tr>
            <tr className="rd-ledger-total">
              <td>Цели</td>
              <td className="num">
                {review.goalsDone} из {review.goalsTotal}
              </td>
            </tr>
          </tbody>
        </table>
        {review.results?.map((r, i) => (
          <div key={i} className={`rd-goal${r.done ? ' done' : ''}`}>
            <span className="rd-check" aria-hidden="true">
              {r.done ? '×' : ''}
            </span>
            <div>
              <div>{r.title}</div>
              <div className="rd-item-sub">{r.done ? r.text : `${r.text}, ${r.miss}`}</div>
            </div>
          </div>
        ))}
        <button type="button" className="rd-btn rd-btn-ink" onClick={() => store.dispatch(actions.ackYearReview)}>
          Закрыть итоги
        </button>
      </div>
    );
  }

  const mail = pendingChoice(s);
  if (mail && mail.choices) {
    return (
      <div className="rd-page rd-sheet">
        <div className="rd-sheet-kicker">Письмо от {formatDate(mail.day)} · ждёт решения</div>
        <h1 className="rd-title-h">{mail.title}</h1>
        <div className="rd-letter">
          {mail.body.split('\n').filter(Boolean).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
        <ol className="rd-choices">
          {mail.choices.map((c, i) => (
            <li key={i}>
              <button type="button" className="rd-choice" onClick={() => store.dispatch(actions.chooseOption, mail.id, i)}>
                <b>{c.label}</b>
                {c.story && <span>{c.story}</span>}
                <small>{c.hint}</small>
              </button>
            </li>
          ))}
        </ol>
        {mail.replyByDay !== undefined && (
          <button type="button" className="rd-link" onClick={() => store.dispatch(actions.deferChoice, mail.id)}>
            Решить позже, до {formatDate(mail.replyByDay)}
          </button>
        )}
      </div>
    );
  }

  if (goalOfferOpen(s)) return <GoalOffer s={s} />;
  return null;
}

function GoalOffer({ s }: { s: GameState }) {
  const offer = s.quests.offer!;
  const [picked, setPicked] = useState<string[]>(() => s.yearly.goals.map((g) => g.id));
  const need = Math.min(GOALS_PER_YEAR, offer.goals.length);
  const [err, setErr] = useState<string | null>(null);

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < need ? [...p, id] : p));
  }

  return (
    <div className="rd-page rd-sheet">
      <div className="rd-sheet-kicker">План на год</div>
      <h1 className="rd-title-h">Цели {offer.year} года</h1>
      <p className="rd-lead">Выберите {need} из {offer.goals.length}. Награда приходит сразу после выполнения.</p>
      {offer.goals.map((g) => {
        const on = picked.includes(g.id);
        return (
          <button key={g.id} type="button" className={`rd-goal rd-goal-pick${on ? ' done' : ''}`} onClick={() => toggle(g.id)}>
            <span className="rd-check" aria-hidden="true">
              {on ? '×' : ''}
            </span>
            <div>
              <div>{goalTitle(g, offer.year)}</div>
              <div className="rd-item-sub">Награда {goalRewardShort(g, offer.year)}</div>
            </div>
          </button>
        );
      })}
      <button
        type="button"
        className="rd-btn rd-btn-ink"
        disabled={picked.length !== need}
        onClick={() => {
          const r = store.dispatch(chooseGoals, picked);
          setErr(r.ok ? null : r.error);
        }}
      >
        Утвердить план ({picked.length} из {need})
      </button>
      {err && <p className="rd-err">{err}</p>}
    </div>
  );
}
