// Раздел «Новая модель» - техзадание на обучение. Слева пункты задания (размер, чему учить, контекст, дообучение),
// справа расчёт: прогноз места на той же шкале гонки, что в сводке, срок на линейке времени и стоимость.
// Запуск в два шага: «Утвердить» показывает итог, «Начать обучение» вызывает actions.startTraining.

import { useEffect, useState } from 'react';
import { benchDef, introducedBenchmarks } from '../sim/benchmarks';
import { pool, rentPerDay } from '../sim/compute';
import {
  BENCH_SHARE_MAX,
  CHIN_OPT_RATIO,
  CONTEXT_LEVELS,
  MAX_BENCH_TARGETS,
  MAX_TRAININGS,
  RLHF_FLOP_EXTRA,
  TOKENS_B_MIN,
} from '../sim/constants';
import { bestElo } from '../sim/leaderboard';
import { CONTEXT_MAX_LEVEL, contextLabel, maxContext } from '../sim/research';
import { END_DAY, formatDate, formatDateShort } from '../sim/time';
import {
  contextFlopMult,
  estimate,
  labelersCost,
  maxTokensB,
  tierAvailable,
  tierOf,
  tierPreset,
  tierRange,
  trainingPoolPerRun,
} from '../sim/training';
import { DOMAINS, TIER_IDS, TIER_NAMES } from '../sim/types';
import type { BenchmarkId, DomainId, GameState, Tier, TrainingPlan } from '../sim/types';
import { fmtH100e, fmtMoney, fmtParams, fmtTokens } from '../ui/format';
import { actions, store } from '../ui/store';
import { fmtValue, ordinal, type RaceView } from './lens';
import type { SectionId } from './Play';
import { RaceAxis } from './RaceAxis';
import type { Span } from './Timeline';

const DOMAIN_RU: Record<DomainId, string> = { language: 'Язык', code: 'Код', reasoning: 'Рассуждения' };
const DOMAIN_WHAT: Record<DomainId, string> = {
  language: 'статьи, книги, сайты, диалоги',
  code: 'программы и задачи по программированию',
  reasoning: 'задачи с решениями по математике и науке',
};
const POS_MAX = 1000;
const DAYS_IN_MONTH = 30.4;

interface Draft {
  tier: Tier;
  paramsB: number;
  mix: Record<DomainId, number>;
  share: number;
  targets: BenchmarkId[];
  rlhf: boolean;
  context: number | null;
  name: string | null;
}

// ---------- Расчёты формы (те же правила, что в окне «Новая модель» основной игры) ----------

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function roundSig(x: number, digits = 3): number {
  if (!(x > 0) || !Number.isFinite(x)) return x;
  const p = 10 ** (digits - 1 - Math.floor(Math.log10(x)));
  return Number((Math.round(x * p) / p).toPrecision(12));
}

function tierSpan(day: number, tier: Tier): [number, number] {
  const [lo, hi] = tierRange(day, tier);
  const a = tierOf(lo, day) === tier ? lo : lo * (1 + 1e-9);
  const b = tierOf(hi, day) === tier ? hi : hi * (1 - 1e-9);
  return [a, Math.max(a, b)];
}

function pickTier(s: GameState, want: Tier): Tier {
  return tierAvailable(s.day, want) ? want : (TIER_IDS.find((t) => tierAvailable(s.day, t)) ?? want);
}

function presetParams(s: GameState, tier: Tier): number {
  const [a, b] = tierSpan(s.day, tier);
  return clamp(tierPreset(s, tier).paramsB, a, b);
}

function autoTokens(s: GameState, paramsB: number): number {
  return clamp(roundSig(paramsB * CHIN_OPT_RATIO), TOKENS_B_MIN, maxTokensB(s));
}

const toPos = (v: number, min: number, max: number) =>
  max > min && v > 0 ? Math.round(((Math.log(clamp(v, min, max)) - Math.log(min)) / (Math.log(max) - Math.log(min))) * POS_MAX) : 0;
const fromPos = (p: number, min: number, max: number) =>
  clamp(roundSig(Math.exp(Math.log(min) + (p / POS_MAX) * (Math.log(max) - Math.log(min)))), min, max);

