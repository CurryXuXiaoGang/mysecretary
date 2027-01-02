import { PluginBlock } from './types';

// 插件页由服务端的积木拼成，只看积木的种类和顺序，不认具体插件：
// 开头那一段（说明、按钮、输入框、图）里有能写的或有图的，后面跟着列表，宽屏就左边放开头、右边放列表。
// 返回从第几块起放右边，0 是单栏
const HEAD = new Set<PluginBlock['type']>(['text', 'notice', 'buttons', 'input', 'search', 'chart']);

// 单栏的页面撑不撑开：要有能排成几列的列表；长文档（列表之后还穿插好几段文字）不撑
export function stretches(blocks: PluginBlock[]): boolean {
  const first = blocks.findIndex((x) => x.type === 'card_list');
  return blocks.some((x) => x.type === 'card_list' && x.items.length > 1) && blocks.slice(first).filter((x) => x.type === 'text').length < 2;
}

export function splitAt(blocks: PluginBlock[]): number {
  const end = blocks.findIndex((x) => !HEAD.has(x.type));
  if (end <= 0 || !['section', 'card_list', 'empty'].includes(blocks[end].type)) return 0;
  return blocks.slice(0, end).some((x) => x.type === 'input' || x.type === 'search' || x.type === 'chart') ? end : 0;
}
