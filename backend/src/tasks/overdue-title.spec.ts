import { describe, it, expect } from 'vitest';
import { hasOverduePrefix, splitOverduePrefix, withOverduePrefix } from './overdue-title';
import { t } from '../i18n/messages';

describe('withOverduePrefix（标题前缀）', () => {
  it('中文用户', () => {
    expect(withOverduePrefix('读书', '2026-12-22', 'zh')).toBe('[2026-12-22未完成]读书');
  });

  it('英文用户', () => {
    expect(withOverduePrefix('Reading', '2026-12-22', 'en')).toBe('[2026-12-22 not done]Reading');
  });

  it.each([
    ['中文前缀，中文用户', '[2026-12-22未完成]读书', 'zh'],
    ['英文前缀，英文用户', '[2026-12-22 not done]Reading', 'en'],
    ['中文前缀，英文用户', '[2026-12-22未完成]读书', 'en'],
    ['英文前缀，中文用户', '[2026-12-22 not done]Reading', 'zh'],
  ] as const)('已经带前缀的标题保持不变，保留最初的日期（%s）', (_name, title, language) => {
    expect(withOverduePrefix(title, '2026-12-24', language)).toBe(title);
  });

  it.each([['[2026-12-22]读书'], ['[读书]'], ['读书 [2026-12-22未完成]'], ['【2026-12-22未完成】读书'], ['']])(
    '不是以前缀开头的标题（%s）照常加前缀',
    (title) => {
      expect(withOverduePrefix(title, '2026-12-22', 'zh')).toBe(`[2026-12-22未完成]${title}`);
    },
  );

  it('hasOverduePrefix 认得出 t() 在两种语言下生成的前缀', () => {
    for (const language of ['zh', 'en'] as const) {
      expect(hasOverduePrefix(`${t('batch.overdueTitlePrefix', { date: '2026-12-22' }, language)}读书`)).toBe(true);
    }
    expect(hasOverduePrefix('读书')).toBe(false);
  });

  it('加前缀后超过 255 个字符时截断原标题，前缀保留', () => {
    const result = withOverduePrefix('a'.repeat(300), '2026-12-22', 'zh');
    expect(Array.from(result)).toHaveLength(255);
    expect(result.startsWith('[2026-12-22未完成]a')).toBe(true);
  });

  it('按字符而不是 UTF-16 单元截断，不拆开 emoji', () => {
    const result = withOverduePrefix('😀'.repeat(300), '2026-12-22', 'zh');
    expect(Array.from(result)).toHaveLength(255);
    expect(result.endsWith('😀')).toBe(true);
  });

  it('刚好 255 个字符不截断', () => {
    const prefixLength = Array.from('[2026-12-22未完成]').length;
    const title = 'a'.repeat(255 - prefixLength);
    expect(withOverduePrefix(title, '2026-12-22', 'zh')).toBe(`[2026-12-22未完成]${title}`);
  });
});

describe('splitOverduePrefix（拆出前缀里的日期和原标题）', () => {
  it.each([
    ['中文前缀', '[2026-12-22未完成]读书', { date: '2026-12-22', title: '读书' }],
    ['英文前缀', '[2026-12-22 not done]Reading', { date: '2026-12-22', title: 'Reading' }],
    ['没有前缀', '读书 [2026-12-22未完成]', { date: null, title: '读书 [2026-12-22未完成]' }],
  ])('%s', (_name, title, expected) => {
    expect(splitOverduePrefix(title)).toEqual(expected);
  });
});
