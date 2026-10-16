// Гонка одной шкалой: все лаборатории на одной оси по Эло (или по баллу теста до «Арены»).
// Расстояние между отметками и есть разрыв: никаких таблиц и карточек. Ваша лаборатория - киноварью,
// прогноз новой модели (в форме обучения) - пустой отметкой.

import { useLayoutEffect, useRef, useState } from 'react';
import type { RaceMetric } from '../sim/leaderboard';
import { fmtValue, type LabMark } from './lens';

const LANE_H = 38;
const CHAR_W = 7.4;

interface Ghost {
  value: number;
  label: string;
}

interface Placed {
  key: string;
  x: number;
  lane: number;
  alignRight: boolean;
  mine: boolean;
  ghost: boolean;
  title: string;
  sub: string;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(900);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function RaceAxis(props: { metric: RaceMetric; labs: LabMark[]; ghost?: Ghost | null; lanes?: number }) {
  const { metric, labs, ghost } = props;
  const maxLanes = props.lanes ?? 3;
  const [ref, width] = useWidth<HTMLDivElement>();

  const values = labs.map((l) => l.value);
  if (ghost) values.push(ghost.value);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (!(hi > lo)) {
    lo -= 10;
    hi += 10;
  }
  const pad = (hi - lo) * 0.06;
  lo -= pad;
  hi += pad;
  const xOf = (v: number) => ((v - lo) / (hi - lo)) * width;

  type Item = Omit<Placed, 'lane' | 'alignRight'>;
  const items: Item[] = labs.map((l) => ({
    key: l.owner,
    x: xOf(l.value),
    mine: l.owner === 'player',
    ghost: false,
    title: l.lab,
    sub: `${l.model} · ${fmtValue(metric, l.value)}`,
  }));
  if (ghost) items.push({ key: 'ghost', x: xOf(ghost.value), mine: true, ghost: true, title: 'Прогноз', sub: `${ghost.label} · ${fmtValue(metric, ghost.value)}` });

  // Подписи раскладываются по дорожкам слева направо: подпись занимает первую дорожку, где не налезает на соседку.
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const ends: number[] = [];
  const placed: Placed[] = [];
  for (const it of sorted) {
    const w = Math.max(it.title.length, it.sub.length) * CHAR_W + 14;
    const alignRight = it.x + w > width;
    const start = alignRight ? it.x - w : it.x;
    const end = alignRight ? it.x : it.x + w;
    let lane = ends.findIndex((e) => e < start);
    if (lane < 0) lane = ends.length;
    if (lane >= maxLanes) lane = maxLanes - 1;
    ends[lane] = Math.max(ends[lane] ?? -Infinity, end);
    placed.push({ ...it, lane, alignRight });
  }
  const usedLanes = Math.min(maxLanes, Math.max(1, ...placed.map((p) => p.lane + 1)));

  // Деления шкалы: 4-6 круглых значений.
  const step = niceStep((hi - lo) / 5);
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);

  return (
    <div className="rd-axis" ref={ref} style={{ height: usedLanes * LANE_H + 34 }}>
      {placed.map((p) => {
        const top = (usedLanes - 1 - p.lane) * LANE_H;
        return (
          <div key={p.key}>
            <div
              className={`rd-axis-stem${p.mine ? ' mine' : ''}${p.ghost ? ' ghost' : ''}`}
              style={{ left: p.x, top: top + 4, height: usedLanes * LANE_H - top - 4 }}
            />
            <div
              className={`rd-axis-label${p.mine ? ' mine' : ''}${p.ghost ? ' ghost' : ''}${p.alignRight ? ' right' : ''}`}
              style={p.alignRight ? { right: width - p.x + 6, top } : { left: p.x + 6, top }}
            >
              <b>{p.title}</b>
              <span>{p.sub}</span>
            </div>
            <div className={`rd-axis-dot${p.mine ? ' mine' : ''}${p.ghost ? ' ghost' : ''}`} style={{ left: p.x, top: usedLanes * LANE_H - 5 }} />
          </div>
        );
      })}
      <div className="rd-axis-line" style={{ top: usedLanes * LANE_H }} />
      {ticks.map((v) => (
        <div key={v} className="rd-axis-tick" style={{ left: xOf(v), top: usedLanes * LANE_H }}>
          <span>{fmtValue(metric, v)}</span>
        </div>
      ))}
    </div>
  );
}

function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
