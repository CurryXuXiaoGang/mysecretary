import { describe, expect, it } from 'vitest';
import { sampleValues } from './recipe-sample';
import type { RecipeField } from './recipe-package';

const cups: RecipeField = { key: 'f1', label: '杯数', type: 'number', unit: '杯' };
const field = (key: string, type: RecipeField['type'], extra: Partial<RecipeField> = {}): RecipeField => ({ key, label: key, type, ...extra });

describe('sampleValues：示例从例句里取', () => {
  it.each([
    ['刚喝了两杯水', 2], ['今天喝了三杯', 3], ['喝了 1.5 杯', 1.5], ['喝了十二杯', 12], ['喝了二十五杯', 25], ['喝了半杯', 0.5],
    ['记一下杯数 10杯', 10], ['8 点喝了 3 杯', 3], ['Just had two cups of water', 2],
    ['十二月二十五号喝了四杯', 4], ['12 月 25 日喝了四杯', 4],
  ])('%s → %s', (say, n) => {
    expect(sampleValues([{ ...cups, unit: say.startsWith('Just') ? 'cups' : '杯' }], say, '示例')).toEqual({ f1: n });
  });

  it('没写单位或单位说法不一样时，取话里的数字；时间、星期、"一下"里的不算', () => {
    const plain = [field('f1', 'number', { unit: '元' })];
    expect(sampleValues(plain, '午饭花了 35 块', '示例')).toEqual({ f1: 35 });
    expect(sampleValues(plain, '周三花了三十五块', '示例')).toEqual({ f1: 35 });
    expect(sampleValues(plain, '记一下，三点半花了八块', '示例')).toEqual({ f1: 8 });
    expect(sampleValues(plain, '花钱了', '示例')).toEqual({ f1: 1 });
  });

  it('词里带的"三""零"不当成数：后面跟着量词的先用；都没跟量词时才用它', () => {
    const plain = [field('f1', 'number')];
    expect(sampleValues(plain, '早饭吃了三明治两个', '示例')).toEqual({ f1: 2 });
    expect(sampleValues(plain, '做了二十俯卧撑', '示例')).toEqual({ f1: 20 });
    expect(sampleValues(plain, '十二月二十五号锻炼了一小时', '示例')).toEqual({ f1: 1 });
  });

  it('有几个数字时，先按单位对上，剩下的按顺序', () => {
    const run = [field('f1', 'number', { unit: '公里' }), field('f2', 'number', { unit: '分钟' })];
    expect(sampleValues(run, '30 分钟跑了 5 公里', '示例')).toEqual({ f1: 5, f2: 30 });
    expect(sampleValues([field('f1', 'number'), field('f2', 'number')], '早上 120，晚上 80', '示例')).toEqual({ f1: 120, f2: 80 });
  });

  it('选项：话里提到哪个就用哪个，没提到用第一个', () => {
    const where = [field('f1', 'choice', { options: ['吃饭', '交通', '购物'] })];
    expect(sampleValues(where, '记一下花在哪：交通', '示例')).toEqual({ f1: '交通' });
    expect(sampleValues(where, '午饭花了 35 块', '示例')).toEqual({ f1: '吃饭' });
  });

  it('文字：冒号后面的内容；没有冒号时，还有别的项就空着，只有文字才用"示例"', () => {
    expect(sampleValues([field('f1', 'text')], '先记下来：周五前交报销单', '示例')).toEqual({ f1: '周五前交报销单' });
    expect(sampleValues([field('f1', 'text')], 'Save this: expenses by Friday', 'Sample')).toEqual({ f1: 'expenses by Friday' });
    expect(sampleValues([field('f1', 'text')], '记一下读书', '示例')).toEqual({ f1: '示例' });
    expect(sampleValues([field('f1', 'boolean'), field('f2', 'text')], '今天的打卡完成了', '示例')).toEqual({ f1: true });
    expect(sampleValues([field('f1', 'boolean'), field('f2', 'text')], '打卡：跑了步', '示例')).toEqual({ f1: true, f2: '跑了步' });
  });
});
