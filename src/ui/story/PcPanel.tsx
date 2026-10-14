// Режим «История», глава 1: системный блок - панель сборки справа (что стоит, что можно поменять) и 2D-схема корпуса
// для режима «Без 3D». Всё, что стоит денег, проходит через подтверждение.

import { useState, type ReactNode } from 'react';
import { MAX_CASE_FANS, PARTS, type PartDef, type PartId } from '../../data/story/parts';
import { CPU_THROTTLE_TEMP, FAN_GPU_COOLING, GPU_THROTTLE_TEMP } from '../../data/story/parts';
import type { CardModelId } from '../../data/story/hardware';
import { EmptyThumb, GpuThumb, PartThumb } from './partThumbs';
import { boardSwapLoss, partProblem, partResale, ramOptions, ramProblem, type RamPlan } from '../../sim/story/pc';
import {
  boardOf,
  boxedCards,
  cardModel,
  cpuTemp,
  gpuTemp,
  installedCards,
  placeProblem,
  psuLoad,
  psuOf,
  ramGb,
  slotsOf,
} from '../../sim/story/rig';
import { usd } from '../../sim/story/state';
import type { OwnedCard, StoryState } from '../../sim/story/types';
import { ConfirmDialog, ErrorText, GuardButton } from '../components/common';
import { storyActions, storyStore } from './storyStore';
import type { StoryWindowId } from './StoryWindows';

/** Части системного блока, на которые можно нажать (в 3D и на схеме). */
export type PcHotId = 'gpu0' | 'gpu1' | 'gpu2' | 'ram' | 'board' | 'psu' | 'cooler' | 'cpu' | 'fans' | 'ssd' | 'hdd';
type Section = 'gpu' | 'ram' | 'board' | 'psu' | 'cooler' | 'fans';

export function sectionOf(id: PcHotId | null): Section | null {
  if (!id) return null;
  if (id.startsWith('gpu')) return 'gpu';
  if (id === 'cpu') return 'cooler';
  if (id === 'ssd' || id === 'hdd') return null;
  return id as Section;
}

const SECTIONS: { id: Section; hot: PcHotId; title: string }[] = [
  { id: 'gpu', hot: 'gpu0', title: 'Видеокарты' },
  { id: 'ram', hot: 'ram', title: 'Оперативная память' },
  { id: 'board', hot: 'board', title: 'Материнская плата' },
  { id: 'psu', hot: 'psu', title: 'Блок питания' },
  { id: 'cooler', hot: 'cooler', title: 'Кулер процессора' },
  { id: 'fans', hot: 'fans', title: 'Корпусные вентиляторы' },
];

const fmtTf = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
const ramText = (s: StoryState) => `${s.rig.pc.ramCount} × ${PARTS[s.rig.pc.ram].gb} ГБ = ${ramGb(s)} ГБ`;

/** Подписи при наведении: название и главная характеристика. */
export function pcLabels(s: StoryState): Record<string, { t: string; d: string }> {
  const board = boardOf(s);
  const psu = psuOf(s);
  const cards = installedCards(s);
  const out: Record<string, { t: string; d: string }> = {
    monitor: { t: 'Компьютер', d: 'Заказы, магазин, барахолка' },
    case: { t: 'Системный блок', d: `${cards.length} из ${slotsOf(s)} карт, ОЗУ ${ramGb(s)} ГБ, ${psu.watts} Вт` },
    ram: { t: `ОЗУ ${PARTS[s.rig.pc.ram].name.replace(/ \d+ ГБ DDR4$/, '')}`, d: `${ramText(s)}, слотов ${board.ramSlots}` },
    board: { t: board.name, d: `Слотов PCIe: ${board.pcie}, слотов ОЗУ: ${board.ramSlots}` },
    psu: { t: `Блок питания ${psu.name}`, d: `Нагрузка ${psuLoad(s)} из ${psu.watts} Вт` },
    cooler: { t: PARTS[s.rig.pc.cooler].name, d: `Процессор под нагрузкой ${cpuTemp(s)} °C` },
    cpu: { t: board.cpu ?? 'Процессор', d: `${cpuTemp(s)} °C под нагрузкой` },
    fans: { t: 'Корпусные вентиляторы', d: `${s.rig.pc.fans} из ${MAX_CASE_FANS}, карты ${gpuTemp(s)} °C` },
    ssd: { t: 'SSD 240 ГБ', d: 'Система и код' },
    hdd: { t: 'HDD 2 ТБ', d: 'Датасеты и сохранённые модели' },
  };
  for (let i = 0; i < 3; i++) {
    const c = cards[i];
    if (c) {
      const m = cardModel(c.model);
      out[`gpu${i}`] = { t: m.name, d: `${fmtTf(m.tflops)} TFLOPS, ${m.vramGb} ГБ, ${m.watts} Вт${c.on ? '' : ', выключена'}` };
    } else {
      out[`gpu${i}`] = { t: `Слот PCIe ${i + 1}`, d: i < slotsOf(s) ? 'Свободен' : 'Нет на этой плате' };
    }
  }
  return out;
}

