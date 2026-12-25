import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { AI_AVATAR_IDS, USER_AVATAR_IDS } from './avatar-ids';

const DART = readFileSync(join(__dirname, '../../../frontend/lib/widgets/avatar_widget.dart'), 'utf8');

// 手机端清单里的编号，按出现顺序
const dartIds = (list: string): string[] => {
  const block = DART.match(new RegExp(`final ${list} = <AvatarDef>\\[([\\s\\S]*?)\\n\\];`))?.[1] ?? '';
  return [...block.matchAll(/AvatarDef\('([^']+)'/g)].map((m) => m[1]);
};

describe('预置头像编号', () => {
  it('秘书 20 个、用户 12 个', () => {
    expect(AI_AVATAR_IDS).toHaveLength(20);
    expect(USER_AVATAR_IDS).toHaveLength(12);
  });

  it('和手机端 avatar_widget.dart 里的编号一致', () => {
    expect([...AI_AVATAR_IDS]).toEqual(dartIds('aiAvatarOptions'));
    expect([...USER_AVATAR_IDS]).toEqual(dartIds('userAvatarOptions'));
  });
});