function rescaleMix(mix: Record<DomainId, number>, id: DomainId, v: number): Record<DomainId, number> {
  const value = clamp(Math.round(v), 0, 100);
  const others = DOMAINS.filter((d) => d !== id);
  const rest = 100 - value;
  const sumOthers = others.reduce((a, d) => a + mix[d], 0);
  const out = { ...mix, [id]: value };
  const first = sumOthers > 0 ? Math.round((rest * mix[others[0]]) / sumOthers) : Math.floor(rest / 2);
  out[others[0]] = first;
  out[others[1]] = rest - first;
  return out;
}

function initialDraft(s: GameState): Draft {
  const prev = s.trainings.at(-1)?.plan ?? s.models.at(-1)?.plan;
  const tier = pickTier(s, prev?.tier ?? 'mid');
  const rlhfDone = s.research.done.includes('rlhf');
  return {
    tier,
    paramsB: presetParams(s, tier),
    mix: prev
      ? { language: Math.round(prev.mix.language * 100), code: Math.round(prev.mix.code * 100), reasoning: 100 - Math.round(prev.mix.language * 100) - Math.round(prev.mix.code * 100) }
      : { language: 50, code: 25, reasoning: 25 },
    share: 0,
    targets: [],
    rlhf: rlhfDone,
    context: null,
    name: null,
  };
}

// ---------- Раздел ----------

interface Props {
  s: GameState;
  race: RaceView | null;
  onPlan: (span: Span | null) => void;
  onStarted: (text: string) => void;
  go: (id: SectionId) => void;
}