// ---------- Общие строки ----------

function Meter({ value, max, warnAt = 0.85 }: { value: number; max: number; warnAt?: number }) {
  const share = max > 0 ? value / max : 0;
  return (
    <div className={`ss-bar ${share > 1 ? 'bad' : share >= warnAt ? 'warn' : ''}`}>
      <div style={{ width: `${Math.min(100, share * 100)}%` }} />
    </div>
  );
}

function Row({ k, v, cls }: { k: ReactNode; v: ReactNode; cls?: string }) {
  return (
    <div className="ss-row">
      <span>{k}</span>
      <b className={cls}>{v}</b>
    </div>
  );
}

/** Строка детали-кандидата: название, характеристика, цена или «из коробки», кнопка. */
function PartRow({ title, spec, price, children }: { title: string; spec: string; price: ReactNode; children: ReactNode }) {
  return (
    <div className="pc-opt">
      <div className="pc-opt-main">
        <div className="pc-opt-t">{title}</div>
        <div className="pc-opt-d">{spec}</div>
      </div>
      <div className="pc-opt-price">{price}</div>
      <div className="pc-opt-act">{children}</div>
    </div>
  );
}

function specOf(p: PartDef): string {
  if (p.kind === 'board') return `PCIe: ${p.pcie}, ОЗУ: ${p.ramSlots} слот${p.ramSlots === 2 || p.ramSlots === 4 ? 'а' : 'ов'}, ${p.cpu}`;
  if (p.kind === 'psu') return `${p.watts} Вт`;
  if (p.kind === 'cooler') return `Процессор горячее комнаты на ${p.cpuDelta} °C`;
  if (p.kind === 'ram') return `${p.gb} ГБ`;
  return 'Ещё −3 °C картам в корпусе';
}

type Pending =
  | { kind: 'buy'; part: PartId }
  | { kind: 'spare'; part: PartId }
  | { kind: 'sell'; part: PartId }
  | { kind: 'ram'; plan: RamPlan }
  | { kind: 'swapGpu'; out: string; in: string };

// ---------- Панель замены: «Сейчас стоит» и «В инвентаре» ----------

/** Характеристика для сравнения: up - больше лучше, down - меньше лучше, null - без оценки. */
interface Spec {
  k: string;
  v: number;
  unit: string;
  better: 'up' | 'down' | null;
}

interface SwapItem {
  key: string;
  thumb: ReactNode;
  name: string;
  specs: Spec[];
  note?: string;
  price?: string;
  reason: string | null;
  label: string;
  onPick: () => void;
}

interface SwapView {
  title: string;
  /** Что стоит сейчас; null - место пустое. */
  current: { thumb: ReactNode; name: string; specs: Spec[]; note?: string; actions?: ReactNode } | null;
  emptyText: string;
  inventory: SwapItem[];
  inventoryEmpty: string;
  /** Группы ниже инвентаря: новые в магазине, снять лишнее. */
  groups: { title: string; items: SwapItem[] }[];
  links: ReactNode;
  footnote?: string;
}

const fmt = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });

function SpecList({ specs }: { specs: Spec[] }) {
  return (
    <div className="swap-specs">
      {specs.map((x) => (
        <div key={x.k} className="ss-row">
          <span>{x.k}</span>
          <b>
            {fmt(x.v)} {x.unit}
          </b>
        </div>
      ))}
    </div>
  );
}

