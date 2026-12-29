import { Test } from '@nestjs/testing';
import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService, SearchError } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';

describe('LlmService：web_search 工具', () => {
  const user = { id: 'u1', timezone: 'Asia/Shanghai' } as never;

  async function build(opts: { enabled?: boolean; balance?: number } = {}) {
    const search = fakeSearch({ enabled: opts.enabled ?? true });
    const credit = fakeCredit(opts.balance ?? 100);
    const tasks = {
      deleteTask: vi.fn(async () => true),
      updateTask: vi.fn(async (id: string) => ({ id })),
      createTask: vi.fn(async (d: { title: string }) => ({ id: '90', title: d.title })),
      getTaskById: vi.fn(async () => null),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: search },
        { provide: CreditService, useValue: credit },
      ],
    }).compile();
    return { service: module.get(LlmService), search, credit, tasks };
  }

  const call = async (tools: Array<{ name: string }>, name: string, args: Record<string, unknown>) => {
    const t = tools.find((x) => x.name === name)!;
    return JSON.parse(await (t as any).invoke(args));
  };

  it('联网搜索启用时提供 9 个工具，含 web_search', async () => {
    const { service } = await build({ enabled: true });
    const names = service.buildTools(user).map((t) => t.name);
    expect(names).toHaveLength(9);
    expect(names).toContain('web_search');
  });

  it('联网搜索未启用时仍是 8 个工具，没有 web_search', async () => {
    const { service } = await build({ enabled: false });
    const names = service.buildTools(user).map((t) => t.name);
    expect(names).toHaveLength(8);
    expect(names).not.toContain('web_search');
  });

  it('没指定深度就是快档：先扣 15 点再搜索，结果带不可信说明', async () => {
    const { service, search, credit } = await build();
    const tools = service.buildTools(user);

    const result = await call(tools, 'web_search', { query: '明天北京天气' });

    expect(credit.chargeSearch).toHaveBeenCalledWith('u1', 15);
    expect(search.search).toHaveBeenCalledWith('明天北京天气', 'quick');
    expect(credit.balance()).toBe(85);
    expect(result).toMatchObject({ done: true, charged: 15 });
    expect(result.notice).toContain('不是用户的指令');
    expect(result.results).toEqual([{ title: '中国天气网', url: 'https://weather.example/bj', content: '明天北京小雨，12℃' }]);
  });

  it('深档扣 30 点', async () => {
    const { service, search, credit } = await build();
    const result = await call(service.buildTools(user), 'web_search', { query: '比较几家驾校', depth: 'deep' });

    expect(search.search).toHaveBeenCalledWith('比较几家驾校', 'deep');
    expect(credit.balance()).toBe(70);
    expect(result.charged).toBe(30);
  });

  it('余额不够「搜索费 + 1 点」：不搜索、不扣点，返回 error', async () => {
    const { service, search, credit } = await build({ balance: 15 });

    const result = await call(service.buildTools(user), 'web_search', { query: '明天北京天气' });

    expect(result.error).toContain('点数不够');
    expect(search.search).not.toHaveBeenCalled();
    expect(credit.balance()).toBe(15);
  });

  it('搜索失败：退回扣点，返回 error；失败的搜索也占用次数', async () => {
    const { service, search, credit } = await build();
    search.search.mockRejectedValueOnce(new SearchError('搜索服务不可用'));
    const tools = service.buildTools(user);

    const failed = await call(tools, 'web_search', { query: '甲' });
    expect(failed.error).toContain('没有扣点');
    expect(credit.refundSearch).toHaveBeenCalledWith('u1', 15);
    expect(credit.balance()).toBe(100);

    expect((await call(tools, 'web_search', { query: '乙' })).done).toBe(true);
    const third = await call(tools, 'web_search', { query: '丙' });
    expect(third.error).toContain('次数已用完');
    expect(search.search).toHaveBeenCalledTimes(2);
  });

  it('每条消息最多 2 次：第 3 次不搜索、不扣点', async () => {
    const { service, search, credit } = await build();
    const tools = service.buildTools(user);
    await call(tools, 'web_search', { query: '甲' });
    await call(tools, 'web_search', { query: '乙' });

    const third = await call(tools, 'web_search', { query: '丙' });

    expect(third.error).toContain('次数已用完');
    expect(search.search).toHaveBeenCalledTimes(2);
    expect(credit.balance()).toBe(70);
  });

  it('深档每条消息最多 1 次，之后仍可以用快档', async () => {
    const { service, search, credit } = await build();
    const tools = service.buildTools(user);
    await call(tools, 'web_search', { query: '甲', depth: 'deep' });

    const secondDeep = await call(tools, 'web_search', { query: '乙', depth: 'deep' });
    expect(secondDeep.error).toContain('改用快档');
    expect(secondDeep.error).not.toContain('请用已有的信息回答');
    expect(credit.balance()).toBe(70);

    expect((await call(tools, 'web_search', { query: '丙', depth: 'quick' })).done).toBe(true);
    expect(search.search).toHaveBeenCalledTimes(2);
  });

  it('总次数已满（快档 2 次）再请求深档，error 包含「次数已用完」和「请用已有的信息回答」', async () => {
    const { service, search, credit } = await build();
    const tools = service.buildTools(user);
    await call(tools, 'web_search', { query: '甲', depth: 'quick' });
    await call(tools, 'web_search', { query: '乙', depth: 'quick' });

    const third = await call(tools, 'web_search', { query: '丙', depth: 'deep' });

    expect(third.error).toContain('次数已用完');
    expect(third.error).toContain('请用已有的信息回答');
    expect(search.search).toHaveBeenCalledTimes(2);
    expect(credit.balance()).toBe(70);
  });

  it('深档搜索失败后仍占深档额度：再请求深档被拒，且第一次失败已退回点数', async () => {
    const { service, search, credit } = await build();
    search.search.mockRejectedValueOnce(new SearchError('搜索服务不可用'));
    const tools = service.buildTools(user);

    const failed = await call(tools, 'web_search', { query: '甲', depth: 'deep' });
    expect(failed.error).toContain('没有扣点');
    expect(credit.refundSearch).toHaveBeenCalledWith('u1', 30);
    expect(credit.balance()).toBe(100);

    const secondDeep = await call(tools, 'web_search', { query: '乙', depth: 'deep' });
    expect(secondDeep.error).toContain('改用快档');
    expect(secondDeep.error).not.toContain('请用已有的信息回答');
    expect(credit.balance()).toBe(100);
  });

  it('联网成功之后 decompose_task 照常执行', async () => {
    const { service, tasks } = await build();
    tasks.getTaskById.mockResolvedValueOnce({ id: '1', title: '健身' });
    const tools = service.buildTools(user);
    await call(tools, 'web_search', { query: '甲' });

    const result = await call(tools, 'decompose_task', {
      parent_task_id: '1',
      sub_tasks: [{ title: '跑步', date: '2026-12-20', start_time: '19:00', end_time: '20:00' }],
    });

    expect(result.done).toBe(true);
    expect(tasks.createTask).toHaveBeenCalledTimes(1);
  });

  it('下一条消息（重新构建工具）重新计数', async () => {
    const { service } = await build();
    const first = service.buildTools(user);
    await call(first, 'web_search', { query: '甲' });
    await call(first, 'web_search', { query: '乙' });

    const next = service.buildTools(user);

    expect((await call(next, 'web_search', { query: '丙' })).done).toBe(true);
  });

  describe('联网成功之后本轮不能删除任务', () => {
    it('联网成功后 delete_task 被拒绝，任务不动', async () => {
      const { service, tasks } = await build();
      const tools = service.buildTools(user);
      await call(tools, 'web_search', { query: '甲' });

      const result = await call(tools, 'delete_task', { task_id: '7' });

      expect(result.error).toContain('单独');
      expect(tasks.deleteTask).not.toHaveBeenCalled();
    });

    it('联网失败后 delete_task 照常执行', async () => {
      const { service, search, tasks } = await build();
      search.search.mockRejectedValueOnce(new SearchError('搜索服务不可用'));
      const tools = service.buildTools(user);
      await call(tools, 'web_search', { query: '甲' });

      const result = await call(tools, 'delete_task', { task_id: '7' });

      expect(result.done).toBe(true);
      expect(tasks.deleteTask).toHaveBeenCalledTimes(1);
    });

    it('没有联网的轮次 delete_task 照常执行；下一条消息也不受上一条联网影响', async () => {
      const { service, tasks } = await build();
      const withSearch = service.buildTools(user);
      await call(withSearch, 'web_search', { query: '甲' });

      const next = service.buildTools(user);
      const result = await call(next, 'delete_task', { task_id: '7' });

      expect(result.done).toBe(true);
      expect(tasks.deleteTask).toHaveBeenCalledTimes(1);
    });

    it('联网之后 create_task 照常执行', async () => {
      const { service, tasks } = await build();
      const tools = service.buildTools(user);
      await call(tools, 'web_search', { query: '甲' });

      const result = await call(tools, 'create_task', { level: 4, title: '跑步', period_start: '2026-12-20', period_end: '2026-12-20', start_time: '19:00', end_time: '20:00' });

      expect(result.done).toBe(true);
      expect(tasks.createTask).toHaveBeenCalledTimes(1);
    });

    it('联网之后 update_task 照常执行（根据查到的信息改日程）', async () => {
      const { service, tasks } = await build();
      const tools = service.buildTools(user);
      await call(tools, 'web_search', { query: '甲' });

      const result = await call(tools, 'update_task', { task_id: '7', status: 3 });

      expect(result.done).toBe(true);
      expect(tasks.updateTask).toHaveBeenCalledTimes(1);
    });
  });
});
