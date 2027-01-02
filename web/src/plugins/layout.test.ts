import { describe, expect, it } from 'vitest';
import { splitAt } from './layout';
import { PluginBlock } from './types';

const b = (...types: PluginBlock['type'][]) => types.map((type) => ({ type }) as PluginBlock);

describe('插件页分不分两栏', () => {
  it.each([
    ['有道：文件夹、换文件夹、输入框在左，笔记在右', b('text', 'buttons', 'input', 'section', 'card_list'), 3],
    ['飞书：输入框在左', b('input', 'section', 'card_list', 'section', 'card_list'), 1],
    ['还没有笔记：空状态在右', b('input', 'empty'), 1],
    ['带图的自建插件：说明和图在左，记录在右', b('text', 'text', 'chart', 'chart', 'card_list'), 4],
    ['搜索框也算', b('search', 'card_list'), 1],
  ])('%s', (_, blocks, at) => expect(splitAt(blocks)).toBe(at));
  it.each([
    ['没有输入框和图的自建插件', b('text', 'text', 'card_list')],
    ['练习计划', b('text', 'section', 'text', 'card_list')],
    ['输入框在列表后面（审核页）', b('buttons', 'text', 'notice', 'section', 'card_list', 'input')],
    ['列表没取到，右边没东西', b('text', 'buttons', 'input', 'notice')],
    ['删记录时问的话夹在列表里，开头没有图', b('text', 'card_list', 'notice', 'buttons', 'card_list')],
  ])('%s：单栏', (_, blocks) => expect(splitAt(blocks)).toBe(0));
});
