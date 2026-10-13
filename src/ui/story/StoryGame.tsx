// Режим «История», глава 1 «Спальня»: верхняя панель, комната в 3D как фон рабочего стола, иконки и окна поверх,
// справа - цели главы и состояние комнаты, снизу - панель задач. Сцены с персонажами - поверх всего.

import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { RIG_STAGE_DEFS } from '../../data/story/hardware';
import { CARDS_GOAL, CHAPTER1_GOALS, EARN_GOAL } from '../../data/story/scenes';
import { cardModel, cardsBusy, effectiveTflops, loadWatts, powerLevel, powerLimit, roomTemp } from '../../sim/story/rig';
import { usd } from '../../sim/story/state';
import { storyBlocked } from '../../sim/story/tick';
import type { StoryState } from '../../sim/story/types';
import type { Speed } from '../../sim/types';
import { daysWord, ruPlural } from '../../sim/text';
import { formatDateShort } from '../../sim/time';
import { Dialog, ErrorText, ProgressBar } from '../components/common';
import { IconAlert, IconBank, IconCalendar, IconCompute, IconContracts, IconFast, IconFaster, IconLogo, IconPause, IconPlay } from '../icons';
import { getSettings, setSettings } from '../settings';
import { useViewport } from '../viewport';
import { clampPos, deskAreaOf, Window, type WinGeom } from '../Window';
import type { RoomView } from './scene3d/Bedroom';
import { SceneDialog } from './SceneDialog';
import { IconFlea, IconShop } from './storyIcons';
import { formatSavedAt } from '../saves';
import { listStorySlots, STORY_MANUAL_SLOTS, type StorySlotId } from './storySaves';
import { storyActions, storyStore, useStorySpeed } from './storyStore';
import { FleaWindow, JobsWindow, RigWindow, ShopWindow, type StoryWindowId } from './StoryWindows';
import './story.css';

// three.js грузится отдельным файлом и только в режиме «История».
const Bedroom = lazy(() => import('./scene3d/Bedroom'));

interface WinDef {
  id: StoryWindowId;
  title: string;
  icon: ComponentType<{ size?: number }>;
  w: number;
  h: number;
  Component: ComponentType<{ s: StoryState }>;
  /** Иконка появляется, когда открыт раздел (флаг сцены). */
  flag?: string;
}

const WINS: WinDef[] = [
  { id: 'jobs', title: 'Заказы', icon: IconContracts, w: 860, h: 540, Component: JobsWindow, flag: 'jobsOpen' },
  { id: 'shop', title: 'Магазин', icon: IconShop, w: 760, h: 560, Component: ShopWindow },
  { id: 'flea', title: 'Барахолка', icon: IconFlea, w: 880, h: 600, Component: FleaWindow, flag: 'fleaOpen' },
  { id: 'rig', title: 'Железо', icon: IconCompute, w: 800, h: 540, Component: RigWindow },
];

interface OpenWin extends WinGeom {
  id: StoryWindowId;
  min: boolean;
}

const LEFT_ICONS = 118;
const RIGHT_PANEL = 316;

function useWindows(deskRef: React.RefObject<HTMLDivElement | null>) {
  const [wins, setWins] = useState<OpenWin[]>([]);
  const open = useCallback(
    (id: StoryWindowId) => {
      setWins((ws) => {
        const top = ws.reduce((m, w) => Math.max(m, w.z), 0) + 1;
        const area = deskAreaOf(deskRef.current);
        const existing = ws.find((w) => w.id === id);
        if (existing) return ws.map((w) => (w.id === id ? { ...w, ...clampPos(w, area), z: top, min: false } : w));
        const def = WINS.find((d) => d.id === id)!;
        const free = area.w - LEFT_ICONS - RIGHT_PANEL;
        const w = Math.max(320, Math.min(def.w, free > 480 ? free - 16 : area.w - LEFT_ICONS - 16));
        const h = Math.max(200, Math.min(def.h, area.h - 24));
        const n = ws.filter((x) => !x.min).length;
        const x = Math.max(LEFT_ICONS, Math.min(area.w - w - 8, LEFT_ICONS + Math.max(0, (free - w) / 2) + n * 26));
        const y = Math.max(8, Math.min(area.h - h - 8, (area.h - h) / 2 + n * 22));
        return [...ws, { id, x, y, w, h, z: top, min: false }];
      });
    },
    [deskRef],
  );
  const close = (id: StoryWindowId) => setWins((ws) => ws.filter((w) => w.id !== id));
  const minimize = (id: StoryWindowId) => setWins((ws) => ws.map((w) => (w.id === id ? { ...w, min: true } : w)));
  const minimizeAll = () => setWins((ws) => ws.map((w) => ({ ...w, min: true })));
  const focus = (id: StoryWindowId) =>
    setWins((ws) => {
      const top = ws.reduce((m, w) => Math.max(m, w.z), 0);
      return ws.map((w) => (w.id === id ? { ...w, z: top + 1, min: false } : w));
    });
  const move = (id: StoryWindowId, g: Partial<WinGeom>) => setWins((ws) => ws.map((w) => (w.id === id ? { ...w, ...g } : w)));
  return { wins, open, close, minimize, minimizeAll, focus, move };
}

