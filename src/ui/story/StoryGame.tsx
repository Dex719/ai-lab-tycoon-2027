// Режим «История», глава 1 «Спальня»: верхняя панель, комната в 3D во весь стол, справа - цели главы.
// Нажатие на монитор: камера подлетает к нему, экран становится рабочим столом компьютера (ярлыки, окна, панель задач).
// Нажатие на системный блок: корпус без боковой крышки, детали можно менять в панели справа.
// Из любого крупного вида: «Назад», «×», Esc или нажатие мимо предмета. Сцены с персонажами - поверх всего.

import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { CARDS_GOAL, CHAPTER1_GOALS, EARN_GOAL } from '../../data/story/scenes';
import { PARTS } from '../../data/story/parts';
import { boardOf, cardModel, cardsBusy, effectiveTflops, installedCards, loadWatts, powerLevel, powerLimit, psuOf, psuOver, ramGb, roomTemp, slotsOf } from '../../sim/story/rig';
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
import { CaseDiagram, PcPanel, pcLabels, sectionOf, type PcHotId } from './PcPanel';
import { WALLPAPER, type Focus, type RoomView, type ScreenRect } from './scene3d/Bedroom';
import { SceneDialog } from './SceneDialog';
import { IconFlea, IconShop, IconTower } from './storyIcons';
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
  { id: 'shop', title: 'Магазин', icon: IconShop, w: 800, h: 580, Component: ShopWindow },
  { id: 'flea', title: 'Барахолка', icon: IconFlea, w: 880, h: 600, Component: FleaWindow, flag: 'fleaOpen' },
  { id: 'rig', title: 'Железо', icon: IconCompute, w: 800, h: 540, Component: RigWindow },
];

interface OpenWin extends WinGeom {
  id: StoryWindowId;
  min: boolean;
}

/** Колонка ярлыков на экране монитора, px. */
const LEFT_ICONS = 96;
/** Ширина панели справа (цели или сборка), px. */
const SIDE_W = 316;
/** Панель сборки с открытой заменой детали: две колонки. */
const SIDE_W_WIDE = 636;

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
        const free = area.w - LEFT_ICONS;
        const w = Math.max(320, Math.min(def.w, free - 16));
        const h = Math.max(200, Math.min(def.h, area.h - 16));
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

/** «Fermi GTX 1080 Ti» → «GTX 1080 Ti» для наклейки на карте. */
const shortName = (name: string) => name.replace(/^Fermi /, '');

function roomView(s: StoryState): RoomView {
  const board = boardOf(s);
  return {
    stage: s.rig.stage,
    cards: installedCards(s).map((c) => {
      const m = cardModel(c.model);
      return { id: c.id, model: c.model, on: c.on, server: m.server, fans: m.fans, shroud: m.shroud, short: shortName(m.name), used: c.used };
    }),
    busy: cardsBusy(s),
    tripped: s.power.tripped,
    eco: s.rig.eco,
    fan: s.rig.fan,
    warn: (powerLevel(s) !== 'ok' && cardsBusy(s)) || psuOver(s),
    extension: s.rig.extension,
    pc: {
      board: board.id,
      form: board.form ?? 'atx',
      pcie: board.pcie ?? 0,
      ramSlots: board.ramSlots ?? 0,
      ramCount: s.rig.pc.ramCount,
      ramGb: PARTS[s.rig.pc.ram].gb ?? 0,
      cooler: s.rig.pc.cooler,
      fans: s.rig.pc.fans,
      psuName: psuOf(s).name,
      psuWatts: psuOf(s).watts ?? 0,
    },
  };
}

const SPEEDS: { speed: Speed; title: string; Icon: () => ReactElement }[] = [
  { speed: 0, title: 'Пауза (пробел)', Icon: () => <IconPause /> },
  { speed: 1, title: 'Скорость ×1', Icon: () => <IconPlay /> },
  { speed: 2, title: 'Скорость ×2', Icon: () => <IconFast /> },
  { speed: 4, title: 'Скорость ×4', Icon: () => <IconFaster /> },
];

type StoryDialog = null | 'save' | 'load' | 'settings' | 'quit';

