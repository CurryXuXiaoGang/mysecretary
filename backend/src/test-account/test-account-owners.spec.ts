import { describe, it, expect } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { TestAccountOwners } from './test-account-owners';

const owners = (value: unknown) =>
  new TestAccountOwners({ get: (key: string) => (key === 'test_account.owner_user_ids' ? value : undefined) } as unknown as ConfigService);

describe('TestAccountOwners：test_account.owner_user_ids', () => {
  it('数字和字符串都认', () => {
    const o = owners([1, '2']);
    expect(o.includes('1')).toBe(true);
    expect(o.includes('2')).toBe(true);
    expect(o.includes('3')).toBe(false);
  });

  it('没配置或为空：谁都不在名单里', () => {
    expect(owners(undefined).includes('1')).toBe(false);
    expect(owners([]).includes('1')).toBe(false);
    expect(owners([]).all()).toEqual([]);
  });

  it('不是数组：当作没配', () => {
    expect(owners('1').includes('1')).toBe(false);
    expect(owners({ a: 1 }).all()).toEqual([]);
  });

  it('去掉空白和空项，重复的只算一个', () => {
    const o = owners([' 5 ', '', null, 5, 6]);
    expect(o.all()).toEqual(['5', '6']);
  });
});
