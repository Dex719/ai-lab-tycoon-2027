// Окно «Безопасность» (эпоха 2025-2027): защита весов от кражи и проверка моделей.
// Главное число - шанс, что веса украдут в этом месяце; ниже - кто охотится, лестница уровней SL2-SL5 с ценой
// и замедлением, журнал попыток и (приглушённо) красные флаги из доли «Безопасность».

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
import { guardActive, paidLevel, securityDef, securityLevel, SECURITY_LEVELS } from '../../sim/securityLevels';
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

function Hero({ s }: { s: GameState }) {
  const chance = theftChance(s);
  const level = securityLevel(s);
  const def = securityDef(level);
  const paid = securityDef(paidLevel(s));
  const quiet = theftQuietReason(s);
  return (
    <div className="sec-hero">
      <div className="sec-kpi sec-kpi-main">
        <div className="sec-kpi-l">Шанс кражи весов в этом месяце</div>
        <div className={`sec-kpi-v ${riskTone(chance)}`}>{pctText(chance)}</div>
        <div className="sec-kpi-s">
          {quiet ?? `Попытка в месяц: ${pctText(theftAttemptChance(s))}, удаётся ${pctText(theftSuccessChance(s))} попыток`}
        </div>
      </div>
      <div className="sec-kpi">
        <div className="sec-kpi-l">Уровень защиты</div>
        <div className="sec-kpi-v">{def.name}</div>
        <div className="sec-kpi-s">{guardActive(s) ? `${paid.name} и помощь государства` : def.against}</div>
      </div>
      <div className="sec-kpi">
        <div className="sec-kpi-l">Защита стоит</div>
        <div className="sec-kpi-v">{paid.monthly > 0 ? fmtMoney(paid.monthly) : '$0'}</div>
        <div className="sec-kpi-s">
          {def.slowdown > 0 ? `в месяц, исследования медленнее на ${Math.round(def.slowdown * 100)} %` : 'в месяц, исследования без замедления'}
        </div>
      </div>
    </div>
  );
}

/** Кто охотится за весами: лучшая модель лаборатории против лучшей модели DeepCent. */
function Hunters({ s }: { s: GameState }) {
  const target = theftTarget(s);
  const dc = deepcentBest(s);
  const lead = theftLead(s);
  const agents = agentsMultiplier(s);
  return (
    <section className="sec-panel">
      <h3 className="sec-h">Кто охотится за весами</h3>
      <div className="sec-duel">
        <div className="sec-side mine">
          <span className="sec-l">Ваша лучшая модель</span>
          <b>{target ? target.name : '-'}</b>
          <span className="sec-num">{target ? `${fmtElo(target.arenaElo)} Эло` : 'моделей нет'}</span>
          <span className="sec-l">{target ? (target.releasedDay === null ? 'Работает внутри лаборатории' : 'В продаже') : ''}</span>
        </div>
        <div className={`sec-gap ${lead >= THEFT_MIN_LEAD ? 'bad' : 'good'}`}>
          <span className="sec-l">Отрыв</span>
          <b>{Number.isFinite(lead) ? `${lead >= 0 ? '+' : '-'}${fmtElo(Math.abs(lead))}` : '-'}</b>
          <span className="sec-l">Эло</span>
        </div>
        <div className="sec-side dc">
          <span className="sec-l">Лучшая модель DeepCent</span>
          <b>{dc ? dc.name : '-'}</b>
          <span className="sec-num">{dc ? `${fmtElo(dc.elo)} Эло` : 'моделей нет'}</span>
          <span className="sec-l">
            {dc?.pending ? 'Готовится к выпуску' : s.firedEvents.includes('era-china-cdz') ? 'Лаборатории Китая объединены' : ''}
          </span>
        </div>
      </div>
      <div className="sec-factors">
        <span title="Чем быстрее агенты ведут исследования, тем ценнее веса">
          Ускорение агентов: <b>×{fmtMult(Math.round(agents * 10) / 10)}</b>
        </span>
        <span title="Попытка тем вероятнее, чем дальше ваша модель впереди DeepCent">
          Попыток нет при отрыве меньше <b>{THEFT_MIN_LEAD} Эло</b>
        </span>
      </div>
    </section>
  );
}

