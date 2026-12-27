import { describe, expect, it } from 'vitest';
import { sampleValues, samplesBefore } from './recipe-sample';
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

  it.each([
    // 半、几点几、口语里省掉的单位
    ['睡了七个半小时', '小时', 7.5], ['睡了半个小时', '小时', 0.5], ['喝了两杯半', '杯', 2.5],
    ['跑了三点五公里', '公里', 3.5], ['体重六十二点五公斤', '公斤', 62.5], ['午饭十二块五', '元', 12.5],
    ['花了一百二', '元', 120], ['花了一百零五', '元', 105],
    ['午饭 35 块 5', '元', 35.5], ['午饭35块一份', '元', 35], ['花了35块3个人吃', '元', 35], ['体温三十七点二', '度', 37.2],
    // 大一点的数
    ['走了一万步', '步', 10000], ['走了1万步', '步', 10000], ['走了一万两千步', '步', 12000], ['走了 10,000 步', '步', 10000], ['走了 8,500 步', '步', 8500],
    // "三次"前面正好是"周"；几点、第几次不算
    ['每周三次健身', '次', 3], ['这周三杯咖啡', '杯', 3], ['周三，喝了两杯', '杯', 2], ['下午三点五杯', '杯', 5], ['三点五十分喝了两杯', '杯', 2],
    ['第三次打卡，跑了 5 公里', '公里', 5],
    // 词里的数字；别的东西的数量
    ['吃了零食和三明治', '元', 1], ['一口气跑了 5', '公里', 5], ['两杯咖啡 35 块', '元', 35], ['两杯咖啡，35', '元', 35],
    ['walked two hundred steps', 'steps', 200], ['did twenty-five', 'pushups', 25], ['slept seven and a half hours', 'hours', 7.5],
    ['had one cup', 'cups', 1], ['at 8 pm had 2 cups', 'cups', 2], ['Dec 25: ran 5 km', 'km', 5], ['had decaf 2 cups', 'cups', 2], ['maybe 3 cups', 'cups', 3], ['half an hour', 'hours', 0.5],
  ])('%s（%s）→ %s', (say, unit, n) => {
    expect(sampleValues([{ ...cups, unit }], say, '示例')).toEqual({ f1: n });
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
    const two = [field('f1', 'number'), field('f2', 'number')];
    expect(sampleValues(two, '早上 120，晚上 80', '示例')).toEqual({ f1: 120, f2: 80 });
    expect(sampleValues(two, '早上一次，晚上两次', '示例')).toEqual({ f1: 1, f2: 2 });
  });

  it('选项：话里提到哪个就用哪个，没提到用第一个', () => {
    const where = [field('f1', 'choice', { options: ['吃饭', '交通', '购物'] })];
    expect(sampleValues(where, '记一下花在哪：交通', '示例')).toEqual({ f1: '交通' });
    expect(sampleValues(where, '午饭花了 35 块', '示例')).toEqual({ f1: '吃饭' });
    expect(sampleValues([field('f1', 'choice', { options: ['Food', 'Travel'] })], 'travel cost 5', 'Sample')).toEqual({ f1: 'Travel' });
  });

  it('文字：冒号后面的内容；没有冒号时，还有别的项就空着，只有文字才用"示例"', () => {
    expect(sampleValues([field('f1', 'text')], '先记下来：周五前交报销单', '示例')).toEqual({ f1: '周五前交报销单' });
    expect(sampleValues([field('f1', 'text')], 'Save this: expenses by Friday', 'Sample')).toEqual({ f1: 'expenses by Friday' });
    expect(sampleValues([field('f1', 'text')], '记一下读书', '示例')).toEqual({ f1: '示例' });
    expect(sampleValues([field('f1', 'boolean'), field('f2', 'text')], '今天的打卡完成了', '示例')).toEqual({ f1: true });
    expect(sampleValues([field('f1', 'boolean'), field('f2', 'text')], '打卡：跑了步', '示例')).toEqual({ f1: true, f2: '跑了步' });
  });

  it('Scenario 一句话分给三项：都是文字、分号分成同样多段时，按顺序一段给一项', () => {
    const three = ['f1', 'f2', 'f3'].map(key => field(key, 'text'));
    const split = { f1: '登录页上线了', f2: '测试环境老是挂', f3: '明天先写周报' };
    expect(sampleValues(three, '登录页上线了；测试环境老是挂；明天先写周报', '示例')).toEqual(split);
    expect(sampleValues(three, '下班三问：登录页上线了；测试环境老是挂； 明天先写周报；', '示例')).toEqual(split);
    expect(sampleValues(three, 'Shipped it; CI broke; report', 'Sample')).toEqual({ f1: 'Shipped it', f2: 'CI broke', f3: 'report' });
  });

  it('段数对不上、不全是文字、只有一项时，还和以前一样', () => {
    const [a, b, c] = ['f1', 'f2', 'f3'].map(key => field(key, 'text'));
    expect(sampleValues([a, b, c], '登录页上线了；测试环境老是挂', '示例')).toEqual({ f1: '示例' });
    expect(sampleValues([cups, field('f2', 'text')], '喝了两杯；加了柠檬', '示例')).toEqual({ f1: 2 });
    expect(sampleValues([a], '先记下来：交报销单；买牛奶', '示例')).toEqual({ f1: '交报销单；买牛奶' });
  });

  it('冒号后面带着数字也是内容，只有一个数或一个选项时才不算；8:30 里的冒号不算', () => {
    const money = [field('f1', 'number', { unit: '元' }), field('f2', 'choice', { options: ['吃饭', '交通'] }), field('f3', 'text')];
    expect(sampleValues(money, '午饭花了35块，备注：和同事一起吃的', '示例')).toEqual({ f1: 35, f2: '吃饭', f3: '和同事一起吃的' });
    expect(sampleValues(money, '花了35：星巴克两杯拿铁', '示例')).toEqual({ f1: 35, f2: '吃饭', f3: '星巴克两杯拿铁' });
    expect(sampleValues(money, '8:30 花了：35 块钱', '示例')).toEqual({ f1: 35, f2: '吃饭' });
    expect(sampleValues(money, '记一下花在哪：交通', '示例')).toEqual({ f1: 1, f2: '交通' });
    expect(sampleValues([field('f1', 'choice', { options: ['Food'] }), field('f2', 'text')], 'Spent on: food', 'Sample')).toEqual({ f1: 'Food' });
    const note = [field('f1', 'text')];
    expect(sampleValues(note, '记一下房间302：灯坏了', '示例')).toEqual({ f1: '灯坏了' });
    expect(sampleValues(note, '先记下来：8:30 开会', '示例')).toEqual({ f1: '8:30 开会' });
    expect(sampleValues(note, '8:30 开会', '示例')).toEqual({ f1: '示例' });
  });
});

