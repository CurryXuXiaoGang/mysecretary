import { describe, it, expect } from 'vitest';
import { parseLanguage } from './language';

describe('parseLanguage', () => {
  it.each([
    ['zh', 'zh'],
    ['en', 'en'],
    ['zh-CN', 'zh'],
    ['en-US', 'en'],
    ['EN', 'en'],
    [' en ', 'en'],
    ['en-US,en;q=0.9', 'en'],
    ['zh-Hans-CN;q=0.8', 'zh'],
  ])('%j 解析为 %s', (header, expected) => {
    expect(parseLanguage(header)).toBe(expected);
  });

  it.each(['fr', 'fr-FR,en;q=0.5', '', '*', 'english'])('不支持的 %j 解析为 null', (header) => {
    expect(parseLanguage(header)).toBeNull();
  });

  it.each([undefined, null, 5, ['en']])('非字符串 %j 解析为 null', (header) => {
    expect(parseLanguage(header)).toBeNull();
  });
});
