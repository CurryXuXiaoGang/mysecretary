import { describe, it, expect } from 'vitest';
import { claimsChangeAfterLookup, claimsTaskChange } from './claim-guard';
import { buildEnSystemPrompt } from './prompts/system-prompt.en';

describe('防编造守卫：英文简短的“已办好”和“我这就去办”', () => {
  it.each([
    'Deleted.',
    'Deleted ✓',
    'Done!',
    'Done ✓',
    'Done — Gym is removed.',
    'Removed the Gym task.',
    'Gone!',
    'Cleared.',
    'Task deleted.',
    'Got it, removed.',
    'All cleared out ✓',
    'Your Gym task is gone.',
    'Gym task removed ✓',
  ])('没调用工具就这样回复，算声称办好：%s', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(true);
  });

  it.each(['Undone.', 'Undone ✓', 'Undo complete.', 'That is undone.', 'Changes reverted.', 'Rolled back.'])(
    '撤销的简短说法：%s',
    (text) => {
      expect(claimsTaskChange(text, 'en')).toBe(true);
    },
  );

  it.each(['Okay, deleting it now.', "Sure, I'll delete it.", "I'll undo that for you.", "Let me check tomorrow's schedule first."])(
    '说了要办却没调用工具，也要纠正：%s',
    (text) => {
      expect(claimsTaskChange(text, 'en')).toBe(true);
    },
  );

  it.each([
    'You have 3 tasks scheduled today',
    'You have no tasks tomorrow.',
    'Your next meeting is at 3pm.',
    'Nothing is scheduled for tomorrow.',
    'Which one — Gym at 7pm or Gym at 9am?',
    'Want me to delete it?',
    'Which task should I remove?',
    "I can't delete tasks that are already completed.",
    'Let me know if you want to change it.',
    'Scheduled for 3pm tomorrow, you also have a dentist visit.',
    'Cancelled tasks are hidden from the calendar.',
    "I'll delete it if you confirm.",
    "I'll add it as soon as you tell me the time.",
  ])('正常的查询、追问、说明不算：%s', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(false);
  });

  it('联网搜索之后只认第一人称和清单行，简短说法不算（网页摘要里常见）', () => {
    expect(claimsTaskChange('Done ✓', 'en', true)).toBe(false);
    expect(claimsTaskChange('Removed the old policy last year.', 'en', true)).toBe(false);
    expect(claimsTaskChange("I've deleted the Gym task.", 'en', true)).toBe(true);
  });

  it('中文的判断不受影响', () => {
    expect(claimsTaskChange('删了', 'zh')).toBe(true);
    expect(claimsTaskChange('明天下午有两个会', 'zh')).toBe(false);
  });
});

describe('英文提示词：简短的“Done”也算说办好了', () => {
  const ctx = { date: 'Sunday, December 20, 2026', time: '12:00', sleepStart: '23:00', sleepEnd: '07:00', workStart: '09:00', workEnd: '18:00', habit: null };

  it('规则里写明：哪怕一个词的回复（Done、Deleted ✓、Undone）也必须先调用工具', () => {
    const prompt = buildEnSystemPrompt(ctx);
    expect(prompt).toMatch(/even a one-word reply/i);
    expect(prompt).toMatch(/"Done", "Deleted ✓" or "Undone"/);
  });
});

describe('claimsChangeAfterLookup：只查询过、没有改动任务时，只认明确的“我办好了”', () => {
  it.each([
    'Deleted ✓',
    'Done!',
    'Undone.',
    'Removed the Gym task.',
    "I've deleted it for you",
    'I removed it.',
    "You're all set",
    'Gym task removed ✓',
  ])('英文命中：%s', (text) => {
    expect(claimsChangeAfterLookup(text, 'en')).toBe(true);
  });

  it.each([
    'You have 2 tasks tomorrow:\n· Gym · 19:00-20:00\n· Meeting · 15:00-16:00',
    'You have 3 tasks scheduled today',
    "I couldn't find a Gym task tomorrow, so there's nothing to delete.",
    'Which one: Gym at 7pm or Gym at 9am?',
    "There's nothing to undo.",
    'The Gym task was already removed earlier.',
    'Your Gym task has been deleted already.',
    "I'll delete it once you confirm.",
    "Sure, I'll delete it.",
    "Let me check tomorrow's schedule first.",
    '',
  ])('英文不命中（查询结果、追问、说明、还没动手的话）：%s', (text) => {
    expect(claimsChangeAfterLookup(text, 'en')).toBe(false);
  });

  it('联网搜索之后只认第一人称：网页摘要里的简短说法不算', () => {
    expect(claimsChangeAfterLookup('Removed the old policy last year.', 'en', true)).toBe(false);
    expect(claimsChangeAfterLookup('Done ✓', 'en', true)).toBe(false);
    expect(claimsChangeAfterLookup("I've deleted it for you", 'en', true)).toBe(true);
  });

  it.each(['已经帮你删了', '已经为你安排好', '删好了', '好的，删除了'])('中文命中：%s', (text) => {
    expect(claimsChangeAfterLookup(text, 'zh')).toBe(true);
  });

  it.each([
    '明天有两件事：\n· 开会 · 15:00-16:00',
    '明天没有健身这个任务，没有可删的',
    '下午的会已经安排好了',
    '排好了',
    '',
  ])('中文不命中：%s', (text) => {
    expect(claimsChangeAfterLookup(text, 'zh')).toBe(false);
  });
});
