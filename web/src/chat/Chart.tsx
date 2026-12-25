import { useLayoutEffect, useRef, useState } from 'react';
import { CopyButton } from '../copy';
import { getLang, t } from '../i18n';
import { ChartBlock } from '../types';

// 插件卡片里的图，样子和手机端的 plugin_chart_view.dart 一致：宽度跟着卡片，字号、线宽和高度不变
const WIDTH = 300, HEIGHT = 140, FOOT = 20, LEFT = 8, DOT = 4.5, GAP = 4, HEAD = 20;
const DAY = 864e5;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const dayAt = (chart: ChartBlock, i: number) => new Date(Date.parse(chart.from) + i * DAY).toISOString().slice(0, 10);
const round = (n: number) => Math.round(n * 100) / 100;

/** 图上面的文字，各占一行：复制和读屏都用它 */
const chartText = (c: ChartBlock) => [c.title, [c.value, c.suffix].filter(Boolean).join(' '), c.note].filter(Boolean).join('\n');

/** 那一天的数怎么说；没有数的是没记 */
function said(chart: ChartBlock, day: string) {
  const value = chart.points.find((p) => p.day === day)?.value;
  if (value === undefined) return t('notSaved');
  return chart.kind === 'month' ? t(value === 1 ? 'didIt' : 'didNot') : [value, chart.unit].filter((x) => x !== undefined).join(' ');
}

/**
 * 选某一天：鼠标移上去、手指点、键盘左右键。order 是能选的那几天，at 把图里的位置换成哪一天（点在空处是 null），
 * anchor 是提示指着的地方
 */
function usePick(chart: ChartBlock, width: number, height: number, order: string[], at: (x: number, y: number) => string | null | undefined, anchor: (day: string) => number[]) {
  const [day, setDay] = useState<string | null>(null);
  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const next = at(e.clientX - box.left, e.clientY - box.top);
    if (next) setDay(next);
  };
  const step = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    // 没有选中的（鼠标刚移开）从最后一天选起
    setDay(order[Math.min(order.length - 1, Math.max(0, (day ? order.indexOf(day) : order.length) + by))]);
  };
  const [x, y] = day ? anchor(day) : [0, 0], across = round(x / width * 100);
  return {
    day,
    svg: {
      width, height: round(height), role: 'img', tabIndex: 0,
      'aria-label': [chartText(chart), ...chart.points.map((p) => `${p.day.slice(5)} ${said(chart, p.day)}`)].join('\n'),
      onPointerMove: point, onPointerDown: point, onKeyDown: step,
      onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') setDay(null); }, // 触屏松手后还留着
      onFocus: () => setDay((now) => now ?? order[order.length - 1] ?? null), onBlur: () => setDay(null),
    },
    // 横着往回挪的比例和位置一样：在最左时左边对齐、最右时右边对齐，文字多长都不出图的左右边
    tip: day && (
      <div className="tip" style={{ left: `${across}%`, top: `${round(y / height * 100)}%`, transform: `translate(-${across}%,calc(-100% - 8px))` }}>
        <b>{said(chart, day)}</b><span>{day.slice(5)}</span>
      </div>
    ),
  };
}

/** 这块地方有多宽，量不到时按 300。画到屏幕上之前就量好，不会先画宽的再缩一下；之后窗口变了再量 */
function useWidth() {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(WIDTH);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth || WIDTH);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [box, width] as const;
}

export function Chart({ chart }: { chart: ChartBlock }) {
  const [box, width] = useWidth();
  // 以后新加的画法，旧页面跳过
  if (!['line', 'bar', 'month'].includes(chart.kind)) return null;
  return (
    <div className="chart copyable">
      {chart.title && <div className="weak name">{chart.title}</div>}
      <div><b className="big">{chart.value}</b>{chart.suffix && <span className="weak"> {chart.suffix}</span>}</div>
      {chart.note && <div className="weak">{chart.note}</div>}
      <div ref={box} className="plot">{chart.kind === 'month' ? <Cells chart={chart} width={width} /> : <Lines chart={chart} width={width} />}</div>
      <CopyButton text={chartText(chart)} />
    </div>
  );
}

/** 一根柱子：贴着 0 的那头是平的，另一头是圆角，负数往下 */
function bar(x: number, width: number, zero: number, end: number) {
  const r = round(Math.min(4, width / 2, Math.abs(end - zero))), back = end < zero ? r : -r;
  return `M${x},${zero}V${round(end + back)}q0,${-back} ${r},${-back}h${round(width - 2 * r)}q${r},0 ${r},${back}V${zero}z`;
}

