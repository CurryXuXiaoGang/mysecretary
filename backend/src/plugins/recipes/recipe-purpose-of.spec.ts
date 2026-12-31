import { describe, it, expect } from 'vitest';
import { PUSHUPS } from '../testing/pushups';
import type { RecipePackage } from './recipe-package';
import { purposeOf, recipePurposes } from './recipe-purposes';

type Purpose = ReturnType<typeof recipePurposes>[number]['id'];
const draftOf = (purpose: Purpose, id: string) =>
  structuredClone(recipePurposes('zh').find((p) => p.id === purpose)!.examples.find((e) => e.id === id)!.draft) as unknown as RecipePackage;
const but = (pkg: RecipePackage, change: (p: RecipePackage) => void) => {
  change(pkg);
  return pkg;
};
const REMIND = { times: ['09:00'], days: [1], text: '到点了' };
const withPlan = (pkg: RecipePackage): RecipePackage => ({ ...pkg, plan: PUSHUPS.plan });

// 和 App 的 purposeOf（builder_flow.dart）用同一组情况，两边认出来的要一样
describe('按结构认出是哪类用途', () => {
  it.each(['zh', 'en'] as const)('每个例子都能认回自己的用途（%s）', (language) => {
    for (const p of recipePurposes(language)) {
      for (const e of p.examples) {
        const draft = e.draft as unknown as RecipePackage;
        // 按周练习的例子只有一句想练什么，有了计划才认得出
        expect(purposeOf(p.id === 'practice' ? withPlan(draft) : draft), e.id).toBe(p.id);
      }
    }
  });

  it('用这几步能改出来的样子也认得', () => {
    expect(purposeOf(but(draftOf('log', 'water'), (p) => { delete p.daily; }))).toBe('log');
    expect(purposeOf(but(draftOf('log', 'weight'), (p) => { p.remind = REMIND; }))).toBe('log');
    expect(purposeOf(but(draftOf('daily', 'line'), (p) => { p.daily = { source: 'model', prompt: '写一句' }; delete p.page; }))).toBe('daily');
  });

  it.each<[string, RecipePackage]>([
    ['记东西又每天有 AI 写的卡片', but(draftOf('log', 'water'), (p) => { p.daily = { source: 'model', prompt: 'x' }; })],
    ['记东西但点开是一段说明', but(draftOf('log', 'water'), (p) => { p.page = { show: 'text', text: 'x' }; })],
    ['记东西但只会记', but(draftOf('log', 'water'), (p) => { p.abilities.pop(); })],
    ['帮我写东西又带上记过的', but(draftOf('write', 'report'), (p) => { p.record = { fields: [{ key: 'f1', label: 'x', type: 'text' }] }; })],
    ['帮我写东西有两种写法', but(draftOf('write', 'report'), (p) => { p.abilities.push(p.abilities[0]); })],
    ['每天给我一条但点开什么都没有', but(draftOf('daily', 'line'), (p) => { delete p.page; })],
    ['收集箱记的是数字', but(draftOf('inbox', 'inbox'), (p) => { p.record!.fields[0].type = 'number'; })],
    ['收集箱每天有卡片', but(draftOf('inbox', 'inbox'), (p) => { p.daily = { source: 'records_summary' }; })],
    ['收集箱整理时不带存着的', but(draftOf('inbox', 'inbox'), (p) => { p.abilities[1].recentDays = 0; })],
    ['周报加了提醒', but(draftOf('write', 'report'), (p) => { p.remind = REMIND; })],
    ['收集箱加了提醒', but(draftOf('inbox', 'inbox'), (p) => { p.remind = REMIND; })],
    ['到点叫我又有每天的卡片', but(draftOf('remind', 'walk'), (p) => { p.daily = { source: 'model', prompt: 'x' }; })],
    ['到点叫我把提醒关了', but(draftOf('remind', 'walk'), (p) => { delete p.remind; })],
  ])('混着搭的认不出：%s', (_what, pkg) => {
    expect(purposeOf(pkg)).toBeNull();
  });

  it.each<[string, RecipePackage]>([
    ['还记东西', { ...PUSHUPS, record: { fields: [{ key: 'f1', label: '个数', type: 'number' }] } }],
    ['还会写东西', { ...PUSHUPS, abilities: draftOf('write', 'report').abilities }],
    ['每天还有一张卡片', { ...PUSHUPS, daily: { source: 'model', prompt: 'x' } }],
    ['点开还有一段说明', { ...PUSHUPS, page: { show: 'text', text: 'x' } }],
    ['还到点提醒', { ...PUSHUPS, remind: REMIND }],
    ['喝水记录加了一份计划', withPlan(draftOf('log', 'water'))],
    ['每天给我一条加了一份计划', withPlan(draftOf('daily', 'line'))],
    ['周报加了一份计划', withPlan(draftOf('write', 'report'))],
    ['收集箱加了一份计划', withPlan(draftOf('inbox', 'inbox'))],
    ['到点叫我加了一份计划', withPlan(draftOf('remind', 'walk'))],
  ])('只有计划的才是按周练习，有计划又有别的认不出：%s', (_what, pkg) => {
    expect(purposeOf(pkg)).toBeNull();
  });
});
