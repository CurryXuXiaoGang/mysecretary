import { describe, it, expect } from 'vitest';
import { claimsChangeAfterLookup, claimsOtherChange, claimsTaskChange, correctionPrompt } from './claim-guard';

// 2026-12-22 用户截图：没调用记笔记能力就说「记到飞书了」「这次存上了」，原来的检查认不出
describe('防编造守卫：说已经记进飞书或笔记', () => {
  it.each([
    '记到飞书了：下周三（12月30日）和客户过合同。',
    '我查一下。这次确实没存上，我再记一遍：这次存上了，飞书里能看到「下周五和老婆出去吃饭」。',
    '已存进笔记了。',
    '好的，存到飞书里了。',
    '记进笔记了：王老师推荐的书是《置身事内》',
    '保存好了。',
    '已保存到飞书笔记。',
  ])('没调用工具就这样回复，算声称办好：%s', (text) => {
    expect(claimsTaskChange(text, 'zh')).toBe(true);
  });

  it.each(['这次存上了，飞书里能看到这条。', '记到飞书了。'])('只查询过（例如看了最近的笔记）之后这样说，也算：%s', (text) => {
    expect(claimsChangeAfterLookup(text, 'zh')).toBe(true);
  });

  it.each([
    '确实没存上，刚才那条没进飞书。',
    '还没记到飞书，要现在记吗？',
    '你要记到飞书里，还是放进日历？',
    '飞书里没有找到这条笔记。',
  ])('否定说法和提问不算：%s', (text) => {
    expect(claimsTaskChange(text, 'zh')).toBe(false);
  });

  it.each(["I've saved it to your Feishu notes.", 'Saved to Feishu.', 'Saved to your notes ✓', 'The note has been saved.'])(
    '英文：%s',
    (text) => {
      expect(claimsTaskChange(text, 'en')).toBe(true);
    },
  );

  it.each(['You have 3 saved notes.', "It wasn't saved — Feishu is unavailable right now."])('英文不算：%s', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(false);
  });

  it('纠正提示告诉模型记笔记要调用插件的能力', () => {
    expect(correctionPrompt('zh')).toContain('记笔记');
    expect(correctionPrompt('zh')).toContain('调用对应插件的能力');
    expect(correctionPrompt('en')).toContain("call that plugin's capability");
  });
});

describe('防编造守卫：笔记说法不误拦说现状的回复', () => {
  it('查询之后说「已经记在日历上了」是现状，不拦', () => {
    expect(claimsChangeAfterLookup('你明天的会已经记在日历上了。', 'zh')).toBe(false);
  });

  it('联网搜索之后的问答「记在官网上了」不拦', () => {
    expect(claimsOtherChange('门票信息都记在官网上了。', 'zh', true)).toBe(false);
  });

  it('联网搜索之后说「记到飞书了」仍然拦', () => {
    expect(claimsOtherChange('记到飞书了：明天的开票时间。', 'zh', true)).toBe(true);
  });
});
