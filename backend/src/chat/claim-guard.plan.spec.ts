import { describe, expect, it } from 'vitest';
import type { Language } from '../i18n/language';
import { t } from '../i18n/messages';
import { claimsChangeAfterLookup, claimsNoted, claimsScheduled, claimsTaskChange, planCorrectionHint, userAsks, withoutScheduledAck } from './claim-guard';

// 给看怎么排时系统写好的那几句（plan-summary.ts 的 planSay），秘书照着说，哪一种判断都不能拦
const SAY: Array<[Language, string]> = (['zh', 'en'] as const).flatMap((language) => {
  const when = language === 'zh' ? '周一、周三、周五 19:30' : 'on Mon, Wed and Fri at 19:30';
  return [
    t('plan.say.start', { stage: '打基础', what: '跪姿俯卧撑', when, minutes: 20, count: 13 }, language),
    t('plan.say.change', { when, next: t('plan.today', {}, language) }, language),
    t('plan.say.again', { n: 1, stage: '打基础', when, next: t('plan.today', {}, language) }, language),
  ].map((text): [Language, string] => [language, text]);
});

describe('防编造守卫：给看过怎么排、还没排进日程时说「排好了」', () => {
  it.each([
    '排好了，第一次今晚 19:30', '好的，都排好啦', '安排好了', '帮你排进日程了，第一次是今晚', '俯卧撑已经排进日程，周一三五 19:30', '这就排好了', '那就安排好了，第一次今晚 19:30', '排好了，这样可以吗？',
    '已排好，第一次今晚 19:30', '已经排好，周一三五', '已安排好', '都已经安排好', '已经帮你排好', '给你安排上了', '安排上啦！', '排上了，周一三五',
    '已经改成早上七点了', '已改成周二、周四 07:00 了', '帮你改到早上七点了', '好的，改成早上七点了', '时间改成早上七点了', '已经换成周二周四了',
  ])('中文算：%s', (text) => {
    expect(claimsScheduled(text, 'zh')).toBe(true);
  });

  it.each([
    '还没排好', '还没安排好', '你说行我再排进日程', '你说一声行，我就排好了', '你同意了，我就帮你排好了', '你说行我就安排好了', '等排好了再告诉你', '要排进日程吗？', '那天排不下，这次不排', '接下来排好 8 次，下一次是今天',
    '已经排好的那天不动', '已经安排好的事都避开了', '已经排好了的几次不变', '已经排进日程的那几次不动', '还没改成早上七点', '那就改成早上七点了，这样可以吗？', '1月6日有聚餐，改到 20:30 了', '你把聚餐改到周四了，那天不用挪',
  ])('中文不算（还没排、等用户说行、后面跟「的」、说的是给他看的这份或者别的事）：%s', (text) => {
    expect(claimsScheduled(text, 'zh')).toBe(false);
  });

  it.each([
    "It's scheduled.", "It's all scheduled!", 'Your push-ups are scheduled.', "It's scheduled for you.", 'Push-ups are scheduled, starting tonight.', 'Everything is now scheduled on your calendar.',
    'Your plan has been scheduled.', "They're scheduled. Does this work?", "It's rescheduled.", "It's changed. The next one is Jan 11 at 07:00.",
    "It's scheduled for tonight at 19:30.", 'Your first one is scheduled for tonight at 19:30.', 'Practice is scheduled on Mon, Wed and Fri at 19:30.', 'Scheduled for tonight at 19:30!', 'Okay, scheduled for Mon, Wed and Fri.',
    "It's changed to 07:00 now.", "I've changed it to 07:00.", 'I changed the time to 07:00.', 'Changed to 07:00.',
    "Let me know if you want changes, it's scheduled.",
  ])('英文算，后面跟着时间的也算：%s', (text) => {
    expect(claimsScheduled(text, 'en')).toBe(true);
  });

  it.each([
    '13 sessions scheduled in the first 30 days. Does this work?', 'Scheduled 3 times a week. Does this work?',
    'Nothing is scheduled yet.', "It isn't scheduled yet.", "It hasn't been scheduled yet.", "Say yes and it'll be scheduled.", "I'll get it scheduled once you agree.", "Once it's scheduled, more is added every night.", 'It will be scheduled when you agree.',
    "Say yes and it's scheduled.", "Give me a time and it's scheduled!", "Just say the word, and it's scheduled for tonight.", "Let me know and it's scheduled.", "Once you agree, it's scheduled.",
    "Here's how it would be scheduled: Mon, Wed and Fri at 19:30.", 'I worked around what you already have scheduled.', 'Jan 6 moves to 20:30 because something is already scheduled then.', 'You have dinner scheduled that evening, so it moves to 20:30.',
    'Should I get it scheduled?', "I haven't changed anything yet.", "Nothing's changed yet.",
  ])('英文不算（还没排、说了行才排、说的是给他看的这份或者别的安排）：%s', (text) => {
    expect(claimsScheduled(text, 'en')).toBe(false);
  });

  it.each(SAY)('给看的那句话不拦（%s）：%s', (language, text) => {
    expect(claimsScheduled(text, language)).toBe(false);
    expect(claimsTaskChange(text, language)).toBe(false);
    expect(claimsChangeAfterLookup(text, language)).toBe(false);
  });

  // 一条回复已经有 3 张卡片时，卡片上的字由秘书写进回复
  it.each([
    ['zh', t('plan.card.fewer', { times: 3, count: 2 }, 'zh')], ['en', t('plan.card.fewer', { times: 3, count: 2 }, 'en')], ['en', t('plan.card.fewerLater', { week: 5, times: '4–5', count: 3 }, 'en')],
    ['en', t('plan.card.moved', { date: 'Jan 6', time: '20:30' }, 'en')], ['zh', t('plan.card.countChange', { count: 8, next: '今天' }, 'zh')],
  ] as const)('卡片上的字不拦（%s）：%s', (language, text) => {
    expect(claimsScheduled(text, language)).toBe(false);
  });
});