/** Если WebGL недоступен или сцена упала - обычный рабочий стол вместо комнаты. */
class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function roomView(s: StoryState): RoomView {
  return {
    stage: s.rig.stage,
    cards: s.rig.cards.map((c) => {
      const m = cardModel(c.model);
      return { id: c.id, on: c.on, server: m.server, fans: m.fans, shroud: m.shroud };
    }),
    busy: cardsBusy(s),
    tripped: s.power.tripped,
    eco: s.rig.eco,
    fan: s.rig.fan,
    warn: powerLevel(s) !== 'ok' && cardsBusy(s),
    extension: s.rig.extension,
  };
}

const SPEEDS: { speed: Speed; title: string; Icon: () => ReactElement }[] = [
  { speed: 0, title: 'Пауза (пробел)', Icon: () => <IconPause /> },
  { speed: 1, title: 'Скорость ×1', Icon: () => <IconPlay /> },
  { speed: 2, title: 'Скорость ×2', Icon: () => <IconFast /> },
  { speed: 4, title: 'Скорость ×4', Icon: () => <IconFaster /> },
];

function StoryTopBar({ s }: { s: StoryState }) {
  const speed = useStorySpeed();
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (target?.closest('input, textarea, select, button, [role="button"], [aria-modal="true"]')) return;
      e.preventDefault();
      storyStore.togglePause();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const locked = storyBlocked(s);
  const watts = loadWatts(s);
  const limit = powerLimit(s);
  const level = s.power.tripped ? 'over' : powerLevel(s);
  return (
    <header className="topbar story-topbar">
      <div className="topbar-left">
        <b>{s.labName}</b>
        <span>{s.playerName}</span>
        <span className="tb-chapter">Глава 1. Спальня</span>
      </div>
      <div className="topbar-center">
        <div className="tb-item">
          <IconBank />
          <span className={s.cash < 0 ? 'tb-bad' : undefined}>{usd(s.cash)}</span>
        </div>
        <div className="tb-item tb-date">
          <IconCalendar />
          <span>{formatDateShort(s.day)}</span>
        </div>
        <div className="speed">
          {SPEEDS.map(({ speed: sp, title, Icon }) => (
            <button key={sp} className={speed === sp ? 'on' : undefined} title={title} aria-label={title} aria-pressed={speed === sp} disabled={locked && sp !== 0} onClick={() => storyStore.setSpeed(sp)}>
              <Icon />
            </button>
          ))}
        </div>
      </div>
      <div className="topbar-right">
        <span className={`tb-power ${level}`} title="Потребление из розетки сейчас и предел сети комнаты">
          Сеть: {watts.toLocaleString('ru-RU')} / {limit.toLocaleString('ru-RU')} Вт
        </span>
        <span title="Температура в комнате">Комната: {roomTemp(s)} °C</span>
      </div>
      {storyStore.pauseReason && speed === 0 && <div className="pause-note">Пауза: {storyStore.pauseReason}</div>}
    </header>
  );
}

function GoalRow({ done, label, extra, optional }: { done: boolean; label: string; extra?: string; optional?: boolean }) {
  return (
    <li className={`goal${done ? ' done' : ''}`}>
      <span className="goal-box" aria-hidden="true">
        {done && (
          <svg width="12" height="12" viewBox="0 0 12 12">
            <path d="M2 6.5l2.6 2.6L10 3.4" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
        )}
      </span>
      <span className="goal-l">
        {label}
        {optional && <span className="goal-opt"> (дополнительно)</span>}
      </span>
      {extra && !done && <span className="goal-x">{extra}</span>}
    </li>
  );
}

