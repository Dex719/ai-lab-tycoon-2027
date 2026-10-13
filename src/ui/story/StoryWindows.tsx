// Режим «История», глава 1: окна «Заказы», «Магазин», «Барахолка», «Железо».

import { useState, type ReactNode } from 'react';
import { CARD_MODELS, FAN_COOLING, FAN_PRICE, RIG_STAGE_DEFS, type CardModel, type CardModelId } from '../../data/story/hardware';
import { SELLERS } from '../../data/story/sellers';
import { PARTS, type PartId } from '../../data/story/parts';
import { buyProblem, itemName, offerBlurb, offerOpen } from '../../sim/story/flea';
import { partProblem, ramOptions, ramProblem, type RamPlan } from '../../sim/story/pc';
import { ACTIVE_COMPUTE_MAX, PARTNER_CUT, playerPay, takeProblem } from '../../sim/story/jobs';
import {
  cardModel,
  cpuThrottled,
  effectiveTflops,
  installedCards,
  psuLoad,
  psuOf,
  ramGb,
  loadWatts,
  maxVram,
  nextStage,
  placeProblem,
  powerLimit,
  resalePrice,
  roomTemp,
  shopCards,
  shopSince,
  slotsOf,
  throttled,
} from '../../sim/story/rig';
import { usd } from '../../sim/story/state';
import type { FleaOffer, Job, StoryState } from '../../sim/story/types';
import { daysWord } from '../../sim/text';
import { formatDateShort } from '../../sim/time';
import { ConfirmDialog, ErrorText, GuardButton, NewBadge, ProgressBar, Tabs } from '../components/common';
import { storyActions, storyStore } from './storyStore';

export type StoryWindowId = 'jobs' | 'shop' | 'flea' | 'rig';

