import { getLang } from '../i18n';
import { ChartBlock } from '../types';

// 插件卡片里的图，样子和手机端的 plugin_chart_view.dart 一致。算位置用的宽度是定的，画出来跟着卡片缩放
const WIDTH = 300, HEIGHT = 140, FOOT = 20, LEFT = 8, DOT = 4.5, GAP = 4;
const CELL = (WIDTH - 6 * GAP) / 7, HEAD = 20;
const DAY = 864e5;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const dayAt = (chart: ChartBlock, i: number) => new Date(Date.parse(chart.from) + i * DAY).toISOString().slice(0, 10);
const round = (n: number) => Math.round(n * 100) / 100;

export function Chart({ chart }: { chart: ChartBlock }) {
  // 以后新加的画法，旧页面跳过
  if (!['line', 'bar', 'month'].includes(chart.kind)) return null;
  return (
    <div className="chart">
      {chart.title && <div className="weak">{chart.title}</div>}
      <div><b className="big">{chart.value}</b>{chart.suffix && <span className="weak"> {chart.suffix}</span>}</div>
      {chart.note && <div className="weak">{chart.note}</div>}
      <div className="plot">{chart.kind === 'month' ? <Cells chart={chart} /> : <Lines chart={chart} />}</div>
    </div>
  );
}

/** 一根柱子：贴着 0 的那头是平的，另一头是圆角，负数往下 */
function bar(x: number, width: number, zero: number, end: number) {
  const r = round(Math.min(4, width / 2, Math.abs(end - zero))), back = end < zero ? r : -r;
  return `M${x},${zero}V${round(end + back)}q0,${-back} ${r},${-back}h${round(width - 2 * r)}q${r},0 ${r},${back}V${zero}z`;
}

// 折线和柱子
function Lines({ chart }: { chart: ChartBlock }) {
  const ticks = chart.ticks ?? [];
  // 左边留的宽度跟着最长的刻度走，一个数字约 7
  const left = LEFT + Math.max(...ticks.map((v) => String(v).length)) * 7;
  const isLine = chart.kind === 'line', right = WIDTH - (isLine ? DOT : 0);
  const count = days(chart.from, chart.to) + 1;
  const slot = (right - left) / (isLine ? Math.max(1, count - 1) : count);
  const y = (v: number) => round(HEIGHT - (HEIGHT - DOT) * (v - ticks[0]) / (ticks[ticks.length - 1] - ticks[0]));
  const marks = chart.points.map((p) => ({ ...p, i: days(chart.from, p.day) }));
  const dots = marks.map((p) => [round(left + slot * p.i), y(p.value)]);
  const width = round(Math.min(24, slot * 0.68)), dot = dots[dots.length - 1];
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT + FOOT}`}>
      {ticks.map((v) => <line key={v} className="grid" x1={left} x2={WIDTH} y1={y(v)} y2={y(v)} />)}
      {ticks.map((v) => <text key={v} x={left - 6} y={y(v) + 4} textAnchor="end">{v}</text>)}
      <text x={left} y={HEIGHT + FOOT - 4}>{chart.from.slice(5)}</text>
      <text x={WIDTH} y={HEIGHT + FOOT - 4} textAnchor="end">{chart.to.slice(5)}</text>
      {isLine ? (
        <>
          {dots.length > 1 && <path className="stroke" d={`M${dots.map((d) => d.join(',')).join('L')}`} />}
          {dot && <circle className="mark" cx={dot[0]} cy={dot[1]} r={DOT} />}
        </>
      ) : marks.map((p) => (
        <path key={p.day} className="mark" d={bar(round(left + slot * p.i + (slot - width) / 2), width, y(0), y(p.value))} />
      ))}
    </svg>
  );
}

// 一行一周，从周一排起；最后一周还没到的日子只有边框
function Cells({ chart }: { chart: ChartBlock }) {
  const lead = (new Date(chart.from).getUTCDay() + 6) % 7;
  const count = days(chart.from, chart.to) + 1, rows = Math.ceil((lead + count) / 7);
  const value = new Map(chart.points.map((p) => [p.day, p.value]));
  const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
  return (
    <svg viewBox={`0 0 ${WIDTH} ${round(HEAD + rows * (CELL + GAP) - GAP)}`}>
      {/* 2024-01-01 是星期一 */}
      {Array.from({ length: 7 }, (_, i) => (
        <text key={`w${i}`} x={round(i * (CELL + GAP) + CELL / 2)} y={12} textAnchor="middle">
          {new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: 'narrow', timeZone: 'UTC' })}
        </text>
      ))}
      {Array.from({ length: rows * 7 - lead }, (_, i) => {
        const at = lead + i, day = dayAt(chart, i), done = value.get(day) === 1;
        const x = round(at % 7 * (CELL + GAP)), y = round(HEAD + Math.floor(at / 7) * (CELL + GAP));
        return (
          <g key={day}>
            <rect className={done ? 'mark' : i < count ? 'blank' : 'future'} x={x} y={y} width={round(CELL)} height={round(CELL)} rx={8} />
            {done
              ? <path className="tick" d={`M${x + CELL * 0.3},${y + CELL * 0.52}l${CELL * 0.15},${CELL * 0.15}l${CELL * 0.25},${-CELL * 0.3}`} />
              : <text className="day" x={round(x + CELL / 2)} y={round(y + CELL / 2 + 4)} textAnchor="middle">{Number(day.slice(8))}</text>}
          </g>
        );
      })}
    </svg>
  );
}
