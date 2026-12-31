import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BillingModule } from '../billing/billing.module';
import { createChatModel } from '../chat/chat-model.factory';
import { TasksModule } from '../tasks/tasks.module';
import { REVIEW_ADVICE_CHAT_MODEL } from './advice-prompt';
import { ReviewAdviceController } from './review-advice.controller';
import { ReviewAdviceService } from './review-advice.service';

@Module({
  imports: [TasksModule, BillingModule],
  controllers: [ReviewAdviceController],
  providers: [
    ReviewAdviceService,
    {
      provide: REVIEW_ADVICE_CHAT_MODEL,
      useFactory: (config: ConfigService) => createChatModel(config),
      inject: [ConfigService],
    },
  ],
  exports: [ReviewAdviceService],
})
export class ReviewAdviceModule {}
