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
  server: { proxy: { '/api': 'http://localhost:3000' } },
  test: { environment: 'jsdom' },
});
