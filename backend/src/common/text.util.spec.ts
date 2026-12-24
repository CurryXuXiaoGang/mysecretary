import { describe, expect, it } from 'vitest';
import { cutText } from './text.util';

describe('cutText', () => {
  it('不超过就原样；超过就截到 max 个字符', () => {
    expect(cutText('一二三', 3)).toBe('一二三');
    expect(cutText('一二三四', 3)).toBe('一二三');
  });

  it('不把 emoji 切成两半：半个 emoji 存不进 jsonb，整条聊天消息都会存失败', () => {
    expect(cutText('水💧杯', 2)).toBe('水');
    expect(cutText('水💧杯', 3)).toBe('水💧');
    expect(cutText('💧', 2)).toBe('💧');
  });
});
