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
