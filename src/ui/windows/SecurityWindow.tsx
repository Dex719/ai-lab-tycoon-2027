// Окно «Безопасность» (эпоха 2025-2027): защита весов от кражи и проверка моделей.
// Раскладка - светлый инспектор: слева сводка (главное число - шанс кражи в этом месяце, под ним «подпись - значение»),
// справа таблица уровней SL2-SL5 и журнал попыток. Без тёмных полос и плиток (ANTI_SLOP.md).

import { useState } from 'react';
import type { WindowProps } from '.';
import { STOLEN_MODELS } from '../../data/eraStolenModels';
import { agentsMultiplier, eraStarted, GOV_CHECK_MAX_FLAGS, redFlags, safetyShare, SAFETY_OK } from '../../sim/era';
import { stolenElo } from '../../sim/eraBoost';
import {
  deepcentBest,
  THEFT_MIN_LEAD,
  theftAttemptChance,
  theftChance,
  theftLead,
  theftQuietReason,
  theftSuccessChance,
  theftTarget,
} from '../../sim/security';
import { guardActive, paidLevel, securityDef, securityLevel, SECURITY_LEVELS, SL_MAX } from '../../sim/securityLevels';
import { findRivalDef } from '../../sim/rivals';
import { formatDateShort } from '../../sim/time';
import type { GameState } from '../../sim/types';
import { ConfirmDialog, ErrorText } from '../components/common';
import { fmtElo, fmtMoney, fmtMult, fmtNum } from '../format';
import { actions, store } from '../store';
import './SecurityWindow.css';

/** Шанс в процентах: «0,8 %», «12 %». */
function pctText(p: number): string {
  const v = p * 100;
  if (v <= 0) return '0 %';
  if (v < 0.1) return '< 0,1 %';
  return `${String(Math.round(v * (v < 10 ? 10 : 1)) / (v < 10 ? 10 : 1)).replace('.', ',')} %`;
}

/** Цвет шанса кражи: до 2 % - спокойно, до 8 % - внимание, выше - опасно. */
function riskTone(p: number): 'good' | 'warn' | 'bad' {
  return p <= 0.02 ? 'good' : p <= 0.08 ? 'warn' : 'bad';
}

/** Действующий уровень, если выбрать level: помощь государства добавляет один уровень. */
function withGuard(s: GameState, level: number): number {
  return Math.min(SL_MAX, level + (guardActive(s) ? 1 : 0));
}

const slowText = (slowdown: number): string => (slowdown > 0 ? `-${Math.round(slowdown * 100)} %` : 'без замедления');

/** Левая колонка: шанс кражи, защита и кто охотится. */
function Summary({ s }: { s: GameState }) {
  const chance = theftChance(s);
  const def = securityDef(securityLevel(s));
  const paid = securityDef(paidLevel(s));
  const quiet = theftQuietReason(s);
  const target = theftTarget(s);
  const dc = deepcentBest(s);
  const lead = theftLead(s);
  const attempt = theftAttemptChance(s);
  return (
    <aside className="sec-side">
      <div className="sec-main-l">Шанс кражи весов в этом месяце</div>
      <div className={`sec-main-v ${riskTone(chance)}`}>{pctText(chance)}</div>
      <div className="sec-main-s">{quiet ?? `Попытка: ${pctText(attempt)} в месяц, удаётся ${pctText(theftSuccessChance(s))} попыток`}</div>

      <div className="kv sec-kv">
        <span>Уровень защиты</span>
        <span>{guardActive(s) ? `${def.name} (${paid.name} и государство)` : def.name}</span>
        <span>Расходы</span>
        <span>{paid.monthly > 0 ? `${fmtMoney(paid.monthly)} в месяц` : 'нет'}</span>
        <span>Исследования</span>
        <span>{slowText(def.slowdown)}</span>
      </div>

      <h3 className="sec-h">Кто охотится за весами</h3>
      <div className="kv sec-kv">
        <span>Ваша модель</span>
        <span>{target ? `${target.name}, ${fmtElo(target.arenaElo)} Эло` : '-'}</span>
        <span>DeepCent</span>
        <span>{dc ? `${dc.name}${dc.pending ? ' (готовится)' : ''}, ${fmtElo(dc.elo)} Эло` : '-'}</span>
        <span title={`Попыток нет, пока отрыв меньше ${THEFT_MIN_LEAD} Эло`}>Отрыв</span>
        <span className={attempt > 0 ? 'bad' : undefined}>
          {Number.isFinite(lead) ? `${lead >= 0 ? '+' : '-'}${fmtElo(Math.abs(lead))} Эло` : '-'}
        </span>
        <span title="Чем быстрее агенты ведут исследования, тем ценнее веса">Агенты</span>
        <span>×{fmtMult(Math.round(agentsMultiplier(s) * 10) / 10)}</span>
        <span>Китай</span>
        <span>{s.firedEvents.includes('era-china-cdz') ? 'лаборатории объединены' : 'лаборатории порознь'}</span>
      </div>
    </aside>
  );
}

