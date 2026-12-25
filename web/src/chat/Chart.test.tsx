import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { setLang } from '../i18n';
import { ChartBlock } from '../types';
import { Chart } from './Chart';
import { checkin, water, weight } from './chart.fixtures';

describe('图', () => {
  beforeEach(() => setLang('zh', false));
  afterEach(cleanup);
  const show = (chart: object) => render(<Chart chart={chart as ChartBlock} />).container;
  const texts = (box: HTMLElement) => [...box.querySelectorAll('svg text')].map((e) => e.textContent);
  const at = (e: Element | null, ...names: string[]) => names.map((n) => Number(e?.getAttribute(n)));

  it('上面的文字照服务端给的：名字、大字和小字、说明；没有名字就不写', () => {
    expect(show({ ...weight, title: '体重' }).querySelector('.chart')?.textContent).toMatch(/^体重62\.4 公斤12-24，比 11-26 少了 1\.6 公斤/);
    cleanup();
    expect(show(weight).querySelector('.chart')?.textContent).toMatch(/^62\.4 公斤/);
  });

  it('折线：有数的日子连成一条线，最后一个点是圆点，左边写刻度，下面写头尾两天', () => {
    const box = show(weight);
    const line = box.querySelector('path.stroke')!.getAttribute('d')!;
    expect(line.match(/[ML]/g)).toHaveLength(3);
    expect(line.endsWith(at(box.querySelector('circle'), 'cx', 'cy').join(','))).toBe(true);
    expect(texts(box)).toEqual(['62', '63', '64', '11-26', '12-25']);
    expect(box.querySelectorAll('line.grid')).toHaveLength(3);
  });

  it('只有一天有数：只有一个点，没有线', () => {
    const box = show({ ...weight, points: weight.points.slice(-1) });
    expect(box.querySelector('path.stroke')).toBeNull();
    expect(box.querySelectorAll('circle')).toHaveLength(1);
  });

  it('柱子：一天一根，没记的那天空着，从 0 画起，负数往下', () => {
    expect(show(water).querySelectorAll('.mark')).toHaveLength(12);
    cleanup();
    const box = show({ ...water, ticks: [-5, 0, 5], points: [{ day: '2026-12-12', value: 3 }, { day: '2026-12-13', value: -3 }] });
    const [zero] = at(box.querySelectorAll('line.grid')[1], 'y1');
    // 每根从 0 那条线画起：M 左边,0 的高度 V 快到头的地方，再拐圆角
    // 每根的路径：从 0 那条线竖着走到快到头的地方，再往外拐个圆角、横过去。拐的方向反了，圆角就凹进去
    const [up, down] = [...box.querySelectorAll('.mark')].map((e) => /^M([\d.]+),([\d.]+)V([\d.]+)q0,(-?[\d.]+) /.exec(e.getAttribute('d')!)!.slice(1).map(Number));
    expect([up[1], down[1]]).toEqual([zero, zero]);
    const [top, bottom] = at(box.querySelectorAll('line.grid')[2], 'y1').concat(at(box.querySelectorAll('line.grid')[0], 'y1'));
    expect(up[2] + up[3]).toBeCloseTo(zero - (zero - top) * 3 / 5, 1);
    expect(down[2] + down[3]).toBeCloseTo(zero + (bottom - zero) * 3 / 5, 1);
    expect([up[3] < 0, down[3] > 0]).toEqual([true, true]);
  });

  it('柱子再少也不超过 24 宽；左边留的地方跟着最长的刻度走', () => {
    const wide = show({ ...water, from: '2026-12-24', points: water.points.slice(-2) }).querySelector('.mark')!.getAttribute('d')!;
    const [r, across] = /q0,-?[\d.]+ ([\d.]+),-?[\d.]+h([\d.]+)/.exec(wide)!.slice(1).map(Number);
    expect(across + 2 * r).toBeCloseTo(24);
    cleanup();
    const grid = (ticks: number[]) => { const [x] = at(show({ ...water, ticks }).querySelector('line.grid'), 'x1'); cleanup(); return x; };
    expect(grid([0, 50_000, 100_000]) - grid([0, 5, 10])).toBeCloseTo(4 * 7);
  });

  it('格子：一行一周，做了的打勾，其余写几号，这周还没到的两天只有边框', () => {
    const box = show(checkin);
    expect(texts(box).slice(0, 7)).toEqual(['一', '二', '三', '四', '五', '六', '日']);
    expect(box.querySelectorAll('rect.mark')).toHaveLength(3);
    expect(box.querySelectorAll('path.tick')).toHaveLength(3);
    expect(box.querySelectorAll('rect.blank')).toHaveLength(30);
    expect(box.querySelectorAll('rect.future')).toHaveLength(2);
    expect(texts(box).slice(7)).toHaveLength(32);
    expect(texts(box).slice(-3)).toEqual(['25', '26', '27']);
    cleanup();
    setLang('en', false);
    expect(texts(show(checkin)).slice(0, 7)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  });

  it('Scenario 不认识的图：什么都不画', () => {
    expect(show({ ...weight, kind: 'radar' }).innerHTML).toBe('');
  });
});
