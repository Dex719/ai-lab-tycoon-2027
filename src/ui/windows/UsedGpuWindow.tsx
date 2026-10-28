// Окно «Б/у карты» (2017-2020): своя серверная с числом карт, список предложений продавцов (торг и покупка),
// партии в пути и уже работающие партии. Покупка - через подтверждение, торг - отдельным диалогом с ползунком.
// Обман при предоплате не показываем: игрок узнаёт о нём, когда кирпичи приходят вместо карт.

import { useState } from 'react';
import type { WindowProps } from '.';
import { USED_MODELS, USED_SELLERS } from '../../data/usedGpus';
import { cheapestH100eDay } from '../../sim/compute';
import { formatDateShort, dateToDay } from '../../sim/time';
import type { UsedOffer } from '../../sim/types';
import {
  USED_MARKET_CLOSE,
  USED_MAX_CARDS,
  round100,
  usedBuyProblem,
  usedCardsOwned,
  usedH100e,
  usedUpkeepPerDay,
} from '../../sim/usedMarket';
import { ConfirmDialog, Dialog, ErrorText, GuardButton, Range } from '../components/common';
import { fmtH100e, fmtInt, fmtMoney } from '../format';
import { actions, store } from '../store';
import './UsedGpuWindow.css';

const pct = (f: number): number => Math.round(f * 100);

/** Цена объявления точно, в долларах: сокращённые «$34 тыс.» у торга 34 400 → 33 600 совпадают и путают. */
const exactMoney = (n: number): string => `$${fmtInt(n)}`;

/** Сколько ломается карт в месяц у продавца: в процентах, целым числом. */
const failText = (f: number): string => `Ломается около ${pct(f)} % карт в месяц`;

function OfferRow({ s, o, onBuy, onHaggle }: { s: WindowProps['s']; o: UsedOffer; onBuy: () => void; onHaggle: () => void }) {
  const seller = USED_SELLERS[o.seller];
  const model = USED_MODELS[o.model];
  const rentMonth = o.count * model.h100e * cheapestH100eDay(s) * 30;
  const buyReason = usedBuyProblem(s, o);
  const haggleReason = o.patience <= 0 ? 'Продавец больше не торгуется' : null;
  return (
    <li className="ug-row">
      <div className="ug-cell">
        <b className="ug-strong">{seller.name}</b>
        <span className="ug-sub">{seller.note}</span>
      </div>
      <div className="ug-cell">
        <span>
          {o.count} × {model.name}
        </span>
        <span className="ug-sub">{fmtH100e(o.count * model.h100e)} H100e</span>
      </div>
      <div className="ug-cell">
        <div className="ug-ask-row">
          <b className="ug-ask">{exactMoney(o.ask)}</b>
          {o.ask < o.askStart && <s className="ug-sub">{exactMoney(o.askStart)}</s>}
        </div>
        <span className="ug-sub">Аренда такой мощности: {fmtMoney(rentMonth)} в месяц</span>
      </div>
      <div className="ug-cell">
        <span>
          {o.delivery === 'cod' ? 'Оплата при получении' : 'Предоплата'}, {o.deliveryDays} дн.
        </span>
        <span className="ug-sub">{failText(o.failPerMonth)}</span>
        {o.reply && <span className="ug-reply">{o.reply}</span>}
      </div>
      <div className="ug-cell ug-act">
        <GuardButton className="btn" reason={haggleReason} onClick={onHaggle}>
          Торговаться
        </GuardButton>
        <GuardButton className="btn primary" reason={buyReason} onClick={onBuy}>
          Купить
        </GuardButton>
      </div>
    </li>
  );
}

function BuyDialog({ o, onClose }: { o: UsedOffer; onClose: () => void }) {
  const model = USED_MODELS[o.model];
  return (
    <ConfirmDialog
      title="Покупка б/у карт"
      confirmLabel="Купить партию"
      onClose={onClose}
      onConfirm={() => {
        const r = store.dispatch(actions.buyUsedLot, o.id);
        if (r.ok) onClose();
        return r;
      }}
    >
      <div>
        Партия: {o.count} × {model.name}
      </div>
      <div>Стоимость: {exactMoney(o.ask)}</div>
      <div>
        Доставка: {o.deliveryDays} дн., {o.delivery === 'cod' ? 'оплата при получении' : 'предоплата'}
      </div>
      <div>Электричество: {fmtMoney(o.count * model.upkeepPerDay * 30)} в месяц</div>
      <div>{failText(o.failPerMonth)}</div>
    </ConfirmDialog>
  );
}

