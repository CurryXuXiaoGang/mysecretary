import { describe, it, expect, beforeEach } from 'vitest';
import { t, setLang, getLang, hasExplicitLang } from './i18n';

describe('文案', () => {
  beforeEach(() => localStorage.clear());
  it('按语言取并代入参数', () => {
    setLang('en', true);
    expect(t('progress', { done: 1, total: 2 })).toBe('1 / 2 done');
    setLang('zh', true);
    expect(t('progress', { done: 1, total: 2 })).toBe('1 / 2 项已完成');
    expect(getLang()).toBe('zh');
  });
  it('只有用户明确选择才记住', () => {
    setLang('en', false);
    expect(hasExplicitLang()).toBe(false);
  });
});
