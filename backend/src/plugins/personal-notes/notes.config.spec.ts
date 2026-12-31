import { describe, it, expect } from 'vitest';
import { readNoteAllowedIds } from './notes.config';

const config = (values: Record<string, unknown>) => ({ get: ((k: string) => values[k]) as never });

describe('笔记插件的名单', () => {
  it('没配是空的；数字和字符串都接受', () => {
    expect(readNoteAllowedIds(config({}), 'youdao_notes')).toEqual([]);
    expect(readNoteAllowedIds(config({ 'youdao_notes.allowed_user_ids': null }), 'youdao_notes')).toEqual([]);
    expect(readNoteAllowedIds(config({ 'youdao_notes.allowed_user_ids': [3, '7'] }), 'youdao_notes')).toEqual(['3', '7']);
  });
});