describe('前两周的示例：看得出图的样子', () => {
  const valuesOf = (field: Partial<RecipeField>, value: unknown) =>
    samplesBefore([{ key: 'f1', label: '项', type: 'number', ...field } as RecipeField], { f1: value }).map(day => day?.f1);

  it('从昨天往前 13 天，空两天；要加起来的是那句话里的数的二到四倍', () => {
    expect(valuesOf({}, 2)).toEqual([6, 4, 8, 4, undefined, 6, 6, 4, 8, undefined, 6, 6, 4]);
    expect(valuesOf({}, 0.1)[2]).toBe(0.4);
  });

  it('那句话里是 0（今天抽了 0 支）：前几天按 1 推，图不是平的', () => {
    expect(valuesOf({}, 0).slice(0, 4)).toEqual([3, 2, 4, 2]);
  });

  it('只看最近一次的按那句话里最后一位慢慢变，最多差 3 个：62.5 差零点几，130 不会冒出小数', () => {
    expect(valuesOf({ agg: 'latest' }, 62.5)).toEqual([62.5, 62.6, 62.6, 62.5, undefined, 62.7, 62.6, 62.7, 62.8, undefined, 62.7, 62.8, 62.8]);
    expect(Math.max(...valuesOf({ agg: 'latest' }, 62.5).filter((v): v is number => v !== undefined))).toBeLessThan(62.5 * 1.01);
    expect(valuesOf({ agg: 'latest' }, 130)).toEqual([130, 131, 131, 130, undefined, 132, 131, 132, 133, undefined, 132, 133, 133]);
  });

  it('是/否、文字、选项照那句话里的；那句话里没有的不写', () => {
    expect(valuesOf({ type: 'boolean' }, true).filter(v => v === true)).toHaveLength(11);
    expect(valuesOf({ type: 'text' }, '午饭')[0]).toBe('午饭');
    expect(samplesBefore([{ key: 'f1', label: '备注', type: 'text' }], {})[0]).toEqual({});
  });
});
