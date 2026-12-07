import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`.
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    // 连库的测试文件各建各删一个临时库，文件一多、并行时删库（afterAll）会超过默认的 10 秒
    hookTimeout: 60_000,
  },
});