function StoryTopBar({ s, onMenu }: { s: StoryState; onMenu: (d: Exclude<StoryDialog, null>) => void }) {
  const speed = useStorySpeed();
  const [menu, setMenu] = useState(false);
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
  useEffect(() => {
    if (!menu) return;
    const off = () => setMenu(false);
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [menu]);
  const locked = storyBlocked(s);
  const watts = loadWatts(s);
  const limit = powerLimit(s);
  const level = s.power.tripped ? 'over' : powerLevel(s);
  return (
    <header className="topbar story-topbar">
      <div className="topbar-left">
        <div className="tb-menu-wrap" onPointerDown={(e) => e.stopPropagation()}>
          <button className={`tb-menu${menu ? ' on' : ''}`} aria-label="Меню игры" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
            <IconLogo size={22} />
            <span>Меню</span>
          </button>
          {menu && (
            <div className="start-menu tb-menu-list" role="menu">
              {(['save', 'load', 'settings'] as const).map((d) => (
                <button
                  key={d}
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    storyStore.setSpeed(0);
                    onMenu(d);
                  }}
                >
                  {d === 'save' ? 'Сохранить' : d === 'load' ? 'Загрузить' : 'Настройки'}
                </button>
              ))}
              <hr />
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  onMenu('quit');
                }}
              >
                Выйти в главное меню
              </button>
            </div>
          )}
        </div>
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
        {storyStore.autosaveError && <span className="tb-bad">Автосохранение не удалось</span>}
        <span className={`tb-power ${level}`}>
          Сеть: {watts.toLocaleString('ru-RU')} / {limit.toLocaleString('ru-RU')} Вт
        </span>
        <span>Комната: {roomTemp(s)} °C</span>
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
              g.id === 'earn' ? `${usd(s.earned)} / ${usd(EARN_GOAL)}` : g.id === 'four' ? `${installedCards(s).length} / ${CARDS_GOAL}` : undefined;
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
            {installedCards(s).length} из {slotsOf(s)}
          </b>
        </div>
        <div className="ss-row">
          <span>ОЗУ</span>
          <b>{ramGb(s)} ГБ</b>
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


/** 3D не запустилось: сообщить игре, чтобы она перешла на рабочий стол без 3D. */
function SceneFailed({ onFail }: { onFail: () => void }) {
  useEffect(onFail, [onFail]);
  return null;
}