function HaggleDialog({ o, onClose }: { o: UsedOffer; onClose: () => void }) {
  const min = round100(o.ask * 0.5);
  const max = Math.max(min, o.ask - 100);
  const [price, setPrice] = useState(() => Math.min(max, Math.max(min, round100(o.ask * 0.85))));
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const r = store.dispatch(actions.haggleUsed, o.id, price);
    if (r.ok) onClose();
    else setError(r.error);
  };
  return (
    <Dialog
      title="Торг"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Отмена
          </button>
          <button className="btn primary" onClick={submit}>
            Предложить
          </button>
        </>
      }
    >
      <div className="ug-hg">
        <div className="ug-sub">Цена продавца: {exactMoney(o.ask)}</div>
        <div className="ug-hg-row">
          <span>Ваша цена</span>
          <b>{exactMoney(price)}</b>
        </div>
        <Range value={price} min={min} max={max} step={100} label="Ваша цена" valueText={exactMoney(price)} onChange={(v) => { setPrice(v); setError(null); }} />
        <ErrorText error={error} />
      </div>
    </Dialog>
  );
}

export default function UsedGpuWindow({ s }: WindowProps) {
  const m = s.usedMarket;
  const offers = m?.offers ?? [];
  const deliveries = m?.deliveries ?? [];
  const lots = m?.lots ?? [];
  const owned = usedCardsOwned(s);
  const upkeep = usedUpkeepPerDay(s);
  const open = s.day < dateToDay(USED_MARKET_CLOSE);
  const [buyId, setBuyId] = useState<string | null>(null);
  const [haggleId, setHaggleId] = useState<string | null>(null);
  // Диалоги держат id, а не объект: после торга или покупки данные берутся из текущего состояния.
  const buy = offers.find((o) => o.id === buyId) ?? null;
  const haggle = offers.find((o) => o.id === haggleId) ?? null;

  return (
    <div className="ug">
      <section className="ug-own">
        <h3 className="ug-h">Своя серверная</h3>
        <div className="ug-big">
          {fmtInt(owned)} из {USED_MAX_CARDS}
        </div>
        <div className="ug-big-l">Б/у карт в работе</div>
        <p className="ug-line">
          Мощность {fmtH100e(usedH100e(s))} H100e · Электричество {fmtMoney(upkeep * 30)} в месяц · Сломалось всего {m?.lostTotal ?? 0}
        </p>
      </section>

      <section className="ug-sec">
        <h3 className="ug-h">Предложения</h3>
        {offers.length > 0 ? (
          <ul className="ug-list">
            <li className="ug-head" aria-hidden="true">
              <span>Продавец</span>
              <span>Партия</span>
              <span>Цена</span>
              <span>Условия</span>
              <span />
            </li>
            {offers.map((o) => (
              <OfferRow key={o.id} s={s} o={o} onBuy={() => setBuyId(o.id)} onHaggle={() => setHaggleId(o.id)} />
            ))}
          </ul>
        ) : (
          <p className="ug-empty">{open ? 'Новых предложений пока нет.' : 'Новых предложений больше нет.'}</p>
        )}
      </section>

      {deliveries.length > 0 && (
        <section className="ug-sec">
          <h3 className="ug-h">В пути</h3>
          <ul className="ug-list">
            {deliveries.map((d) => (
              <li key={d.id} className="ug-row ug-row-s">
                <span>
                  {d.count} × {USED_MODELS[d.model].name} - приедет {formatDateShort(d.arriveDay)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {lots.length > 0 && (
        <section className="ug-sec">
          <h3 className="ug-h">Партии</h3>
          <ul className="ug-list">
            {lots.map((l) => (
              <li key={l.id} className="ug-row ug-row-s">
                <span className="ug-strong">{USED_MODELS[l.model].name}</span>
                <span>
                  {l.count} из {l.bought} карт
                </span>
                <span className="ug-sub">в работе с {formatDateShort(l.boughtDay)}</span>
                <span>{exactMoney(l.paid)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {buy && <BuyDialog key={buy.id} o={buy} onClose={() => setBuyId(null)} />}
      {haggle && <HaggleDialog key={haggle.id} o={haggle} onClose={() => setHaggleId(null)} />}
    </div>
  );
}
