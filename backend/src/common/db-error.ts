// 数据库语句出错时，在抛出处就把写入的内容从错误对象上去掉（规格 ops/error-triage）。
// 不放在日志器里过滤：很多地方手工拼 err.message、err.stack，进程崩溃时也由 Node 自己打印。
// ERROR 日志会进公开 Issue，所以只留错误类型、代码、约束名、语句和堆栈。
import { QueryFailedError } from 'typeorm';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';

// 这几样是代码或表结构里的名字，不是用户写的东西。其余字段（parameters、detail、where、driverError 等）一律删掉
const KEPT = new Set(['query', 'code', 'constraint', 'table', 'column']);
// 有的语句把转义过的值直接拼进去（tasks/task-history.ts），引号里的内容也要去掉
const QUOTED = /E'(?:[^'\\]|\\[\s\S]|'')*(?:'|$)|'(?:[^']|'')*(?:'|$)/g;

function scrub(err: QueryFailedError): void {
  const fields = err as unknown as Record<string, unknown>;
  const original = err.message;
  const stack = err.stack ?? ''; // 要在改 message 之前读：堆栈第一次读取时才拼出来
  // 数据库服务端的原话可能引用值（invalid input syntax for type bigint: "…"），整句换掉；连接中断这类客户端错误的原话保留
  if (fields.severity) {
    err.message = `数据库报错 code=${fields.code}${fields.constraint ? ` constraint=${fields.constraint}` : ''}`;
    const at = stack.indexOf(original);
    err.stack = `${err.name}: ${err.message}${at < 0 ? '' : stack.slice(at + original.length)}`;
  }
  for (const key of Object.keys(fields)) if (!KEPT.has(key)) delete fields[key];
  fields.query = String(fields.query).replace(QUOTED, "'…'");
}

// 仓库方法、查询构造器、原生 SQL 和事务里的语句都经过这里
const query = PostgresQueryRunner.prototype.query;
PostgresQueryRunner.prototype.query = async function (this: PostgresQueryRunner, ...args: Parameters<typeof query>) {
  try {
    return await query.apply(this, args);
  } catch (err) {
    if (err instanceof QueryFailedError) scrub(err);
    throw err;
  }
} as typeof query;