// 折线和柱子
function Lines({ chart, width }: { chart: ChartBlock; width: number }) {
  const ticks = chart.ticks ?? [];
  // 左边留的宽度跟着最长的刻度走，一个数字约 7
  const left = LEFT + Math.max(...ticks.map((v) => String(v).length)) * 7;
  const isLine = chart.kind === 'line', right = width - (isLine ? DOT : 0);
  const count = days(chart.from, chart.to) + 1;
  const slot = (right - left) / (isLine ? Math.max(1, count - 1) : count);
  const y = (v: number) => round(HEIGHT - (HEIGHT - DOT) * (v - ticks[0]) / (ticks[ticks.length - 1] - ticks[0]));
  const marks = chart.points.map((p) => ({ ...p, i: days(chart.from, p.day) }));
  const dots = marks.map((p) => [round(left + slot * p.i), y(p.value)]);
  const thick = round(Math.min(24, slot * 0.68));
  const xOf = (day: string) => round(left + slot * (days(chart.from, day) + (isLine ? 0 : 0.5)));
  const yOf = (day: string) => y(chart.points.find((p) => p.day === day)?.value ?? 0);
  const all = isLine ? chart.points.map((p) => p.day) : Array.from({ length: count }, (_, i) => dayAt(chart, i));
  // 整条竖带都算那一天；折线上取最近的有数的那天
  const near = (x: number) => all.reduce<string | undefined>((a, b) => (a && Math.abs(xOf(a) - x) <= Math.abs(xOf(b) - x) ? a : b), undefined);
  const { day, svg, tip } = usePick(chart, width, HEIGHT + FOOT, all, near, (d) => [xOf(d), yOf(d)]);
  // 圆点平时在最近一次，选了某一天就挪过去
  const dot = day && isLine ? [xOf(day), yOf(day)] : dots[dots.length - 1];
  return (
    <>
      <svg {...svg}>
        {ticks.map((v) => <line key={v} className="rule" x1={left} x2={width} y1={y(v)} y2={y(v)} />)}
        {ticks.map((v) => <text key={v} x={left - 6} y={y(v) + 4} textAnchor="end">{v}</text>)}
        {day && isLine && <line className="cross" x1={dot[0]} x2={dot[0]} y1={DOT} y2={HEIGHT} />}
        <text x={left} y={HEIGHT + FOOT - 4}>{chart.from.slice(5)}</text>
        <text x={width} y={HEIGHT + FOOT - 4} textAnchor="end">{chart.to.slice(5)}</text>
        {isLine ? (
          <>
            {dots.length > 1 && <path className="stroke" d={`M${dots.map((d) => d.join(',')).join('L')}`} />}
            {dot && <circle className="mark" cx={dot[0]} cy={dot[1]} r={DOT} />}
          </>
        ) : marks.map((p) => (
          <path key={p.day} className={p.day === day ? 'mark dim' : 'mark'} d={bar(round(left + slot * p.i + (slot - thick) / 2), thick, y(0), y(p.value))} />
        ))}
      </svg>
      {tip}
    </>
  );
}

// 一行一周，从周一排起；最后一周还没到的日子只有边框
function Cells({ chart, width }: { chart: ChartBlock; width: number }) {
  const cell = Math.min(40, (width - 6 * GAP) / 7), step = cell + GAP;
  const lead = (new Date(chart.from).getUTCDay() + 6) % 7;
  const count = days(chart.from, chart.to) + 1, rows = Math.ceil((lead + count) / 7);
  const value = new Map(chart.points.map((p) => [p.day, p.value]));
  const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
  const place = (i: number) => [round((lead + i) % 7 * step), round(HEAD + Math.floor((lead + i) / 7) * step)];
  const all = Array.from({ length: count }, (_, i) => dayAt(chart, i));
  const at = (x: number, y: number) => (y < HEAD || x >= 7 * step ? null : all[Math.floor((y - HEAD) / step) * 7 + Math.floor(x / step) - lead]);
  const { day: picked, svg, tip } = usePick(chart, width, HEAD + rows * step - GAP, all, at, (d) => {
    const [x, y] = place(days(chart.from, d));
    return [x + cell / 2, y];
  });
  return (
    <>
      <svg {...svg}>
        {/* 2024-01-01 是星期一 */}
        {Array.from({ length: 7 }, (_, i) => (
          <text key={`w${i}`} x={round(i * step + cell / 2)} y={12} textAnchor="middle">
            {new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: 'narrow', timeZone: 'UTC' })}
          </text>
        ))}
        {Array.from({ length: rows * 7 - lead }, (_, i) => {
          const day = dayAt(chart, i), done = value.get(day) === 1, [x, y] = place(i);
          return (
            <g key={day}>
              <rect className={done ? (day === picked ? 'mark dim' : 'mark') : i < count ? 'blank' : 'future'} x={x} y={y} width={round(cell)} height={round(cell)} rx={8} />
              {done
                ? <path className="tick" d={`M${round(x + cell * 0.3)},${round(y + cell * 0.52)}l${round(cell * 0.15)},${round(cell * 0.15)}l${round(cell * 0.25)},${round(-cell * 0.3)}`} />
                : <text className="day" x={round(x + cell / 2)} y={round(y + cell / 2 + 4)} textAnchor="middle">{Number(day.slice(8))}</text>}
            </g>
          );
        })}
      </svg>
      {tip}
    </>
  );
}
