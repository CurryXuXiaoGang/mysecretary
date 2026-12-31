import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { PERSONAL_TABLES } from './account-purge.service';

// 凡是按 user_id 存的表，注销时要么整表删（PERSONAL_TABLES），要么在这里写明为什么留。
// 几个功能分支各加各的表，合到一起时最容易漏的就是这张清单
const KEPT: Record<string, string> = {
  purchase_orders: '交易记录要保存',
  credit_transactions: '点数流水要保存',
  user_credits: '点数余额随交易记录保存',
};

function entityFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return entityFiles(path);
    return name.endsWith('.entity.ts') ? [path] : [];
  });
}

describe('注销清单', () => {
  it('带 user_id 列的表都在清单里', () => {
    const tables = entityFiles(join(__dirname, '..')).flatMap(file => {
      const source = readFileSync(file, 'utf8');
      // 一个文件里可能有几个实体，按 @Entity 切开
      return source.split('@Entity(').slice(1)
        .filter(part => part.includes("name: 'user_id'"))
        .map(part => /^\s*'(\w+)'/.exec(part)?.[1]);
    });
    expect(tables.length).toBeGreaterThan(10);
    expect(tables.filter(t => !t || (!(PERSONAL_TABLES as readonly string[]).includes(t) && !(t in KEPT)))).toEqual([]);
  });
});
