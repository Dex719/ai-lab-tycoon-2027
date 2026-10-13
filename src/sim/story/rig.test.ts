import { describe, expect, it } from 'vitest';
import { BASE_PC_WATTS, ROOM_POWER_LIMIT } from '../../data/story/hardware';
import { newStory } from './actions';
import { chooseScene } from './chapter';
import { takeJob } from './jobs';
import { buyStage, effectiveTflops, installCard, loadWatts, powerLevel, roomTemp, setEco, sellCard, toggleCard } from './rig';
import { deserializeStory, serializeStory } from './save';
import { storyDay } from './tick';
import type { StoryState } from './types';
import { formatDateShort } from '../time';

function busyRig(cards: number): StoryState {
  const s = newStory('Нейрон', 'Саша', 3);
  chooseScene(s, 1);
  buyStage(s, 'bench');
  buyStage(s, 'rack');
  // Плата на 6 карт и большой блок питания: здесь проверяется сеть комнаты, а не сборка.
  s.rig.pc.board = 'mb_mining';
  s.rig.pc.psu = 'psu1600';
  s.cash = 0;
  for (let i = 1; i < cards; i++) installCard(s, 'gtx1080ti', { used: true, failPerMonth: 0, paid: 0 });
  // Карты под нагрузкой: берём заказ на картах.
  const job = s.jobs.board.find((j) => j.kind === 'compute')!;
  takeJob(s, job.id);
  return s;
}

describe('сеть и тепло спальни', () => {
  it('три карты уровня 1080 Ti - на грани, предупреждение', () => {
    const s = busyRig(3);
    expect(loadWatts(s)).toBe(BASE_PC_WATTS + 3 * 250);
    expect(powerLevel(s)).toBe('warn');
  });

  it('четыре такие карты выбивают автомат: день без работы, терпение мамы падает', () => {
    const s = busyRig(4);
    expect(loadWatts(s)).toBeGreaterThan(ROOM_POWER_LIMIT);
    expect(powerLevel(s)).toBe('over');
    const job = s.jobs.active[0];
    const mom = s.momPatience;
    storyDay(s);
    expect(s.power.tripped).toBe(true);
    expect(s.power.trips).toBe(1);
    expect(job.done).toBe(0);
    expect(s.momPatience).toBeLessThan(mom);
    expect(s.scenes.current).toBe('breaker');
  });

  it('экономный режим возвращает четыре карты под предел, но работают они медленнее', () => {
    const s = busyRig(4);
    const fast = effectiveTflops(s);
    setEco(s, true);
    expect(powerLevel(s)).not.toBe('over');
    expect(effectiveTflops(s)).toBeLessThan(fast);
    storyDay(s);
    expect(s.power.tripped).toBe(false);
    expect(s.jobs.active[0].done).toBeGreaterThan(0);
  });

  it('выключенная карта не потребляет и не считает', () => {
    const s = busyRig(4);
    toggleCard(s, s.rig.cards[3].id);
    expect(powerLevel(s)).toBe('warn');
  });

  it('карты греют комнату; вентилятор помогает', () => {
    const s = busyRig(3);
    const hot = roomTemp(s);
    s.rig.fan = true;
    expect(roomTemp(s)).toBe(hot - 4);
  });

  it('продажа карты возвращает часть цены, последнюю продать нельзя', () => {
    const s = busyRig(2);
    const before = s.cash;
    expect(sellCard(s, s.rig.cards[1].id).ok).toBe(true);
    expect(s.cash).toBeGreaterThan(before);
    expect(sellCard(s, s.rig.cards[0].id).ok).toBe(false);
  });

  it('счёт за свет приходит 1-го числа и ставит в очередь сцену', () => {
    const s = busyRig(2);
    for (let i = 0; i < 40; i++) {
      while (s.scenes.current && s.scenes.current !== 'bill') chooseScene(s, 0);
      if (s.scenes.current === 'bill') break;
      storyDay(s);
    }
    expect(s.scenes.current).toBe('bill');
    expect(formatDateShort(s.day)).toBe('02.07.2019');
    expect(s.power.lastBill).toBeGreaterThan(0);
  });
});

describe('сохранение главы', () => {
  it('сохранение и загрузка дают то же состояние, игра идёт одинаково', () => {
    const a = busyRig(2);
    for (let i = 0; i < 20; i++) {
      while (a.scenes.current) chooseScene(a, 0);
      storyDay(a);
    }
    const r = deserializeStory(serializeStory(a));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const b = r.state;
    expect(b).toEqual({ ...a, autosaveDue: false });
    for (let i = 0; i < 30; i++) {
      while (a.scenes.current) chooseScene(a, 0);
      while (b.scenes.current) chooseScene(b, 0);
      storyDay(a);
      storyDay(b);
    }
    expect(serializeStory(b)).toBe(serializeStory(a));
  });

  it('сохранение основной игры и мусор отклоняются понятной ошибкой', () => {
    expect(deserializeStory('{"version":1,"seed":1}')).toEqual({ ok: false, error: 'Это не сохранение истории.' });
    expect(deserializeStory('не json')).toEqual({ ok: false, error: 'Сохранение повреждено.' });
    const s = busyRig(1);
    const broken = JSON.parse(serializeStory(s));
    broken.rig.cards[0].model = 'rtx9090';
    expect(deserializeStory(JSON.stringify(broken))).toEqual({ ok: false, error: 'Сохранение повреждено (rig.cards).' });
    const other = JSON.parse(serializeStory(s));
    other.version = 3;
    expect(deserializeStory(JSON.stringify(other)).ok).toBe(false);
  });
});
