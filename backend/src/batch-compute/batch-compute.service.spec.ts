import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { Logger } from '@nestjs/common';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { BatchComputeService } from './batch-compute.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, BatchComputeLog]);

// 排期窗口是「今天起 30 天」，用明天做测试日期
const DAY = new Date(Date.now() + 86400000).toISOString().split('T')[0];
const OTHER_DAY = new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0];

describe.skipIf(!ds)('夜间批量排期：不与用户手动日程重叠（writeTasks）', () => {
  let userId: string;
  let llmOutput: Array<Record<string, unknown>>;
  let service: BatchComputeService;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    userId = String((await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('a@example.com', 'h') RETURNING id`))[0].id);
    llmOutput = [];
    const fakeLlmService = { llm: { invoke: async () => ({ content: JSON.stringify(llmOutput) }) } };
    service = new BatchComputeService(ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog), fakeLlmService as never);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const insertTask = async (user: string, over: Record<string, unknown> = {}) => {
    const t = { level: 4, title: '手动任务', date: DAY, start: '10:00', end: '11:00', source: 1, status: 1, ...over };
    return String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, start_time, end_time, source, status)
           VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8) RETURNING id`,
          [user, t.level, t.title, t.date, t.start, t.end, t.source, t.status],
        )
      )[0].id,
    );
  };
  const insertGoal = () => insertTask(userId, { level: 2, title: '月目标', date: DAY, start: null, end: null, source: 1 });
  const gen = (title: string, start: string | null, end: string | null, date = DAY) => ({ title, period_start: date, start_time: start, end_time: end, estimated_duration_min: 60, level: 4 });
  const run = async () => {
    const user = (await ds!.getRepository(User).findOneByOrFail({ id: userId }));
    await service.runForUser(user);
  };
  const dayTasks = async (source: number) =>
    (await ds!.query(`SELECT title, to_char(start_time, 'HH24:MI') AS start, to_char(end_time, 'HH24:MI') AS "end" FROM tasks WHERE user_id = $1 AND level = 4 AND source = $2 ORDER BY start_time`, [userId, source]));

  it('与手动任务时间重叠的生成任务不写入，不重叠的照常写入，手动任务不变', async () => {
    await insertGoal();
    const manualId = await insertTask(userId, { title: '周会', start: '10:00', end: '11:00' });
    const before = (await ds!.query('SELECT * FROM tasks WHERE id = $1', [manualId]))[0];
    llmOutput = [gen('晨读', '10:30', '11:30'), gen('健身', '14:00', '15:00')];

    await run();

    expect(await dayTasks(3)).toEqual([{ title: '健身', start: '14:00', end: '15:00' }]);
    expect((await ds!.query('SELECT * FROM tasks WHERE id = $1', [manualId]))[0]).toEqual(before);
    const log = (await ds!.query('SELECT status, tasks_created, tasks_updated FROM batch_compute_logs'))[0];
    expect(log).toEqual({ status: 1, tasks_created: 1, tasks_updated: 0 });
  });

  it('首尾相接不算重叠，照常写入', async () => {
    await insertGoal();
    await insertTask(userId, { start: '10:00', end: '11:00' });
    llmOutput = [gen('晨读', '11:00', '12:00'), gen('早餐', '09:00', '10:00')];

    await run();

    expect(await dayTasks(3)).toEqual([
      { title: '早餐', start: '09:00', end: '10:00' },
      { title: '晨读', start: '11:00', end: '12:00' },
    ]);
  });

  it.each([
    ['已取消的手动任务', { status: 3 }],
    ['没有起止时间的手动任务', { start: null, end: null }],
    ['别的日期的手动任务', { date: OTHER_DAY }],
  ])('%s 不阻止排期', async (_name, over) => {
    await insertGoal();
    await insertTask(userId, over);
    llmOutput = [gen('晨读', '10:00', '11:00')];

    await run();

    expect(await dayTasks(3)).toEqual([{ title: '晨读', start: '10:00', end: '11:00' }]);
  });

  it('别的用户的手动任务不阻止排期', async () => {
    await insertGoal();
    const other = String((await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('b@example.com', 'h') RETURNING id`))[0].id);
    await insertTask(other, { start: '10:00', end: '11:00' });
    llmOutput = [gen('晨读', '10:00', '11:00')];

    await run();

    expect(await dayTasks(3)).toEqual([{ title: '晨读', start: '10:00', end: '11:00' }]);
  });

  it('生成任务没有时间时照常写入（无法判断冲突）', async () => {
    await insertGoal();
    await insertTask(userId, { start: '10:00', end: '11:00' });
    llmOutput = [gen('整理资料', null, null)];

    await run();

    expect((await ds!.query(`SELECT title FROM tasks WHERE user_id = $1 AND source = 3`, [userId])).map((r: { title: string }) => r.title)).toEqual(['整理资料']);
  });

  it('更新已有的系统任务时同样检查：新时间与手动任务重叠就不更新，不重叠才更新', async () => {
    await insertGoal();
    await insertTask(userId, { title: '周会', start: '10:00', end: '11:00' });
    const keep = await insertTask(userId, { title: '晨读', start: '08:00', end: '09:00', source: 3 });
    const move = await insertTask(userId, { title: '健身', start: '17:00', end: '18:00', source: 3 });
    llmOutput = [gen('晨读', '10:30', '11:30'), gen('健身', '19:00', '20:00')];

    await run();

    const times = async (id: string) => (await ds!.query(`SELECT to_char(start_time, 'HH24:MI') AS start FROM tasks WHERE id = $1`, [id]))[0].start;
    expect(await times(keep)).toBe('08:00');
    expect(await times(move)).toBe('19:00');
    expect((await ds!.query('SELECT tasks_created, tasks_updated FROM batch_compute_logs'))[0]).toEqual({ tasks_created: 0, tasks_updated: 1 });
  });

  it('跳过时在日志里记下用户和跳过的数量', async () => {
    await insertGoal();
    await insertTask(userId, { start: '10:00', end: '11:00' });
    llmOutput = [gen('晨读', '10:30', '11:30'), gen('读书', '10:00', '10:30')];
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((msg: unknown) => void lines.push(String(msg)));

    await run();

    expect(lines.some((l) => l.includes(`用户 ${userId}`) && l.includes('跳过 2 个'))).toBe(true);
  });
});
