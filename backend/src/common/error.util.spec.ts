import { describe, expect, it } from 'vitest';
import { QueryFailedError } from 'typeorm';
import { errorKind } from './error.util';

describe('errorKind：报错只记种类和状态码', () => {
  it('类名；没改过名字的自定义错误也用自己的类名', () => {
    class PlanError extends Error {}
    expect([new RangeError('标准俯卧撑'), new PlanError('标准俯卧撑')].map(errorKind)).toEqual(['RangeError', 'PlanError']);
  });

  it('写库出错的带上数据库的错误码，写不进去的那个值不带', () => {
    const driver = Object.assign(new Error('invalid input syntax for type time: "标准俯卧撑以后"'), { code: '22007', where: 'unnamed portal parameter $1' });
    expect(errorKind(new QueryFailedError('INSERT INTO tasks', ['标准俯卧撑以后'], driver))).toBe('QueryFailedError 22007');
  });

  it('模型服务出错的带上状态码和错误码', () => {
    expect(errorKind(Object.assign(new Error('原话'), { status: 402, code: 'insufficient_balance' }))).toBe('Error 402 insufficient_balance');
  });

  // code 有时是模型服务给的，不一定是代号
  it('code 只认像代号的，状态码只认数字：里面写着一句话的丢掉', () => {
    const kindOf = (over: object) => errorKind(Object.assign(new RangeError('原话'), over));
    for (const said of ['膝盖有旧伤', '膝盖', 'my knee hurts', 'a'.repeat(41), '']) expect(kindOf({ status: 500, code: said }), said).toBe('RangeError 500');
    expect(kindOf({ status: '膝盖有旧伤', code: 'ECONNRESET' })).toBe('RangeError ECONNRESET');
    for (const code of ['22007', 'ECONNRESET', 'invalid_request_error', 23]) expect(kindOf({ code })).toBe(`RangeError ${code}`);
  });

  it('抛出来的不是错误', () => {
    expect([undefined, null, '标准俯卧撑', { name: '标准俯卧撑' }].map(errorKind)).toEqual(Array(4).fill('UnknownError'));
  });
});
