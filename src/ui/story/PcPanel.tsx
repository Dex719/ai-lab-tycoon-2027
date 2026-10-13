// Режим «История», глава 1: системный блок - панель сборки справа (что стоит, что можно поменять) и 2D-схема корпуса
// для режима «Без 3D». Всё, что стоит денег, проходит через подтверждение.

import { useState, type ReactNode } from 'react';
import { MAX_CASE_FANS, PARTS, type PartDef, type PartId } from '../../data/story/parts';
import { CPU_THROTTLE_TEMP, GPU_THROTTLE_TEMP } from '../../data/story/parts';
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
  | { kind: 'ram'; plan: RamPlan };

// ---------- Разделы ----------

function GpuSection({ s, onOpen, onError }: { s: StoryState; onOpen: (id: StoryWindowId) => void; onError: (e: string | null) => void }) {
  const cards = installedCards(s);
  const boxed = boxedCards(s);
  const slots = slotsOf(s);
  const act = (fn: typeof storyActions.mountCard, id: string) => {
    const r = storyStore.dispatch(fn, id);
    onError(r.ok ? null : r.error);
  };
  const line = (c: OwnedCard) => {
    const m = cardModel(c.model);
    return `${fmtTf(m.tflops)} TFLOPS, ${m.vramGb} ГБ, ${m.watts} Вт${c.used ? ', с рук' : ''}`;
  };
  return (
    <>
      <div className="pc-sub">
        В слотах {cards.length} из {slots}
        {s.rig.stage !== 'case' && <span className="muted-d"> (карты на подставке, в плату идут райзеры)</span>}
      </div>
      {cards.map((c, i) => (
        <PartRow key={c.id} title={`${i + 1}. ${cardModel(c.model).name}`} spec={line(c)} price={c.on ? <span className="pc-ok">Работает</span> : <span className="pc-off">Выключена</span>}>
          <button className="btn small" onClick={() => act(storyActions.toggleCard, c.id)}>
            {c.on ? 'Выключить' : 'Включить'}
          </button>
          <button className="btn small" onClick={() => act(storyActions.unmountCard, c.id)}>
            Снять
          </button>
        </PartRow>
      ))}
      {Array.from({ length: Math.max(0, slots - cards.length) }, (_, i) => (
        <div key={i} className="pc-empty">
          Слот {cards.length + i + 1} свободен
        </div>
      ))}
      {boxed.length > 0 && <div className="pc-sub">В коробке</div>}
      {boxed.map((c) => (
        <PartRow key={c.id} title={cardModel(c.model).name} spec={line(c)} price="">
          <GuardButton className="btn small primary" reason={placeProblem(s, c.model)} onClick={() => act(storyActions.mountCard, c.id)}>
            Поставить
          </GuardButton>
        </PartRow>
      ))}
      <div className="pc-links">
        <button className="btn small" onClick={() => onOpen('shop')}>
          Новые карты в магазине
        </button>
        {s.scenes.flags.fleaOpen && (
          <button className="btn small" onClick={() => onOpen('flea')}>
            Барахолка
          </button>
        )}
      </div>
    </>
  );
}

function RamSection({ s, setPending }: { s: StoryState; setPending: (p: Pending) => void }) {
  const board = boardOf(s);
  return (
    <>
      <Row k="Стоит" v={ramText(s)} />
      <Row k="Занято слотов" v={`${s.rig.pc.ramCount} из ${board.ramSlots}`} />
      <div className="pc-note">Датасет держится в памяти: средним заказам нужно от 16 ГБ, большим - от 32 ГБ.</div>
      <div className="pc-sub">Поменять</div>
      {ramOptions(s).map((o) => (
        <PartRow
          key={`${o.ram}-${o.count}`}
          title={`${o.count} × ${PARTS[o.ram].gb} ГБ = ${o.gb} ГБ`}
          spec={[o.buy > 0 ? `купить ${o.buy} шт.` : '', o.fromBox > 0 ? `из коробки ${o.fromBox} шт.` : '', o.toBox > 0 ? `в коробку ${o.toBox} шт.` : ''].filter(Boolean).join(', ')}
          price={o.cost > 0 ? usd(o.cost) : 'бесплатно'}
        >
          <GuardButton className="btn small primary" reason={ramProblem(s, o.ram, o.count)} onClick={() => setPending({ kind: 'ram', plan: o })}>
            Поставить
          </GuardButton>
        </PartRow>
      ))}
      {board.ramSlots === 2 && <div className="pc-note">Больше двух планок - на плате с четырьмя слотами.</div>}
    </>
  );
}

