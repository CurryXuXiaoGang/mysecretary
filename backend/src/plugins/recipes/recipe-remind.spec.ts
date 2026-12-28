import { describe, it, expect } from 'vitest';
import { lastAsked, remindLine, scheduleText } from './recipe-remind';

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
const WORKDAYS = [1, 2, 3, 4, 5];
const remind = (times: string[], days: number[], text = '今天体重多少？') => ({ times, days, text });
const CN = 'Asia/Shanghai';

describe('scheduleText：哪几天几点', () => {
  it.each<[string, string[], number[], string, string]>([
    ['每天', ['21:00'], EVERY_DAY, '每天 21:00', 'every day at 21:00'],
    ['工作日，两个时间', ['10:00', '15:00'], WORKDAYS, '工作日 10:00、15:00', 'on weekdays at 10:00 and 15:00'],
    ['周末', ['09:00'], [6, 7], '周末 09:00', 'on weekends at 09:00'],
    ['挑几天，三个时间', ['08:00', '12:00', '20:30'], [1, 3, 7], '周一、周三、周日 08:00、12:00、20:30', 'on Mon, Wed and Sun at 08:00, 12:00 and 20:30'],
    ['只有一天', ['17:00'], [5], '周五 17:00', 'on Fri at 17:00'],
  ])('%s', (_, times, days, zh, en) => {
    expect(scheduleText(remind(times, days), 'zh')).toBe(zh);
    expect(scheduleText(remind(times, days), 'en')).toBe(en);
  });
});

describe('remindLine：详情页和插件页上的一行', () => {
  it('中英文', () => {
    expect(remindLine(remind(['21:00'], EVERY_DAY), 'zh')).toBe('每天 21:00 手机提醒你："今天体重多少？"');
    expect(remindLine(remind(['21:00'], EVERY_DAY, 'How much do you weigh today?'), 'en')).toBe('Your phone reminds you every day at 21:00: "How much do you weigh today?"');
  });

  it('几行的话连成一行，空行不算', () => {
    const text = '今天最满意的一件事？\n\n卡在哪了？\n明天先做什么？';
    expect(remindLine(remind(['17:30'], WORKDAYS, text), 'zh')).toBe('工作日 17:30 手机提醒你："今天最满意的一件事？ 卡在哪了？ 明天先做什么？"');
  });
});

describe('lastAsked：最近一次该响是哪天几点', () => {
  // 2026-12-27 是星期日；下面的时刻都按上海时间写，换成 UTC 减 8 小时
  const at = (local: string) => new Date(`${local}:00+08:00`);

  it('刚响过：就是今天', () => {
    expect(lastAsked(remind(['21:00'], EVERY_DAY), at('2026-12-27T21:03'), CN)).toEqual({ day: '2026-12-27', time: '21:00' });
  });

  it('今天的还没到：是昨天那次', () => {
    expect(lastAsked(remind(['21:00'], EVERY_DAY), at('2026-12-27T20:00'), CN)).toEqual({ day: '2026-12-26', time: '21:00' });
  });

  it('23:30 问的，第二天 0:10 才答：是前一天', () => {
    expect(lastAsked(remind(['23:30'], EVERY_DAY), at('2026-12-28T00:10'), CN)).toEqual({ day: '2026-12-27', time: '23:30' });
  });

  it('只在周五响，周一才答：是上周五', () => {
    expect(lastAsked(remind(['17:00'], [5]), at('2026-12-28T09:00'), CN)).toEqual({ day: '2026-12-25', time: '17:00' });
  });

  it('一天响几次：是刚过去的那次', () => {
    expect(lastAsked(remind(['10:00', '15:00'], EVERY_DAY), at('2026-12-27T14:59'), CN).time).toBe('15:00'); // 差 1 分钟，算手机快了
    expect(lastAsked(remind(['10:00', '15:00'], EVERY_DAY), at('2026-12-27T14:00'), CN).time).toBe('10:00');
  });

  it('手机的钟比服务器快：差 5 分钟以内算今天这次，再多就不算', () => {
    expect(lastAsked(remind(['21:00'], EVERY_DAY), at('2026-12-27T20:55'), CN).day).toBe('2026-12-27');
    expect(lastAsked(remind(['21:00'], EVERY_DAY), at('2026-12-27T20:54'), CN).day).toBe('2026-12-26');
  });

  it('零点响的，手机快一点也算到新的一天', () => {
    expect(lastAsked(remind(['00:00'], EVERY_DAY), at('2026-12-27T23:58'), CN)).toEqual({ day: '2026-12-28', time: '00:00' });
  });

  it('只在星期天响、今天的还没到：是上个星期天', () => {
    expect(lastAsked(remind(['21:00'], [7]), at('2026-12-27T20:00'), CN)).toEqual({ day: '2026-12-20', time: '21:00' });
  });

  it('没选哪几天的：报错，不会一直找下去', () => {
    expect(() => lastAsked(remind(['21:00'], []), at('2026-12-27T20:00'), CN)).toThrow();
  });

  it('跨年、按用户自己的时区', () => {
    expect(lastAsked(remind(['23:00'], EVERY_DAY), at('2027-01-01T08:00'), CN)).toEqual({ day: '2026-12-31', time: '23:00' });
    // 同一个时刻，纽约还是 12 月 31 日 19:00
    expect(lastAsked(remind(['18:00'], EVERY_DAY), at('2027-01-01T08:00'), 'America/New_York')).toEqual({ day: '2026-12-31', time: '18:00' });
  });
});
