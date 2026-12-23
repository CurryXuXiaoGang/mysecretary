import { describe, it, expect } from 'vitest';
import { claimsChangeAfterLookup, claimsOtherChange, resetCorrectionHint } from './claim-guard';

describe('claim-guard：说「已清空」的说法', () => {
  it.each(['已清理', '已经清空了', '清空好了', '数据清掉了', '都重置好了', '已为你清除了所有数据'])('中文命中：%s', (text) => {
    expect(claimsOtherChange(text, 'zh')).toBe(true);
  });

  it.each(['没清空', '还没有清理', '我可以帮你清空，要现在清吗？'])('中文不命中：%s', (text) => {
    expect(claimsOtherChange(text, 'zh')).toBe(false);
  });

  it.each(["I've cleared all the test data.", 'The data has been wiped.', 'Your test data has been reset.'])('英文命中：%s', (text) => {
    expect(claimsOtherChange(text, 'en')).toBe(true);
  });

  it("英文「I haven't cleared anything yet」不命中", () => {
    expect(claimsOtherChange("I haven't cleared anything yet.", 'en')).toBe(false);
  });

  it('只查询过的回合里，「已清理了」同样不可信', () => {
    expect(claimsChangeAfterLookup('已清理了', 'zh')).toBe(true);
  });

  it('纠正提示点名 reset_test_account，中英文各一句', () => {
    expect(resetCorrectionHint('zh')).toContain('reset_test_account');
    expect(resetCorrectionHint('en')).toContain('reset_test_account');
  });
});