/** Значения кандидата с разницей к текущей детали: зелёным - лучше, красным - хуже. */
function SpecDiffs({ specs, base }: { specs: Spec[]; base: Spec[] | null }) {
  return (
    <div className="swap-diffs">
      {specs.map((x) => {
        const b = base?.find((y) => y.k === x.k);
        const d = b ? Math.round((x.v - b.v) * 10) / 10 : 0;
        const good = x.better && d !== 0 ? (x.better === 'up' ? d > 0 : d < 0) : null;
        return (
          <span key={x.k} className={`swap-d${good === true ? ' good' : good === false ? ' bad' : ''}`} title={x.k}>
            <span className="swap-dk">{x.k}</span> {fmt(x.v)} {x.unit}
            {b && d !== 0 && (
              <span className="swap-dd">
                {' '}
                ({d > 0 ? '+' : '−'}
                {fmt(Math.abs(d))})
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

function SwapRow({ it, base }: { it: SwapItem; base: Spec[] | null }) {
  return (
    <div className="swap-item">
      <div className="swap-thumb">{it.thumb}</div>
      <div className="swap-main">
        <div className="swap-name">
          {it.name}
          {it.price && <span className="swap-price">{it.price}</span>}
        </div>
        <SpecDiffs specs={it.specs} base={base} />
        {it.note && <div className="swap-note">{it.note}</div>}
      </div>
      <div className="swap-act">
        <GuardButton className="btn small primary" reason={it.reason} onClick={it.onPick}>
          {it.label}
        </GuardButton>
      </div>
    </div>
  );
}

function gpuSpecs(model: CardModelId): Spec[] {
  const m = cardModel(model);
  return [
    { k: 'Мощность', v: m.tflops, unit: 'TFLOPS', better: 'up' },
    { k: 'Память', v: m.vramGb, unit: 'ГБ', better: 'up' },
    { k: 'Потребление', v: m.watts, unit: 'Вт', better: 'down' },
  ];
}

/** Проверка без последствий: что скажет placeProblem, если снять карту из слота. */
function swapProblem(s: StoryState, out: OwnedCard | undefined, model: CardModelId): string | null {
  if (!out) return placeProblem(s, model);
  out.installed = false;
  const r = placeProblem(s, model);
  out.installed = true;
  return r;
}

function partSpecs(s: StoryState, p: PartDef): Spec[] {
  if (p.kind === 'board')
    return [
      { k: 'Слотов PCIe', v: p.pcie ?? 0, unit: '', better: 'up' },
      { k: 'Слотов ОЗУ', v: p.ramSlots ?? 0, unit: '', better: 'up' },
    ];
  if (p.kind === 'psu')
    return [
      { k: 'Мощность', v: p.watts ?? 0, unit: 'Вт', better: 'up' },
      { k: 'Запас', v: (p.watts ?? 0) - psuLoad(s), unit: 'Вт', better: 'up' },
    ];
  if (p.kind === 'cooler') {
    const cur = PARTS[s.rig.pc.cooler].cpuDelta ?? 0;
    return [{ k: 'Процессор под нагрузкой', v: cpuTemp(s) - cur + (p.cpuDelta ?? 0), unit: '°C', better: 'down' }];
  }
  return [];
}

function buildView(s: StoryState, selected: PcHotId, setPending: (p: Pending) => void, onError: (e: string | null) => void, onOpen: (id: StoryWindowId) => void): SwapView {
  const section = sectionOf(selected)!;
  const shopLink = (
    <button className="btn small" onClick={() => onOpen('shop')}>
      Купить в магазине
    </button>
  );
  if (section === 'gpu') {
    const i = Number(selected.slice(3)) || 0;
    const cards = installedCards(s);
    const cur = cards[i];
    const slots = slotsOf(s);
    const noSlot = !cur && i >= slots;
    const act = (fn: typeof storyActions.mountCard, id: string) => {
      const r = storyStore.dispatch(fn, id);
      onError(r.ok ? null : r.error);
    };
    const inventory: SwapItem[] = boxedCards(s).map((c) => ({
      key: c.id,
      thumb: <GpuThumb model={c.model} />,
      name: cardModel(c.model).name,
      specs: gpuSpecs(c.model),
      note: c.used ? 'С рук, в коробке' : 'Новая, в коробке',
      reason: noSlot ? 'На этой плате нет такого слота' : swapProblem(s, cur, c.model),
      label: 'Поставить',
      onPick: () => (cur ? setPending({ kind: 'swapGpu', out: cur.id, in: c.id }) : act(storyActions.mountCard, c.id)),
    }));
    return {
      title: `Видеокарта, слот ${i + 1}`,
      current: cur
        ? {
            thumb: <GpuThumb model={cur.model} />,
            name: cardModel(cur.model).name,
            specs: gpuSpecs(cur.model),
            note: `${cur.used ? 'С рук' : 'Новая'}, ${cur.on ? 'работает' : 'выключена'}${s.rig.stage !== 'case' ? '. Стоит на подставке, в плату идёт райзер' : ''}`,
            actions: (
              <>
                <button className="btn small" onClick={() => act(storyActions.toggleCard, cur.id)}>
                  {cur.on ? 'Выключить' : 'Включить'}
                </button>
                <button className="btn small" onClick={() => act(storyActions.unmountCard, cur.id)}>
                  Снять в коробку
                </button>
              </>
            ),
          }
        : null,
      emptyText: noSlot ? 'На этой плате нет такого слота. Больше слотов - на другой материнской плате.' : 'Слот свободен.',
      inventory,
      inventoryEmpty: 'В коробке нет видеокарт.',
      groups: [],
      links: (
        <>
          {shopLink}
          {s.scenes.flags.fleaOpen && (
            <button className="btn small" onClick={() => onOpen('flea')}>
              Барахолка
            </button>
          )}
        </>
      ),
    };
  }
  if (section === 'ram') {
    const board = boardOf(s);
    const ramSpecs = (gb: number, count: number): Spec[] => [
      { k: 'Объём', v: gb, unit: 'ГБ', better: 'up' },
      { k: 'Планок', v: count, unit: `из ${board.ramSlots}`, better: null },
    ];
    const opts = ramOptions(s);
    const item = (o: RamPlan, fromShop: boolean): SwapItem => ({
      key: `${o.ram}-${o.count}`,
      thumb: <PartThumb id={o.ram} />,
      name: `${o.count} × ${PARTS[o.ram].gb} ГБ`,
      specs: ramSpecs(o.gb, o.count),
      note: [o.buy > 0 ? `купить ${o.buy} шт.` : '', o.fromBox > 0 ? `из коробки ${o.fromBox} шт.` : '', o.toBox > 0 ? `снятые ${o.toBox} шт. в коробку` : ''].filter(Boolean).join(', '),
      price: fromShop ? usd(o.cost) : undefined,
      reason: ramProblem(s, o.ram, o.count),
      label: fromShop ? 'Купить' : o.fromBox > 0 ? 'Поставить' : 'Снять',
      onPick: () => {
        if (o.cost > 0 || o.toBox > 0) setPending({ kind: 'ram', plan: o });
        else {
          const r = storyStore.dispatch(storyActions.setRam, o.ram, o.count);
          onError(r.ok ? null : r.error);
        }
      },
    });
    return {
      title: 'Оперативная память',
      current: { thumb: <PartThumb id={s.rig.pc.ram} />, name: PARTS[s.rig.pc.ram].name.replace(/ \d+ ГБ DDR4$/, ` ${PARTS[s.rig.pc.ram].gb} ГБ`) + ` × ${s.rig.pc.ramCount}`, specs: ramSpecs(ramGb(s), s.rig.pc.ramCount) },
      emptyText: '',
      inventory: opts.filter((o) => o.buy === 0 && o.fromBox > 0).map((o) => item(o, false)),
      inventoryEmpty: 'В коробке нет планок ОЗУ.',
      groups: [
        { title: 'Новые в магазине', items: opts.filter((o) => o.buy > 0).map((o) => item(o, true)) },
        { title: 'Оставить меньше планок', items: opts.filter((o) => o.buy === 0 && o.fromBox === 0).map((o) => item(o, false)) },
      ],
      links: shopLink,
      footnote: `Датасет держится в памяти: средним заказам нужно от 16 ГБ, большим - от 32 ГБ.${board.ramSlots === 2 ? ' Больше двух планок - на плате с четырьмя слотами.' : ''}`,
    };
  }
  if (section === 'fans') {
    const p = PARTS.fan120;
    const specs = (n: number): Spec[] => [
      { k: 'Вентиляторов', v: n, unit: `из ${MAX_CASE_FANS}`, better: 'up' },
      { k: 'Карты под нагрузкой', v: gpuTemp(s) - (n - s.rig.pc.fans) * FAN_GPU_COOLING, unit: '°C', better: 'down' },
    ];
    return {
      title: 'Корпусные вентиляторы',
      current: { thumb: <PartThumb id="fan120" />, name: p.name, specs: specs(s.rig.pc.fans) },
      emptyText: '',
      inventory: [],
      inventoryEmpty: 'Запасных вентиляторов нет.',
      groups: [
        {
          title: 'Новые в магазине',
          items: [
        {
          key: 'fan120',
          thumb: <PartThumb id="fan120" />,
          name: `Ещё один: ${p.name.replace('Корпусный вентилятор ', '')}`,
          specs: specs(s.rig.pc.fans + 1),
          price: usd(p.retail ?? 0),
          reason: partProblem(s, 'fan120') ?? (s.cash < (p.retail ?? 0) ? `Не хватает ${usd((p.retail ?? 0) - s.cash)}` : null),
          label: 'Купить',
          onPick: () => setPending({ kind: 'buy', part: 'fan120' }),
            },
          ],
        },
      ],
      links: null,
      footnote: `Выше ${GPU_THROTTLE_TEMP} °C карты сбрасывают частоты.`,
    };
  }
  // Плата, блок питания, кулер
  const kind = section as 'board' | 'psu' | 'cooler';
  const currentId = kind === 'board' ? s.rig.pc.board : kind === 'psu' ? s.rig.pc.psu : s.rig.pc.cooler;
  const cur = PARTS[currentId];
  const others = Object.values(PARTS).filter((p) => p.kind === kind && p.id !== currentId);
  const inBox = others.filter((p) => s.rig.spare.includes(p.id));
  const inShop = others.filter((p) => !s.rig.spare.includes(p.id) && p.retail !== null);
  const note = (p: PartDef) => (p.kind === 'board' ? `Процессор ${p.cpu}` : undefined);
  const loss = (p: PartDef) => {
    if (p.kind !== 'board') return '';
    const l = boardSwapLoss(s, p.id);
    return [l.cards > 0 ? `${l.cards} карт(ы) уйдут в коробку` : '', l.sticks > 0 ? `${l.sticks} планки ОЗУ в коробку` : ''].filter(Boolean).join(', ');
  };
  const titles = { board: 'Материнская плата', psu: 'Блок питания', cooler: 'Кулер процессора' } as const;
  return {
    title: titles[kind],
    current: {
      thumb: <PartThumb id={currentId} />,
      name: cur.name,
      specs: partSpecs(s, cur),
      note: kind === 'psu' ? `Нагрузка ${psuLoad(s)} из ${cur.watts} Вт` : note(cur),
    },
    emptyText: '',
    inventory: inBox.map((p) => ({
      key: p.id,
      thumb: <PartThumb id={p.id} />,
      name: p.name,
      specs: partSpecs(s, p),
      note: [note(p), loss(p), 'Старая деталь уйдёт в коробку'].filter(Boolean).join('. '),
      reason: partProblem(s, p.id),
      label: 'Поставить',
      onPick: () => setPending({ kind: 'spare', part: p.id }),
    })),
    inventoryEmpty: kind === 'board' ? 'В коробке нет других плат.' : kind === 'psu' ? 'В коробке нет других блоков питания.' : 'В коробке нет других кулеров.',
    groups: [
      {
        title: 'Новые в магазине',
        items: inShop.map((p) => ({
      key: p.id,
      thumb: <PartThumb id={p.id} />,
      name: p.name,
      specs: partSpecs(s, p),
      note: [note(p), loss(p)].filter(Boolean).join('. ') || undefined,
      price: usd(p.retail ?? 0),
      reason: partProblem(s, p.id) ?? (s.cash < (p.retail ?? 0) ? `Не хватает ${usd((p.retail ?? 0) - s.cash)}` : null),
      label: 'Купить',
      onPick: () => setPending({ kind: 'buy', part: p.id }),
        })),
      },
    ],
    links: shopLink,
    footnote: kind === 'board' ? 'Больше слотов PCIe - больше карт. В корпус влезает 3 карты, на стенд 4, в стойку 6.' : undefined,
  };
}

/** Панель замены детали: слева то, что стоит, справа то, что лежит в коробке, ниже - новое в магазине. */
function SwapPanel({ s, selected, onBack, onOpen, setPending, error, onError }: { s: StoryState; selected: PcHotId; onBack: () => void; onOpen: (id: StoryWindowId) => void; setPending: (p: Pending) => void; error: string | null; onError: (e: string | null) => void }) {
  const v = buildView(s, selected, setPending, onError, onOpen);
  const base = v.current?.specs ?? null;
  return (
    <div className="ss-block swap">
      <div className="ss-head">
        {v.title}
        <button className="ss-link" onClick={onBack}>
          Все детали
        </button>
      </div>
      <div className="swap-cols">
        <section className="swap-cur">
          <div className="swap-h">Сейчас стоит</div>
          {v.current ? (
            <>
              <div className="swap-big">{v.current.thumb}</div>
              <div className="swap-name">{v.current.name}</div>
              <SpecList specs={v.current.specs} />
              {v.current.note && <div className="swap-note">{v.current.note}</div>}
              {v.current.actions && <div className="swap-cur-act">{v.current.actions}</div>}
            </>
          ) : (
            <>
              <div className="swap-big">
                <EmptyThumb />
              </div>
              <div className="swap-note">{v.emptyText}</div>
            </>
          )}
        </section>
        <section className="swap-inv">
          <div className="swap-h">В инвентаре</div>
          {v.inventory.length > 0 ? (
            v.inventory.map((it) => <SwapRow key={it.key} it={it} base={base} />)
          ) : (
            <div className="swap-empty">
              {v.inventoryEmpty}
              {v.links && <div className="pc-links">{v.links}</div>}
            </div>
          )}
          {v.groups
            .filter((g) => g.items.length > 0)
            .map((g) => (
              <div key={g.title}>
                <div className="swap-h sub">{g.title}</div>
                {g.items.map((it) => (
                  <SwapRow key={it.key} it={it} base={base} />
                ))}
              </div>
            ))}
          {v.inventory.length > 0 && v.links && <div className="pc-links">{v.links}</div>}
          <ErrorText error={error} />
          {v.footnote && <div className="pc-note">{v.footnote}</div>}
        </section>
      </div>
    </div>
  );
}

function BoxSection({ s, setPending }: { s: StoryState; setPending: (p: Pending) => void }) {
  if (s.rig.spare.length === 0) return null;
  const counts = new Map<PartId, number>();
  for (const id of s.rig.spare) counts.set(id, (counts.get(id) ?? 0) + 1);
  return (
    <div className="ss-block">
      <div className="ss-head">Коробка с деталями</div>
      {[...counts].map(([id, n]) => (
        <PartRow key={id} title={`${PARTS[id].name}${n > 1 ? ` × ${n}` : ''}`} spec={specOf(PARTS[id])} price={n > 1 ? `${usd(partResale(id))} за шт.` : usd(partResale(id))}>
          <button className="btn small" onClick={() => setPending({ kind: 'sell', part: id })}>
            Продать
          </button>
        </PartRow>
      ))}
    </div>
  );
}

function PendingConfirm({ s, p, onDone }: { s: StoryState; p: Pending; onDone: (error: string | null) => void }) {
  if (p.kind === 'swapGpu') {
    const out = s.rig.cards.find((c) => c.id === p.out);
    const inc = s.rig.cards.find((c) => c.id === p.in);
    if (!out || !inc) return null;
    const a = cardModel(out.model);
    const b = cardModel(inc.model);
    return (
      <ConfirmDialog
        title={`Замена: ${b.name}`}
        confirmLabel="Поставить"
        onClose={() => onDone(null)}
        onConfirm={() => {
          const r = storyStore.dispatch(storyActions.swapCard, p.out, p.in);
          onDone(r.ok ? null : r.error);
        }}
      >
        <div className="kv">
          <span>Снятая карта</span>
          <span>{a.name}, в коробку</span>
          <span>Мощность</span>
          <span className={b.tflops >= a.tflops ? 'good' : 'bad'}>
            {fmt(a.tflops)} → {fmt(b.tflops)} TFLOPS
          </span>
          <span>Память</span>
          <span className={b.vramGb >= a.vramGb ? 'good' : 'bad'}>
            {a.vramGb} → {b.vramGb} ГБ
          </span>
          <span>Блок питания</span>
          <span>
            {psuLoad(s)} → {psuLoad(s) - a.watts + b.watts} из {psuOf(s).watts} Вт
          </span>
          <span>Цена</span>
          <span>из коробки, бесплатно</span>
        </div>
      </ConfirmDialog>
    );
  }
  if (p.kind === 'ram') {
    const o = p.plan;
    return (
      <ConfirmDialog
        title={`ОЗУ: ${o.count} × ${PARTS[o.ram].gb} ГБ`}
        confirmLabel={o.cost > 0 ? 'Купить и поставить' : 'Поставить'}
        onClose={() => onDone(null)}
        onConfirm={() => {
          const r = storyStore.dispatch(storyActions.setRam, o.ram, o.count);
          onDone(r.ok ? null : r.error);
        }}
      >
        <div className="kv">
          <span>Было</span>
          <span>{ramText(s)}</span>
          <span>Станет</span>
          <span>{o.gb} ГБ</span>
          <span>Цена</span>
          <span>{o.cost > 0 ? usd(o.cost) : 'бесплатно'}</span>
          {o.toBox > 0 && (
            <>
              <span>Снятые планки</span>
              <span>{o.toBox} шт. в коробку</span>
            </>
          )}
          {o.cost > 0 && (
            <>
              <span>Останется денег</span>
              <span className={s.cash - o.cost < 0 ? 'bad' : undefined}>{usd(s.cash - o.cost)}</span>
            </>
          )}
        </div>
      </ConfirmDialog>
    );
  }
  const part = PARTS[p.part];
  if (p.kind === 'sell') {
    return (
      <ConfirmDialog
        title={`Продажа: ${part.name}`}
        confirmLabel="Продать"
        danger
        onClose={() => onDone(null)}
        onConfirm={() => {
          const r = storyStore.dispatch(storyActions.sellSpare, p.part);
          onDone(r.ok ? null : r.error);
        }}
      >
        <div className="kv">
          <span>Гоша даст</span>
          <span className="good">{usd(partResale(p.part))}</span>
        </div>
      </ConfirmDialog>
    );
  }
  const price = p.kind === 'buy' ? (part.retail ?? 0) : 0;
  const loss = part.kind === 'board' ? boardSwapLoss(s, p.part) : null;
  const old = part.kind === 'board' ? s.rig.pc.board : part.kind === 'psu' ? s.rig.pc.psu : part.kind === 'cooler' ? s.rig.pc.cooler : null;
  return (
    <ConfirmDialog
      title={`${p.kind === 'buy' ? 'Покупка' : 'Замена'}: ${part.name}`}
      confirmLabel={p.kind === 'buy' ? (part.kind === 'fan' ? 'Купить' : 'Купить и поставить') : 'Поставить'}
      onClose={() => onDone(null)}
      onConfirm={() => {
        const r = p.kind === 'buy' ? storyStore.dispatch(storyActions.buyPart, p.part) : storyStore.dispatch(storyActions.installSpare, p.part);
        onDone(r.ok ? null : r.error);
      }}
    >
      <div className="kv">
        <span>Цена</span>
        <span>{price > 0 ? usd(price) : 'из коробки, бесплатно'}</span>
        {old && (
          <>
            <span>Снятая деталь</span>
            <span>{PARTS[old].name}, в коробку</span>
          </>
        )}
        {loss && loss.cards > 0 && (
          <>
            <span>Видеокарты</span>
            <span className="bad">{loss.cards} в коробку: слотов меньше</span>
          </>
        )}
        {loss && loss.sticks > 0 && (
          <>
            <span>Планки ОЗУ</span>
            <span className="bad">{loss.sticks} в коробку</span>
          </>
        )}
        {price > 0 && (
          <>
            <span>Останется денег</span>
            <span className={s.cash - price < 0 ? 'bad' : undefined}>{usd(s.cash - price)}</span>
          </>
        )}
      </div>
    </ConfirmDialog>
  );
}

/** Панель сборки: сводка, список деталей или панель замены выбранной детали, коробка. */
export function PcPanel({ s, selected, onSelect, onOpen }: { s: StoryState; selected: PcHotId | null; onSelect: (id: PcHotId | null) => void; onOpen: (id: StoryWindowId) => void }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const section = sectionOf(selected);
  const psu = psuOf(s);
  const gt = gpuTemp(s);
  const ct = cpuTemp(s);
  return (
    <aside className={`story-side pc-panel${section ? ' wide' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
      <div className="ss-block">
        <div className="ss-head">Системный блок</div>
        <div className={section ? 'ss-grid2' : undefined}>
          <Row k="Видеокарты" v={`${installedCards(s).length} из ${slotsOf(s)}`} />
          <Row k="ОЗУ" v={`${ramGb(s)} ГБ`} />
          <div>
            <Row k="Блок питания" v={`${psuLoad(s)} из ${psu.watts} Вт`} cls={psuLoad(s) > (psu.watts ?? 0) ? 'ss-bad' : undefined} />
            <Meter value={psuLoad(s)} max={psu.watts ?? 1} warnAt={0.9} />
          </div>
          <Row k="Карты под нагрузкой" v={`${gt} °C`} cls={gt > GPU_THROTTLE_TEMP ? 'ss-bad' : gt > GPU_THROTTLE_TEMP - 4 ? 'ss-warn' : undefined} />
          <Row k="Процессор под нагрузкой" v={`${ct} °C`} cls={ct > CPU_THROTTLE_TEMP ? 'ss-bad' : ct > CPU_THROTTLE_TEMP - 4 ? 'ss-warn' : undefined} />
        </div>
      </div>
      {section && selected ? (
        <SwapPanel
          s={s}
          selected={selected}
          onBack={() => {
            setError(null);
            onSelect(null);
          }}
          onOpen={onOpen}
          setPending={setPending}
          error={error}
          onError={setError}
        />
      ) : (
        <div className="ss-block">
          <div className="ss-head">Детали</div>
          <div className="pc-list">
            {SECTIONS.map((x) => (
              <button key={x.id} className="pc-item" onClick={() => onSelect(x.hot)}>
                <span>{x.title}</span>
                <span className="pc-item-v">
                  {x.id === 'gpu'
                    ? `${installedCards(s).length} из ${slotsOf(s)}`
                    : x.id === 'ram'
                      ? `${ramGb(s)} ГБ`
                      : x.id === 'board'
                        ? boardOf(s).name.split(' ').slice(0, 3).join(' ')
                        : x.id === 'psu'
                          ? `${psu.watts} Вт`
                          : x.id === 'cooler'
                            ? PARTS[s.rig.pc.cooler].name.replace('Боксовый кулер AMB Wraith', 'Боксовый')
                            : `${s.rig.pc.fans} шт.`}
                </span>
              </button>
            ))}
          </div>
          <div className="pc-hint">Нажмите на деталь в корпусе или в списке: откроется замена из коробки.</div>
        </div>
      )}
      {!section && <BoxSection s={s} setPending={setPending} />}
      {pending && (
        <PendingConfirm
          s={s}
          p={pending}
          onDone={(e) => {
            setPending(null);
            setError(e);
          }}
        />
      )}
    </aside>
  );
}

// ---------- Схема корпуса без 3D ----------

/** Простая схема корпуса сбоку: плата, процессор, ОЗУ, слоты PCIe, блок питания, вентиляторы. Нажатие выбирает деталь. */
export function CaseDiagram({ s, selected, onSelect }: { s: StoryState; selected: PcHotId | null; onSelect: (id: PcHotId) => void }) {
  const board = boardOf(s);
  const cards = installedCards(s);
  const sel = sectionOf(selected);
  const cls = (sec: Section) => `cd-part${sel === sec ? ' on' : ''}`;
  const pcie = Math.min(6, Math.max(slotsOf(s), cards.length));
  const rowH = Math.min(46, 150 / Math.max(1, pcie));
  return (
    <svg className="case-diagram" viewBox="0 0 420 440" role="group" aria-label="Схема системного блока">
      <rect x="4" y="4" width="412" height="432" rx="3" className="cd-case" />
      <g className={cls('board')} onClick={() => onSelect('board')}>
        <rect x="150" y="24" width="240" height={board.form === 'matx' ? 240 : 290} rx="2" />
        <text x="380" y="44" textAnchor="end">{board.name}</text>
      </g>
      <g className={cls('cooler')} onClick={() => onSelect('cooler')}>
        <rect x="250" y="60" width="80" height="80" rx="2" />
        <text x="290" y="104" textAnchor="middle">Кулер</text>
      </g>
      <g className={cls('ram')} onClick={() => onSelect('ram')}>
        {Array.from({ length: board.ramSlots ?? 0 }, (_, i) => (
          <rect key={i} x={226 - i * 9} y="56" width="6" height="110" className={i < s.rig.pc.ramCount ? 'cd-fill' : 'cd-slot'} />
        ))}
        <text x="226" y="182" textAnchor="end">ОЗУ {ramGb(s)} ГБ</text>
      </g>
      {Array.from({ length: Math.max(pcie, 1) }, (_, i) => {
        const c = cards[i];
        const y = 196 + i * rowH;
        return (
          <g key={i} className={cls('gpu')} onClick={() => onSelect(`gpu${i}` as PcHotId)}>
            <rect x="110" y={y} width="270" height={rowH - 8} rx="2" className={c ? 'cd-fill' : 'cd-slot'} />
            <text x="120" y={y + rowH / 2 + 1}>{c ? cardModel(c.model).name : i < (board.pcie ?? 0) ? `Слот ${i + 1} свободен` : 'Нет слота'}</text>
          </g>
        );
      })}
      <g className={cls('psu')} onClick={() => onSelect('psu')}>
        <rect x="230" y="350" width="170" height="70" rx="2" />
        <text x="315" y="382" textAnchor="middle">{psuOf(s).watts} Вт</text>
        <text x="315" y="402" textAnchor="middle">{psuLoad(s)} Вт нагрузка</text>
      </g>
      <g className={cls('fans')} onClick={() => onSelect('fans')}>
        {[0, 1, 2, 3].map((i) => (
          <circle key={i} cx={i < 2 ? 40 : i === 2 ? 396 : 120} cy={i === 0 ? 110 : i === 1 ? 200 : i === 2 ? 70 : 24} r="16" className={i < s.rig.pc.fans ? 'cd-fill' : 'cd-slot'} />
        ))}
        <text x="40" y="244" textAnchor="middle">Вентиляторы</text>
      </g>
    </svg>
  );
}
