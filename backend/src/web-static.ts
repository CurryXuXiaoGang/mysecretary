import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NextFunction, Request, Response } from 'express';

// 网页响应的安全头：脚本只允许同源（令牌存在 localStorage 里），禁止被别的站点嵌入。
// style 允许内联：协议页的 HTML 自带 <style>
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export function serveWeb(app: NestExpressApplication, dir = process.env.WEB_DIR ?? join(process.cwd(), 'web-dist')): void {
  if (!existsSync(join(dir, 'index.html'))) return; // 本地只跑后端时没有网页产物

  app.use('/assets', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.useStaticAssets(join(dir, 'assets'), { prefix: '/assets/', immutable: true, maxAge: '1y' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    // 和 Express 路由一致：不分大小写、忽略结尾斜杠，否则 /API/... 和 /health/ 会拿到网页
    const path = req.path.toLowerCase();
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (path === '/api' || path.startsWith('/api/') || path === '/health' || path === '/health/') return next();
    if (path.startsWith('/assets/')) return void res.status(404).end();
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // 用 root：dir 是相对路径时直接传全路径会报错，路径里带点开头的目录时会被当成隐藏文件返回 404
    res.sendFile('index.html', { root: dir });
  });
}
