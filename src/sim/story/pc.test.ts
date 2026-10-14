import { describe, expect, it } from 'vitest';
import { newStory } from './actions';
import { chooseScene } from './chapter';
import { buyOffer, fleaDay, generatePartOffer, itemName } from './flea';
import { takeJob, takeProblem, progressJobs } from './jobs';
import { buyPart, installSpare, mountCard, partProblem, ramOptions, ramPlan, sellSpare, setRam, swapCard, unmountCard } from './pc';
import {
  boxedCards,
  buyStage,
  cpuTemp,
  cpuThrottled,
  effectiveTflops,
  gpuTemp,
  installCard,
  installedCards,
  psuLoad,
  ramGb,
  setEco,
  slotsOf,
  throttled,
  toggleCard,
} from './rig';
import { deserializeStory, serializeStory } from './save';
import { STORY_START_DAY } from './state';
import { storyDay } from './tick';
import { makeJob } from './jobs';
import { JOB_TEMPLATES } from '../../data/story/jobs';
import type { StoryState } from './types';

function fresh(seed = 1): StoryState {
  const s = newStory('Нейрон', 'Саша', seed);
  chooseScene(s, 1);
  s.cash = 10000;
  return s;
}

const tpl = (id: string) => JOB_TEMPLATES.find((t) => t.id === id)!;

describe('системный блок: стартовая сборка', () => {
  it('плата на 2 карты, 2 × 8 ГБ ОЗУ, блок питания 650 Вт, боксовый кулер и один вентилятор', () => {
    const s = fresh();
    expect(s.rig.pc).toEqual({ board: 'mb_h310', psu: 'psu650', cooler: 'cool_box', ram: 'ram8', ramCount: 2, fans: 1 });
    expect(slotsOf(s)).toBe(2);
    expect(ramGb(s)).toBe(16);
    expect(psuLoad(s)).toBe(100 + 250);
  });
});

describe('материнская плата', () => {
  it('слоты PCIe ограничивают карты; плата с меньшим числом слотов отправляет лишние карты в коробку', () => {
    const s = fresh();
    buyPart(s, 'psu1200');
    buyPart(s, 'mb_b450');
    installCard(s, 'gtx1080', { used: true, failPerMonth: 0, paid: 0 });
    installCard(s, 'gtx1080', { used: true, failPerMonth: 0, paid: 0 });
    expect(installedCards(s)).toHaveLength(3);
    // Четвёртая не помещается: идёт в коробку.
    const extra = installCard(s, 'gtx1070', { used: true, failPerMonth: 0, paid: 0 });
    expect(extra.installed).toBe(false);
    // Обратно на стартовую плату: из коробки она достаётся бесплатно, одна карта уходит в коробку.
    expect(s.rig.spare).toContain('mb_h310');
    expect(installSpare(s, 'mb_h310').ok).toBe(true);
    expect(installedCards(s)).toHaveLength(2);
    expect(boxedCards(s)).toHaveLength(2);
    expect(s.rig.spare).toContain('mb_b450');
    expect(mountCard(s, boxedCards(s)[0].id)).toEqual({ ok: false, error: 'На материнской плате нет свободного слота PCIe' });
  });

  it('замена карты из коробки: новая встаёт в тот же слот, снятая уходит в коробку', () => {
    const s = fresh();
    const first = installedCards(s)[0];
    const spare = installCard(s, 'rtx2070', { used: false, failPerMonth: 0, paid: 0 });
    installCard(s, 'gtx1070', { used: true, failPerMonth: 0, paid: 0 });
    // Слоты H310M заняты: rtx2070 уже стоит вторым, gtx1070 в коробке.
    expect(spare.installed).toBe(true);
    const boxed = boxedCards(s)[0];
    expect(swapCard(s, first.id, boxed.id)).toEqual({ ok: true });
    expect(installedCards(s)[0].id).toBe(boxed.id);
    expect(boxedCards(s).map((c) => c.id)).toEqual([first.id]);
    expect(swapCard(s, first.id, boxed.id).ok).toBe(false);
  });

  it('замена карты не проходит, если новая не подходит (серверной нужна стойка); всё остаётся как было', () => {
    const s = fresh();
    installCard(s, 'rtx2080ti', { used: false, failPerMonth: 0, paid: 0 });
    const boxed = installCard(s, 'teslak80', { used: true, failPerMonth: 0, paid: 0 });
    expect(boxed.installed).toBe(false);
    const out = installedCards(s)[0];
    const before = installedCards(s).map((c) => c.id);
    const r = swapCard(s, out.id, boxed.id);
    expect(r.ok).toBe(false);
    expect(installedCards(s).map((c) => c.id)).toEqual(before);
    expect(boxed.installed).toBe(false);
  });

  it('на стенде нужна плата с 4 слотами, в стойке - майнинговая на 6', () => {
    const s = fresh();
    buyStage(s, 'bench');
    expect(slotsOf(s)).toBe(2);
    buyPart(s, 'mb_x399');
    expect(slotsOf(s)).toBe(4);
    buyStage(s, 'rack');
    expect(slotsOf(s)).toBe(4);
    buyPart(s, 'mb_mining');
    expect(slotsOf(s)).toBe(6);
    // У майнинговой платы 2 слота ОЗУ, а у X399 - 8.
    expect(s.rig.pc.ramCount).toBe(2);
  });

  it('лишние планки ОЗУ при замене платы уходят в коробку', () => {
    const s = fresh();
    buyPart(s, 'mb_b450');
    expect(setRam(s, 'ram8', 4).ok).toBe(true);
    buyPart(s, 'mb_mining');
    expect(s.rig.pc.ramCount).toBe(2);
    expect(s.rig.spare.filter((x) => x === 'ram8')).toHaveLength(2);
  });
});