function PartSection({ s, kind, setPending }: { s: StoryState; kind: 'board' | 'psu' | 'cooler'; setPending: (p: Pending) => void }) {
  const current = kind === 'board' ? s.rig.pc.board : kind === 'psu' ? s.rig.pc.psu : s.rig.pc.cooler;
  const cur = PARTS[current];
  const all = Object.values(PARTS).filter((p) => p.kind === kind && p.id !== current);
  return (
    <>
      <Row k="Стоит" v={cur.name} />
      {kind === 'board' && <Row k="Слоты" v={`PCIe ${cur.pcie}, ОЗУ ${cur.ramSlots}`} />}
      {kind === 'board' && <Row k="Процессор" v={cur.cpu} />}
      {kind === 'psu' && (
        <>
          <Row k="Нагрузка" v={`${psuLoad(s)} из ${cur.watts} Вт`} />
          <Meter value={psuLoad(s)} max={cur.watts ?? 1} warnAt={0.9} />
        </>
      )}
      {kind === 'cooler' && <Row k="Процессор под нагрузкой" v={`${cpuTemp(s)} °C`} cls={cpuTemp(s) > CPU_THROTTLE_TEMP ? 'ss-bad' : undefined} />}
      <div className="pc-sub">Поменять</div>
      {all.map((p) => {
        const inBox = s.rig.spare.includes(p.id);
        const problem = partProblem(s, p.id);
        if (!inBox && p.retail === null) return null;
        return (
          <PartRow key={p.id} title={p.name} spec={specOf(p)} price={inBox ? 'в коробке' : usd(p.retail ?? 0)}>
            <GuardButton
              className="btn small primary"
              reason={problem ?? (!inBox && s.cash < (p.retail ?? 0) ? `Не хватает ${usd((p.retail ?? 0) - s.cash)}` : null)}
              onClick={() => setPending(inBox ? { kind: 'spare', part: p.id } : { kind: 'buy', part: p.id })}
            >
              {inBox ? 'Поставить' : 'Купить'}
            </GuardButton>
          </PartRow>
        );
      })}
      {kind === 'board' && <div className="pc-note">Больше слотов PCIe - больше карт. В корпус влезает 3 карты, на стенд 4, в стойку 6.</div>}
    </>
  );
}

function FanSection({ s, setPending }: { s: StoryState; setPending: (p: Pending) => void }) {
  const p = PARTS.fan120;
  return (
    <>
      <Row k="Стоит" v={`${s.rig.pc.fans} из ${MAX_CASE_FANS}`} />
      <Row k="Карты под нагрузкой" v={`${gpuTemp(s)} °C`} cls={gpuTemp(s) > GPU_THROTTLE_TEMP ? 'ss-bad' : undefined} />
      <div className="pc-note">Каждый вентилятор: карты в корпусе на 3 °C холоднее, процессор на 1,5 °C. Выше {GPU_THROTTLE_TEMP} °C карты сбрасывают частоты.</div>
      <PartRow title={p.name} spec="120 мм" price={usd(p.retail ?? 0)}>
        <GuardButton
          className="btn small primary"
          reason={partProblem(s, 'fan120') ?? (s.cash < (p.retail ?? 0) ? 'Не хватает денег' : null)}
          onClick={() => setPending({ kind: 'buy', part: 'fan120' })}
        >
          Купить
        </GuardButton>
      </PartRow>
    </>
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
          <span>{usd(o.cost)}</span>
          {o.toBox > 0 && (
            <>
              <span>Снятые планки</span>
              <span>{o.toBox} шт. в коробку</span>
            </>
          )}
          <span>Останется денег</span>
          <span className={s.cash - o.cost < 0 ? 'bad' : undefined}>{usd(s.cash - o.cost)}</span>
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

/** Панель сборки: сводка, список деталей, раздел выбранной детали, коробка. */
export function PcPanel({ s, selected, onSelect, onOpen }: { s: StoryState; selected: PcHotId | null; onSelect: (id: PcHotId | null) => void; onOpen: (id: StoryWindowId) => void }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const section = sectionOf(selected);
  const psu = psuOf(s);
  const gt = gpuTemp(s);
  const ct = cpuTemp(s);
  const title = SECTIONS.find((x) => x.id === section)?.title;
  return (
    <aside className="story-side pc-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ss-block">
        <div className="ss-head">Системный блок</div>
        <Row k="Видеокарты" v={`${installedCards(s).length} из ${slotsOf(s)}`} />
        <Row k="ОЗУ" v={`${ramGb(s)} ГБ`} />
        <Row k="Блок питания" v={`${psuLoad(s)} из ${psu.watts} Вт`} cls={psuLoad(s) > (psu.watts ?? 0) ? 'ss-bad' : undefined} />
        <Meter value={psuLoad(s)} max={psu.watts ?? 1} warnAt={0.9} />
        <Row k="Карты под нагрузкой" v={`${gt} °C`} cls={gt > GPU_THROTTLE_TEMP ? 'ss-bad' : gt > GPU_THROTTLE_TEMP - 4 ? 'ss-warn' : undefined} />
        <Row k="Процессор под нагрузкой" v={`${ct} °C`} cls={ct > CPU_THROTTLE_TEMP ? 'ss-bad' : ct > CPU_THROTTLE_TEMP - 4 ? 'ss-warn' : undefined} />
      </div>
      {section ? (
        <div className="ss-block">
          <div className="ss-head">
            {title}
            <button className="ss-link" onClick={() => onSelect(null)}>
              Все детали
            </button>
          </div>
          {section === 'gpu' && <GpuSection s={s} onOpen={onOpen} onError={setError} />}
          {section === 'ram' && <RamSection s={s} setPending={setPending} />}
          {(section === 'board' || section === 'psu' || section === 'cooler') && <PartSection s={s} kind={section} setPending={setPending} />}
          {section === 'fans' && <FanSection s={s} setPending={setPending} />}
          <ErrorText error={error} />
        </div>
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
          <div className="pc-hint">Нажмите на деталь в корпусе или в списке.</div>
        </div>
      )}
      <BoxSection s={s} setPending={setPending} />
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
