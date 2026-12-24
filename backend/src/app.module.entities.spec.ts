import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

// 线上的 DataSource 只认 app.module.ts 里 entities 列表上的实体。漏了一个，启动不报错，
// 第一次查询才抛 EntityMetadataNotFoundError（自建插件上线时漏了三张表，聊天跟着全坏）。
// 各个测试库自己注册实体，抓不到这种漏，所以这里把 src 下的实体文件和列表对一遍。
function entityFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : entityFiles(path);
    return name.endsWith('.entity.ts') ? [path] : [];
  });
}

describe('app.module.ts 的实体列表', () => {
  it('src 下每个实体类都在 TypeOrmModule.forRootAsync 的 entities 里', () => {
    const appModule = readFileSync(join(__dirname, 'app.module.ts'), 'utf8');
    const start = appModule.indexOf('entities: [');
    const listed = new Set(appModule.slice(start, appModule.indexOf(']', start)).match(/\b[A-Z]\w*\b/g) ?? []);
    const classes = entityFiles(__dirname).flatMap(file =>
      [...readFileSync(file, 'utf8').matchAll(/export class (\w+)/g)].map(m => m[1]));

    expect(start).toBeGreaterThan(-1);
    expect(classes.length).toBeGreaterThan(20);
    expect(classes.filter(name => !listed.has(name))).toEqual([]);
  });
});
