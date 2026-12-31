/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 版本号取构建日期：镜像构建里没有 git
const now = new Date();

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(`${now.getFullYear()}.${now.getMonth() + 1}.${now.getDate()}`) },
  // 给后端换算堆栈用；hidden 表示产物里不指向它
  build: { sourcemap: 'hidden' },
  server: {
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: true, ws: true } },
    // 测试要读手机的文案（sharedtexts.test.ts）和后端的事件清单（analytics/manifest.test.ts）。
    // 不写的话，那边一变、测试文件又在缓存里时，读不到就报错
    fs: { allow: ['.', '../frontend/lib/l10n', '../backend/src/analytics'] },
  },
  // 测试里样式文件默认当空的；要核对样式的那条，用 ?raw 读到真的
  test: { environment: 'jsdom', css: { include: [/theme\.css\?raw/] } },
});