function Ladder({ s }: { s: GameState }) {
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
    <section className="sec-panel">
      <h3 className="sec-h">Уровни защиты</h3>
      <div className="sec-ladder">
        {SECURITY_LEVELS.map((d) => {
          const on = d.level === paid;
          const chance = theftChance(s, Math.min(5, d.level + (guardActive(s) ? 1 : 0)));
          return (
            <div key={d.level} className={`sec-step${on ? ' on' : ''}`}>
              <div className="sec-step-top">
                <span className="sec-step-name">{d.name}</span>
                {on && <span className="sec-pill">Сейчас</span>}
              </div>
              <div className="sec-step-who">{d.against}</div>
              <ul className="sec-step-lines">
                <li>Удаётся {Math.round(d.success * 100)} % попыток</li>
                <li>
                  Кража в месяц: <b className={riskTone(chance)}>{pctText(chance)}</b>
                </li>
                <li>{d.monthly > 0 ? `${fmtMoney(d.monthly)} в месяц` : 'Без расходов'}</li>
                <li>{d.slowdown > 0 ? `Исследования: -${Math.round(d.slowdown * 100)} %` : 'Исследования без замедления'}</li>
              </ul>
              {!on && (
                <button type="button" className="btn small" onClick={() => setPick(d.level)}>
                  Перейти на {d.name}
                </button>
              )}
            </div>
          );
        })}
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
              {cur.slowdown > 0 ? `-${Math.round(cur.slowdown * 100)} %` : 'без замедления'} →{' '}
              {next.slowdown > 0 ? `-${Math.round(next.slowdown * 100)} %` : 'без замедления'}
            </span>
            <span>Шанс кражи в месяц</span>
            <span>
              {pctText(theftChance(s))} → {pctText(theftChance(s, Math.min(5, next.level + (guardActive(s) ? 1 : 0))))}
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
    <section className="sec-panel">
      <h3 className="sec-h">Попытки кражи</h3>
      {attempts.length === 0 ? (
        <div className="sec-empty">Попыток пока не было.</div>
      ) : (
        <table className="grid sec-log">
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
        <div className="sec-stolen">
          {stolen.map((st) => {
            const def = findRivalDef(st.id);
            const out = s.rivalsReleased.includes(st.id);
            const elo = stolenElo(s, st.id);
            return (
              <div key={st.id} className="sec-stolen-row">
                <b>{def?.gameName ?? st.id}</b>
                <span>
                  на весах «{st.modelName}»:{' '}
                  {out && elo !== null ? `${fmtElo(elo)} Эло, в продаже` : `DeepCent запустит её ${formatDateShort(st.deployDay)}`}
                </span>
              </div>
            );
          })}
          {stolen.length >= STOLEN_MODELS.length && <div className="sec-l">Больше DeepCent за весами не охотится.</div>}
        </div>
      )}
    </section>
  );
}

/** Проверка моделей (доля «Безопасность»): приглушённо, главное - в «Мощностях». */
function Checks({ s, open }: { s: GameState; open: WindowProps['open'] }) {
  const flags = redFlags(s);
  const share = safetyShare(s);
  return (
    <section className="sec-panel sec-muted">
      <h3 className="sec-h">Проверка моделей</h3>
      <div className="sec-checks">
        <span>
          Красные флаги: <b className={flags > 0 ? 'bad' : 'good'}>{fmtNum(flags)}</b>
        </span>
        <span>
          Доля «Безопасность»: <b className={share >= SAFETY_OK ? 'good' : 'bad'}>{Math.round(share * 100)} %</b>
        </span>
        <span>Инцидентов: {fmtNum(s.era?.incidents ?? 0)}</span>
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
      <Hero s={s} />
      <div className="sec-body">
        <Hunters s={s} />
        <Ladder s={s} />
        <Journal s={s} />
        <Checks s={s} open={open} />
      </div>
    </div>
  );
}