describe('блок питания', () => {
  it('ограничивает карты: без запаса карту не поставить и не включить', () => {
    const s = fresh();
    installCard(s, 'gtx1080ti', { used: true, failPerMonth: 0, paid: 0 });
    expect(psuLoad(s)).toBe(600);
    const c = s.rig.cards[1];
    toggleCard(s, c.id);
    s.rig.pc.psu = 'psu650';
    buyPart(s, 'mb_b450');
    const third = installCard(s, 'gtx1080', { used: true, failPerMonth: 0, paid: 0 });
    expect(third.installed).toBe(true); // 100 + 250 + 180 = 530
    expect(toggleCard(s, c.id)).toEqual({ ok: false, error: 'Блок питания не потянет: нужно 780 Вт, а он на 650 Вт' });
  });

  it('слабый блок поставить нельзя, а экономный режим нельзя выключить, если без него блок не тянет', () => {
    const s = fresh();
    buyPart(s, 'mb_b450');
    buyPart(s, 'psu850');
    installCard(s, 'gtx1080ti', { used: true, failPerMonth: 0, paid: 0 });
    installCard(s, 'gtx1080ti', { used: true, failPerMonth: 0, paid: 0 });
    expect(psuLoad(s)).toBe(850);
    expect(partProblem(s, 'psu650')).toBe('Не потянет: карты и компьютер берут 850 Вт');
    expect(installSpare(s, 'psu650').ok).toBe(false);
    setEco(s, true);
    expect(installSpare(s, 'psu650').ok).toBe(true); // 100 + 3 × 175 = 625
    expect(setEco(s, false)).toEqual({ ok: false, error: 'Без экономного режима нужен блок питания от 850 Вт' });
    expect(s.rig.eco).toBe(true);
  });
});

