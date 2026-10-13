// Режим «История»: сцена с персонажами поверх комнаты. Реплики открываются по одной, в конце - выбор.
// Портрет - плашка с инициалами персонажа (без фотографий).

import { useEffect, useRef, useState } from 'react';
import { CHARACTERS, sceneDef, type CharId } from '../../data/story/scenes';
import { sceneText } from '../../sim/story/chapter';
import type { StoryState } from '../../sim/story/types';
import { useModalFocus } from '../components/common';
import { storyActions, storyStore } from './storyStore';

function Portrait({ who, s, size }: { who: CharId; s: StoryState; size: 'big' | 'small' }) {
  const c = CHARACTERS[who];
  const initials = who === 'me' ? s.playerName.slice(0, 1).toUpperCase() : c.initials;
  return (
    <div className={`portrait ${size}`} style={{ background: c.color }} aria-hidden="true">
      {initials}
    </div>
  );
}

export function SceneDialog({ s }: { s: StoryState }) {
  const id = s.scenes.current!;
  const def = sceneDef(id)!;
  const [shown, setShown] = useState(1);
  const { ref, onKeyDown } = useModalFocus<HTMLDivElement>(id);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => setShown(1), [id]);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [shown]);
  const lines = def.lines.slice(0, shown);
  const done = shown >= def.lines.length;
  const current = def.lines[Math.min(shown, def.lines.length) - 1];
  const speaker = current.who === 'narrator' ? null : current.who;

  function next() {
    if (!done) setShown((n) => n + 1);
    else if (!def.choices?.length) storyStore.dispatch(storyActions.chooseScene, -1);
  }

  return (
    <div className="scene-backdrop">
      <div
        ref={ref}
        tabIndex={-1}
        className="scene-box"
        role="dialog"
        aria-modal="true"
        aria-label={def.title}
        onKeyDown={(e) => {
          onKeyDown(e);
          if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
            e.preventDefault();
            next();
          }
        }}
      >
        <div className="scene-head">
          <span className="scene-title">{def.title}</span>
          <span className="scene-place">{sceneText(s, def.place)}</span>
        </div>
        <div className="scene-main">
          <div className="scene-speaker">
            {speaker ? (
              <>
                <Portrait who={speaker} s={s} size="big" />
                <div className="scene-name">{sceneText(s, CHARACTERS[speaker].name)}</div>
                <div className="scene-role">{CHARACTERS[speaker].role}</div>
              </>
            ) : (
              <div className="scene-nobody" aria-hidden="true" />
            )}
          </div>
          <div className="scene-log" ref={logRef}>
            {lines.map((l, i) => {
              const last = i === lines.length - 1;
              return (
                <div key={i} className={`scene-line${l.who === 'narrator' ? ' narr' : ''}${last ? ' last' : ''}`}>
                  {l.who !== 'narrator' && <span className="scene-who">{sceneText(s, CHARACTERS[l.who].name)}</span>}
                  <span className="scene-text">{sceneText(s, l.text)}</span>
                </div>
              );
            })}
          </div>
        </div>
        <div className="scene-foot">
          {!done && (
            <button className="btn primary" onClick={next}>
              Дальше
            </button>
          )}
          {done && !def.choices?.length && (
            <button className="btn primary" onClick={next}>
              Продолжить
            </button>
          )}
          {done && def.choices && def.choices.length > 0 && (
            <div className="choice-list scene-choices">
              {def.choices.map((c, i) => (
                <button key={i} className="choice" onClick={() => storyStore.dispatch(storyActions.chooseScene, i)}>
                  <span className="choice-main">
                    <span className="choice-l">{c.label}</span>
                    <span className="choice-h">{c.hint}</span>
                  </span>
                  <span className="choice-go">Выбрать</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
