import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { json, open, server, setUp, tearDown, plugin } from './builder/testPage';
import css from './theme.css?raw';

beforeEach(setUp);
afterEach(tearDown);

const act_ = { id: 'x' };
const cards = { type: 'card_list', items: [{ title: '周会纪要' }, { title: '装修备忘' }] };
const input = { type: 'input', placeholder: '写一条', multiline: true, submitLabel: '记下', action: act_ };
const pageOf = (...blocks: unknown[]) => {
  server.answer = (_, url) => (url === '/api/plugins/u-1/page' ? json({ title: '笔记', blocks }) : undefined);
  return open('/plugin/u-1');
};
const root = () => document.querySelector('.pluginpage')!;

describe('插件页撑开', () => {
  it('有输入框和列表的分两栏：说明和输入框在左，列表在右', async () => {
    await pageOf({ type: 'text', text: '记到：工作' }, input, { type: 'section', title: '笔记' }, cards);
    const [left, right] = document.querySelectorAll('.blocks.split>div');
    expect([left.querySelector('textarea') !== null, left.textContent!.includes('记到'), right.querySelector('h3')!.textContent, right.querySelectorAll('.card').length]).toEqual([true, true, '笔记', 2]);
    expect(root().classList.contains('wide')).toBe(true);
  });
  it('只有列表的单栏撑开', async () => {
    await pageOf({ type: 'section', title: '今天' }, cards);
    expect([document.querySelector('.blocks.split'), root().classList.contains('wide')]).toEqual([null, true]);
  });
  it('没有列表的（长文字、空状态）还是中间一栏', async () => {
    await pageOf({ type: 'text', text: '很长的一段话' }, { type: 'buttons', buttons: [{ label: '换一个', style: 'primary', action: act_ }] });
    expect(root().classList.contains('wide')).toBe(false);
  });
});

describe('卡片少或者分了组的', () => {
  it('每个列表都只有一张卡（练习计划、外部服务的功能）：还是中间一栏', async () => {
    const one = { type: 'card_list', items: [{ title: '跪姿俯卧撑' }] };
    await pageOf({ type: 'section', title: '第 1 段' }, one, { type: 'section', title: '第 2 段' }, one);
    expect(root().classList.contains('wide')).toBe(false);
  });
  it('长文档（列表之后还穿插好几段文字）：中间一栏', async () => {
    const two = { type: 'card_list', items: [{ title: '甲' }, { title: '乙' }] };
    const text = { type: 'text', text: '练到什么程度' };
    await pageOf({ type: 'section', title: '第 1 段' }, two, text, { type: 'section', title: '第 2 段' }, two, text);
    expect(root().classList.contains('wide')).toBe(false);
  });
  it('右栏分了好几组（按日期）：卡片一列', () => {
    expect(css).toMatch(/\.pluginpage \.blocks\.split>div:has\(>h3~h3\)>\.cards\{grid-template-columns:minmax\(0,1fr\)\}/);
  });
});

describe('别的页面撑开', () => {
  it('插件详情：说明一栏，操作按钮一栏', async () => {
    server.shelf = [plugin('u-1')];
    await open('/plugins/u-1');
    const [info, actions] = document.querySelectorAll('.detailcols>div');
    expect([info.textContent!.includes('数据存在哪'), actions.querySelector('.ops') !== null, info.querySelector('.ops')]).toEqual([true, true, null]);
  });
  it('复盘：进度、目标、其余三块，窄屏按这个顺序', async () => {
    server.answer = (_, url) => (url.startsWith('/api/tasks/review') ? json({ period: '2026-12', previous: null, next: null, planned: 2, done: 1, percent: 50, periods: [], postponed: [] }) : undefined);
    await open('/review');
    expect([...document.querySelector('.reviewcols')!.children].map((x) => x.className)).toEqual(['rvsum', 'rvgoals', 'rvmore']);
  });
  it('窄屏选目标时：上面那块和聊天按剩下的高度分，输入框不会被挤出屏幕', () => {
    expect(css).toMatch(/@media \(max-width:899px\)\{[^@]*\.taskpage>\.detail\{flex:0 1 auto;min-height:0;max-height:none\}[^@]*\.taskpage>\.main\{min-height:160px\}[^@]*\.taskpage \.goalpick\{max-height:calc\(100dvh - 340px\);min-height:220px\}/);
  });
  it('任务详情：900 像素以上左信息、右聊天', () => {
    expect(css).toMatch(/@media \(min-width:900px\)\{[^@]*\.taskpage\{display:grid;grid-template-columns:380px minmax\(0,1fr\)/);
  });
});

it('分栏以后积木多套了一层：原来按 .blocks> 写的样式也要认', () => {
  for (const rule of ['>p{margin:0}', '>h3{', '>.copyable>.copybox:not(.always)']) {
    expect(css).toContain(`:is(.blocks,.blocks.split>div)${rule}`.replace(':is(.blocks,.blocks.split>div)>.copyable', ':is(.blocks,.blocks.split>div,.question)>.copyable'));
  }
});

it('单栏卡片页的按钮行按内容宽度靠左，不拉成 720', () => {
  expect(css).toMatch(/@media \(min-width:640px\)\{[^@]*\.pluginpage \.blocks:not\(\.split\):has\(>\.cards\) \.choices\{align-self:flex-start;width:auto\}[^@]*\.choices>button\{flex:none\}/);
});
