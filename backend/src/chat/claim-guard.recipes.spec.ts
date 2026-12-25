import { describe, expect, it } from 'vitest';
import { claimsChangeAfterLookup, claimsTaskChange, claimsUndoChange, correctionPrompt, lookupCorrectionPrompt } from './claim-guard';

// 自建插件"让模型写"和"看最近"交给秘书的说明里给的说法：写完只回一句话，不能被当成没办事却说办好了，不然会多调一次模型
describe('防编造守卫：插件写好文字之后的一句话', () => {
  it.each(['Here it is.', 'Here it is!', "Here's your report.", "Here's your chart."])('英文 %s 不算声称办好', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(false);
    expect(claimsChangeAfterLookup(text, 'en')).toBe(false);
  });

  it.each(['写好了', '写好了，在下面。', '画好了，图在下面。', '已经连着打了 23 天，图在下面。'])('中文 %s 不算声称办好', (text) => {
    expect(claimsTaskChange(text, 'zh')).toBe(false);
    expect(claimsChangeAfterLookup(text, 'zh')).toBe(false);
  });
});

// 只动了插件里的内容时，提示词要秘书如实说撤不了、不去调用 undo_last_change。
// 这样说要是被当成编造，纠正提示会催它去调用撤销，撤掉的是更早一次对任务的修改
describe('防编造守卫：如实说插件里的内容撤不了', () => {
  it.each([
    '插件里的内容没法撤销了，打开"喝水记录"点那一条就能删。', '插件里记的不能撤销了，要删的话打开插件点一下。',
    '这一条记在插件里，撤不了。打开插件点那一条就能删。', '插件里的内容撤不了，打开"喝水记录"，点一下那条就能删了。', '插件里的内容撤不了，点那一条就可以删除了。',
  ])('不算声称撤销过：%s', (text) => {
    expect(claimsUndoChange(text, 'zh')).toBe(false);
    expect(claimsTaskChange(text, 'zh')).toBe(false);
  });

  it('英文同样不算', () => {
    const text = "What's in a plugin can't be undone, but you can open it and tap the record to delete it.";
    expect(claimsUndoChange(text, 'en')).toBe(false);
    expect(claimsTaskChange(text, 'en')).toBe(false);
  });

  it.each(['撤销好了', '已经撤销了刚才的修改', '不能撤销了', '插件里的内容没法撤销了，任务已经撤销好了', '插件里那条已经撤销了；任务没法撤销了'])('没调用工具就这样说，还是算：%s', (text) => {
    expect(claimsUndoChange(text, 'zh')).toBe(true);
  });

  // 说法多，总有没认出来、被当成编造的。那时纠正提示也不能催它去撤销
  it.each([['zh', '没有动任务时不要调用它'], ['en', "no task changed, don't call it"]] as const)('纠正提示写明只动了插件里的内容时不要去撤销（%s）', (language, words) => {
    expect(correctionPrompt(language)).toContain(words);
    expect(lookupCorrectionPrompt(language)).toContain(words);
  });
});