function Levels({ s }: { s: GameState }) {
  const [pick, setPick] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const paid = paidLevel(s);
  const cur = securityDef(paid);
  const next = pick !== null ? securityDef(pick) : null;

  function confirm() {
    if (pick === null) return;
    const r = store.dispatch(actions.setSecurityLevel, pick);
    setErr(r.ok ? null : r.error);
    setPick(null);
  }

  return (
    <section>
      <h3 className="sec-h">Уровни защиты</h3>
      <div className="sec-table-wrap">
        <table className="grid sec-table">
          <thead>
            <tr>
              <th>Уровень</th>
              <th className="num">Удаётся попыток</th>
              <th className="num">Кража в месяц</th>
              <th className="num">Расходы в месяц</th>
              <th className="num">Замедление исследований</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {SECURITY_LEVELS.map((d) => {
              const on = d.level === paid;
              const chance = theftChance(s, withGuard(s, d.level));
              return (
                <tr key={d.level} className={on ? 'on' : undefined}>
                  <td className="sec-lvl">
                    <b>{d.name}</b>
                    <span>{d.against}</span>
                  </td>
                  <td className="num">{Math.round(d.success * 100)} %</td>
                  <td className={`num ${riskTone(chance)}`}>{pctText(chance)}</td>
                  <td className="num">{d.monthly > 0 ? fmtMoney(d.monthly) : 'нет'}</td>
                  <td className="num">{d.slowdown > 0 ? `-${Math.round(d.slowdown * 100)} %` : 'нет'}</td>
                  <td className="sec-act">
                    {on ? (
                      <span className="sec-now">выбран</span>
                    ) : (
                      <button type="button" className="btn small" onClick={() => setPick(d.level)}>
                        Перейти
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ErrorText error={err} />
      {next && (
        <ConfirmDialog title={`Защита ${next.name}`} confirmLabel={`Перейти на ${next.name}`} onConfirm={confirm} onClose={() => setPick(null)}>
          <div className="kv">
            <span>Расходы на защиту</span>
            <span>
              {fmtMoney(cur.monthly)} → {fmtMoney(next.monthly)} в месяц
            </span>
            <span>Исследования</span>
            <span>
              {slowText(cur.slowdown)} → {slowText(next.slowdown)}
            </span>
            <span>Шанс кражи в месяц</span>
            <span>
              {pctText(theftChance(s))} → {pctText(theftChance(s, withGuard(s, next.level)))}
            </span>
          </div>
          <p className="sec-confirm-note">Расходы входят в «Зарплаты и офис» и списываются каждый день.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function Journal({ s }: { s: GameState }) {
  const attempts = [...(s.era?.attempts ?? [])].reverse();
  const stolen = s.era?.stolen ?? [];
  return (
    <section>
      <h3 className="sec-h">Попытки кражи</h3>
      {attempts.length === 0 ? (
        <div className="sec-empty">Попыток пока не было.</div>
      ) : (
        <table className="grid sec-table">
          <thead>
            <tr>
              <th>Дата</th>
              <th>Модель</th>
              <th>Защита</th>
              <th>Итог</th>
            </tr>
          </thead>
          <tbody>
            {attempts.map((a, i) => (
              <tr key={`${a.day}-${i}`}>
                <td>{formatDateShort(a.day)}</td>
                <td>{a.modelName}</td>
                <td>{securityDef(a.level).name}</td>
                <td className={a.stolen ? 'bad' : 'good'}>{a.stolen ? 'Веса украдены' : 'Отражена'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {stolen.length > 0 && (
        <div className="kv sec-kv sec-stolen">
          {stolen.map((st) => {
            const def = findRivalDef(st.id);
            const out = s.rivalsReleased.includes(st.id);
            const elo = stolenElo(s, st.id);
            return [
              <span key={`${st.id}-n`}>
                {def?.gameName ?? st.id} на весах «{st.modelName}»
              </span>,
              <span key={`${st.id}-v`}>{out && elo !== null ? `${fmtElo(elo)} Эло, в продаже` : `выйдет ${formatDateShort(st.deployDay)}`}</span>,
            ];
          })}
        </div>
      )}
      {stolen.length >= STOLEN_MODELS.length && <div className="sec-empty">Больше DeepCent за весами не охотится.</div>}
    </section>
  );
}

/** Проверка моделей (доля «Безопасность»): приглушённо, главное - в «Мощностях». */
function Checks({ s, open }: { s: GameState; open: WindowProps['open'] }) {
  const flags = redFlags(s);
  const share = safetyShare(s);
  return (
    <section className="sec-checks">
      <h3 className="sec-h">Проверка моделей</h3>
      <div className="sec-checks-row">
        <span>
          Красные флаги: <b className={flags > 0 ? 'bad' : 'good'}>{fmtNum(flags)}</b>
        </span>
        <span>
          Доля «Безопасность»: <b className={share >= SAFETY_OK ? 'good' : 'bad'}>{Math.round(share * 100)} %</b>
        </span>
        <span>Инцидентов: {fmtNum(s.era?.incidents ?? 0)}</span>
        {/* Развилка 2027 года (sim/eraFork.ts): записка о модели и решение лаборатории. */}
        {s.era?.fork && (
          <span>
            Записка о «{s.era.fork.modelName}»:{' '}
            <b className={s.era.fork.choice === 'race' ? 'bad' : s.era.fork.choice === 'slowdown' ? 'good' : undefined}>
              {s.era.fork.choice === 'race' ? 'гонка продолжается' : s.era.fork.choice === 'slowdown' ? 'модель откатили' : 'ждёт решения в «Почте»'}
            </b>
          </span>
        )}
        {/* Проверку показываем после письма о ней: раньше времени о ней не известно. */}
        {(s.era?.govApproved || s.firedEvents.includes('era-gov-interest')) && (
          <span>
            Государственная проверка:{' '}
            {s.era?.govApproved ? 'пройдена' : `нужно не меньше ${Math.round(SAFETY_OK * 100)} % и не больше ${GOV_CHECK_MAX_FLAGS} флагов`}
          </span>
        )}
        <button type="button" className="btn small" onClick={() => open('compute')}>
          Открыть «Мощности»
        </button>
      </div>
    </section>
  );
}

export default function SecurityWindow({ s, open }: WindowProps) {
  if (!eraStarted(s)) {
    return <div className="sec-closed">Раздел откроется позже.</div>;
  }
  return (
    <div className="sec">
      <Summary s={s} />
      <div className="sec-main">
        <Levels s={s} />
        <Journal s={s} />
        <Checks s={s} open={open} />
      </div>
    </div>
  );
}
