import { Logger } from '@nestjs/common';
import { vi } from 'vitest';

/** 截下 JSON 格式的日志输出（配合 createAppLogger({ LOG_FORMAT: 'json' })） */
export function captureLogs() {
  const chunks: string[] = [];
  const grab = (c: unknown) => {
    chunks.push(String(c));
    return true;
  };
  const spies = [process.stdout, process.stderr].map((s) => vi.spyOn(s, 'write').mockImplementation(grab as never));
  return {
    lines: () => chunks.join('').split('\n').filter((l) => l.startsWith('{')),
    records: () => chunks.join('').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)),
    restore: () => spies.forEach((s) => s.mockRestore()),
  };
}

/** 从现在起打出来的每一样都收着，不往外打：Nest 的各级日志（没接住的错误，Nest 兜底打印也走这里）、console、直接写 stdout 和 stderr 的。
 *  用完 vi.restoreAllMocks() */
export function collectLogs(): Array<[where: string, ...what: unknown[]]> {
  const printed: Array<[where: string, ...what: unknown[]]> = [];
  const keep = (where: string) => (...what: unknown[]) => { printed.push([where, ...what]); return true; };
  for (const level of ['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const) vi.spyOn(Logger.prototype, level).mockImplementation(keep(level));
  for (const level of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) vi.spyOn(console, level).mockImplementation(keep(`console.${level}`));
  for (const pipe of ['stdout', 'stderr'] as const) vi.spyOn(process[pipe], 'write').mockImplementation(keep(pipe) as never);
  return printed;
}
