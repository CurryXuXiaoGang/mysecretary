import { useLayoutEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { setLang } from '../i18n';
import { ChartBlock } from '../types';
import { Chart } from './Chart';
import { checkin, water, weight } from './chart.fixtures';

describe('图', () => {
  beforeEach(() => setLang('zh', false));
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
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
    expect(box.querySelectorAll('line.rule')).toHaveLength(3);
  });

  it('名字、小字、说明各有自己的样式名：颜色和粗细在 theme.css 里跟手机端对齐', () => {
    const box = show({ ...weight, title: '体重' });
    expect([...box.querySelectorAll('.chart > .weak, .chart > div > .weak')].map((e) => e.textContent)).toEqual(['体重', ' 公斤', '12-24，比 11-26 少了 1.6 公斤']);
    expect(box.querySelector('.name')?.textContent).toBe('体重');
    expect(box.querySelector('.big')?.textContent).toBe('62.4');
  });

  /** 图放在多宽的地方；to 是之后窗口变了 */
  const resizeTo = (width: number) => {
    let changed = () => {};
    const measured = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width);
    vi.stubGlobal('ResizeObserver', class {
      constructor(run: () => void) { changed = run; }
      observe() {}
      disconnect() {}
    });
    return { to: (w: number) => { measured.mockReturnValue(w); act(changed); } };
  };

  it('手机上的卡片窄：图按实际的宽度画，字不跟着缩小；高度不变，两头的日期仍在图里', () => {
    const size = resizeTo(200);
    const box = show(water), svg = box.querySelector('svg')!;
    expect(at(svg, 'width', 'height')).toEqual([200, 160]);
    expect(svg.hasAttribute('viewBox')).toBe(false);
    expect(at(box.querySelector('line.rule'), 'x2')).toEqual([200]);
    size.to(260);
    expect(at(svg, 'width')).toEqual([260]);
    cleanup();
    resizeTo(200);
    const cells = show(checkin);
    expect(at(cells.querySelectorAll('rect')[6], 'x', 'width').reduce((a, b) => a + b)).toBeCloseTo(200, 1);
    cleanup();
    resizeTo(600);
    expect(at(show(checkin).querySelector('rect'), 'width')).toEqual([40]);
  });

  it('聊天按高度校正阅读位置时，图已经是最后的高度：手机上格子会矮一截', () => {
    resizeTo(200);
    let seen = '';
    const Chat = ({ chart }: { chart: ChartBlock }) => {
      const box = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => { seen = box.current!.querySelector<HTMLElement>('.plot')!.style.height; });
      return <div ref={box}><Chart chart={chart} /></div>;
    };
    for (const chart of [checkin, water]) {
      const { container, unmount } = render(<Chat chart={chart} />);
      expect(seen).toBe(`${container.querySelector('svg')!.getAttribute('height')}px`);
      unmount();
    }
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
    const [zero] = at(box.querySelectorAll('line.rule')[1], 'y1');
    // 每根的路径：从 0 那条线竖着走到快到头的地方，再往外拐个圆角、横过去。拐的方向反了，圆角就凹进去
    const [up, down] = [...box.querySelectorAll('.mark')].map((e) => /^M([\d.]+),([\d.]+)V([\d.]+)q0,(-?[\d.]+) /.exec(e.getAttribute('d')!)!.slice(1).map(Number));
    expect([up[1], down[1]]).toEqual([zero, zero]);
    const [top, bottom] = at(box.querySelectorAll('line.rule')[2], 'y1').concat(at(box.querySelectorAll('line.rule')[0], 'y1'));
    expect(up[2] + up[3]).toBeCloseTo(zero - (zero - top) * 3 / 5, 1);
    expect(down[2] + down[3]).toBeCloseTo(zero + (bottom - zero) * 3 / 5, 1);
    expect([up[3] < 0, down[3] > 0]).toEqual([true, true]);
  });

  it('柱子再少也不超过 24 宽；左边留的地方跟着最长的刻度走', () => {
    const wide = show({ ...water, from: '2026-12-24', points: water.points.slice(-2) }).querySelector('.mark')!.getAttribute('d')!;
    const [r, across] = /q0,-?[\d.]+ ([\d.]+),-?[\d.]+h([\d.]+)/.exec(wide)!.slice(1).map(Number);
    expect(across + 2 * r).toBeCloseTo(24);
    cleanup();
    const grid = (ticks: number[]) => { const [x] = at(show({ ...water, ticks }).querySelector('line.rule'), 'x1'); cleanup(); return x; };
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

  it('起始日不是周一：前面空着，还是从那一周的周一排起', () => {
    const box = show({ ...checkin, from: '2026-11-25' });
    const cells = [...box.querySelectorAll('rect')];
    const [x, y, width] = at(cells[0], 'x', 'y', 'width');
    expect(x).toBeCloseTo(2 * (width + 4), 1);
    expect(at(cells[5], 'x')[0]).toBe(0);
    expect(at(cells[5], 'y')[0]).toBeGreaterThan(y);
    expect(cells).toHaveLength(33);
  });

  it('起止是同一天、一个数都没有：不出错，也没有算坏的数', () => {
    for (const chart of [{ ...weight, from: '2026-12-25', points: [{ day: '2026-12-25', value: 63 }] }, { ...weight, points: [] }, { ...water, points: [] }]) {
      expect(show(chart).innerHTML).not.toContain('NaN');
      cleanup();
    }
  });

  describe('选一天看那天的数', () => {
    let byKeyboard = true;
    beforeEach(() => { byKeyboard = true; });
    /** 没有量宽度的浏览器里图是 300 宽，坐标可以直接用 */
    const open = (chart: ChartBlock) => {
      const box = show(chart), svg = box.querySelector('svg')!;
      const [width, height] = at(svg, 'width', 'height');
      svg.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => '' });
      const move = (x: number, y = 50) => fireEvent.pointerMove(svg, { clientX: x, clientY: y, pointerType: 'mouse' });
      // jsdom 分不清焦点是键盘带来的还是点上去的（一律当成键盘），测试里替它说；真的浏览器里另外验过
      svg.matches = ((selector: string) => selector === ':focus-visible' && byKeyboard) as typeof svg.matches;
      return { box, svg, move, tip: () => box.querySelector('.tip')?.textContent ?? null };
    };

    it('折线：鼠标移过去显示那天的数，没记的取最近有数的那天；移开就收起', () => {
      const { svg, move, tip, box } = open(weight);
      expect(tip()).toBeNull();
      move(150);
      expect(tip()).toBe('63.5 公斤12-08');
      expect(box.querySelectorAll('line.cross')).toHaveLength(1);
      // 12-08 是折线上三个点里中间那个：圆点和竖线都挪到它那里
      const middle = box.querySelector('path.stroke')!.getAttribute('d')!.slice(1).split('L')[1].split(',').map(Number);
      expect(at(box.querySelector('circle'), 'cx', 'cy')).toEqual(middle);
      expect(at(box.querySelector('line.cross'), 'x1')).toEqual([middle[0]]);
      move(299);
      expect(tip()).toBe('62.4 公斤12-24');
      fireEvent.pointerLeave(svg, { pointerType: 'mouse' });
      expect(tip()).toBeNull();
    });

    it('柱子：没记的那天写没记，选中的那根变淡', () => {
      const { move, tip, box } = open(water);
      const bars = [...box.querySelectorAll('.mark')], fourth = bars[3];
      const left = Number(/^M([\d.]+)/.exec(fourth.getAttribute('d')!)![1]);
      move(left + 2);
      expect(tip()).toBe('8 杯12-16');
      expect(bars.filter((b) => b.classList.contains('dim'))).toEqual([fourth]);
      move(left - 20);
      expect(tip()).toBe('没记12-15');
    });

    it('格子：做了、没做、没记分得清，还没到的日子没有反应', () => {
      const { move, tip, box } = open(checkin);
      const cells = [...box.querySelectorAll('rect')];
      const over = (day: string) => {
        const cell = cells[(Date.parse(day) - Date.parse(checkin.from)) / 864e5];
        move(Number(cell.getAttribute('x')) + 5, Number(cell.getAttribute('y')) + 5);
      };
      for (const [day, said] of [['2026-12-24', '做了12-24'], ['2026-12-23', '没做12-23'], ['2026-12-20', '没记12-20'], ['2026-12-26', '没记12-20']]) {
        over(day);
        expect(tip()).toBe(said);
      }
      over('2026-12-22');
      expect(box.querySelectorAll('.dim')).toHaveLength(1);
      expect(box.querySelector('.dim')).toBe(cells[(Date.parse('2026-12-22') - Date.parse(checkin.from)) / 864e5]);
    });

    it('图画得窄时，选到的还是鼠标下面那天', () => {
      resizeTo(200);
      const { box, move, tip } = open(water);
      move(198);
      expect(tip()).toBe('3 杯12-25');
      move(Number(/^M([\d.]+)/.exec(box.querySelectorAll('.mark')[3].getAttribute('d')!)![1]) + 1);
      expect(tip()).toBe('8 杯12-16');
    });

    it('点最左、最右那天：提示一边对齐，文字多长都不出图的边', () => {
      const { box, move } = open(water);
      const place = () => { const { left, transform } = box.querySelector<HTMLElement>('.tip')!.style; return [parseFloat(left), parseFloat(transform.slice('translate(-'.length))]; };
      move(299);
      expect(place()[0]).toBeGreaterThan(90);
      expect(place()[1]).toBe(place()[0]);
      move(0);
      expect(place()[0]).toBeLessThan(15);
      expect(place()[1]).toBe(place()[0]);
    });

    /** 手指在图上按下、挪几下、抬起，和手机浏览器给的事件一样：抬起后才有点击；被当成滚动时没有抬起和点击，只有取消 */
    const touch = (svg: Element, points: number[][], end: 'up' | 'cancel' = 'up') => {
      const on = ([x, y]: number[]) => ({ clientX: x, clientY: y, pointerType: 'touch' });
      fireEvent.pointerDown(svg, on(points[0]));
      for (const p of points.slice(1)) fireEvent.pointerMove(svg, on(p));
      if (end === 'cancel') fireEvent.pointerCancel(svg, on(points[points.length - 1]));
      else fireEvent.pointerUp(svg, on(points[points.length - 1]));
      fireEvent.pointerLeave(svg, { pointerType: 'touch' });
      byKeyboard = false;
      if (end === 'up') { fireEvent.focus(svg); fireEvent.click(svg, on(points[points.length - 1])); }
    };

    it('触屏点一下就显示，手指抬起后还留着；再点一次收起，点图外面也收起', () => {
      const { svg, tip } = open(water);
      touch(svg, [[299, 50]]);
      expect(tip()).toBe('3 杯12-25');
      touch(svg, [[299, 50]]);
      expect(tip()).toBeNull();
      touch(svg, [[299, 50]]);
      expect(tip()).toBe('3 杯12-25');
      fireEvent.pointerDown(document.body, { pointerType: 'touch' });
      expect(tip()).toBeNull();
    });

    it('触屏上竖着滑是要滚动页面：经过图时不弹出提示', () => {
      for (const chart of [weight, water, checkin]) {
        const { svg, tip } = open(chart);
        touch(svg, [[150, 90], [151, 80]], 'cancel');
        expect(tip()).toBeNull();
        cleanup();
      }
      // 起手时横着抖了一下，浏览器才认出是在滚动：已经弹出来的也收起
      const { svg, tip } = open(water);
      touch(svg, [[150, 90], [158, 91], [160, 60]], 'cancel');
      expect(tip()).toBeNull();
    });

    it('点过图以后切到别的应用再回来：浏览器把焦点还给图，不自己弹出最后一天', () => {
      const { svg, tip } = open(water);
      touch(svg, [[299, 50]]);
      fireEvent.blur(svg);
      fireEvent.focus(svg);
      expect(tip()).toBeNull();
    });

    it('触屏上按住横着滑：折线和柱子一天一天跟着变，松手后还留着；竖着滑仍归页面', () => {
      const { svg, tip } = open(water);
      const on = (x: number, y: number) => ({ clientX: x, clientY: y, pointerType: 'touch' });
      fireEvent.pointerDown(svg, on(120, 50));
      expect(tip()).toBeNull();
      fireEvent.pointerMove(svg, on(280, 51));
      expect(tip()).toBe('8 杯12-24');
      fireEvent.pointerMove(svg, on(299, 52));
      expect(tip()).toBe('3 杯12-25');
      fireEvent.pointerUp(svg, on(299, 52));
      fireEvent.pointerLeave(svg, { pointerType: 'touch' });
      expect(tip()).toBe('3 杯12-25');
      expect(svg.classList.contains('slide')).toBe(true);
      cleanup();
      expect(open(checkin).svg.classList.contains('slide')).toBe(false);
    });

    it('点还没到的日子、点星期那一行：没有反应，也不会因为得到焦点就跳出最后一天', () => {
      byKeyboard = false;
      for (const pointerType of ['touch', 'mouse']) {
        const { svg, tip } = open(checkin);
        for (const [x, y] of [[290, 220], [20, 8]]) {
          fireEvent.pointerDown(svg, { clientX: x, clientY: y, pointerType });
          fireEvent.focus(svg);
          fireEvent.pointerUp(svg, { clientX: x, clientY: y, pointerType });
          fireEvent.click(svg, { clientX: x, clientY: y });
          expect(tip()).toBeNull();
        }
        cleanup();
      }
    });

    it.each([['折线', weight, ['62.4 公斤12-24', '63.5 公斤12-08', '64 公斤11-26', '64 公斤11-26']], ['柱子', water, ['3 杯12-25', '8 杯12-24', '6 杯12-23', '5 杯12-22']]])(
      '%s：键盘左右键选得到每一天，到头就停', (_, chart, said) => {
        const { svg, tip } = open(chart);
        expect(svg.getAttribute('tabindex')).toBe('0');
        fireEvent.focus(svg);
        for (const words of said) {
          expect(tip()).toBe(words);
          fireEvent.keyDown(svg, { key: 'ArrowLeft' });
        }
        fireEvent.blur(svg);
        expect(tip()).toBeNull();
      });

    it('按着 Alt、Cmd、Ctrl 的左右键是浏览器的后退、前进，不拦', () => {
      const { svg, tip } = open(water);
      fireEvent.focus(svg);
      for (const held of [{ altKey: true }, { metaKey: true }, { ctrlKey: true }]) {
        expect(fireEvent.keyDown(svg, { key: 'ArrowLeft', ...held })).toBe(true);
      }
      expect(tip()).toBe('3 杯12-25');
      expect(fireEvent.keyDown(svg, { key: 'ArrowLeft' })).toBe(false);
      expect(tip()).toBe('8 杯12-24');
    });

    it('鼠标点过、移开以后再按左右键，从最后一天选起', () => {
      const { svg, tip } = open(water);
      fireEvent.focus(svg);
      fireEvent.pointerLeave(svg, { pointerType: 'mouse' });
      expect(tip()).toBeNull();
      fireEvent.keyDown(svg, { key: 'ArrowLeft' });
      expect(tip()).toBe('3 杯12-25');
    });

    it('图上面的文字能复制', () => {
      expect(show(weight).querySelector('.chart > .copybox button')?.textContent).toBe('复制');
    });

    it('读屏念得到上面的文字和每天的数', () => {
      expect(open(checkin).svg.getAttribute('aria-label')).toBe('1 天连续\n最近 5 周做了 3 天\n12-21 做了\n12-22 做了\n12-23 没做\n12-24 做了');
    });
  });

  it('Scenario 不认识的图：什么都不画', () => {
    expect(show({ ...weight, kind: 'radar' }).innerHTML).toBe('');
  });
});
