import { describe, it, expect } from 'vitest';
import type { ReviewGoal } from '../tasks/monthly-review';
import { claimsChangeAfterLookup, claimsNoted, claimsOtherChange, mentionsGoalKeyword, recordCorrectionHint, recordedText, withoutHabitAck } from './claim-guard';

// 复盘页上说目标的结果记好了，没改成就不能说。哪一轮要看这几条，由 streamChat 定
describe('claimsNoted：有没有说结果记好了', () => {
  // 「记下了」这一类，用户是在问也一样算
  const ASKS = '跑步那个怎么样了';

  it.each([
    ['zh', '记下了'], ['zh', '记上了'], ['zh', '好的，记下来了'], ['zh', '已记下，这个没做到'], ['zh', '已经帮你记下了'], ['zh', '记下了，还有别的吗？'],
    ['zh', '好，记了'], ['zh', '记录好了'], ['zh', '记下啦～'], ['zh', '跑步记成没做到了'], ['zh', '好的，已改成没做到'], ['zh', '恭喜！读书标成达成了'], ['zh', '好，那就记没做到了'],
    ['zh', '太厉害了，记下这个好消息了'], ['zh', '帮你记到目标里了'], ['zh', '标好了'], ['zh', '搞定，没做到'],
    ['en', 'Noted.'], ['en', 'Got it, noted'], ['en', "I've recorded that"], ['en', 'Marked as missed.'], ['en', "That's noted."], ['en', 'Running marked as missed.'], ['en', "It's recorded."], ['en', 'Sorry to hear that. Set to missed.'],
    ['en', "I've put that down."], ['en', 'Amazing! That goal is now achieved.'], ['en', "Yay! I've ticked it off."],
  ] as const)('认（%s）：%s', (language, text) => {
    expect(claimsNoted(text, ASKS, language)).toBe(true);
  });

  it.each([
    ['zh', '还没记下'], ['zh', '要记下来吗？'], ['zh', '你可以记下来'], ['zh', '记住了'], ['zh', '还没有记下来，是达成了还是没做到？'], ['zh', '你是想问跑步那个记下了吗？'],
    ['zh', '你说一声，我就记下了'], ['zh', '已记录的原因是加班太多'], ['zh', '跑步没做到，读书还没说结果'], ['zh', '忘记了也没事'], ['zh', '早睡这个目标达成了，读书还没说'],
    ['en', 'Not recorded yet.'], ['en', "I haven't noted it yet."], ['en', 'Should I mark it as missed?'], ['en', 'Nothing is marked as achieved yet.'], ['en', 'I noted overtime as the reason last time.'], ['en', 'Recorded results so far: running missed.'],
  ] as const)('不认（%s）：%s', (language, text) => {
    expect(claimsNoted(text, ASKS, language)).toBe(false);
  });

  // 「取消了」「已更新」也可能在说别的任务、外面的消息：用户在问的时候不算，除非开头就答应（见下面），别的时候都算
  it.each([
    ['zh', '读书取消了', '读书不做了', '25 号有什么安排'],
    ['zh', '已取消', '读书不做了', '周五的会还开吗'],
    ['zh', '已更新', '读书没做到', '周会几点'],
    ['zh', '状态改过来了', '读书没做到', '周会改到哪天了'],
    ['zh', '划掉了', '读书放弃了', '看看明天的安排'],
    ['zh', '理解，原因也写上了', '读书没做到，太忙', '周报写了没'],
    ['zh', '读书归到没做到了', '读书没做到', '怎么算没做到'],
    ['zh', '给你去掉了', '读书不做了', '还有别的吗'],
    ['zh', '已处理', '读书算没做到吧', '周报交了没'],
    ['zh', '取消了', '不做了', '周会取消了吗'],
    ['zh', '存钱的目标取消了', '存钱先不搞了', '哪些取消了'],
    ['en', "It's cancelled.", "I'm dropping the reading goal", 'Is the Friday meeting still on?'],
    ['en', "I've updated it.", "I didn't finish the books", 'Did ticket sales move?'],
    ['en', "It's off the list.", 'I gave up on reading', "What's on tomorrow?"],
    ['en', 'Moved it to missed.', "I didn't finish the books", 'How does this work?'],
    ['en', "I've taken it off.", "I'm dropping the reading goal", 'Can I drop a goal?'],
  ] as const)('（%s）「%s」：用户说「%s」时算，问「%s」时不算', (language, text, stated, asked) => {
    expect(claimsNoted(text, stated, language)).toBe(true);
    expect(claimsNoted(text, asked, language)).toBe(false);
  });

  // 秘书问「要取消吗」，用户应一声，不是在问
  it.each([
    ['zh', '嗯，取消吧', '好，取消了'], ['zh', '可以', '好，取消了'], ['zh', '是的', '已更新'], ['zh', '对，就那个', '已更新'],
    ['en', 'yes please', "Okay, it's been changed."], ['en', 'go ahead', "Okay, it's been changed."],
    ['zh', '三体没看完', '收到，状态改过来了'], // 「看完」里的「看」不是在让它查
  ] as const)('用户在应声、在说结果，都算（%s）：「%s」→「%s」', (language, userMessage, text) => {
    expect(claimsNoted(text, userMessage, language)).toBe(true);
  });

  // 用问句让它取消，或者先说原因：话里有问的字眼、有日子，也是在让它办。它开头就答应，说的就是办好了
  it.each([
    ['zh', '能把读书取消掉吗？', '好的，取消了'], ['zh', '读书不做了可以吗', '行，取消了'], ['zh', '把读书记成没做到，行不行？', '可以，已更新'],
    ['zh', '最近没什么时间，读书不读了', '好，读书取消了'], ['zh', '周末要加班，跑步不跑了', '没问题，跑步取消了'],
    ['zh', '能把读书取消掉吗？', '没问题！取消了'], ['en', 'Can you cancel my reading goal?', "Sure! It's cancelled."],
    ['en', 'Can you cancel my reading goal?', "Sure, it's cancelled."], ['en', 'can you drop the reading goal', 'Okay, dropped.'],
  ] as const)('用问句、先说原因让它取消，开头就答应的算（%s）：「%s」→「%s」', (language, userMessage, text) => {
    expect(claimsNoted(text, userMessage, language)).toBe(true);
  });

  it.each([
    ['zh', '25 号有什么安排', '好的，25 号的健身取消了，还有写周报'], ['zh', '周会还开吗', '好，我查了一下。周会取消了'],
    ['en', "What's on the 25th?", 'Sure. The gym on the 25th was cancelled, and the report is at 2pm.'],
  ] as const)('答应以后说的是别的任务，不算（%s）：「%s」→「%s」', (language, userMessage, text) => {
    expect(claimsNoted(text, userMessage, language)).toBe(false);
  });

  // 用户在问，或者说的是某一天的事。最后两句没有问的字眼，靠「25 号」「周三」看出来
  it.each([
    ['zh', '25 号有什么安排', '25 号的健身取消了，还有写周报'],
    ['zh', '上周的任务都做完了吗', '5 件里 4 件已标记完成，另外 1 件取消了'],
    ['en', "What didn't I finish this week?", 'The proposal. The dinner was cancelled.'],
    ['zh', '25 号的安排', '25 号两件：\n• 健身 已取消\n• 写周报 14:00-15:00'],
    ['zh', '会议纪要没写完吧', '还没写完，我看它已经改到周三了'],
  ] as const)('问别的任务，照实说取消了、改了，不算（%s）：「%s」→「%s」', (language, userMessage, text) => {
    expect(claimsNoted(text, userMessage, language)).toBe(false);
  });

  it.each([
    ['zh', '目标定得有点高了，下个月减到每周 1 次就好'], ['zh', '跑步改到周末早上就轻松多了'], ['zh', '改天再跑就好了，身体要紧'], ['zh', '记得早点睡，别太累了'], ['zh', '算了，别想太多'], ['zh', '真替你高兴，忙成这样还没放弃'],
    ['en', "Don't be too hard on yourself."], ['en', "Put your feet up tonight, you've earned it."], ['en', 'Down time matters too.'],
  ] as const)('用户说了没做到，只是安慰、建议，不算（%s）：%s', (language, text) => {
    expect(claimsNoted(text, language === 'en' ? "I didn't finish the books" : '跑步没做到', language)).toBe(false);
  });
});

