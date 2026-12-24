import { describe, expect, it } from 'vitest';
import { claimsChangeAfterLookup, claimsTaskChange } from './claim-guard';

// 自建插件"让模型写"交给秘书的说明里给的说法：写完只回一句话，不能被当成没办事却说办好了，不然会多调一次模型
describe('防编造守卫：插件写好文字之后的一句话', () => {
  it.each(['Here it is.', 'Here it is!', "Here's your report."])('英文 %s 不算声称办好', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(false);
    expect(claimsChangeAfterLookup(text, 'en')).toBe(false);
  });

  it.each(['写好了', '写好了，在下面。'])('中文 %s 不算声称办好', (text) => {
    expect(claimsTaskChange(text, 'zh')).toBe(false);
    expect(claimsChangeAfterLookup(text, 'zh')).toBe(false);
  });
});
