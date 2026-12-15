import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { APP_VERSION_PATTERN, FEEDBACK_CATEGORIES, FEEDBACK_PLATFORMS, FeedbackCategory, MAX_FEEDBACK_LENGTH } from './feedback.constants';
import { FeedbackService } from './feedback.service';

// 用户编号和状态只由服务端决定：这里没有这些字段，客户端多发的会被全局校验管道丢弃
class SubmitFeedbackDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_FEEDBACK_LENGTH)
  content: string;

  @IsOptional() @IsIn(FEEDBACK_CATEGORIES) category?: FeedbackCategory;
  @IsOptional() @IsIn(FEEDBACK_PLATFORMS) platform?: string;
  @IsOptional() @Matches(APP_VERSION_PATTERN) appVersion?: string;
}

@ApiTags('用户反馈')
@ApiBearerAuth()
@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Post()
  @ApiOperation({ summary: '提交意见反馈：先存库，由后台任务同步成 GitHub Issue' })
  submit(@CurrentUser() user: User, @Body() dto: SubmitFeedbackDto) {
    return this.feedback.submit(user.id, {
      content: dto.content,
      category: dto.category ?? 'bug',
      platform: dto.platform,
      appVersion: dto.appVersion,
    });
  }
}