describe('recordedText：重做以后还没改成，由服务端列出目标现在记着的结果', () => {
  const goal = (title: string, outcome: ReviewGoal['outcome'], note: string | null = null) => ({ title, outcome, note });
  const LIST = [goal('每周跑步 2 次', 'missed', '加班太多'), goal('读完 2 本书', 'unconfirmed'), goal('早睡 20 天', 'achieved'), goal('学游泳', 'ongoing')];
  const LIST_EN = [goal('Run twice a week', 'missed', 'overtime'), goal('Read 2 books', 'unconfirmed'), goal('Sleep early 20 days', 'achieved')];

  it('中文：只列有结果的，有原因才写原因，月份是数字', () => {
    expect(recordedText('2026-12', LIST, 'zh')).toBe('这次没有改动任务。12 月的目标现在记着的结果：「每周跑步 2 次」没做到（加班太多），「早睡 20 天」达成了。要记别的，再跟我说一声。');
    expect(recordedText('2026-03', [goal('减重 3 公斤', 'missed')], 'zh')).toBe('这次没有改动任务。3 月的目标现在记着的结果：「减重 3 公斤」没做到。要记别的，再跟我说一声。');
  });

  it('英文：同样几条，月份写英文名', () => {
    expect(recordedText('2026-12', LIST_EN, 'en')).toBe(
      'No tasks were changed this time. Results on record for December\'s goals: "Run twice a week" missed (overtime), "Sleep early 20 days" achieved. To record anything else, tell me again.',
    );
    expect(recordedText('2026-03', [goal('Lose 3 kg', 'missed')], 'en')).toBe('No tasks were changed this time. Results on record for March\'s goals: "Lose 3 kg" missed. To record anything else, tell me again.');
  });

  it('一个有结果的都没有', () => {
    const none = [goal('读完 2 本书', 'unconfirmed'), goal('学游泳', 'ongoing')];
    expect(recordedText('2026-12', none, 'zh')).toBe('这次没有改动任务，12 月的目标也都还没有结果。要记什么，再跟我说一声。');
    expect(recordedText('2026-12', none, 'en')).toBe("No tasks were changed this time, and none of December's goals has a result yet. Tell me again what to record.");
  });

  it.each([
    [30, '加班'.repeat(15), '加班'.repeat(15)],
    [31, `${'加班'.repeat(15)}多`, `${'加班'.repeat(15)}…`],
  ])('原因 %i 个字：最多写 30 个，多的截掉，加「…」', (_count, note, shown) => {
    expect(recordedText('2026-12', [goal('每周跑步 2 次', 'missed', note)], 'zh')).toContain(`没做到（${shown}）。`);
    expect(recordedText('2026-12', [goal('Run twice a week', 'missed', note)], 'en')).toContain(`missed (${shown}).`);
  });

  it('最多列 5 个：正好 5 个不提别的，6 个写明其余的看复盘页', () => {
    const goals = (n: number) => Array.from({ length: n }, (_, i) => goal(`目标${i + 1}`, 'achieved'));
    const five = '「目标1」达成了，「目标2」达成了，「目标3」达成了，「目标4」达成了，「目标5」达成了';
    expect(recordedText('2026-12', goals(5), 'zh')).toBe(`这次没有改动任务。12 月的目标现在记着的结果：${five}。要记别的，再跟我说一声。`);
    expect(recordedText('2026-12', goals(6), 'zh')).toBe(`这次没有改动任务。12 月的目标现在记着的结果：${five}，其余的看复盘页。要记别的，再跟我说一声。`);
    expect(recordedText('2026-12', goals(5), 'en')).toMatch(/"目标5" achieved\. To record anything else/);
    expect(recordedText('2026-12', goals(6), 'en')).toMatch(/"目标5" achieved; the rest are on the review page\. To record anything else/);
  });
});

