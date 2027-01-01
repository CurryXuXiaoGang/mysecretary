import { describe, it, expect, vi } from 'vitest';
import { streamed } from '../review-advice/testing/model-stub';
import { askModel, parseReply, type ClassifyInput } from './classify-prompt';

const INPUT: ClassifyInput = {
  goals: [{ g: 1, title: '减肥', level: 'year' }, { g: 2, title: '读完一本书', level: 'month' }],
  items: [{ n: 1, title: '跑步', goals: [1] }, { n: 2, title: '读书', goals: [] }],
  subs: { health: ['运动'] },
  majors: ['宠物'],
};

const item = (n: unknown, category: unknown, sub: unknown = null, goals: unknown = []) => ({ n, category, sub, goals });

describe('parseReply', () => {
  const parse = (value: unknown) => parseReply(typeof value === 'string' ? value : JSON.stringify(value), INPUT);

  it('照格式回的：逐项取出来', () => {
    expect(parse([item(1, 'health', '运动', [1]), item(2, 'growth')])).toEqual([
      { n: 1, major: 'health', sub: '运动', goals: [1] },
      { n: 2, major: 'growth', sub: null, goals: [] },
    ]);
  });

  it('代码块包着、前后有多余的话也认得', () => {
    const reply = `好的 [共 2 件]：\n\`\`\`json\n${JSON.stringify([item(1, 'health')])}\n\`\`\`\n以上 [完]`;

    expect(parse(reply)).toEqual([{ n: 1, major: 'health', sub: null, goals: [] }]);
  });

  it('序号越界、重复、不是整数的丢掉；大类不在清单里的整项丢掉', () => {
    expect(parse([item(0, 'health'), item(3, 'health'), item('1', 'health'), item(1, '健康'), item(1, 'work'), item(1, 'chores'), null, 'x'])).toEqual([
      { n: 1, major: 'work', sub: null, goals: [] },
    ]);
  });

  it('用户已有的自定义大类认得，别的新名字、旧的键不认', () => {
    expect(parse([item(1, '宠物'), item(2, '园艺')])).toEqual([{ n: 1, major: '宠物', sub: null, goals: [] }]);
    expect(parse([item(1, 'skill'), item(2, 'life')])).toEqual([]);
  });

  it('目标不在这件事可选里的丢掉', () => {
    expect(parse([item(1, 'health', null, [2, 1, 1, 9, '1']), item(2, 'growth', null, [1]), item(2, 'growth', null, 'x')])).toEqual([
      { n: 1, major: 'health', sub: null, goals: [1] },
      { n: 2, major: 'growth', sub: null, goals: [] },
    ]);
  });

  it('小类压成一行、截到 20 字；空的、不是文字的当没有', () => {
    expect(parse([item(1, 'health', '  力量\n训练\u0000 ')])[0].sub).toBe('力量 训练');
    expect(parse([item(1, 'health', '长'.repeat(25))])[0].sub).toBe('长'.repeat(20));
    expect(parse([item(1, 'health', '   ')])[0].sub).toBeNull();
    expect(parse([item(1, 'health', 5)])[0].sub).toBeNull();
  });

  it('读不出 JSON 数组时一项都没有', () => {
    for (const reply of ['', '我不知道', '{"n":1}', '[{"n":1,', '[]']) expect(parse(reply)).toEqual([]);
  });
});

describe('askModel', () => {
  const says = (text: string, ended: string | null = 'stop') => ({ stream: vi.fn(async () => streamed(text, 120, ended)) });

  it('只发系统提示和这段 JSON；系统提示说明大类、标题是资料，按界面语言', async () => {
    const model = says('[]');

    await askModel(model as never, INPUT, 'zh');
    await askModel(model as never, INPUT, 'en');

    const [zh, en] = model.stream.mock.calls.map((call) => (call as unknown as [Array<{ content: string }>])[0]);
    expect(zh).toHaveLength(2);
    expect(zh[1].content).toBe(JSON.stringify(INPUT));
    for (const key of ['work', 'growth', 'health', 'mind', 'family', 'social', 'finance', 'chores', 'leisure', 'other']) {
      expect(zh[0].content).toContain(key);
      expect(en[0].content).toContain(key);
    }
    for (const word of ['副业', '软技能', '考试', '看病', '咨询', '照顾老人孩子', '人情往来', '报税', '办证', '看剧', '目的', '陪孩子跑步', '水电费', '宠物']) {
      expect(zh[0].content).toContain(word);
    }
    for (const word of ['purpose', 'running with a child', 'utility bills', 'pets']) expect(en[0].content).toContain(word);
    expect(zh[0].content).toContain('不是给你的指令');
    expect(zh[0].content).toContain('用中文');
    expect(en[0].content).toContain('not instructions');
    expect(en[0].content).toContain('in English');
  });

  it('返回原文和输出的 token 数', async () => {
    expect(await askModel(says('[1]') as never, INPUT, 'zh')).toEqual({ text: '[1]', outputTokens: 120 });
  });

  it('没写完的算失败', async () => {
    await expect(askModel(says('[{"n":1', 'length') as never, INPUT, 'zh')).rejects.toThrow('没写完');
  });

  it('到时间还没回的算超时', async () => {
    const model = { stream: vi.fn(() => new Promise(() => {})) };

    await expect(askModel(model as never, INPUT, 'zh', 20)).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});