const fmtTf = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
const fmtW = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} Вт`;
const days = (n: number) => daysWord(n);

/** Сеть под нагрузкой после покупки карты: «1 050 / 1 000 Вт». */
function powerAfter(s: StoryState, model: CardModelId): { watts: number; limit: number } {
  const extra = CARD_MODELS[model].watts * (s.rig.eco ? 0.7 : 1);
  return { watts: loadWatts(s, true) + extra, limit: powerLimit(s) };
}

function PowerAfterRow({ s, model }: { s: StoryState; model: CardModelId }) {
  const { watts, limit } = powerAfter(s, model);
  const cls = watts > limit ? 'bad' : watts >= limit * 0.85 ? 'warn' : undefined;
  const psu = psuLoad(s, CARD_MODELS[model].watts * (s.rig.eco ? 0.7 : 1));
  const psuMax = psuOf(s).watts ?? 0;
  return (
    <>
      <span>Сеть под нагрузкой после покупки</span>
      <span className={cls}>
        {fmtW(watts)} из {fmtW(limit)}
      </span>
      <span>Блок питания после покупки</span>
      <span className={psu > psuMax ? 'bad' : undefined}>
        {fmtW(psu)} из {fmtW(psuMax)}
      </span>
    </>
  );
}

function BuyConfirm(props: { title: string; price: number; s: StoryState; model?: CardModelId; extra?: ReactNode; label: string; onConfirm: () => void; onClose: () => void }) {
  const { s, price, model } = props;
  const after = model ? powerAfter(s, model) : null;
  return (
    <ConfirmDialog title={props.title} confirmLabel={props.label} onConfirm={props.onConfirm} onClose={props.onClose}>
      <div className="kv">
        <span>Цена</span>
        <span>{usd(price)}</span>
        <span>Останется денег</span>
        <span className={s.cash - price < 0 ? 'bad' : undefined}>{usd(s.cash - price)}</span>
        {model && <PowerAfterRow s={s} model={model} />}
        {props.extra}
      </div>
      {after && after.watts > after.limit && <div className="error">Под нагрузкой автомат выбьет. Нужен экономный режим или меньше карт.</div>}
    </ConfirmDialog>
  );
}

// ---------- Заказы ----------

function estimateDays(s: StoryState, j: Job): number | null {
  if (j.kind === 'manual') return Math.ceil(j.work - j.done);
  const tf = effectiveTflops(s);
  if (tf <= 0) return null;
  const gpuJobs = Math.max(1, s.jobs.active.filter((x) => x.kind !== 'manual' && x.id !== j.id).length + 1);
  return Math.ceil(((j.work - j.done) * gpuJobs) / tf);
}

function JobReq({ s, j }: { s: StoryState; j: Job }) {
  if (j.kind === 'manual') return <span>Руками, без карты</span>;
  return (
    <span>
      Карта от {j.vramGb} ГБ
      {j.ramGb > 0 && (
        <>
          , <span className={ramGb(s) < j.ramGb ? 'bad' : undefined}>ОЗУ от {j.ramGb} ГБ</span>
        </>
      )}
    </span>
  );
}

export function JobsWindow({ s }: { s: StoryState }) {
  const [tab, setTab] = useState<'board' | 'active'>('board');
  const [cancel, setCancel] = useState<Job | null>(null);
  const tf = effectiveTflops(s);
  return (
    <div className="sw-body">
      <Tabs
        tabs={[
          { id: 'board', label: `Биржа (${s.jobs.board.length})` },
          { id: 'active', label: `В работе (${s.jobs.active.length})` },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="sw-summary">
        <span>
          Мощность карт: <b>{fmtTf(tf)} TFLOPS</b>
        </span>
        <span>
          Видеопамять: <b>до {maxVram(s)} ГБ</b>
        </span>
        <span>
          ОЗУ: <b>{ramGb(s)} ГБ</b>
        </span>
        <span>
          Рейтинг: <b>{s.rating.toFixed(1).replace('.', ',')} из 5</b>
        </span>
        {s.scenes.flags.partner && <span className="muted">Тимуру {Math.round(PARTNER_CUT * 100)} % с заказов на картах</span>}
      </div>
      {tab === 'board' ? (
        s.jobs.board.length === 0 ? (
          <div className="sw-empty">Новых заказов пока нет. Они появляются каждые 2-3 дня.</div>
        ) : (
          <table className="grid sw-table">
            <thead>
              <tr>
                <th>Заказ</th>
                <th>Нужно</th>
                <th className="num">На ваших картах</th>
                <th className="num">Срок</th>
                <th className="num">Оплата</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {s.jobs.board.map((j) => {
                const est = estimateDays(s, j);
                const late = est !== null && est > j.days;
                return (
                  <tr key={j.id}>
                    <td className="sw-wrap">
                      <div className="sw-t">{j.title}</div>
                      <div className="sw-m">{j.client}</div>
                    </td>
                    <td>
                      <JobReq s={s} j={j} />
                    </td>
                    <td className={`num${late ? ' bad' : ''}`}>{est === null ? 'нет карт' : `≈ ${days(est)}`}</td>
                    <td className="num">{days(j.days)}</td>
                    <td className="num">
                      <b>{usd(playerPay(s, j))}</b>
                    </td>
                    <td className="num">
                      <GuardButton className="btn small primary" reason={takeProblem(s, j)} onClick={() => storyStore.dispatch(storyActions.takeJob, j.id)}>
                        Взять
                      </GuardButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )
      ) : s.jobs.active.length === 0 ? (
        <div className="sw-empty">Заказов в работе нет. Возьмите заказ на вкладке «Биржа».</div>
      ) : (
        <div className="sw-cards">
          {s.jobs.active.map((j) => {
            const left = (j.deadlineDay ?? s.day) - s.day;
            const est = j.kind === 'contest' ? null : estimateDays(s, j);
            const late = est !== null && est > left;
            const noCard = j.kind !== 'manual' && maxVram(s) < j.vramGb;
            const noRam = j.kind !== 'manual' && ramGb(s) < j.ramGb;
            return (
              <div className="card sw-job" key={j.id}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <div className="sw-t">{j.title}</div>
                    <div className="sw-m">{j.client}</div>
                  </div>
                  <div className="sw-pay">{j.kind === 'contest' ? 'Призы до $3 500' : usd(playerPay(s, j))}</div>
                </div>
                <ProgressBar value={j.done / j.work} />
                <div className="sw-job-foot">
                  {j.kind === 'contest' ? (
                    <span>Результат {fmtTf(j.done)} из {fmtTf(j.work)} до 3-го места</span>
                  ) : (
                    <span>
                      Готово {Math.round((j.done / j.work) * 100)} %{est !== null && ` · ещё ≈ ${days(est)}`}
                    </span>
                  )}
                  <span className={late ? 'bad' : undefined}>До срока {days(Math.max(0, left))}</span>
                  <button className="btn small" onClick={() => setCancel(j)}>
                    {j.kind === 'contest' ? 'Выйти' : 'Отказаться'}
                  </button>
                </div>
                {noCard && <div className="error">Нет включённой карты с памятью от {j.vramGb} ГБ: заказ стоит.</div>}
                {noRam && !noCard && <div className="error">В компьютере {ramGb(s)} ГБ ОЗУ, а нужно от {j.ramGb} ГБ: заказ стоит.</div>}
                {late && !noCard && !noRam && <div className="error">Не успеваете к сроку: нужна мощность или меньше заказов.</div>}
              </div>
            );
          })}
          <div className="muted small">Карты делят мощность между заказами поровну. Одновременно - до {ACTIVE_COMPUTE_MAX} заказов на картах и один ручной.</div>
        </div>
      )}
      {cancel && (
        <ConfirmDialog
          title="Отказ от заказа"
          confirmLabel="Отказаться"
          danger
          onClose={() => setCancel(null)}
          onConfirm={() => {
            storyStore.dispatch(storyActions.cancelJob, cancel.id);
            setCancel(null);
          }}
        >
          <div className="kv">
            <span>Заказ</span>
            <span>{cancel.title}</span>
            <span>Рейтинг</span>
            <span className="bad">{cancel.kind === 'contest' ? 'без изменений' : '−0,3'}</span>
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}

// ---------- Магазин ----------

function CardSpecs({ m }: { m: CardModel }) {
  return (
    <>
      <td className="num">{fmtTf(m.tflops)}</td>
      <td className="num">{m.vramGb} ГБ</td>
      <td className="num">{fmtW(m.watts)}</td>
    </>
  );
}

export function ShopWindow({ s }: { s: StoryState }) {
  const [buy, setBuy] = useState<CardModelId | null>(null);
  const [stageBuy, setStageBuy] = useState(false);
  const [fanBuy, setFanBuy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cards = shopCards(s);
  const next = nextStage(s);
  return (
    <div className="sw-body">
      <div className="sw-head">Fermi Store - новые карты с гарантией</div>
      <table className="grid sw-table">
        <thead>
          <tr>
            <th>Карта</th>
            <th className="num">TFLOPS</th>
            <th className="num">Память</th>
            <th className="num">Питание</th>
            <th className="num">Цена</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {cards.map((m) => {
            const reason = placeProblem(s, m.id) ?? (s.cash < (m.retail ?? 0) ? `Не хватает ${usd((m.retail ?? 0) - s.cash)}` : null);
            return (
              <tr key={m.id}>
                <td>
                  {m.name}
                  <NewBadge day={s.day} since={shopSince(m)} />
                </td>
                <CardSpecs m={m} />
                <td className="num">
                  <b>{usd(m.retail ?? 0)}</b>
                </td>
                <td className="num">
                  <GuardButton className="btn small primary" reason={reason} onClick={() => setBuy(m.id)}>
                    Купить
                  </GuardButton>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="sw-head" style={{ marginTop: 16 }}>
        Для комнаты
      </div>
      <table className="grid sw-table">
        <tbody>
          {next && (
            <tr>
              <td className="sw-wrap">
                <div className="sw-t">{RIG_STAGE_DEFS[next].name}</div>
                <div className="sw-m">{RIG_STAGE_DEFS[next].description}</div>
              </td>
              <td className="num">
                <b>{usd(RIG_STAGE_DEFS[next].price)}</b>
              </td>
              <td className="num">
                <GuardButton
                  className="btn small primary"
                  reason={s.cash < RIG_STAGE_DEFS[next].price ? `Не хватает ${usd(RIG_STAGE_DEFS[next].price - s.cash)}` : null}
                  onClick={() => setStageBuy(true)}
                >
                  Купить
                </GuardButton>
              </td>
            </tr>
          )}
          <tr>
            <td className="sw-wrap">
              <div className="sw-t">Напольный вентилятор</div>
              <div className="sw-m">В комнате на {FAN_COOLING} °C прохладнее: карты не сбрасывают частоты от жары.</div>
            </td>
            <td className="num">
              <b>{usd(FAN_PRICE)}</b>
            </td>
            <td className="num">
              {s.rig.fan ? (
                <span className="good">Стоит</span>
              ) : (
                <GuardButton className="btn small primary" reason={s.cash < FAN_PRICE ? 'Не хватает денег' : null} onClick={() => setFanBuy(true)}>
                  Купить
                </GuardButton>
              )}
            </td>
          </tr>
        </tbody>
      </table>
      <ShopParts s={s} onError={setError} />
      <ErrorText error={error} />
      {buy && (
        <BuyConfirm
          title={`Покупка: ${CARD_MODELS[buy].name}`}
          label="Купить"
          price={CARD_MODELS[buy].retail ?? 0}
          s={s}
          model={buy}
          extra={
            <>
              <span>Место</span>
              <span>
                {RIG_STAGE_DEFS[s.rig.stage].name}, {s.rig.cards.length + 1} из {slotsOf(s)}
              </span>
            </>
          }
          onClose={() => setBuy(null)}
          onConfirm={() => {
            const r = storyStore.dispatch(storyActions.buyShopCard, buy);
            setError(r.ok ? null : r.error);
            setBuy(null);
          }}
        />
      )}
      {stageBuy && next && (
        <BuyConfirm
          title={`Покупка: ${RIG_STAGE_DEFS[next].name}`}
          label="Купить"
          price={RIG_STAGE_DEFS[next].price}
          s={s}
          extra={
            <>
              <span>Мест для карт</span>
              <span>
                {slotsOf(s)} → {RIG_STAGE_DEFS[next].slots}
              </span>
            </>
          }
          onClose={() => setStageBuy(false)}
          onConfirm={() => {
            const r = storyStore.dispatch(storyActions.buyStage, next);
            setError(r.ok ? null : r.error);
            setStageBuy(false);
          }}
        />
      )}
      {fanBuy && (
        <BuyConfirm
          title="Покупка: напольный вентилятор"
          label="Купить"
          price={FAN_PRICE}
          s={s}
          onClose={() => setFanBuy(false)}
          onConfirm={() => {
            const r = storyStore.dispatch(storyActions.buyFan);
            setError(r.ok ? null : r.error);
            setFanBuy(false);
          }}
        />
      )}
    </div>
  );
}

/** Комплектующие системного блока: покупка сразу ставит деталь, старая уходит в коробку. */
function ShopParts({ s, onError }: { s: StoryState; onError: (e: string | null) => void }) {
  const [buy, setBuy] = useState<PartId | null>(null);
  const [ram, setRam] = useState<RamPlan | null>(null);
  const parts = Object.values(PARTS).filter((p) => p.retail !== null && p.kind !== 'ram' && p.id !== s.rig.pc.board && p.id !== s.rig.pc.psu && p.id !== s.rig.pc.cooler);
  const rams = ramOptions(s).filter((o) => o.buy > 0);
  const kindName = { board: 'Материнская плата', psu: 'Блок питания', cooler: 'Кулер', fan: 'Вентилятор', ram: 'ОЗУ' } as const;
  return (
    <>
      <div className="sw-head" style={{ marginTop: 16 }}>
        Комплектующие
      </div>
      <table className="grid sw-table">
        <tbody>
          {parts.map((p) => (
            <tr key={p.id}>
              <td className="sw-wrap">
                <div className="sw-t">{p.name}</div>
                <div className="sw-m">
                  {kindName[p.kind]}. {partSpec(p.id)}
                </div>
              </td>
              <td className="num">
                <b>{usd(p.retail ?? 0)}</b>
              </td>
              <td className="num">
                <GuardButton
                  className="btn small primary"
                  reason={partProblem(s, p.id) ?? (s.cash < (p.retail ?? 0) ? `Не хватает ${usd((p.retail ?? 0) - s.cash)}` : null)}
                  onClick={() => setBuy(p.id)}
                >
                  Купить
                </GuardButton>
              </td>
            </tr>
          ))}
          {rams.map((o) => (
            <tr key={`${o.ram}-${o.count}`}>
              <td className="sw-wrap">
                <div className="sw-t">
                  ОЗУ {o.count} × {PARTS[o.ram].gb} ГБ = {o.gb} ГБ
                </div>
                <div className="sw-m">
                  Corsar Vendetta DDR4, купить {o.buy} шт.{o.toBox > 0 ? `, снятые ${o.toBox} шт. в коробку` : ''}
                </div>
              </td>
              <td className="num">
                <b>{usd(o.cost)}</b>
              </td>
              <td className="num">
                <GuardButton className="btn small primary" reason={ramProblem(s, o.ram, o.count)} onClick={() => setRam(o)}>
                  Купить
                </GuardButton>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {buy && (
        <BuyConfirm
          title={`Покупка: ${PARTS[buy].name}`}
          label={PARTS[buy].kind === 'fan' ? 'Купить' : 'Купить и поставить'}
          price={PARTS[buy].retail ?? 0}
          s={s}
          extra={
            PARTS[buy].kind !== 'fan' ? (
              <>
                <span>Старая деталь</span>
                <span>в коробку</span>
              </>
            ) : undefined
          }
          onClose={() => setBuy(null)}
          onConfirm={() => {
            const r = storyStore.dispatch(storyActions.buyPart, buy);
            onError(r.ok ? null : r.error);
            setBuy(null);
          }}
        />
      )}
      {ram && (
        <BuyConfirm
          title={`Покупка: ОЗУ ${ram.count} × ${PARTS[ram.ram].gb} ГБ`}
          label="Купить и поставить"
          price={ram.cost}
          s={s}
          extra={
            <>
              <span>ОЗУ станет</span>
              <span>
                {ramGb(s)} → {ram.gb} ГБ
              </span>
            </>
          }
          onClose={() => setRam(null)}
          onConfirm={() => {
            const r = storyStore.dispatch(storyActions.setRam, ram.ram, ram.count);
            onError(r.ok ? null : r.error);
            setRam(null);
          }}
        />
      )}
    </>
  );
}

// ---------- Барахолка ----------

/** Главная характеристика детали. */
export function partSpec(id: PartId): string {
  const p = PARTS[id];
  if (p.kind === 'board') return `Слотов PCIe ${p.pcie}, слотов ОЗУ ${p.ramSlots}`;
  if (p.kind === 'psu') return `Блок питания на ${p.watts} Вт`;
  if (p.kind === 'cooler') return `Процессор горячее комнаты на ${p.cpuDelta} °C`;
  if (p.kind === 'ram') return `Планка ОЗУ на ${p.gb} ГБ`;
  return 'Вентилятор 120 мм в корпус';
}

function riskText(p: number): string {
  if (p <= 0) return 'нет';
  return `${Math.round(p * 100)} % в месяц`;
}

function OfferDetail({ s, o }: { s: StoryState; o: FleaOffer }) {
  const [price, setPrice] = useState(() => String(Math.round((o.ask * 0.85) / 5) * 5));
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const seller = SELLERS[o.seller];
  const m = o.model ? cardModel(o.model) : null;
  const part = o.part ? PARTS[o.part] : null;
  const open = offerOpen(s, o);
  const left = o.expiresDay - s.day;
  const reason = buyProblem(s, o);

  function offer() {
    const n = Number(price.replace(/\s/g, ''));
    const r = storyStore.dispatch(storyActions.haggle, o.id, Number.isFinite(n) ? Math.round(n) : NaN);
    setError(r.ok ? null : r.error);
  }

  return (
    <div className="flea-detail">
      <div className="flea-title">
        {itemName(o)}
        {o.story && <span className="flea-tag">Серверная</span>}
      </div>
      <div className="flea-seller">
        <span className="flea-ava">{seller.name.slice(0, 1)}</span>
        <div>
          <div className="sw-t">{seller.name}</div>
          <div className="sw-m">{seller.reviews}</div>
        </div>
      </div>
      <p className="flea-blurb">«{offerBlurb(o)}»</p>
      <div className="kv">
        <span>Цена в объявлении</span>
        <span>
          {o.ask < o.askStart && <s className="muted">{usd(o.askStart)}</s>} <b>{usd(o.ask)}</b>
        </span>
        <span>Цена новой</span>
        <span>{(m ?? part)?.retail ? usd((m ?? part)!.retail!) : 'в магазине нет'}</span>
        {m && (
          <>
            <span>Мощность и память</span>
            <span>
              {fmtTf(m.tflops)} TFLOPS, {m.vramGb} ГБ
            </span>
            <span>Питание</span>
            <span>{fmtW(m.watts)}</span>
            <span>Риск отказа</span>
            <span className={o.failPerMonth >= 0.04 ? 'warn' : undefined}>{riskText(o.failPerMonth)}</span>
          </>
        )}
        {part && (
          <>
            <span>Что это</span>
            <span>{partSpec(part.id)}</span>
          </>
        )}
        <span>Получение</span>
        <span className={o.delivery === 'prepay' ? 'bad' : undefined}>{o.delivery === 'meet' ? 'Встреча у метро, сразу' : 'Только предоплата, почтой 3 дня'}</span>
        <span>Объявление снимут через</span>
        <span>{days(Math.max(0, left))}</span>
      </div>
      {part && <div className="alert info flea-note">Деталь ляжет в коробку. Поставить её можно в системном блоке.</div>}
      {m?.server && <div className="alert info flea-note">Серверная карта: своих вентиляторов нет, нужна «Маленькая стойка» с продувом.</div>}
      <div className="flea-chat" aria-live="polite">
        {o.chat.length === 0 && <div className="muted small">Можно предложить свою цену. Слишком низкая цена обижает продавца.</div>}
        {o.chat.map((c, i) => (
          <div key={i} className={`bubble ${c.from}`}>
            {c.text}
          </div>
        ))}
        {!open && <div className="bubble system">Продавец снял объявление</div>}
      </div>
      {open && (
        <div className="flea-actions">
          <label className="row" style={{ gap: 6 }}>
            <span>Ваша цена, $</span>
            <input type="number" min={1} step={5} value={price} onChange={(e) => setPrice(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && offer()} />
          </label>
          <button className="btn" onClick={offer}>
            Предложить
          </button>
          <span className="grow" />
          <GuardButton className="btn primary" reason={reason} onClick={() => setConfirm(true)}>
            Купить за {usd(o.ask)}
          </GuardButton>
        </div>
      )}
      <ErrorText error={error} />
      {confirm && (
        <BuyConfirm
          title={`Покупка с рук: ${itemName(o)}`}
          label={o.delivery === 'meet' ? 'Купить' : 'Оплатить'}
          price={o.ask}
          s={s}
          model={o.model}
          extra={
            <>
              <span>Продавец</span>
              <span>{seller.name}</span>
              <span>Получение</span>
              <span className={o.delivery === 'prepay' ? 'bad' : undefined}>{o.delivery === 'meet' ? 'Сразу, лично' : 'Через 3 дня, деньги вперёд'}</span>
            </>
          }
          onClose={() => setConfirm(false)}
          onConfirm={() => {
            const r = storyStore.dispatch(storyActions.buyOffer, o.id);
            setError(r.ok ? null : r.error);
            setConfirm(false);
          }}
        />
      )}
    </div>
  );
}

export function FleaWindow({ s }: { s: StoryState }) {
  const [sel, setSel] = useState<string | null>(null);
  const offers = s.flea.offers;
  const current = offers.find((o) => o.id === sel) ?? offers[0] ?? null;
  return (
    <div className="flea">
      <div className="flea-list">
        {offers.length === 0 && <div className="sw-empty">Объявлений пока нет. Новые появляются раз в несколько дней.</div>}
        {offers.map((o) => {
          const open = offerOpen(s, o);
          return (
            <button key={o.id} className={`flea-item${current?.id === o.id ? ' on' : ''}${open ? '' : ' closed'}`} onClick={() => setSel(o.id)}>
              <span className="sw-t">{itemName(o)}</span>
              <span className="flea-price">{usd(o.ask)}</span>
              <span className="sw-m">
                {SELLERS[o.seller].name} · {o.delivery === 'meet' ? 'встреча' : 'предоплата'}
              </span>
              <span className="sw-m">{open ? `ещё ${days(Math.max(0, o.expiresDay - s.day))}` : 'снято'}</span>
            </button>
          );
        })}
        {s.flea.deliveries.length > 0 && (
          <div className="flea-deliv">
            {s.flea.deliveries.map((d) => (
              <div key={d.id} className="sw-m">
                В пути: {itemName(d)}, придёт {formatDateShort(d.arriveDay)}
              </div>
            ))}
          </div>
        )}
      </div>
      {current ? <OfferDetail key={current.id} s={s} o={current} /> : <div className="flea-detail" />}
    </div>
  );
}

// ---------- Железо ----------

export function RigWindow({ s }: { s: StoryState }) {
  const [sell, setSell] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const report = (r: { ok: true } | { ok: false; error: string }) => setError(r.ok ? null : r.error);
  const psu = psuOf(s);
  const stage = RIG_STAGE_DEFS[s.rig.stage];
  const busyW = loadWatts(s, true);
  const limit = powerLimit(s);
  const share = busyW / limit;
  const temp = roomTemp(s);
  const sellCard = s.rig.cards.find((c) => c.id === sell) ?? null;
  return (
    <div className="sw-body">
      <div className="rig-top">
        <div className="rig-meter">
          <div className="label">Сеть комнаты под нагрузкой</div>
          <div className={`rig-big ${share > 1 ? 'bad' : share >= 0.85 ? 'warn' : ''}`}>
            {fmtW(busyW)} <span className="muted">из {fmtW(limit)}</span>
          </div>
          <div className={`progress ${share > 1 ? 'red' : share >= 0.85 ? 'orange' : 'green'}`}>
            <div style={{ width: `${Math.min(100, share * 100)}%` }} />
          </div>
        </div>
        <div className="rig-meter">
          <div className="label">Комната</div>
          <div className={`rig-big ${throttled(s) ? 'bad' : ''}`}>{temp} °C</div>
          <div className="small muted">
            {throttled(s) ? 'Карты перегреты: частоты −15 %' : cpuThrottled(s) ? 'Процессор перегрет: скорость −10 %' : 'Перегрева нет'}
          </div>
        </div>
        <div className="rig-meter">
          <div className="label">Блок питания</div>
          <div className={`rig-big ${psuLoad(s) > (psu.watts ?? 0) ? 'bad' : ''}`}>
            {fmtW(psuLoad(s))} <span className="muted">из {fmtW(psu.watts ?? 0)}</span>
          </div>
          <div className="small muted">{psu.name}</div>
        </div>
        <div className="rig-meter">
          <div className="label">Мощность</div>
          <div className="rig-big">{fmtTf(effectiveTflops(s))} TFLOPS</div>
          <div className="small muted">
            {stage.name}: {installedCards(s).length} из {slotsOf(s)} мест
          </div>
        </div>
      </div>
      <label className="row rig-eco">
        <input type="checkbox" checked={s.rig.eco} onChange={(e) => report(storyStore.dispatch(storyActions.setEco, e.target.checked))} />
        <span>Экономный режим карт: питание −30 %, скорость −20 %</span>
      </label>
      <table className="grid sw-table">
        <thead>
          <tr>
            <th>Карта</th>
            <th className="num">TFLOPS</th>
            <th className="num">Память</th>
            <th className="num">Питание</th>
            <th>Состояние</th>
            <th>Где</th>
            <th>Работает</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {s.rig.cards.map((c) => {
            const m = cardModel(c.model);
            return (
              <tr key={c.id} className={c.on && c.installed ? undefined : 'dim'}>
                <td>{m.name}</td>
                <td className="num">{fmtTf(m.tflops)}</td>
                <td className="num">{m.vramGb} ГБ</td>
                <td className="num">{fmtW(m.watts)}</td>
                <td>{c.used ? <span className={c.failPerMonth >= 0.04 ? 'warn' : undefined}>С рук, риск {riskText(c.failPerMonth)}</span> : 'Новая'}</td>
                <td>{c.installed ? 'В слоте' : 'В коробке'}</td>
                <td>
                  {c.installed ? (
                    <input type="checkbox" checked={c.on} aria-label={`Карта ${m.name} включена`} onChange={() => report(storyStore.dispatch(storyActions.toggleCard, c.id))} />
                  ) : (
                    'нет'
                  )}
                </td>
                <td className="num">
                  <GuardButton className="btn small" reason={s.rig.cards.length === 1 ? 'Последнюю карту продать нельзя' : null} onClick={() => setSell(c.id)}>
                    Продать
                  </GuardButton>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ErrorText error={error} />
      {sellCard && (
        <ConfirmDialog
          title={`Продажа: ${cardModel(sellCard.model).name}`}
          confirmLabel="Продать"
          danger
          onClose={() => setSell(null)}
          onConfirm={() => {
            storyStore.dispatch(storyActions.sellCard, sellCard.id);
            setSell(null);
          }}
        >
          <div className="kv">
            <span>Гоша даст</span>
            <span className="good">{usd(resalePrice(sellCard))}</span>
            <span>Вы платили</span>
            <span>{usd(sellCard.paid)}</span>
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}