describe('mentionsGoalKeyword：用户消息提到目标', () => {
  it.each([
    ['zh', '今年的目标是跑步 100km', true],
    ['zh', '我定了个目标', true],
    ['zh', '目标完成没有', true],
    ['en', 'I want to set a goal', true],
    ['en', 'my reading goal', true],
    ['en', 'Goal: run 100km', true],
  ] as const)('认（%s）：%s → %s', (language, message, expected) => {
    expect(mentionsGoalKeyword(message, language)).toBe(expected);
  });

  // 反例：不应把普通消息误判为提到目标
  it.each([
    ['zh', '明天早上跑步', false],
    ['zh', '帮我排好日程', false],
    ['zh', '今天开会', false],
    ['en', 'schedule a meeting', false],
    ['en', 'run tomorrow morning', false],
    ['en', 'goals are good for you', false], // "goals" (plural) 也不算
  ] as const)('不认（%s）：%s → %s', (language, message, expected) => {
    expect(mentionsGoalKeyword(message, language)).toBe(expected);
  });
});

describe('recordedText：周、季、年周期的名字', () => {
  const goal = (title: string, outcome: ReviewGoal['outcome']) => ({ title, outcome, note: null });

  it('周视图：中文写「第N周」，英文写「Week N」', () => {
    expect(recordedText('2026W52', [goal('每周跑步 2 次', 'missed')], 'zh'))
      .toContain('第52周的目标现在记着的结果');
    expect(recordedText('2026W52', [goal('Run twice a week', 'missed')], 'en'))
      .toContain("Week 52's goals:");
  });

  it('季视图：中文写「第N季度」，英文写「QN YYYY」', () => {
    expect(recordedText('2026-Q4', [goal('季度目标', 'achieved')], 'zh'))
      .toContain('第4季度的目标现在记着的结果');
    expect(recordedText('2026-Q4', [goal('Q4 goal', 'achieved')], 'en'))
      .toContain("Q4 2026's goals:");
  });

  it('年视图：中文写「YYYY年」，英文写「YYYY」', () => {
    expect(recordedText('2026', [goal('年度目标', 'achieved')], 'zh'))
      .toContain('2026年的目标现在记着的结果');
    expect(recordedText('2026', [goal('Year goal', 'achieved')], 'en'))
      .toContain("2026's goals:");
  });

  it('月视图：中文格式和英文格式不变（向后兼容）', () => {
    expect(recordedText('2026-12', [goal('每周跑步 2 次', 'missed')], 'zh'))
      .toContain('12 月的目标');
    expect(recordedText('2026-03', [goal('减重', 'missed')], 'en'))
      .toContain("March's goals:");
  });
});

