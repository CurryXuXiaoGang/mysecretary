import { describe, it, expect, vi, afterEach } from 'vitest';
import { createAppLogger } from './app.logger';

function captureOutput() {
  const chunks: string[] = [];
  const grab = (c: unknown) => { chunks.push(String(c)); return true; };
  vi.spyOn(process.stdout, 'write').mockImplementation(grab as never);
  vi.spyOn(process.stderr, 'write').mockImplementation(grab as never);
  return () => chunks.join('').split('\n').filter((l) => l.length > 0);
}

describe('createAppLogger', () => {
  afterEach(() => vi.restoreAllMocks());

  it('没有设置 LOG_FORMAT 时返回 undefined，沿用 Nest 默认日志器', () => {
    expect(createAppLogger({})).toBeUndefined();
    expect(createAppLogger({ LOG_FORMAT: 'text' })).toBeUndefined();
  });

  it('LOG_FORMAT=json 时每条记录是单行合法 JSON，不带颜色码', () => {
    const lines = captureOutput();
    const logger = createAppLogger({ LOG_FORMAT: 'json' })!;

    logger.log('started', 'Bootstrap');
    logger.warn('slow', 'Bootstrap');
    logger.error('Tool x failed', 'Error: x\n    at a (/app/a.js:1:1)\n    at b (/app/b.js:2:2)', 'LlmService');

    const out = lines();
    expect(out).toHaveLength(3);
    for (const l of out) {
      expect(l).not.toContain('\x1b[');
      expect(() => JSON.parse(l)).not.toThrow();
    }
    const err = JSON.parse(out[2]);
    expect(err.level).toBe('error');
    expect(err.context).toBe('LlmService');
    expect(err.message).toBe('Tool x failed');
    expect(err.stack).toContain('Error: x');
    expect(err.stack.split('\n')).toHaveLength(3);
    expect(JSON.parse(out[0]).level).toBe('log');
    expect(JSON.parse(out[1]).level).toBe('warn');
  });

  it('直接传入 Error 对象（异常处理器的写法）时，堆栈在 message 里，仍然是单行 JSON', () => {
    const lines = captureOutput();
    const logger = createAppLogger({ LOG_FORMAT: 'json' })!;

    logger.error(new Error('handler blew up'), undefined, 'ExceptionsHandler');

    const out = lines();
    expect(out).toHaveLength(1);
    const rec = JSON.parse(out[0]);
    expect(rec.level).toBe('error');
    expect(rec.context).toBe('ExceptionsHandler');
    expect(rec.message).toContain('Error: handler blew up');
    expect(rec.message).toContain('    at ');
  });
});
