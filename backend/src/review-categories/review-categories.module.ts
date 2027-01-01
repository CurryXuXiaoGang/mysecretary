import { MiddlewareConsumer, Module, NestModule, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import { BillingModule } from '../billing/billing.module';
import { createChatModel } from '../chat/chat-model.factory';
import { TasksModule } from '../tasks/tasks.module';
import { REVIEW_CATEGORIES_CHAT_MODEL } from './classify-prompt';
import { ReviewCategoriesController } from './review-categories.controller';
import { ReviewCategoriesService } from './review-categories.service';

@Module({
  imports: [TasksModule, BillingModule],
  controllers: [ReviewCategoriesController],
  providers: [
    ReviewCategoriesService,
    {
      provide: REVIEW_CATEGORIES_CHAT_MODEL,
      useFactory: (config: ConfigService) => createChatModel(config),
      inject: [ConfigService],
    },
  ],
})
export class ReviewCategoriesModule implements NestModule {
  constructor(private readonly config: ConfigService) {}

  // 开关默认关：隐私政策写到这一项之前不开。中间件在登录守卫之前，没登录的也一样 404，回的和没有这个地址时一样
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply((req: Request, _res: Response, next: NextFunction) => {
        if (this.config.get<unknown>('review_categories.enabled') !== true) throw new NotFoundException(`Cannot ${req.method} ${req.originalUrl}`);
        next();
      })
      .forRoutes(ReviewCategoriesController);
  }
}
