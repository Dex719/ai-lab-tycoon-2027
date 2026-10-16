// Игровой экран концепта «Ведомость». Сверху шапка (лаборатория, дата и ход времени, место в гонке, деньги),
// под ней линейка 2017-2024, слева оглавление разделов с живыми пометками, справа открытый раздел.
// Окон нет: в каждый момент открыт один раздел, как страница журнала.

import { useEffect, useState } from 'react';
import { pool, totalH100e } from '../sim/compute';
import { openChoices, unreadCount } from '../sim/events';
import { goalOfferOpen, unseenReview } from '../sim/goals';
import { researchDaysLeft, rpPerDay } from '../sim/research';
import { blockedByChoice } from '../sim/tick';
import { END_DAY, formatDate } from '../sim/time';
import type { GameState, Speed } from '../sim/types';
import { fmtH100e, fmtMoney } from '../ui/format';
import { runwayMonths, monthlyRate } from '../ui/runway';
import { store, useSpeed } from '../ui/store';
import { Blockers } from './Blockers';
import { metricTitle, ordinal, raceView, runEta } from './lens';
import { NewModel } from './NewModel';
import { Stub } from './Stub';
import { Summary } from './Summary';
import { Timeline, type Span } from './Timeline';

export type SectionId = 'summary' | 'train' | 'models' | 'compute' | 'research' | 'market' | 'contracts' | 'investors' | 'team' | 'mail';

/** Пометка справа от раздела в оглавлении: одна строка о главном. */
function navNote(s: GameState, id: SectionId): { text: string; hot?: boolean } | null {
  switch (id) {
    case 'summary':
      return null;
    case 'train':
      return s.trainings.length > 0 ? { text: `идёт ${s.trainings.length} из 2` } : { text: 'свободно', hot: true };
    case 'models': {
      const sale = s.models.filter((m) => m.onApi || m.onSubs).length;
      const fresh = s.models.filter((m) => m.releasedDay === null).length;
      return fresh > 0 ? { text: `${fresh} ждёт выпуска`, hot: true } : { text: `${sale} в продаже` };
    }
    case 'compute':
      return totalH100e(s) > 0 ? { text: `${fmtH100e(totalH100e(s))} H100e` } : { text: 'карт нет', hot: true };
    case 'research': {
      const cur = s.research.current;
      if (!cur) return { text: 'стоит', hot: true };
      const d = researchDaysLeft(s, cur, rpPerDay(s));
      return { text: Number.isFinite(d) ? `${d} дн.` : 'стоит' };
    }
    case 'market':
      return { text: `доля ${Math.round((s.market.labShares.player ?? 0) * 100)} %` };
    case 'contracts':
      return s.contracts.length > 0 ? { text: `${s.contracts.length} в работе` } : null;
    case 'investors':
      return { text: `ваша доля ${Math.round(s.founderShare * 100)} %` };
    case 'team':
      return s.staff ? { text: `${s.staff.people.length} чел.` } : null;
    case 'mail': {
      const open = openChoices(s).length;
      const unread = unreadCount(s);
      return open > 0 ? { text: `ждут ответа: ${open}`, hot: true } : unread > 0 ? { text: `непрочитанных: ${unread}` } : null;
    }
  }
}

const SECTIONS: [SectionId, string][] = [
  ['summary', 'Сводка'],
  ['train', 'Новая модель'],
  ['models', 'Модели'],
  ['compute', 'Мощности'],
  ['research', 'Исследования'],
  ['market', 'Рынок'],
  ['contracts', 'Контракты'],
  ['investors', 'Инвесторы'],
  ['team', 'Команда'],
  ['mail', 'Почта'],
];

const SPEEDS: [Speed, string][] = [
  [0, 'Пауза'],
  [1, '×1'],
  [2, '×2'],
  [4, '×4'],
];

