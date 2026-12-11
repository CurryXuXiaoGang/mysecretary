import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { setupApp } from './app.setup';
import { ConfigService } from '@nestjs/config';
import { createAppLogger } from './app.logger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: createAppLogger() });
  setupApp(app);

  const config = new DocumentBuilder()
    .setTitle('智能日程助手 API')
    .setDescription('私人秘书 APP 后端接口文档')
    .setVersion('2.3')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const configService = app.get(ConfigService);
  const port = configService.get<number>('app.port', 3000);
  await app.listen(port);
  console.log(`Application running on port ${port}`);
  console.log(`Swagger docs: http://localhost:${port}/api/docs`);
}
bootstrap();
