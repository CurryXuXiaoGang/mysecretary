import { describe, it, expect } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate, ValidateIf } from 'class-validator';
import { IsProfileName, parseProfileName, promptSafeName } from './profile-name';
import { runWithLanguage } from '../i18n/language-context';

class Dto {
  @ValidateIf((o: Dto) => o.name !== undefined)
  @IsProfileName()
  name?: unknown;
}

describe('parseProfileName', () => {
  it.each([
    ['小明', '小明'],
    ['  小明 ', '小明'],
    ['小 明', '小 明'],
    ['x'.repeat(20), 'x'.repeat(20)],
    ['😀'.repeat(20), '😀'.repeat(20)],
  ])('接受 %j', (raw, expected) => {
    expect(parseProfileName(raw)).toBe(expected);
  });

  it.each(['', '   ', 'x'.repeat(21), '😀'.repeat(21), '阿\n福', '阿\t福', 'a b', 'a b', null, undefined, 5, {}])(
    '拒绝 %j',
    (raw) => {
      expect(parseProfileName(raw)).toBeNull();
    },
  );

  it('一个表情符号算 1 个字符', () => {
    expect(parseProfileName('😀')).toBe('😀');
  });
});

describe('IsProfileName', () => {
  const check = (value: unknown) => validate(plainToInstance(Dto, { name: value }));
  const messages = (errors: Awaited<ReturnType<typeof check>>) => errors.flatMap((e) => Object.values(e.constraints ?? {}));

  it('合格的名字通过，并且被去掉首尾空白', async () => {
    const dto = plainToInstance(Dto, { name: '  小明 ' });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.name).toBe('小明');
  });

  it('不传这个字段也合法', async () => {
    expect(await validate(plainToInstance(Dto, {}))).toHaveLength(0);
  });

  it.each([null, '', '   ', 'x'.repeat(21), 5])('拒绝 %j', async (value) => {
    expect((await check(value)).map((e) => e.property)).toEqual(['name']);
  });

  it('报错文案跟随请求语言', async () => {
    expect(messages(await check(''))).toEqual(['名字需要 1 到 20 个字符，不能包含换行']);
    const en = await runWithLanguage('en', async () => messages(await check('')));
    expect(en).toEqual(["Names must be 1 to 20 characters and can't contain line breaks"]);
  });
});

describe('promptSafeName', () => {
  it('控制字符换成空格并压缩空白', () => {
    expect(promptSafeName('ab\ncd')).toBe('ab cd');
    expect(promptSafeName('  a \t\t b ')).toBe('a b');
  });

  it('空值返回 null', () => {
    expect(promptSafeName(null)).toBeNull();
    expect(promptSafeName(undefined)).toBeNull();
    expect(promptSafeName('  \n ')).toBeNull();
  });

  it('正常名字原样返回', () => {
    expect(promptSafeName('小明')).toBe('小明');
  });
});