export function Play({ s }: { s: GameState }) {
  const speed = useSpeed();
  const [section, setSection] = useState<SectionId>('summary');
  const [planned, setPlanned] = useState<Span | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        store.togglePause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const blocked = blockedByChoice(s) || !!unseenReview(s) || goalOfferOpen(s);
  const race = raceView(s);
  const st = race?.standing ?? null;
  const rate = monthlyRate(s);
  const runway = runwayMonths(s);
  const daysLeft = END_DAY - s.day;

  const spans: Span[] = s.trainings.map((t) => {
    const eta = runEta(s, t);
    return { from: t.startedDay, to: eta !== null ? s.day + eta : END_DAY, label: `Обучение «${t.plan.name}»` };
  });
  if (section === 'train' && planned) spans.push(planned);

  function go(id: SectionId) {
    setSection(id);
    if (id !== 'train') setPlanned(null);
  }

  return (
    <div className="rd rd-play">
      <header className="rd-head">
        <div className="rd-head-lab">
          <div className="rd-head-name">{s.labName}</div>
          <div className="rd-head-sub">
            Репутация {Math.round(s.reputation)} · шумиха {Math.round(s.hype.player ?? 0)}
          </div>
        </div>

        <div className="rd-head-time">
          <div className="rd-head-date">{formatDate(s.day)}</div>
          <div className="rd-speed" role="group" aria-label="Ход времени">
            {SPEEDS.map(([v, label]) => (
              <button
                key={v}
                type="button"
                className={`rd-speed-b${speed === v ? ' on' : ''}`}
                disabled={blocked && v !== 0}
                onClick={() => (v === 0 ? store.setSpeed(0) : !blocked && store.setSpeed(v))}
              >
                {label}
              </button>
            ))}
            <span className="rd-head-left">{daysLeft <= 92 ? `до финала ${daysLeft} дн.` : `до финала ${Math.ceil(daysLeft / 365)} г.`}</span>
          </div>
        </div>

        <div className="rd-head-race">
          {st ? (
            <>
              <div className="rd-head-big">
                <span className={st.rank === 1 ? 'mine' : undefined}>{ordinal(st.rank)}</span>
                <small> из {st.total}</small>
              </div>
              <div className="rd-head-sub">место {metricTitle(st.metric)}</div>
            </>
          ) : (
            <>
              <div className="rd-head-big muted">{race && race.labs.length > 0 && race.labs.every((l) => l.owner === 'player') ? 'один в гонке' : 'вне гонки'}</div>
              <div className="rd-head-sub">
                {!race ? 'гонка ещё не началась' : race.labs.some((l) => l.owner !== 'player') ? 'нет модели в зачёте' : 'соперники ещё не выпустили модели'}
              </div>
            </>
          )}
        </div>

        <div className="rd-head-cash">
          <div className={`rd-head-big${s.cash < 0 ? ' bad' : ''}`}>{fmtMoney(s.cash)}</div>
          <div className="rd-head-sub">
            {rate >= 0 ? `+${fmtMoney(rate)} в месяц` : `${fmtMoney(rate)} в месяц`}
            {runway !== null && <span className={runway < 3 ? 'bad' : undefined}> · хватит на {Math.max(0, Math.floor(runway))} мес.</span>}
          </div>
        </div>
      </header>

      <Timeline s={s} spans={spans} />

      {store.pauseReason && speed === 0 && !blocked && (
        <div className="rd-pause">
          <span>Пауза: {store.pauseReason}</span>
          <button type="button" className="rd-link" onClick={() => store.togglePause()}>
            Продолжить
          </button>
        </div>
      )}

      <div className="rd-body">
        <nav className="rd-nav" aria-label="Разделы">
          <ol>
            {SECTIONS.map(([id, label], i) => {
              const note = navNote(s, id);
              return (
                <li key={id}>
                  <button type="button" className={`rd-nav-b${section === id ? ' on' : ''}`} onClick={() => go(id)}>
                    <span className="rd-nav-n">{String(i + 1).padStart(2, '0')}</span>
                    <span className="rd-nav-l">{label}</span>
                    {note && <span className={`rd-nav-note${note.hot ? ' hot' : ''}`}>{note.text}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="rd-nav-foot">
            <span>Мощность</span>
            <b>{fmtH100e(totalH100e(s))} H100e</b>
            <span>на обучение {fmtH100e(pool(s, 'training'))}</span>
            <button type="button" className="rd-link" onClick={() => store.quit()}>
              Выйти в титул
            </button>
          </div>
        </nav>

        <main className="rd-main">
          {notice && section === 'summary' && (
            <div className="rd-notice">
              <span>{notice}</span>
              <button type="button" className="rd-link" onClick={() => setNotice(null)}>
                Скрыть
              </button>
            </div>
          )}
          {blocked ? (
            <Blockers s={s} />
          ) : section === 'summary' ? (
            <Summary s={s} race={race} go={go} />
          ) : section === 'train' ? (
            <NewModel
              s={s}
              race={race}
              onPlan={setPlanned}
              onStarted={(text) => {
                setNotice(text);
                setPlanned(null);
                setSection('summary');
              }}
              go={go}
            />
          ) : (
            <Stub id={section} title={SECTIONS.find(([id]) => id === section)![1]} />
          )}
        </main>
      </div>
    </div>
  );
}
