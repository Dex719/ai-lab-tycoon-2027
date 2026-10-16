// Титульный лист и игра. Титул - это обложка лабораторного журнала: название, одно поле, две кнопки.

import { useState } from 'react';
import { latestSlot } from '../ui/saves';
import { store, useGame } from '../ui/store';
import { Play } from './Play';

export function App() {
  const s = useGame();
  return s ? <Play s={s} /> : <Title />;
}

function Title() {
  const [name, setName] = useState('Лаборатория Восток');
  const [err, setErr] = useState<string | null>(null);
  const last = latestSlot();

  return (
    <div className="rd rd-title">
      <div className="rd-title-sheet">
        <div className="rd-title-head">
          <span>Журнал лаборатории</span>
          <span>2017-2024</span>
        </div>
        <h1 className="rd-title-name">AI Lab Tycoon</h1>
        <p className="rd-title-lead">
          Восемь лет, семь соперников и одна цель: к 31 декабря 2024 года ваша модель должна быть первой на «Арене».
        </p>
        <form
          className="rd-title-form"
          onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (!n) return setErr('Укажите название лаборатории.');
            store.newGame(n, { tutorial: false });
          }}
        >
          <label className="rd-field">
            <span className="rd-field-l">Название лаборатории</span>
            <input className="rd-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="rd-title-actions">
            <button type="submit" className="rd-btn rd-btn-ink">
              Открыть лабораторию
            </button>
            {last && (
              <button
                type="button"
                className="rd-btn"
                onClick={() => {
                  const e = store.loadSlot(last);
                  setErr(e);
                }}
              >
                Продолжить последнюю партию
              </button>
            )}
          </div>
          {err && <p className="rd-err">{err}</p>}
        </form>
        <p className="rd-title-foot">Концепт оформления. Основная игра открывается по адресу /.</p>
      </div>
    </div>
  );
}
