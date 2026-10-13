import { describe, expect, it } from 'vitest';
import { SCENES } from '../../data/story/scenes';
import { newStory } from './actions';
import { botPlay } from './bot';
import { chooseScene, requiredGoalsDone, SCENE_ORDER, updateGoals } from './chapter';
import { STORY_START_DAY } from './state';
import { storyBlocked, storyDay, storyDays } from './tick';
import { formatDateShort } from '../time';

describe('глава 1: сцены и цели', () => {
  it('новая глава начинается 01.06.2019 со сцены знакомства и $1 000', () => {
    const s = newStory('Нейрон', 'Саша', 1);
    expect(formatDateShort(s.day)).toBe('01.06.2019');
    expect(s.cash).toBe(1000);
    expect(s.rig.cards.map((c) => c.model)).toEqual(['gtx1080ti']);
    expect(s.scenes.current).toBe('intro');
    expect(storyBlocked(s)).toBe(true);
    storyDay(s);
    expect(s.day).toBe(STORY_START_DAY); // сцена держит время
  });

  it('у каждой сцены есть условие, а у условия - сцена', () => {
    expect([...SCENE_ORDER].sort()).toEqual(SCENES.map((x) => x.id).sort());
    expect(SCENES.length).toBeGreaterThanOrEqual(6);
    expect(SCENES.length).toBeLessThanOrEqual(11);
  });

  it('выбор «Будем партнёрами» открывает биржу и даёт сюжетные заказы', () => {
    const s = newStory('Нейрон', 'Саша', 1);
    expect(chooseScene(s, 5).ok).toBe(false);
    expect(chooseScene(s, 0).ok).toBe(true);
    expect(s.scenes.flags.partner).toBe(true);
    expect(s.scenes.flags.jobsOpen).toBe(true);
    expect(s.jobs.board.map((j) => j.title)).toContain('Классификатор заказов для цветочного магазина');
    expect(s.rating).toBeCloseTo(3.3);
  });

  it('финал не наступает, пока не выполнены обязательные цели', () => {
    const s = newStory('Нейрон', 'Саша', 1);
    chooseScene(s, 1);
    s.earned = 9000;
    updateGoals(s);
    expect(requiredGoalsDone(s)).toBe(false);
    expect(s.goals.earn).toBe(s.day);
  });

  it('текст сцен без длинных тире', () => {
    const all = JSON.stringify(SCENES);
    expect(all).not.toMatch(/[\u2013\u2014]/);
  });

  it('бот проходит главу за 3-10 месяцев, и сцены идут по одной', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const choice of [0, 1]) {
        const s = newStory('Нейрон', 'Саша', seed);
        botPlay(s, 400, { choice });
        expect(s.chapterDone, `seed ${seed}, choice ${choice}`).toBe(true);
        const days = s.day - STORY_START_DAY;
        expect(days, `seed ${seed}, choice ${choice}`).toBeGreaterThan(80);
        expect(days, `seed ${seed}, choice ${choice}`).toBeLessThan(320);
        expect(s.scenes.seen).toContain('finale');
        expect(s.scenes.seen).toContain('kirill');
      }
    }
  });

  it('ничего не делать - глава не проходится, а время идёт', () => {
    const s = newStory('Нейрон', 'Саша', 7);
    chooseScene(s, 1);
    let guard = 0;
    while (guard++ < 200) {
      while (s.scenes.current) chooseScene(s, 0);
      storyDays(s, 1);
    }
    expect(s.chapterDone).toBe(false);
    expect(s.cash).toBeLessThan(1000); // только счета за свет
  });
});
