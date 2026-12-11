import test from 'node:test';
import assert from 'node:assert/strict';
import { parseErrorEvent, stripAnsi } from './parse.mjs';

const json = (o) => JSON.stringify(o);

test('error 级别的记录通过，取出上下文、消息和堆栈', () => {
  const rec = parseErrorEvent(
    json({ level: 'error', pid: 1, timestamp: 1, message: 'Tool x failed', context: 'LlmService', stack: 'Error: x\n    at a (/app/a.js:1:1)' }),
  );
  assert.deepEqual(rec, { context: 'LlmService', message: 'Tool x failed', stack: 'Error: x\n    at a (/app/a.js:1:1)' });
});

test('warn、log 级别的记录丢弃', () => {
  assert.equal(parseErrorEvent(json({ level: 'warn', message: 'slow', context: 'A' })), null);
  assert.equal(parseErrorEvent(json({ level: 'log', message: 'started', context: 'A' })), null);
});

test('message 里含 error 字样的 warn 仍然丢弃', () => {
  assert.equal(parseErrorEvent(json({ level: 'warn', message: 'level=error was seen in upstream', context: 'A' })), null);
});

test('堆栈写在 message 里（异常处理器的写法）时，拆成消息和堆栈', () => {
  const rec = parseErrorEvent(
    json({ level: 'error', message: 'Error: boom\n    at boom (/app/a.js:3:25)\n    at run (/app/b.js:4:16)', context: 'ExceptionsHandler' }),
  );
  assert.equal(rec.context, 'ExceptionsHandler');
  assert.equal(rec.message, 'Error: boom');
  assert.equal(rec.stack, '    at boom (/app/a.js:3:25)\n    at run (/app/b.js:4:16)');
});

test('不是 JSON 的文本丢弃', () => {
  assert.equal(parseErrorEvent('[Nest] 1  - 12/10/2026  ERROR [X] plain text'), null);
  assert.equal(parseErrorEvent('{not json'), null);
  assert.equal(parseErrorEvent(''), null);
});

test('带终端颜色码的文本格式记录丢弃，带颜色码包裹的 JSON 仍可解析', () => {
  assert.equal(parseErrorEvent('\x1b[31m[Nest] 1  - \x1b[39m12/10/2026 \x1b[31m  ERROR\x1b[39m [X] boom'), null);
  const rec = parseErrorEvent(`\x1b[31m${json({ level: 'error', message: 'boom', context: 'X' })}\x1b[39m`);
  assert.equal(rec.message, 'boom');
});

test('缺少 level、level 大小写不对或不是字符串的记录丢弃', () => {
  assert.equal(parseErrorEvent(json({ message: 'boom' })), null);
  assert.equal(parseErrorEvent(json({ level: 'ERROR', message: 'boom' })), null);
  assert.equal(parseErrorEvent(json({ level: 5, message: 'boom' })), null);
  assert.equal(parseErrorEvent('null'), null);
  assert.equal(parseErrorEvent('[]'), null);
});

test('message 不是字符串时转成 JSON 文本，缺少 context 和 stack 时给空串', () => {
  const rec = parseErrorEvent(json({ level: 'error', message: { code: 42 } }));
  assert.deepEqual(rec, { context: '', message: '{"code":42}', stack: '' });
});

test('stripAnsi 去掉颜色码', () => {
  assert.equal(stripAnsi('\x1b[31mred\x1b[39m \x1b[38;5;3mx\x1b[39m'), 'red x');
});
