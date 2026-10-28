// Окно «Безопасность» (эпоха 2025-2027): защита весов модели от кражи. Главное - уровень крупно и кто на него
// нападает; ниже таблица уровней SL2-SL5 с выбранным, затем журнал попыток кражи. Смена уровня - через подтверждение.

import { useState } from 'react';
import type { WindowProps } from '.';
import { eraStarted } from '../../sim/era';
import { theftChance, theftQuietReason, theftSuccessChance } from '../../sim/security';
import { guardActive, paidLevel, securityDef, securityLevel, SECURITY_LEVELS, SL_MAX } from '../../sim/securityLevels';
import type { SecurityLevelDef } from '../../sim/securityLevels';
import { formatDateShort } from '../../sim/time';
import { ConfirmDialog, GuardButton, Tabs } from '../components/common';
import { fmtMoney } from '../format';
import { actions, store } from '../store';
import './SecurityWindow.css';

/** Шанс в процентах для строки: «0,8 %», «12 %», «меньше 0,1 %». */
function pctText(p: number): string {
  const v = p * 100;
  if (v <= 0) return '0 %';
  if (v < 0.1) return 'меньше 0,1 %';
  return `${String(Math.round(v * 10) / 10).replace('.', ',')} %`;
}

const slowText = (slowdown: number): string => (slowdown > 0 ? `на ${Math.round(slowdown * 100)} %` : 'нет');
const monthlyText = (monthly: number): string => (monthly > 0 ? fmtMoney(monthly) : 'нет');

/** Диалог смены уровня: по умолчанию - следующий уровень вверх (SL3 от SL2), остальные - вкладками. */
function LevelDialog({ s, onClose }: { s: WindowProps['s']; onClose: () => void }) {
  const paid = paidLevel(s);
  const options = SECURITY_LEVELS.filter((d) => d.level !== paid);
  const [pick, setPick] = useState<number>(paid < SL_MAX ? paid + 1 : paid - 1);
  const next: SecurityLevelDef = securityDef(pick);
  const cur: SecurityLevelDef = securityDef(paid);
  return (
    <ConfirmDialog
      title="Смена уровня защиты"
      confirmLabel="Сменить"
      onClose={onClose}
      onConfirm={() => {
        const r = store.dispatch(actions.setSecurityLevel, pick);
        if (r.ok) onClose();
        return r;
      }}
    >
      <Tabs
        tabs={options.map((d) => ({ id: String(d.level), label: d.name }))}
        value={String(pick)}
        onChange={(id) => setPick(Number(id))}
      />
      <div className="kv sec-kv">
        <span>Уровень</span>
        <span>
          {next.name}, {next.against}
        </span>
        <span>Расходы в месяц</span>
        <span>
          {monthlyText(next.monthly)}
          {cur.monthly !== next.monthly ? ` (было ${monthlyText(cur.monthly)})` : ''}
        </span>
        <span>Исследования медленнее</span>
        <span>
          {slowText(next.slowdown)}
          {cur.slowdown !== next.slowdown ? ` (было ${slowText(cur.slowdown)})` : ''}
        </span>
      </div>
    </ConfirmDialog>
  );
}

function Levels({ s }: { s: WindowProps['s'] }) {
  const paid = paidLevel(s);
  return (
    <div className="sec-table-wrap">
      <table className="grid sec-table">
        <thead>
          <tr>
            <th>Уровень</th>
            <th>От кого защищает</th>
            <th className="num">Успешных краж</th>
            <th className="num">В месяц</th>
            <th className="num">Исследования медленнее</th>
          </tr>
        </thead>
        <tbody>
          {SECURITY_LEVELS.map((d) => (
            <tr key={d.level} className={d.level === paid ? 'on' : undefined}>
              <td>
                <b>{d.name}</b>
              </td>
              <td>{d.against}</td>
              <td className="num">{Math.round(d.success * 100)} %</td>
              <td className="num">{monthlyText(d.monthly)}</td>
              <td className="num">{slowText(d.slowdown)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Attempts({ s }: { s: WindowProps['s'] }) {
  const list = [...(s.era?.attempts ?? [])].reverse().slice(0, 12);
  if (list.length === 0) return <div className="sec-empty">Попыток кражи пока не было.</div>;
  return (
    <div className="sec-table-wrap">
      <table className="grid sec-table">
        <thead>
          <tr>
            <th>Дата</th>
            <th>Модель</th>
            <th>Итог</th>
          </tr>
        </thead>
        <tbody>
          {list.map((a, i) => (
            <tr key={`${a.day}-${i}`}>
              <td>{formatDateShort(a.day)}</td>
              <td>{a.modelName}</td>
              <td className={a.stolen ? 'bad' : 'good'}>{a.stolen ? 'Украдена' : 'Отражена'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function SecurityWindow({ s }: WindowProps) {
  const [picking, setPicking] = useState(false);
  if (!eraStarted(s)) return <div className="sec-closed">Раздел откроется позже.</div>;
  const paid = securityDef(paidLevel(s));
  const guard = guardActive(s);
  const chance = theftChance(s);
  const quiet = theftQuietReason(s);
  // Кнопка «Сменить уровень» нажимается всегда; после конца партии - красная причина.
  const reason = s.outcome ? 'Партия окончена.' : null;
  return (
    <div className="sec">
      <header className="sec-head">
        <div className="sec-main-block">
          <div className="sec-level">{paid.name}</div>
          <div className="sec-against">{paid.against}</div>
          <div className="sec-line">
            Шанс кражи весов в этом месяце: {pctText(chance)}
            {quiet ? `. ${quiet}` : `, удаётся ${pctText(theftSuccessChance(s))} попыток`}
          </div>
          {guard && (
            <div className="sec-line">
              Государство держит защиту на уровень выше ({securityDef(securityLevel(s)).name}) до {formatDateShort(s.era?.guardUntil ?? s.day)}
            </div>
          )}
        </div>
        <GuardButton reason={reason} onClick={() => setPicking(true)}>
          Сменить уровень
        </GuardButton>
      </header>

      <h3 className="sec-h">Уровни защиты</h3>
      <Levels s={s} />

      <h3 className="sec-h">Попытки кражи</h3>
      <Attempts s={s} />

      {picking && <LevelDialog s={s} onClose={() => setPicking(false)} />}
    </div>
  );
}