describe('重做时给模型的提示', () => {
  // 模型照着例句说，得发得出去，不能又被拦一次
  it.each([
    ['zh', '跑步现在是没做到', '跑步没做到那个记下了吗'],
    ['en', 'Running: missed, too much overtime', 'I missed running, did you record it?'],
  ] as const)('里面举的例句不算声称记好了（%s）：%s', (language, example, userMessage) => {
    expect(recordCorrectionHint(language)).toContain(example);
    expect(claimsNoted(example, userMessage, language)).toBe(false);
    expect(claimsOtherChange(example, language)).toBe(false);
    expect(claimsChangeAfterLookup(example, language)).toBe(false);
  });
});

// 记住习惯那一轮只走「只查过」的规则。「记上了」本来就没有一条规则认，不用去掉；去掉反而剩下「已经帮你安排」，原来放行的会被拦下
describe('withoutHabitAck：记住习惯之后说的是习惯，行为照旧', () => {
  it.each(['记好了', '记下了', '记住了', '记上了', '已经帮你记下了', '已经帮你记上了', '已经帮你记上了安排健身的习惯'])('不算办好了：%s', (text) => {
    expect(claimsChangeAfterLookup(withoutHabitAck(text))).toBe(false);
  });

  it.each(['记上了，健身删掉了', '记下了，已经帮你删了', '记好了，周五的会也改好了'])('同一句里说办好了别的，照样认：%s', (text) => {
    expect(claimsChangeAfterLookup(withoutHabitAck(text))).toBe(true);
  });
});
