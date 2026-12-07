import { describe, it, expect, vi } from 'vitest';

// 云端镜像里没有 zeromq（它在 devDependencies 里）；只要启动路径上有任何东西加载它，容器就起不来。
vi.mock('zeromq', () => {
  throw new Error('zeromq must not be loaded at startup');
});

describe('startup path', () => {
  // 导入整个应用模块要加载 langchain、typeorm 等一大批依赖，默认的 5 秒不够
  it('does not load zeromq when the application module is imported', async () => {
    await expect(import('./app.module')).resolves.toHaveProperty('AppModule');
  }, 60_000);
});
