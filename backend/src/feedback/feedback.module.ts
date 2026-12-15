import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LambdaClient } from '@aws-sdk/client-lambda';
import { FeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';
import { FeedbackSyncClient, LambdaFeedbackSyncClient } from './feedback-sync.client';
import { FeedbackSyncService } from './feedback-sync.service';

// feedback.sync_function 由部署注入（云端）；本地开发不配置，反馈只存库
export function createFeedbackSyncClient(config: Pick<ConfigService, 'get'>): FeedbackSyncClient {
  return new LambdaFeedbackSyncClient(config.get<string>('feedback.sync_function'), new LambdaClient({}));
}

@Module({
  controllers: [FeedbackController],
  providers: [
    FeedbackService,
    FeedbackSyncService,
    { provide: FeedbackSyncClient, useFactory: createFeedbackSyncClient, inject: [ConfigService] },
  ],
})
export class FeedbackModule {}