describe('ОЗУ', () => {
  it('заказ с большим датасетом не взять без памяти; 2 × 16 ГБ решают', () => {
    const s = fresh();
    s.rating = 4;
    const job = makeJob(s, tpl('big'));
    s.jobs.board.push(job);
    expect(job.ramGb).toBe(32);
    expect(takeProblem(s, job)).toBe('Нужно ОЗУ от 32 ГБ, в компьютере 16 ГБ');
    // На стартовой плате 2 слота: 4 × 8 не предлагается.
    expect(ramOptions(s).some((o) => o.ram === 'ram8' && o.count === 4)).toBe(false);
    const plan = ramPlan(s, 'ram16', 2);
    expect(plan).toMatchObject({ buy: 2, toBox: 2, cost: 150, gb: 32 });
    const cash = s.cash;
    expect(setRam(s, 'ram16', 2).ok).toBe(true);
    expect(s.cash).toBe(cash - 150);
    expect(ramGb(s)).toBe(32);
    expect(s.rig.spare.filter((x) => x === 'ram8')).toHaveLength(2);
    expect(takeProblem(s, job)).toBeNull();
  });

  it('докупить планки того же вида дешевле: 2 × 8 → 4 × 8 стоит две планки, сначала берутся планки из коробки', () => {
    const s = fresh();
    buyPart(s, 'mb_b450');
    expect(ramPlan(s, 'ram8', 4)).toMatchObject({ buy: 2, fromBox: 0, cost: 80 });
    s.rig.spare.push('ram8');
    expect(ramPlan(s, 'ram8', 4)).toMatchObject({ buy: 1, fromBox: 1, cost: 40 });
    expect(setRam(s, 'ram8', 4).ok).toBe(true);
    expect(s.rig.spare).not.toContain('ram8');
    expect(setRam(s, 'ram8', 8)).toEqual({ ok: false, error: 'На плате 4 слота под ОЗУ' });
  });

  it('если памяти стало меньше, заказ стоит', () => {
    const s = fresh();
    const job = makeJob(s, tpl('mid'));
    s.jobs.board.push(job);
    expect(takeJob(s, job.id).ok).toBe(true);
    setRam(s, 'ram8', 1);
    progressJobs(s, effectiveTflops(s), true);
    expect(job.done).toBe(0);
  });

  it('проданная деталь из коробки приносит деньги', () => {
    const s = fresh();
    setRam(s, 'ram16', 2);
    const cash = s.cash;
    expect(sellSpare(s, 'ram8').ok).toBe(true);
    expect(s.cash).toBe(cash + 20);
    expect(sellSpare(s, 'psu1600').ok).toBe(false);
  });
});

describe('охлаждение', () => {
  function hotCase(): StoryState {
    const s = fresh();
    s.day = STORY_START_DAY + 30; // июль
    buyPart(s, 'mb_b450');
    buyPart(s, 'psu1200');
    installCard(s, 'gtx1080ti', { used: true, failPerMonth: 0, paid: 0 });
    installCard(s, 'gtx1080ti', { used: true, failPerMonth: 0, paid: 0 });
    const job = makeJob(s, tpl('small'));
    s.jobs.board.push(job);
    takeJob(s, job.id);
    return s;
  }

  it('три карты в тесном корпусе перегреваются; корпусные вентиляторы помогают', () => {
    const s = hotCase();
    expect(throttled(s)).toBe(true);
    const hot = gpuTemp(s);
    const slow = effectiveTflops(s);
    for (let i = 0; i < 3; i++) expect(buyPart(s, 'fan120').ok).toBe(true);
    expect(gpuTemp(s)).toBe(hot - 9);
    expect(buyPart(s, 'fan120')).toEqual({ ok: false, error: 'Больше 4 вентиляторов в корпус не поставить' });
    expect(effectiveTflops(s)).toBeGreaterThanOrEqual(slow);
  });

  it('боксовый кулер не справляется с жарой: процессор тормозит подачу данных; башня решает', () => {
    const s = hotCase();
    expect(cpuThrottled(s)).toBe(true);
    const slow = effectiveTflops(s);
    const t = cpuTemp(s);
    expect(buyPart(s, 'cool_212').ok).toBe(true);
    expect(cpuTemp(s)).toBe(t - 14);
    expect(cpuThrottled(s)).toBe(false);
    expect(effectiveTflops(s)).toBeCloseTo(slow / 0.9, 0);
    expect(s.rig.spare).toContain('cool_box');
  });
});

