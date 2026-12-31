import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { LlmService } from './llm.service';
import { ChatMessage } from './entities/chat-message.entity';
import { TasksModule } from '../tasks/tasks.module';
import { UsersModule } from '../users/users.module';
import { BillingModule } from '../billing/billing.module';
import { PluginsModule } from '../plugins/plugins.module';
import { ReviewAdviceModule } from '../review-advice/review-advice.module';
import { SearchModule } from '../search/search.module';
import { TestAccountModule } from '../test-account/test-account.module';
// 机器人功能暂时从后端移除，今后放到单独的容器里（见 openspec/changes/deploy-backend-to-aws）；源码保留在 robot/、arm/、camera/
// import { RobotModule } from '../robot/robot.module';
// import { ArmModule } from '../arm/arm.module';
// import { CameraModule } from '../camera/camera.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([ChatMessage]),
    TasksModule,
    UsersModule,
    BillingModule,
    PluginsModule,
    ReviewAdviceModule,
    SearchModule,
    TestAccountModule,
    // RobotModule,
    // ArmModule,
    // CameraModule,
  ],
  controllers: [ChatController],
  providers: [ChatService, LlmService],
  exports: [ChatService, LlmService],
})
export class ChatModule {}
