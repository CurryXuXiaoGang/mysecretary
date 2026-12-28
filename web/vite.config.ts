/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: true, ws: true } },
    // sharedtexts.test.ts 要读手机的文案。不写的话，手机文案一变、测试文件又在缓存里时，读不到就报错
    fs: { allow: ['.', '../frontend/lib/l10n'] },
  },
  test: { environment: 'jsdom' },
});
