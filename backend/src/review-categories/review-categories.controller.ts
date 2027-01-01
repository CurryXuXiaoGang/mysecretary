import { Body, Controller, Get, HttpCode, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Allow } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { currentLanguage } from '../i18n/language-context';
import { User } from '../users/entities/user.entity';
import { ReviewCategoriesService } from './review-categories.service';

// 全局校验开着 whitelist，没有装饰器的字段会被悄悄去掉。值在服务里查，写错时的原因才是用户的语言
class ClassifyDto {
  @Allow()
  period: unknown;
}

class LabelDto {
  @Allow()
  taskId: unknown;

  @Allow()
  major: unknown;

  @Allow()
  sub?: unknown;
}

class GoalDto {
  @Allow()
  taskIds: unknown;

  @Allow()
  goalId: unknown;

  @Allow()
  accept: unknown;
}

@ApiTags('复盘归类')
@ApiBearerAuth()
@Controller('review-categories')
export class ReviewCategoriesController {
  constructor(private readonly categories: ReviewCategoriesService) {}

  @Get()
  @ApiOperation({ summary: '这一期打了勾的事按目标和分类的合计；pending 是还没归类的件数' })
  @ApiQuery({ name: 'period', example: '2026-12' })
  async get(@CurrentUser() user: User, @Query('period') period: unknown) {
    return this.categories.get(user.id, period);
  }

  @Post('classify')
  @HttpCode(200)
  @ApiOperation({ summary: '让模型归一批（最多 40 个名字），按输出扣点；点数不够 402，另一处正在归类 409，没归成 502（不扣点）' })
  async classify(@CurrentUser() user: User, @Body() body: ClassifyDto) {
    return this.categories.classify(user, body.period, currentLanguage());
  }

  @Put('label')
  @ApiOperation({ summary: '改一件事的大类和小类，同名的事都生效' })
  async setLabel(@CurrentUser() user: User, @Body() body: LabelDto) {
    await this.categories.setLabel(user.id, body.taskId, body.major, body.sub);
    return { success: true };
  }

  @Post('goal')
  @HttpCode(200)
  @ApiOperation({ summary: '认可或否掉猜的目标；认可记成一批，可撤销' })
  async judgeGoal(@CurrentUser() user: User, @Body() body: GoalDto) {
    await this.categories.judgeGoal(user, body.taskIds, body.goalId, body.accept);
    return { success: true };
  }
}