describe('防编造守卫：什么工具都没调就说 "It\'s scheduled."', () => {
  it.each([
    "It's scheduled.", "It's all scheduled.", "Okay, that's scheduled.", 'Everything is scheduled now.', "It's been scheduled!",
    "Let me know if you want changes, it's scheduled.", "Tell me if you want to change the days and time, it's scheduled.",
  ])('算声称办好：%s', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(true);
  });

  it.each([
    "It's scheduled for 3pm tomorrow.", 'You have 3 tasks scheduled today', "Once it's scheduled, you'll get a reminder.", "It's not scheduled yet.", "I can move anything that's scheduled.", "Is it scheduled?",
    "Give me a time and it's scheduled!", "Just tell me when, and it's scheduled.", "Let me know and it's scheduled.",
  ])('说现状、还没排的不算：%s', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(false);
  });

  it('联网搜索之后、只查询过之后，这一句是在说现状，不算', () => {
    expect(claimsTaskChange("It's scheduled, but no date has been announced.", 'en', true)).toBe(false);
    expect(claimsChangeAfterLookup("Yes, it's scheduled.", 'en')).toBe(false);
  });
});

describe('早就照看过的排好了、又说一次行：只放过说这件事的那一小句', () => {
  // 和 streamChat 一样，平时认的说法、照计划排的这一轮才认的说法都看
  const claims = (text: string, plans = 1): boolean => {
    const said = withoutScheduledAck(text, plans), language = /[a-z]/i.test(text) ? 'en' : 'zh';
    return claimsTaskChange(said, language) || claimsScheduled(said, language);
  };

  it.each([
    '已经排好了', '已排好，第一次今晚 19:30', '早就帮你排好啦，第一次今晚 19:30', '早已安排好了', '刚才排进日程了', '刚刚排好了', '上次就改好了', '已经改成早上七点了', '已经换成周二周四了', '已经调到早上七点了', '已经建好了 ✅', '之前就调整好了',
    "It's already scheduled.", "It's scheduled already ✓", 'It was scheduled earlier. The first one is tonight at 19:30.', 'I changed it to 07:00 before.', "I've already moved it to 07:00.", "I've already rescheduled it.",
    "I've already updated it.", "I've already created it.", "I've already added it to your calendar.", "You're already all set.",
  ])('说的是实话，不算：%s', (text) => {
    expect(claims(text)).toBe(false);
  });

  it.each([
    '早就排好了。明天的会也改好了', '早就排好了，明天的会已经改到三点了', '早就排好了，会也删掉了', '早就排好了 ✅ 明天的会也改好了', '明天的会已经删掉了', '都排好了', '俯卧撑早就排好了，表达力也排好了',
    "It's already scheduled. I've also changed the meeting to 3pm.", "It's already scheduled, and I've deleted the meeting.", "I've already removed the meeting.", "It's all scheduled.",
  ])('别的事也说成办好了，照样算：%s', (text) => {
    expect(claims(text)).toBe(true);
  });

  it('中英文的逗号、句号、问号、叹号、分号、换行都断开', () => {
    for (const mark of '，,。.？?！!；;\n') expect(claims(`早就排好了${mark}明天的会也改好了`), JSON.stringify(mark)).toBe(true);
  });

  it('对勾都去掉', () => {
    for (const mark of '✓✔☑✅') expect(claims(`已经建好了 ${mark}`), mark).toBe(false);
  });

  it.each(['zh', 'en'] as const)('纠正以后由系统发的那三句，自己不能又被认成办好了（%s）', (language) => {
    const said = [t('plan.say.nothingYet', {}, language), t('plan.say.stillWaiting', {}, language), withoutScheduledAck(t('plan.say.already', {}, language), 1)];
    for (const claimed of [claimsTaskChange, claimsChangeAfterLookup, claimsScheduled]) expect(said.map((text) => claimed(text, language)), claimed.name).toEqual([false, false, false]);
    expect(said.map((text) => claimsNoted(text, '行', language))).toEqual([false, false, false]);
  });

  it('早就排好了几份，就放过几小句', () => {
    const both = '俯卧撑早就排好了，表达力也已经排好了';
    expect([claims(both, 1), claims(both, 2)]).toEqual([true, false]);
  });
});

