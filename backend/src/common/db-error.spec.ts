import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { inspect } from 'util';
import { escapeLiteral } from 'pg';
import { Column, DataSource, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { createAppLogger } from '../app.logger';
import { captureLogs } from '../testing/logs';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import './db-error';
import { isUniqueViolation } from './db.util';

@Entity('leak_probe')
class LeakProbe {
  @PrimaryGeneratedColumn() id: number;
  @Column({ unique: true }) name: string;
  @Column({ type: 'jsonb', nullable: true }) body: unknown;
  @Column({ type: 'bigint', nullable: true }) num: string;
}

// 假数据：任何打印方式里都不该出现
const SECRET = '紫色长颈鹿';
const half = `${SECRET}\ud83d`;

const ds: DataSource | null = await createTestDataSource([LeakProbe]);

async function failure(run: () => Promise<unknown>): Promise<Error & { code?: string }> {
  try {
    await run();
  } catch (e) {
    return e as Error & { code?: string };
  }
  throw new Error('这条语句本该失败');
}

// 仓库里实际在用的几种打印方式，合成一段文本
function everyWayOfLogging(err: Error): string {
  const cap = captureLogs();
  const logger = createAppLogger({ LOG_FORMAT: 'json' })!;
  logger.error(err, undefined, 'ExceptionsHandler');
  logger.error(`保存失败：${err.message}`, err.stack, 'X');
  logger.error(`Tool x failed: ${err}`, 'X');
  logger.error(new Error('外层', { cause: err }), undefined, 'X');
  logger.error({ err }, undefined, 'X');
  const out = cap.lines().join('\n');
  cap.restore();
  // 进程崩溃时 Node 不理会自定义打印
  return `${out}\n${inspect(err, { customInspect: false, depth: 5 })}`;
}

describe.skipIf(!ds)('数据库报错不带写入内容', () => {
  let cap: ReturnType<typeof captureLogs> | undefined;
  beforeAll(async () => {
    await ds!.getRepository(LeakProbe).insert({ name: SECRET });
  });
  afterEach(() => cap?.restore());
  afterAll(() => destroyTestDataSource(ds));

  const check = (err: Error & { code?: string }, code: string) => {
    const out = everyWayOfLogging(err);
    expect(out).not.toContain(SECRET);
    expect(out).toContain('QueryFailedError');
    expect(out).toContain(code);
    expect(err.stack).toMatch(/\n\s+at /);
  };

  it('半个表情写进 jsonb：参数和出错位置都不打印，语句保留', async () => {
    const err = await failure(() => ds!.getRepository(LeakProbe).insert({ name: 'a', body: { howTo: half } }));
    check(err, '22P02');
    expect(everyWayOfLogging(err)).toContain('INSERT INTO \\"leak_probe\\"');
  });

  it('类型转换失败：报错原话里引用的值不打印', async () => {
    check(await failure(() => ds!.query('SELECT $1::bigint', [SECRET])), '22P02');
  });

  it('语句里直接拼的引号字面值换成占位', async () => {
    const err = await failure(() => ds!.query(`SELECT ${escapeLiteral(`${SECRET}'s\\ ${SECRET}`)}::int, 1`));
    check(err, '22P02');
    expect((err as unknown as { query: string }).query).toBe("SELECT  '…'::int, 1");
  });

  it('唯一约束冲突：仍能按代码识别，带约束名，不带冲突的值', async () => {
    const err = await failure(() => ds!.getRepository(LeakProbe).insert({ name: SECRET }));
    check(err, '23505');
    expect(isUniqueViolation(err)).toBe(true);
    expect(err.message).toMatch(/constraint=\S+/);
  });

  it('事务里的写入同样处理', async () => {
    check(await failure(() => ds!.transaction((m) => m.insert(LeakProbe, { name: 'b', num: SECRET }))), '22P02');
  });
});