describe('автомат', () => {
  it('предупреждение «Выбило» снимается в тот же день, когда включён экономный режим', () => {
    const s = fresh();
    buyStage(s, 'bench');
    s.rig.pc.board = 'mb_mining';
    s.rig.pc.psu = 'psu1600';
    for (let i = 0; i < 3; i++) installCard(s, 'gtx1080ti', { used: true, failPerMonth: 0, paid: 0 });
    const job = s.jobs.board.find((j) => j.kind === 'compute')!;
    takeJob(s, job.id);
    storyDay(s);
    expect(s.power.tripped).toBe(true);
    while (s.scenes.current) chooseScene(s, 1);
    expect(setEco(s, true).ok).toBe(true);
    expect(s.power.tripped).toBe(false);
  });

  it('снятая в коробку карта тоже снимает перегрузку', () => {
    const s = fresh();
    buyStage(s, 'bench');
    s.rig.pc.board = 'mb_mining';
    s.rig.pc.psu = 'psu1600';
    for (let i = 0; i < 3; i++) installCard(s, 'gtx1080ti', { used: true, failPerMonth: 0, paid: 0 });
    const job = s.jobs.board.find((j) => j.kind === 'compute')!;
    takeJob(s, job.id);
    storyDay(s);
    expect(s.power.tripped).toBe(true);
    unmountCard(s, s.rig.cards[3].id);
    expect(s.power.tripped).toBe(false);
  });
});

describe('детали на барахолке', () => {
  it('объявление с деталью детерминировано, купленная на встрече деталь лежит в коробке', () => {
    const a = fresh(9);
    const b = fresh(9);
    const oa = generatePartOffer(a, 'gosha');
    const ob = generatePartOffer(b, 'gosha');
    expect(oa).toEqual(ob);
    expect(oa.model).toBeUndefined();
    expect(itemName(oa).length).toBeGreaterThan(3);
    expect(buyOffer(a, oa.id).ok).toBe(true);
    expect(a.rig.spare).toContain(oa.part);
    expect(a.flea.bought).toBe(0); // цель «купить карту» деталь не закрывает
  });

  it('деталь с предоплатой приходит посылкой в коробку (или кирпичом)', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = fresh(seed);
      const o = generatePartOffer(s, 'noname');
      buyOffer(s, o.id);
      s.day += 3;
      fleaDay(s);
      expect(s.flea.deliveries).toHaveLength(0);
      if (s.flea.scammed === 0) expect(s.rig.spare).toContain(o.part);
    }
  });
});

describe('сохранение', () => {
  it('сохранение версии 1 загружается: карты в слотах, плата под них, у заказов требование к ОЗУ', () => {
    const s = fresh();
    buyStage(s, 'bench');
    s.rig.pc.board = 'mb_mining';
    s.rig.pc.psu = 'psu1600';
    for (let i = 0; i < 3; i++) installCard(s, 'gtx1080ti', { used: true, failPerMonth: 0, paid: 0 });
    const old = JSON.parse(serializeStory(s));
    old.version = 1;
    delete old.rig.pc;
    delete old.rig.spare;
    for (const c of old.rig.cards) delete c.installed;
    for (const j of old.jobs.board) delete j.ramGb;
    const r = deserializeStory(JSON.stringify(old));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = r.state;
    expect(m.version).toBe(2);
    expect(m.rig.pc.board).toBe('mb_mining');
    expect(m.rig.pc.psu).toBe('psu1200'); // 100 + 4 × 250
    expect(installedCards(m)).toHaveLength(4);
    expect(m.jobs.board.every((j) => typeof j.ramGb === 'number')).toBe(true);
    expect(m.rig.spare).toEqual([]);
  });

  it('повреждённая сборка отклоняется', () => {
    const s = fresh();
    const bad = JSON.parse(serializeStory(s));
    bad.rig.pc.psu = 'mb_h310';
    expect(deserializeStory(JSON.stringify(bad))).toEqual({ ok: false, error: 'Сохранение повреждено (rig.pc).' });
  });
});
