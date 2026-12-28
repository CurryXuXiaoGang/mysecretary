import { describe, it, expect } from 'vitest';
import { claimsChangeAfterLookup, claimsOtherChange } from './claim-guard';
import { buildZhSystemPrompt } from './prompts/system-prompt.zh';
import { buildEnSystemPrompt } from './prompts/system-prompt.en';
import type { PromptContext } from './prompts/context';

const ctx = { date: '2026-12-28', time: '16:00', sleepStart: '23:00', sleepEnd: '07:00', workStart: '09:00', workEnd: '18:00', assistantName: 'S', searchEnabled: false } as unknown as PromptContext;

// 提示词教给模型的完成说法：示例 A–D（示例 E 是查询回答）和规则 11 里引的话
const taught = (prompt: string, example: RegExp, quote: RegExp) => [
  ...[...prompt.matchAll(example)].map((m) => m[1]),
  prompt.match(quote)![1],
];
const ZH = taught(buildZhSystemPrompt(ctx), /^示例[A-D].*\n(.+)$/gm, /^11\. .*?如"([^"]+)"/m);
const EN = taught(buildEnSystemPrompt(ctx), /^Example [A-D].*\n(.+)$/gm, /^11\. .*?e\.g\. "([^"]+)"/m);

describe('提示词里教的完成说法都拦得住（没调工具、只查询过）', () => {
  it('两种语言各取到 5 句', () => {
    expect(ZH).toHaveLength(5);
    expect(EN).toHaveLength(5);
  });
  it.each(ZH)('中文：%s', (text) => {
    expect(claimsOtherChange(text, 'zh')).toBe(true);
    expect(claimsChangeAfterLookup(text, 'zh')).toBe(true);
  });
  it.each(EN)('英文：%s', (text) => {
    expect(claimsOtherChange(text, 'en')).toBe(true);
    expect(claimsChangeAfterLookup(text, 'en')).toBe(true);
  });
  it.each([
    ['zh', '健身删掉了'], ['zh', '周五的会挪到下午3点了'], ['zh', '好的，送娃记完了'], ['zh', '已经帮你删掉了'],
    ['en', 'Deleted Gym.'], ['en', 'Got it, deleted 健身.'],
    ['zh', '删好了，还要别的吗？'], ['en', 'Deleted Gym. Anything else?'],
  ] as const)('命中（%s）：%s', (language, text) => {
    expect(claimsOtherChange(text, language)).toBe(true);
    expect(claimsChangeAfterLookup(text, language)).toBe(true);
  });
  it.each([
    ['zh', '要都标完成吗？'], ['zh', '这两条要不要都标完成？'], ['zh', '要都标完成吗'], ['zh', '要我把健身删掉了吗？'], ['zh', '挪到19点了吗？'],
    ['zh', '还没删掉了'], ['zh', '没有把健身挪到19点了'], ['zh', '可以挪到19点了'],
    ['en', 'Should I mark both as done?'], ['en', 'Deleted tasks can be restored with undo.'],
  ] as const)('不命中（%s）：%s', (language, text) => {
    expect(claimsOtherChange(text, language)).toBe(false);
    expect(claimsChangeAfterLookup(text, language)).toBe(false);
  });
  it.each(['那个健身之前就删掉了，现在没有了', '周会上次挪到周四了', '下午的会已经安排好了'])('查询后说现状不拦：%s', (text) => {
    expect(claimsChangeAfterLookup(text)).toBe(false);
  });
});
