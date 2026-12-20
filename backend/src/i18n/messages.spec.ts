import { describe, it, expect } from 'vitest';
import { MESSAGES, MessageKey, t } from './messages';
import { runWithLanguage } from './language-context';

const CJK = /[一-鿿]/;
const params = (s: string) => new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
const keys = Object.keys(MESSAGES) as MessageKey[];

describe('消息目录', () => {
  it('每个 key 两种语言都写了，且都不是空的', () => {
    for (const key of keys) {
      expect(MESSAGES[key].zh.trim(), key).not.toBe('');
      expect(MESSAGES[key].en.trim(), key).not.toBe('');
    }
  });

  it('英文里没有汉字', () => {
    for (const key of keys) expect(CJK.test(MESSAGES[key].en), key).toBe(false);
  });

  it('两种语言的占位符一致', () => {
    for (const key of keys) expect(params(MESSAGES[key].en), key).toEqual(params(MESSAGES[key].zh));
  });
});

describe('t()', () => {
  it('没有请求上下文时是中文', () => {
    expect(t('task.notFound')).toBe('任务不存在');
  });

  it('跟随请求语言', () => {
    expect(runWithLanguage('en', () => t('task.notFound'))).toBe('Task not found');
  });

  it('显式传语言优先', () => {
    expect(runWithLanguage('en', () => t('task.notFound', undefined, 'zh'))).toBe('任务不存在');
  });

  it('替换占位符，数字也行', () => {
    expect(t('auth.codeTooFrequent', { seconds: 40 })).toBe('发送太频繁，请 40 秒后再试');
    expect(t('auth.codeTooFrequent', { seconds: 40 }, 'en')).toBe("You're requesting codes too fast. Try again in 40 seconds.");
  });

  it('没有提供的占位符原样保留，方便发现漏传', () => {
    expect(t('auth.codeTooFrequent', {})).toBe('发送太频繁，请 {seconds} 秒后再试');
  });
});