function StorySide({ s, onOpen }: { s: StoryState; onOpen: (id: StoryWindowId) => void }) {
  const level = powerLevel(s);
  const busyW = loadWatts(s, true);
  const limit = powerLimit(s);
  const mom = Math.round(s.momPatience);
  return (
    <aside className="story-side">
      <div className="ss-block">
        <div className="ss-head">Цели главы</div>
        <ul className="goals">
          {CHAPTER1_GOALS.map((g) => {
            const extra =
              g.id === 'earn' ? `${usd(s.earned)} / ${usd(EARN_GOAL)}` : g.id === 'four' ? `${s.rig.cards.length} / ${CARDS_GOAL}` : undefined;
            return <GoalRow key={g.id} done={s.goals[g.id] !== undefined} label={g.label} extra={extra} optional={!g.required} />;
          })}
        </ul>
      </div>
      {(s.power.tripped || level !== 'ok') && (
        <div className={`ss-alert ${s.power.tripped || level === 'over' ? 'bad' : 'warn'}`} role="alert">
          <IconAlert size={18} />
          <div>
            {s.power.tripped ? (
              <b>Выбило автомат. Карты стоят.</b>
            ) : level === 'over' ? (
              <b>Под нагрузкой выбьет автомат.</b>
            ) : (
              <b>Автомат на пределе.</b>
            )}
            <div>
              {busyW.toLocaleString('ru-RU')} Вт из {limit.toLocaleString('ru-RU')}.{' '}
              {level === 'warn' && !s.power.tripped ? 'Ещё одна карта выбьет пробки.' : 'Помогут экономный режим или выключенная карта.'}
            </div>
            <button className="ss-link" onClick={() => onOpen('rig')}>
              Открыть «Железо»
            </button>
          </div>
        </div>
      )}
      <div className="ss-block">
        <div className="ss-row">
          <span>Мощность</span>
          <b>{effectiveTflops(s).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} TFLOPS</b>
        </div>
        <div className="ss-row">
          <span>Карты</span>
          <b>
            {s.rig.cards.length} из {RIG_STAGE_DEFS[s.rig.stage].slots} ({RIG_STAGE_DEFS[s.rig.stage].name})
          </b>
        </div>
        <div className="ss-row">
          <span>Рейтинг на бирже</span>
          <b>{s.rating.toFixed(1).replace('.', ',')} из 5</b>
        </div>
        <div className="ss-row">
          <span>Терпение мамы</span>
          <b className={mom < 30 ? 'ss-bad' : mom < 55 ? 'ss-warn' : undefined}>{mom} %</b>
        </div>
        <div className={`ss-bar ${mom < 30 ? 'bad' : mom < 55 ? 'warn' : ''}`}>
          <div style={{ width: `${mom}%` }} />
        </div>
      </div>
      <div className="ss-block">
        <div className="ss-head">
          В работе
          <button className="ss-link" onClick={() => onOpen('jobs')}>
            Все заказы
          </button>
        </div>
        {s.jobs.active.length === 0 ? (
          <div className="ss-empty">Заказов нет. Карты простаивают.</div>
        ) : (
          s.jobs.active.map((j) => {
            const left = Math.max(0, (j.deadlineDay ?? s.day) - s.day);
            return (
              <div key={j.id} className="ss-job">
                <div className="ss-job-t">{j.title}</div>
                <div className="ss-row small">
                  <span>{Math.round((j.done / j.work) * 100)} %</span>
                  <span>
                    до срока {daysWord(left)}
                  </span>
                </div>
                <ProgressBar value={j.done / j.work} />
              </div>
            );
          })
        )}
      </div>
      <div className="ss-block ss-log">
        <div className="ss-head">Журнал</div>
        {s.log
          .slice(-6)
          .reverse()
          .map((l, i) => (
            <div key={i} className={`ss-logline ${l.tone}`}>
              <span className="ss-d">{formatDateShort(l.day).slice(0, 5)}</span> {l.text}
            </div>
          ))}
      </div>
    </aside>
  );
}

