// Линейка времени 2017-2024 во всю ширину: где вы сейчас, что уже вышло у соперников и у вас,
// какие обучения идут и (в форме обучения) когда будет готов новый проект.

import { END_DAY, START_DAY, dayToDate, formatDateShort } from '../sim/time';
import type { GameState } from '../sim/types';
import { timeMarks } from './lens';

export interface Span {
  from: number;
  to: number;
  label: string;
  planned?: boolean;
}

const YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024];

export function Timeline({ s, spans }: { s: GameState; spans: Span[] }) {
  const total = END_DAY - START_DAY;
  const pct = (day: number) => `${(Math.min(Math.max(day, START_DAY), END_DAY) - START_DAY) / total * 100}%`;
  const marks = timeMarks(s);
  const today = dayToDate(s.day);

  return (
    <div className="rd-time" aria-label="Линейка времени">
      <div className="rd-time-years">
        {YEARS.map((y) => (
          <span key={y} className={y === today.year ? 'now' : y < today.year ? 'past' : undefined}>
            {y}
          </span>
        ))}
      </div>
      <div className="rd-time-track">
        <div className="rd-time-past" style={{ width: pct(s.day) }} />
        {YEARS.slice(1).map((y) => (
          <div key={y} className="rd-time-year" style={{ left: `${(y - 2017) * 12.5}%` }} />
        ))}
        {marks.map((m, i) => (
          <div
            key={i}
            className={`rd-time-mark${m.mine ? ' mine' : ''}`}
            style={{ left: pct(m.day) }}
            title={`${m.label}, ${formatDateShort(m.day)}`}
          />
        ))}
        {spans.map((sp, i) => (
          <div
            key={i}
            className={`rd-time-span${sp.planned ? ' planned' : ''}`}
            style={{ left: pct(sp.from), width: `calc(${pct(sp.to)} - ${pct(sp.from)})` }}
            title={sp.label}
          />
        ))}
        <div className="rd-time-now" style={{ left: pct(s.day) }} />
      </div>
    </div>
  );
}
