import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { languageMiddleware } from './i18n/language-context';
import { serveWeb } from './web-static';

// main.ts 和集成测试共用，保证测试跑的就是线上的 HTTP 配置
export function setupApp(app: NestExpressApplication): void {
  // 所有接口都在 /api 下（https://mysecretary.curryxu.com/api/...）。/health 例外：它只给负载均衡器和 ECS 做
  // 存活检查，直接打到容器上，留在根路径，这样新旧版本都能通过检查，发布顺序不会造成中断
  app.setGlobalPrefix('api', { exclude: ['health'] });

  // 线上只有 ALB 一跳（本地是 ngrok / Nginx）：取 X-Forwarded-For 最右边那个当客户端 IP，客户端自己写的改不了它（登录限流依赖）
  app.set('trust proxy', 1);

  // 要长于 ALB 的空闲超时（deploy/cfn/base.yaml 的 idle_timeout.timeout_seconds，120 秒），否则后端先关连接会偶发 502；两处要一起改
  const server = app.getHttpServer();
  server.keepAliveTimeout = 125_000;
  server.headersTimeout = 126_000;

  app.use(languageMiddleware);

  app.enableCors({
    origin: '*',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    preflightContinue: false,
    optionsSuccessStatus: 204,
  });

  serveWeb(app);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );
}