it.each([
  ['行，第一次是几号？', false], ['好，那周末呢？', false], ['OK, when is the first one?', false], ['Yes, what time is the first one?', false], ['Go ahead and do it', false],
  ['明天的会安排好了吗', true], ['Do I have anything tomorrow?', true],
])('开头就答应的算答应，后面再问一句也不算在问：%s', (message, asks) => {
  expect(userAsks(message)).toBe(asks);
});

it('答应的说法后面跟着标点或空格再问一句，都算答应；「对了，…」「可以吗」不算', () => {
  for (const yes of ['好啊', '好呀', '嗯', '嗯嗯', '可以的', '行啊', '对']) expect([`${yes}，第一次是几号？`, `${yes} 第一次是几号？`].map(userAsks), yes).toEqual([false, false]);
  for (const yes of ['Yeah', 'Yep', 'Sounds good', 'Great', 'OK']) expect([`${yes}, when is the first one?`, `${yes} when is the first one?`].map(userAsks), yes).toEqual([false, false]);
  expect(['对了，明天的会安排好了吗', '可以吗？', '好了吗', 'OK?'].map(userAsks)).toEqual([true, true, true, true]);
});

it('纠正提示：同意了就调用 schedule_plan，还在等就再问一遍、不要说排好了；中英文各一句', () => {
  expect(planCorrectionHint('zh')).toMatch(/同意.*schedule_plan.*再问一遍.*不要说排好了/);
  expect(planCorrectionHint('en')).toMatch(/agreed.*schedule_plan.*ask again.*don't say it's scheduled/);
  expect(planCorrectionHint('en')).not.toMatch(/[一-鿿]/);
});
