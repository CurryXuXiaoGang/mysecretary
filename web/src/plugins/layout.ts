import { PluginBlock } from './types';

// 插件页由服务端的积木拼成，只看积木的种类和顺序，不认具体插件：
// 开头那一段（说明、按钮、输入框、图）里有能写的或有图的，后面跟着列表，宽屏就左边放开头、右边放列表。
// 返回从第几块起放右边，0 是单栏
const HEAD = new Set<PluginBlock['type']>(['text', 'notice', 'buttons', 'input', 'search', 'chart']);

export function splitAt(blocks: PluginBlock[]): number {
  const end = blocks.findIndex((x) => !HEAD.has(x.type));
  if (end <= 0 || !['section', 'card_list', 'empty'].includes(blocks[end].type)) return 0;
  return blocks.slice(0, end).some((x) => x.type === 'input' || x.type === 'search' || x.type === 'chart') ? end : 0;
}