function ChapterEnd({ s }: { s: StoryState }) {
  return (
    <Dialog title="Глава 1 завершена" wide>
      <div className="chapter-end">
        <div className="ce-kicker">Продолжение следует</div>
        <div className="ce-title">Глава 2. Гараж</div>
        <p className="ce-text">
          Сто карт, трёхфазная сеть в гараже у дяди Тимура и корпоративный портал Fermi, где меньше сотни штук не продают. Кирилл ждёт ответа до понедельника.
        </p>
        <div className="kv ce-stats">
          <span>Дата</span>
          <span>{formatDateShort(s.day)}</span>
          <span>Заработано на заказах</span>
          <span>{usd(s.earned)}</span>
          <span>На счету</span>
          <span>{usd(s.cash)}</span>
          <span>Карт в спальне</span>
          <span>{s.rig.cards.length}</span>
          <span>Сдано заказов</span>
          <span>{s.jobs.completed}</span>
          <span>Выбивало автомат</span>
          <span>{s.power.trips} {ruPlural(s.power.trips, 'раз', 'раза', 'раз')}</span>
          <span>«Кегл»</span>
          <span>{s.contest.place ? `${s.contest.place}-е место` : 'не участвовали'}</span>
          <span>Тимур</span>
          <span>{s.scenes.flags.partner ? 'партнёр' : 'друг, пока без доли'}</span>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="btn" onClick={() => storyStore.dispatch(storyActions.stayInChapter)}>
            Остаться в главе 1
          </button>
          <button
            className="btn primary"
            onClick={() => {
              storyStore.saveToSlot('auto');
              storyStore.quit();
            }}
          >
            В главное меню
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function StorySlots({ mode, onClose }: { mode: 'save' | 'load'; onClose: () => void }) {
  const [slots, setSlots] = useState(listStorySlots);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<StorySlotId | null>(null);
  const visible = mode === 'save' ? slots.filter((x) => STORY_MANUAL_SLOTS.includes(x.id)) : slots;
  return (
    <Dialog title={mode === 'save' ? 'Сохранить историю' : 'Загрузить историю'} onClose={onClose} wide>
      <div className="slots">
        {visible.map((slot) => (
          <div key={slot.id} className={`slot${slot.meta ? '' : ' empty'}`}>
            <div className="n">{slot.id === 'auto' ? 'Авто' : slot.id}</div>
            <div>
              {slot.meta ? (
                <>
                  <div className="t">
                    {slot.meta.labName}, глава {slot.meta.chapter}
                  </div>
                  <div className="m">
                    {formatDateShort(slot.meta.day)} · {usd(slot.meta.cash)} · сохранено {formatSavedAt(slot.meta.savedAt)}
                  </div>
                </>
              ) : (
                <div className="t">{slot.broken ? 'Сохранение повреждено' : 'Пусто'}</div>
              )}
            </div>
            <div className="row">
              {mode === 'load' && slot.meta && (
                <button
                  className="btn small primary"
                  onClick={() => {
                    const err = storyStore.loadSlot(slot.id);
                    if (err) setError(err);
                    else onClose();
                  }}
                >
                  Загрузить
                </button>
              )}
              {mode === 'save' && (
                <>
                  {saved === slot.id && <span className="small good">Сохранено</span>}
                  <button
                    className="btn small primary"
                    onClick={() => {
                      if (storyStore.saveToSlot(slot.id)) {
                        setSaved(slot.id);
                        setSlots(listStorySlots());
                      } else setError('Сохранить не удалось: хранилище браузера переполнено.');
                    }}
                  >
                    {slot.meta ? 'Перезаписать' : 'Сохранить сюда'}
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      <ErrorText error={error} />
    </Dialog>
  );
}

function StorySettings({ onClose, onChange }: { onClose: () => void; onChange: () => void }) {
  const [st, set] = useState(getSettings);
  const toggle = (k: 'no3d' | 'pauseOnImportant' | 'pauseOnHidden') => {
    set(setSettings({ [k]: !st[k] }));
    onChange();
  };
  return (
    <Dialog
      title="Настройки"
      onClose={onClose}
      footer={
        <button className="btn primary" onClick={onClose}>
          Готово
        </button>
      }
    >
      <div className="col" style={{ gap: 12 }}>
        <label className="row">
          <input type="checkbox" checked={st.no3d} onChange={() => toggle('no3d')} />
          <span>Без 3D: обычный рабочий стол вместо комнаты</span>
        </label>
        <label className="row">
          <input type="checkbox" checked={st.pauseOnImportant} onChange={() => toggle('pauseOnImportant')} />
          <span>Пауза при плохих новостях</span>
        </label>
        <label className="row">
          <input type="checkbox" checked={st.pauseOnHidden} onChange={() => toggle('pauseOnHidden')} />
          <span>Пауза, когда вкладка браузера скрыта</span>
        </label>
      </div>
    </Dialog>
  );
}

type StoryDialog = null | 'save' | 'load' | 'settings' | 'quit';

export function StoryGame({ s }: { s: StoryState }) {
  const deskRef = useRef<HTMLDivElement>(null);
  const { wins, open, close, minimize, minimizeAll, focus, move } = useWindows(deskRef);
  const phone = useViewport() === 'phone';
  const [startOpen, setStartOpen] = useState(false);
  const [dialog, setDialog] = useState<StoryDialog>(null);
  const [, setSettingsVer] = useState(0);
  const no3d = getSettings().no3d;
  const visible = wins.filter((w) => !w.min);
  const topZ = visible.reduce((m, w) => Math.max(m, w.z), 0);
  const scene = s.scenes.current;
  const showEnd = s.chapterDone && !s.scenes.flags.freePlay && !scene;
  const blocked = !!scene || showEnd || dialog !== null;

  // Снимок для 3D-сцены меняется, только когда меняется то, что в ней видно.
  const view = roomView(s);
  const viewKey = JSON.stringify(view);
  const stableView = useMemo(() => view, [viewKey]);

  const plainDesk = (
    <div className="desk-logo">
      <IconLogo size={180} />
    </div>
  );

  return (
    <>
      <div className="game story-game" inert={blocked}>
        <StoryTopBar s={s} />
        <div className="desk story-desk" ref={deskRef} onPointerDown={() => setStartOpen(false)}>
          {no3d ? (
            plainDesk
          ) : (
            <SceneBoundary fallback={plainDesk}>
              <Suspense fallback={null}>
                <Bedroom view={stableView} />
              </Suspense>
            </SceneBoundary>
          )}
          <div className="icons">
            <div className="icon-col left">
              {WINS.filter((d) => !d.flag || s.scenes.flags[d.flag]).map((d) => (
                <button key={d.id} className={`desk-icon${wins.some((w) => w.id === d.id && !w.min) ? ' selected' : ''}`} onClick={() => open(d.id)}>
                  <d.icon size={56} />
                  {d.id === 'flea' && s.flea.offers.length > 0 && <span className="count">{s.flea.offers.length}</span>}
                  {d.id === 'jobs' && s.jobs.board.length > 0 && <span className="count">{s.jobs.board.length}</span>}
                  <span className="icon-label">{d.title}</span>
                </button>
              ))}
            </div>
          </div>
          {visible.map((w) => {
            const def = WINS.find((d) => d.id === w.id)!;
            return (
              <Window
                key={w.id}
                title={def.title}
                geom={w}
                active={w.z === topZ}
                flush
                fullscreen={phone}
                hidden={phone && w.z !== topZ}
                onFocus={() => focus(w.id)}
                onClose={() => close(w.id)}
                onMinimize={() => (phone ? minimizeAll() : minimize(w.id))}
                onMove={(g) => move(w.id, g)}
              >
                <def.Component s={s} />
              </Window>
            );
          })}
          {!phone && <StorySide s={s} onOpen={open} />}
        </div>
        <footer className="taskbar">
          <button className={`task-start${startOpen ? ' on' : ''}`} aria-label="Меню игры" onClick={() => setStartOpen((v) => !v)}>
            <IconLogo size={26} />
          </button>
          {startOpen && (
            <div className="start-menu" role="menu">
              {(['save', 'load', 'settings'] as const).map((d) => (
                <button
                  key={d}
                  role="menuitem"
                  onClick={() => {
                    setStartOpen(false);
                    storyStore.setSpeed(0);
                    setDialog(d);
                  }}
                >
                  {d === 'save' ? 'Сохранить' : d === 'load' ? 'Загрузить' : 'Настройки'}
                </button>
              ))}
              <hr />
              <button
                role="menuitem"
                onClick={() => {
                  setStartOpen(false);
                  setDialog('quit');
                }}
              >
                Выйти в главное меню
              </button>
            </div>
          )}
          <div className="task-sep" />
          {wins.map((w) => {
            const def = WINS.find((d) => d.id === w.id)!;
            const active = !w.min && w.z === topZ;
            return (
              <button key={w.id} className={`task-win${active ? ' active' : ''}${w.min ? ' min' : ''}`} onClick={() => (active ? minimize(w.id) : focus(w.id))}>
                <def.icon size={22} />
                <span>{def.title}</span>
              </button>
            );
          })}
          <div className="task-clock">{storyStore.autosaveError ? 'Автосохранение не удалось' : ''}</div>
        </footer>
      </div>
      {scene && <SceneDialog key={scene} s={s} />}
      {showEnd && <ChapterEnd s={s} />}
      {dialog === 'save' && <StorySlots mode="save" onClose={() => setDialog(null)} />}
      {dialog === 'load' && <StorySlots mode="load" onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <StorySettings onClose={() => setDialog(null)} onChange={() => setSettingsVer((v) => v + 1)} />}
      {dialog === 'quit' && (
        <Dialog
          title="Выйти в главное меню"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button className="btn" onClick={() => setDialog(null)}>
                Отмена
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  storyStore.saveToSlot('auto');
                  setDialog(null);
                  storyStore.quit();
                }}
              >
                Выйти
              </button>
            </>
          }
        >
          Глава сохранится в ячейку «Авто».
        </Dialog>
      )}
    </>
  );
}

export type { RoomView };
