import { describe, expect, it } from 'vitest';
import { withLine } from './draft';

// 和手机 frontend/test/chat_draft_test.dart 同样的几组例子
describe('接上一句（详情页的「开始练」）', () => {
  it.each([
    ['', '开始练俯卧撑'],
    ['  \n', '开始练俯卧撑'],
    ['后天下午跟', '后天下午跟\n开始练俯卧撑'],
    ['后天下午跟 \n', '后天下午跟\n开始练俯卧撑'],
    ['开始练俯卧撑', '开始练俯卧撑'],
    ['开始练俯卧撑\n开始练跑步', '开始练俯卧撑\n开始练跑步'],
    ['开始练俯卧撑，我只有周二周四有空', '开始练俯卧撑，我只有周二周四有空\n开始练俯卧撑'],
  ])('原来写着 %j', (written, after) => {
    expect(withLine({ text: written, spoken: false }, '开始练俯卧撑')).toEqual({ text: after, spoken: false, fresh: true });
  });
  it('写到一半的是说话说出来的，接上以后发出去仍算说话输入的', () => {
    expect(withLine({ text: '明天开会', spoken: true }, '开始练俯卧撑').spoken).toBe(true);
  });
});