export function NewModel({ s, race, onPlan, onStarted, go }: Props) {
  const [d, setD] = useState<Draft>(() => initialDraft(s));
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const patch = (p: Partial<Draft>) => {
    setConfirm(false);
    setD((x) => ({ ...x, ...p }));
  };

  const tier = pickTier(s, d.tier);
  const [sizeMin, sizeMax] = tierSpan(s.day, tier);
  const paramsB = clamp(d.paramsB, sizeMin, sizeMax);
  const tokens = autoTokens(s, paramsB);
  const rlhfDone = s.research.done.includes('rlhf');
  const ctxMax = maxContext(s);
  const benches = introducedBenchmarks(s);
  const slotsFull = s.trainings.length >= MAX_TRAININGS;
  const name = d.name ?? `Модель ${s.nextModelNum + s.trainings.length}`;

  const plan: TrainingPlan = {
    name,
    paramsB,
    tokensB: tokens,
    mix: { language: d.mix.language / 100, code: d.mix.code / 100, reasoning: d.mix.reasoning / 100 },
    benchShare: d.share / 100,
    benchTargets: d.share > 0 ? d.targets : [],
    rlhf: d.rlhf && rlhfDone,
    context: d.context !== null && d.context <= ctxMax ? d.context : ctxMax,
    tier,
  };

  let est: ReturnType<typeof estimate> | null = null;
  try {
    est = estimate(s, plan);
  } catch {
    est = null;
  }

  const days = est?.days ?? null;
  const rentDay = (rentPerDay(s) * s.compute.alloc.training) / (s.trainings.length + 1);
  const rent = days !== null ? days * rentDay : null;
  const cost = rent !== null && est ? rent + est.labelers : null;
  const power = trainingPoolPerRun(s, 1);
  const noCompute = pool(s, 'training') <= 0;
  const rlhfNoCompute = plan.rlhf && noCompute;
  const reason = slotsFull
    ? 'Идут два обучения: новое можно начать, когда закончится одно из них.'
    : est === null
      ? 'Оценка проекта недоступна.'
      : (est.error ?? (rlhfNoCompute ? 'Выделите мощность на обучение: разметчикам платят при старте.' : null));
  const canStart = reason === null;
  const late = days !== null && s.day + days > END_DAY;

  // Прогноз в гонке: значение по показателю гонки, место и кого модель обгонит.
  const fc = est?.forecast ?? null;
  const st = race?.standing ?? null;
  const metric = race?.metric ?? null;
  const ghostValue = fc && metric ? (metric.kind === 'arena' ? fc.elo : (fc.scores[metric.bid] ?? null)) : null;
  const rivals = race ? race.labs.filter((l) => l.owner !== 'player') : [];
  // Ваша лучшая модель в продаже тоже стоит на шкале: если она сильнее, новая встанет ниже неё.
  const place = ghostValue !== null ? 1 + rivals.filter((r) => r.value > ghostValue).length + (st && st.value > ghostValue ? 1 : 0) : null;
  const passes = ghostValue !== null && st ? rivals.filter((r) => r.value > st.value && r.value < ghostValue) : [];
  const myBest = bestElo(s, 'player');
  const delta = fc && myBest > 0 ? Math.round(fc.elo - myBest) : null;

  // Срок нового проекта - пунктиром на линейке времени.
  const planFrom = s.day;
  const planTo = days !== null ? s.day + days : null;
  useEffect(() => {
    onPlan(planTo !== null ? { from: planFrom, to: planTo, label: `План: «${name}»`, planned: true } : null);
  }, [planFrom, planTo, name, onPlan]);

  function start() {
    const r = store.dispatch(actions.startTraining, plan);
    if (!r.ok) {
      setErr(r.error);
      setConfirm(false);
      return;
    }
    onStarted(
      days !== null
        ? `Обучение «${plan.name}» началось. Готово около ${formatDate(s.day + days)}, стоимость около ${fmtMoney(cost ?? 0)}.`
        : `Обучение «${plan.name}» началось и ждёт мощности в доле «Обучение».`,
    );
  }

  const shownCtx = CONTEXT_LEVELS.slice(0, Math.min(CONTEXT_MAX_LEVEL, s.research.contextLevel + 1) + 1);
  const rlhfCost = labelersCost({ ...plan, rlhf: true });

  return (
    <div className="rd-page rd-tz">
      <div className="rd-tz-form">
        <div className="rd-tz-head">
          <h1 className="rd-title-h">Техзадание на обучение</h1>
          <p className="rd-lead">
            Заполните четыре пункта. Справа сразу видно, где модель окажется в гонке, когда будет готова и сколько это стоит.
          </p>
        </div>

        <fieldset className="rd-fs" disabled={slotsFull}>
          <section className="rd-clause">
            <h2 className="rd-h">
              <span className="rd-h-n">1</span>Размер
            </h2>
            <div className="rd-options" role="radiogroup" aria-label="Уровень модели">
              {TIER_IDS.map((t) => {
                const avail = tierAvailable(s.day, t);
                const [, hi] = tierSpan(s.day, t);
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={tier === t}
                    disabled={!avail}
                    className={`rd-option${tier === t ? ' on' : ''}`}
                    onClick={() => t !== tier && patch({ tier: t, paramsB: presetParams(s, t) })}
                  >
                    <b>{TIER_NAMES[t]}</b>
                    <span>{avail ? `до ${fmtParams(hi)} параметров` : 'откроется позже'}</span>
                  </button>
                );
              })}
            </div>
            <label className="rd-slider">
              <span className="rd-slider-top">
                <span>Параметры</span>
                <b className="num">{fmtParams(paramsB)}</b>
              </span>
              <input
                type="range"
                min={0}
                max={POS_MAX}
                value={toPos(paramsB, sizeMin, sizeMax)}
                onChange={(e) => patch({ paramsB: fromPos(Number(e.target.value), sizeMin, sizeMax) })}
              />
              <span className="rd-slider-ends">
                <span>{fmtParams(sizeMin)}</span>
                <span>{fmtParams(sizeMax)}</span>
              </span>
            </label>
            <p className="rd-note">
              Данные подобраны под размер: {fmtTokens(tokens)} токенов.
              {tokens < paramsB * CHIN_OPT_RATIO * 0.95 && ' Данных в этом году мало, модель недоучится.'}
            </p>
          </section>

          <section className="rd-clause">
            <h2 className="rd-h">
              <span className="rd-h-n">2</span>Чему учить
            </h2>
            <div className="rd-mixbar" aria-hidden="true">
              {DOMAINS.map((k) => (
                <div key={k} className={`rd-mix-${k}`} style={{ width: `${d.mix[k]}%` }}>
                  {d.mix[k] >= 12 && <span>{DOMAIN_RU[k]}</span>}
                </div>
              ))}
            </div>
            {DOMAINS.map((k) => (
              <label key={k} className="rd-mixrow">
                <span className="rd-mixrow-name">
                  <i className={`rd-mix-${k}`} />
                  {DOMAIN_RU[k]}
                  <small>{DOMAIN_WHAT[k]}</small>
                </span>
                <input type="range" min={0} max={100} value={d.mix[k]} onChange={(e) => patch({ mix: rescaleMix(d.mix, k, Number(e.target.value)) })} />
                <b className="num">{d.mix[k]} %</b>
              </label>
            ))}
          </section>

          <section className="rd-clause">
            <h2 className="rd-h">
              <span className="rd-h-n">3</span>Контекст
            </h2>
            <div className="rd-options rd-options-row" role="radiogroup" aria-label="Длина контекста">
              {shownCtx.map(([t], i) => {
                const locked = i > s.research.contextLevel;
                const extra = Math.round((contextFlopMult(t) - 1) * 100);
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={plan.context === t}
                    disabled={locked}
                    className={`rd-option${plan.context === t ? ' on' : ''}`}
                    onClick={() => patch({ context: t })}
                  >
                    <b>{contextLabel(t)}</b>
                    <span>{locked ? 'нужно исследование' : extra > 0 ? `обучение дольше на ${extra} %` : 'без надбавки'}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rd-clause">
            <h2 className="rd-h">
              <span className="rd-h-n">4</span>Дообучение
            </h2>
            <label className={`rd-tick${rlhfDone ? '' : ' off'}`}>
              <input type="checkbox" checked={plan.rlhf} disabled={!rlhfDone} onChange={(e) => patch({ rlhf: e.target.checked })} />
              <span className="rd-check" aria-hidden="true">
                {plan.rlhf ? '×' : ''}
              </span>
              <span>
                <b>Отзывы людей (RLHF)</b>
                <small>
                  {rlhfDone
                    ? `Эло выше. Разметчики ${fmtMoney(rlhfCost)} при старте, обучение дольше на ${Math.round(RLHF_FLOP_EXTRA * 100)} %.`
                    : 'Нужно исследование RLHF.'}
                </small>
              </span>
            </label>
            <label className="rd-slider rd-slider-risk">
              <span className="rd-slider-top">
                <span>Подгонка под тесты</span>
                <b className="num">{d.share} %</b>
              </span>
              <input type="range" min={0} max={Math.round(BENCH_SHARE_MAX * 100)} value={d.share} onChange={(e) => patch({ share: Number(e.target.value) })} />
              <span className="rd-note">Баллы на выбранных тестах выше, настоящее качество и Эло ниже. Подгонку могут раскрыть.</span>
            </label>
            {d.share > 0 && (
              <div className="rd-tags">
                {benches.map((b) => {
                  const on = d.targets.includes(b);
                  const full = !on && d.targets.length >= MAX_BENCH_TARGETS;
                  return (
                    <button
                      key={b}
                      type="button"
                      className={`rd-tag${on ? ' on' : ''}`}
                      disabled={full}
                      onClick={() => patch({ targets: on ? d.targets.filter((x) => x !== b) : [...d.targets, b] })}
                    >
                      {benchDef(b).name}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </fieldset>
      </div>

      <aside className="rd-tz-calc">
        <h2 className="rd-h">
          <span className="rd-h-n">=</span>Расчёт
        </h2>

        <div className="rd-calc-elo">
          {fc ? (
            <>
              <div className="rd-calc-big">{Math.round(fc.elo)}</div>
              <div className="rd-calc-unit">
                Эло по прогнозу
                {delta !== null && (
                  <span className={delta >= 0 ? 'good' : 'bad'}>
                    {' '}
                    {delta >= 0 ? '+' : '−'}
                    {Math.abs(delta)} к вашей лучшей
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="rd-calc-big muted">{est?.roughElo ? `≈ ${Math.round(est.roughElo / 10) * 10}` : '?'}</div>
              <div className="rd-calc-unit">
                Грубая оценка. Точный прогноз и место откроет исследование «Законы масштабирования».{' '}
                <button type="button" className="rd-link" onClick={() => go('research')}>
                  К исследованиям
                </button>
              </div>
            </>
          )}
        </div>

        {race && metric && ghostValue !== null && (
          <div className="rd-calc-race">
            <p>
              {place !== null && (
                <>
                  Встанет на <b className={place === 1 ? 'mine' : undefined}>{ordinal(place)} место</b>
                  {metric.kind === 'bench' ? ` по ${metric.name}` : ''}
                </>
              )}
              {passes.length > 0 ? `, обгонит ${passes.map((p) => p.lab).join(', ')}.` : '.'}
            </p>
            <RaceAxis metric={metric} labs={race.labs} ghost={{ value: ghostValue, label: name }} lanes={4} />
          </div>
        )}

        <table className="rd-ledger">
          <tbody>
            <tr>
              <td>Срок</td>
              <td className={`num${late ? ' bad' : ''}`}>{days !== null ? `${days} дн., до ${formatDateShort(s.day + days)}` : 'нет мощности'}</td>
            </tr>
            <tr>
              <td>Мощность на проект</td>
              <td className="num">{fmtH100e(power)} H100e</td>
            </tr>
            <tr>
              <td>Аренда в месяц</td>
              <td className="num">{fmtMoney(rentDay * DAYS_IN_MONTH)}</td>
            </tr>
            {est && est.labelers > 0 && (
              <tr>
                <td>Разметчики при старте</td>
                <td className="num">{fmtMoney(est.labelers)}</td>
              </tr>
            )}
            <tr className="rd-ledger-total">
              <td>Всего</td>
              <td className={`num${cost !== null && cost > s.cash ? ' bad' : ''}`}>{cost !== null ? fmtMoney(cost) : '-'}</td>
            </tr>
            <tr>
              <td className="muted">На счёте</td>
              <td className="num muted">{fmtMoney(s.cash)}</td>
            </tr>
          </tbody>
        </table>
        {late && <p className="rd-note bad">Модель будет готова позже 31 декабря 2024 года.</p>}
        {s.trainings.length === 1 && !slotsFull && (
          <p className="rd-note">Доля «Обучение» разделится с «{s.trainings[0].plan.name}»: оно закончится позже.</p>
        )}

        {!confirm ? (
          <div className="rd-sign">
            <label className="rd-field">
              <span className="rd-field-l">Название модели</span>
              <input className="rd-input" value={name} maxLength={40} onChange={(e) => patch({ name: e.target.value })} />
            </label>
            <button type="button" className="rd-btn rd-btn-ink rd-btn-wide" disabled={!canStart} onClick={() => setConfirm(true)}>
              Утвердить техзадание
            </button>
            {reason && <p className="rd-err">{reason}</p>}
            {noCompute && !slotsFull && (
              <button type="button" className="rd-link" onClick={() => go('compute')}>
                Выделить мощность в разделе «Мощности»
              </button>
            )}
            {err && <p className="rd-err">{err}</p>}
          </div>
        ) : (
          <div className="rd-sign rd-sign-confirm">
            <p className="rd-sign-text">
              «{name}»: {TIER_NAMES[tier].toLowerCase()}, {fmtParams(paramsB)} параметров, {fmtTokens(tokens)} токенов,
              {plan.rlhf ? ' с RLHF' : ' без RLHF'}
              {plan.benchShare > 0 ? `, подгонка ${d.share} %` : ''}. Спишется около {cost !== null ? fmtMoney(cost) : '-'} за весь срок.
            </p>
            <div className="rd-sign-actions">
              <button type="button" className="rd-btn rd-btn-ink" onClick={start}>
                Начать обучение
              </button>
              <button type="button" className="rd-btn" onClick={() => setConfirm(false)}>
                Изменить
              </button>
            </div>
          </div>
        )}
        {st && <p className="rd-note muted">Ваша лучшая сейчас: «{st.modelName}», {fmtValue(st.metric, st.value)}.</p>}
      </aside>
    </div>
  );
}
