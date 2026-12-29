import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NextFunction, Request, Response } from 'express';
import { loginUrl, publicUrl } from './session/auth-urls';

// 网页响应的安全头：脚本只允许同源，只能连自己和登录服务，禁止被别的站点嵌入。
// 语音用的 WebSocket 地址要单独写：'self' 包不包括它，各浏览器做法不一样
const csp = (login: string, socket: string) =>
  [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src 'self' ${socket} ${login}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

// 静态中间件按解码后的路径找文件，判断时也要先解码；大小写不敏感的磁盘上 .MAP 也能读到
const isSourceMap = (path: string) => {
  try {
    return decodeURIComponent(path).toLowerCase().endsWith('.map');
  } catch {
    return true; // 解不开的地址不会对应任何文件
  }
};

export const webDir = () => process.env.WEB_DIR ?? join(process.cwd(), 'web-dist');

export function serveWeb(app: NestExpressApplication, dir = webDir()): void {
  if (!existsSync(join(dir, 'index.html'))) return; // 本地只跑后端时没有网页产物

  const config = app.get(ConfigService, { strict: false });
  const policy = csp(loginUrl(config), publicUrl(config).replace(/^http/, 'ws'));
  app.use('/assets', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // source map 只给后端换算堆栈用（见 client-errors/stack.ts），不对外
    if (isSourceMap(req.path)) return void res.status(404).end();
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
    res.setHeader('Content-Security-Policy', policy);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // 用 root：dir 是相对路径时直接传全路径会报错，路径里带点开头的目录时会被当成隐藏文件返回 404
    res.sendFile('index.html', { root: dir });
  });
}