export function StoryGame({ s }: { s: StoryState }) {
  const deskRef = useRef<HTMLDivElement>(null);
  const { wins, open, close, minimize, minimizeAll, focus: focusWin, move } = useWindows(deskRef);
  const phone = useViewport() === 'phone';
  const [dialog, setDialog] = useState<StoryDialog>(null);
  const [, setSettingsVer] = useState(0);
  const [failed3d, setFailed3d] = useState(false);
  const plain = getSettings().no3d || failed3d;
  const [focus, setFocus] = useState<Focus>('room');
  const [arrived, setArrived] = useState<Focus | null>('room');
  const [rect, setRect] = useState<ScreenRect | null>(null);
  const [pcSel, setPcSel] = useState<PcHotId | null>(null);
  const [case2d, setCase2d] = useState(false);
  const pendingOpen = useRef<StoryWindowId | null>(null);
  const visible = wins.filter((w) => !w.min);
  const topZ = visible.reduce((m, w) => Math.max(m, w.z), 0);
  const scene = s.scenes.current;
  const showEnd = s.chapterDone && !s.scenes.flags.freePlay && !scene;
  const blocked = !!scene || showEnd || dialog !== null;

  const goFocus = useCallback((f: Focus) => {
    setFocus(f);
    setArrived(null);
    setPcSel(null);
  }, []);

  /** Открыть окно на компьютере: в 3D сначала подлететь к монитору. */
  const openApp = useCallback(
    (id: StoryWindowId) => {
      if (plain) {
        setCase2d(false);
        open(id);
        return;
      }
      if (focus === 'monitor' && arrived === 'monitor') open(id);
      else {
        pendingOpen.current = id;
        goFocus('monitor');
      }
    },
    [plain, focus, arrived, open, goFocus],
  );

  useEffect(() => {
    if (arrived === 'monitor' && pendingOpen.current) {
      open(pendingOpen.current);
      pendingOpen.current = null;
    }
  }, [arrived, open]);

  const back = useCallback(() => {
    if (pcSel) setPcSel(null);
    else if (plain) setCase2d(false);
    else goFocus('room');
  }, [pcSel, plain, goFocus]);

  const exit = useCallback(() => {
    if (plain) {
      setCase2d(false);
      setPcSel(null);
    } else goFocus('room');
  }, [plain, goFocus]);

  // Esc: на шаг назад. На мониторе сначала закрывается верхнее окно.
  const escRef = useRef<() => void>(() => {});
  escRef.current = () => {
    if (plain) {
      if (case2d) back();
      return;
    }
    if (focus === 'monitor') {
      const top = visible.find((w) => w.z === topZ);
      if (top) close(top.id);
      else goFocus('room');
    } else if (focus === 'case') back();
  };
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      escRef.current();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Снимок для 3D-сцены меняется, только когда меняется то, что в ней видно.
  const view = roomView(s);
  const viewKey = JSON.stringify(view);
  const stableView = useMemo(() => view, [viewKey]);
  const labels = pcLabels(s);
  const labelsKey = JSON.stringify(labels);
  const stableLabels = useMemo(() => labels, [labelsKey]);

  const onPick = useCallback(
    (id: string) => {
      if (id === 'monitor' || id === 'case') goFocus(id);
      else setPcSel(id as PcHotId);
    },
    [goFocus],
  );
  const onMiss = useCallback(() => {
    if (focus === 'case') back();
    else if (focus === 'monitor') goFocus('room');
  }, [focus, back, goFocus]);
  // Отладка и снимки экрана: переключить вид и выбрать деталь из консоли (только в режиме разработки).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__storyView = { focus: goFocus, select: setPcSel, open: openApp, case2d: setCase2d, store: storyStore, actions: storyActions };
    return () => {
      delete w.__storyView;
    };
  }, [goFocus, openApp]);

  const onScreenRect = useCallback((r: ScreenRect | null) => {
    if (r) setRect(r);
  }, []);

  const screenOn = plain || (focus === 'monitor' && arrived === 'monitor');
  const screenStyle: React.CSSProperties = plain
    ? { left: 0, top: 0, right: phone ? 0 : SIDE_W + 16, bottom: 0 }
    : phone || !rect
      ? { left: 0, top: 0, right: 0, bottom: 0 }
      : { left: rect.x, top: rect.y, width: rect.w, height: rect.h };
  const caseView = plain ? case2d : focus === 'case';
  const showSide = !phone && (plain ? !case2d : focus === 'room');
  const zoomed = plain ? case2d : focus !== 'room';
  const pcW = caseView && sectionOf(pcSel) ? SIDE_W_WIDE : SIDE_W;
  const sideInset = phone ? 0 : pcW + 16;

  return (
    <>
      <div className="game story-game" inert={blocked}>
        <StoryTopBar s={s} onMenu={setDialog} />
        <div className="desk story-desk">
          {!plain && (
            <SceneBoundary fallback={<SceneFailed onFail={() => setFailed3d(true)} />}>
              <Suspense fallback={null}>
                <Bedroom
                  view={stableView}
                  labels={stableLabels}
                  focus={focus}
                  selected={pcSel}
                  sideInset={focus === 'case' ? sideInset : 0}
                  onPick={onPick}
                  onMiss={onMiss}
                  onArrive={setArrived}
                  onScreenRect={onScreenRect}
                />
              </Suspense>
            </SceneBoundary>
          )}
          {!plain && focus === 'monitor' && <div className="focus-backdrop" onClick={() => goFocus('room')} />}
          <div className={`mon-screen${screenOn ? ' on' : ''}${plain ? ' plain' : ''}`} style={{ ...screenStyle, background: WALLPAPER }} aria-hidden={!screenOn}>
            <div className="desk mon-desk" ref={deskRef}>
              <div className="mon-icons">
                {WINS.filter((d) => !d.flag || s.scenes.flags[d.flag]).map((d) => (
                  <button key={d.id} className={`desk-icon mon-icon${wins.some((w) => w.id === d.id && !w.min) ? ' selected' : ''}`} onClick={() => open(d.id)}>
                    <d.icon size={44} />
                    {d.id === 'flea' && s.flea.offers.length > 0 && <span className="count">{s.flea.offers.length}</span>}
                    {d.id === 'jobs' && s.jobs.board.length > 0 && <span className="count">{s.jobs.board.length}</span>}
                    <span className="icon-label">{d.title}</span>
                  </button>
                ))}
                {plain && (
                  <button className="desk-icon mon-icon" onClick={() => setCase2d(true)}>
                    <IconTower size={44} />
                    <span className="icon-label">Системный блок</span>
                  </button>
                )}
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
                    onFocus={() => focusWin(w.id)}
                    onClose={() => close(w.id)}
                    onMinimize={() => (phone ? minimizeAll() : minimize(w.id))}
                    onMove={(g) => move(w.id, g)}
                  >
                    <def.Component s={s} />
                  </Window>
                );
              })}
            </div>
            <div className="mon-taskbar">
              {wins.map((w) => {
                const def = WINS.find((d) => d.id === w.id)!;
                const active = !w.min && w.z === topZ;
                return (
                  <button key={w.id} className={`task-win${active ? ' active' : ''}${w.min ? ' min' : ''}`} onClick={() => (active ? minimize(w.id) : focusWin(w.id))}>
                    <def.icon size={18} />
                    <span>{def.title}</span>
                  </button>
                );
              })}
              <span className="mon-clock">{formatDateShort(s.day)}</span>
            </div>
          </div>
          {!plain && focus === 'room' && arrived === 'room' && (
            <div className="room-hint">
              <div>
                <b>Монитор</b> - заказы, магазин, барахолка
              </div>
              <div>
                <b>Системный блок</b> - видеокарты, память, питание
              </div>
            </div>
          )}
          {plain && case2d && (
            <div className="case2d" style={{ right: phone ? 0 : SIDE_W + 16, paddingRight: phone ? 16 : pcW - SIDE_W + 16 }}>
              <div className="case2d-title">Системный блок без боковой крышки</div>
              <CaseDiagram s={s} selected={pcSel} onSelect={setPcSel} />
            </div>
          )}
          {caseView && <PcPanel s={s} selected={pcSel} onSelect={setPcSel} onOpen={openApp} />}
          {zoomed && (
            <div className="focus-nav" style={{ right: caseView && !phone ? pcW + 24 : 12 }}>
              <button className="btn small" onClick={back}>
                Назад
              </button>
              <button className="focus-x" aria-label="Закрыть" onClick={exit}>
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="2" />
                </svg>
              </button>
            </div>
          )}
          {showSide && <StorySide s={s} onOpen={openApp} />}
        </div>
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
