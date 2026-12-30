import { HttpException, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { clientContextMiddleware } from './analytics/client-context';
import { languageMiddleware } from './i18n/language-context';
import { serveWeb } from './web-static';
import './common/db-error';

const CRASH_REPORT_PATH = /^\/api\/client-errors\/?$/i;
const USAGE_EVENTS_PATH = /^\/api\/events\/?$/i;

// 自己挂请求体解析（Nest 看到已经挂了就不再挂），这样紧跟着就能接住它的错误
function parseBodies(app: NestExpressApplication): void {
  // 崩溃上报免登录，单独限小；30 帧全顶到上限也只有 12KB 左右。解析过的请求后面几个会跳过
  app.useBodyParser('json', { limit: '16kb', type: (req) => CRASH_REPORT_PATH.test((req as Request).path) });
  app.useBodyParser('json', { limit: '64kb', type: (req) => USAGE_EVENTS_PATH.test((req as Request).path) });
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });

  // 解析在登录守卫之前，错误消息里会带请求头的原文；Nest 对不认识的错误一律记 ERROR，而 ERROR 会进公开 Issue。
  // 所以 4xx 换成 HttpException，Nest 照原状态码返回但不记日志。JSON 语法错误（SyntaxError）Nest 本来就这样处理
  app.use((err: Error & { statusCode?: number }, _req: Request, _res: Response, next: NextFunction) => {
    const status = err.statusCode;
    if (err instanceof SyntaxError || !(status >= 400 && status < 500)) return next(err);
    next(new HttpException({ statusCode: status, message: err.message }, status));
  });
}

// main.ts 和集成测试共用，保证测试跑的就是线上的 HTTP 配置
export function setupApp(app: NestExpressApplication): void {
  // 所有接口都在 /api 下（https://mysecretary.curryxu.com/api/...）。/health 例外：它只给负载均衡器和 ECS 做
  // 存活检查，直接打到容器上，留在根路径，这样新旧版本都能通过检查，发布顺序不会造成中断
  app.setGlobalPrefix('api', { exclude: ['health'] });

  // 线上只有 ALB 一跳（本地是 ngrok / Nginx）：取 X-Forwarded-For 最右边那个当客户端 IP，客户端自己写的改不了它（登录限流依赖）
  app.set('trust proxy', 1);

  // 要长于 ALB 的空闲超时（curryxu 仓库 infra/cfn/shared.yaml 的 idle_timeout.timeout_seconds，120 秒），否则后端先关连接会偶发 502；两处要一起改
  const server = app.getHttpServer();
  server.keepAliveTimeout = 125_000;
  server.headersTimeout = 126_000;

  app.use(languageMiddleware);
  app.use(clientContextMiddleware);

  // 不开跨域：网页同源调用，App 不受跨域限制。HTTPS 请求带 HSTS：登录 Cookie 对所有子域有效
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  serveWeb(app);
  parseBodies(app);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );
}
